"""GenRank API 클라이언트.

- 모든 요청 전에 일/월 상한을 확인하고, 토큰 버킷으로 분당 속도를 지킨다.
- 보낸 요청은 응답 코드와 상관없이 KST 날짜별로 기록한다(429, 304 포함).
- ETag가 있으면 If-None-Match를 보내고, 304면 저장된 원본을 돌려준다.
- 429 RATE_LIMITED는 Retry-After만큼 쉬고 최대 N번 다시 시도한다. QUOTA_EXCEEDED는 바로 멈춘다.
- 모든 응답 원본(본문과 일부 헤더)을 data/raw/에 JSON으로 남긴다. 키와 Authorization은 남기지 않는다.
"""

from __future__ import annotations

import json
import logging
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

import httpx

from .budget import BudgetExceeded, BudgetGuard, TokenBucket, UsageStore
from .cache import EtagCache, key_hash, request_key
from .config import Settings

log = logging.getLogger("collector")

# language 파라미터를 붙이지 않는 메타 경로
NO_LANGUAGE_PATHS = {"", "/", "/openapi.json"}

# 원본에 함께 남길 응답 헤더 (한도·캐시·버전 확인용)
KEEP_HEADERS = (
    "etag", "cache-control", "age", "date", "last-modified", "retry-after",
    "content-type", "vary",
)
KEEP_HEADER_PREFIXES = ("x-ratelimit", "x-quota", "ratelimit", "x-genrank", "x-api")


class ApiError(RuntimeError):
    def __init__(self, status: int, path: str, code: str | None, message: str) -> None:
        super().__init__(f"HTTP {status} {path} code={code}: {message}")
        self.status = status
        self.path = path
        self.code = code


class QuotaExceeded(BudgetExceeded):
    """서버가 QUOTA_EXCEEDED를 돌려줬다. 재시도하지 않는다."""


class RateLimitRetriesExhausted(ApiError):
    pass


@dataclass
class ApiResponse:
    path: str
    params: dict
    status: int  # 200 또는 304(캐시 사용)
    body: Any
    headers: dict
    raw_path: Path
    from_cache: bool


def _error_code(body: Any) -> str | None:
    """에러 본문에서 code를 찾는다. 모양이 확정되지 않아 몇 가지 위치를 본다."""
    if isinstance(body, dict):
        for k in ("code", "error_code"):
            if isinstance(body.get(k), str):
                return body[k]
        err = body.get("error")
        if isinstance(err, dict) and isinstance(err.get("code"), str):
            return err["code"]
        if isinstance(err, str):
            return err
    return None


def _kept_headers(h: httpx.Headers) -> dict:
    out = {}
    for k, v in h.items():
        lk = k.lower()
        if lk in KEEP_HEADERS or lk.startswith(KEEP_HEADER_PREFIXES):
            out[lk] = v
    return out


def _safe_name(path: str) -> str:
    s = path.strip("/").replace("/", "_") or "index"
    return "".join(c if c.isalnum() or c in "-_." else "-" for c in s)[:80]


class GenRankClient:
    def __init__(
        self,
        settings: Settings,
        transport: httpx.BaseTransport | None = None,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
        now: Callable[[], datetime] = lambda: datetime.now(timezone.utc),
        require_key: bool = True,
    ) -> None:
        if require_key and not settings.api_key:
            raise RuntimeError("GENRANK_API_KEY 환경변수가 비어 있습니다 (.env 확인)")
        self.settings = settings
        self._seq = 0
        self._sleep = sleep
        self._now = now
        self.store = UsageStore(settings.db_path)
        self.guard = BudgetGuard(self.store, settings.daily_limit, settings.monthly_limit, now=now)
        self._clock = clock
        self.bucket_rate = settings.per_minute
        self.bucket = TokenBucket(settings.per_minute, clock=clock, sleep=sleep)
        self.cache = EtagCache(self.store._conn)
        headers = {"Accept": "application/json", "User-Agent": "binkan-collector/0.1"}
        if settings.api_key:
            headers["Authorization"] = f"Bearer {settings.api_key}"
        self._http = httpx.Client(
            base_url=settings.base_url,
            headers=headers,
            timeout=settings.timeout_s,
            transport=transport,
        )

    def __repr__(self) -> str:  # 키가 섞이지 않도록 고정
        return f"GenRankClient(base_url={self.settings.base_url!r})"

    def close(self) -> None:
        self._http.close()
        self.store.close()

    def __enter__(self) -> "GenRankClient":
        return self

    def __exit__(self, *exc) -> None:
        self.close()

    # --- 내부 -----------------------------------------------------------

    def _params(self, path: str, params: dict | None) -> dict:
        p = {k: v for k, v in (params or {}).items() if v is not None}
        if path not in NO_LANGUAGE_PATHS:
            p.setdefault("language", self.settings.language)
        return p

    def _save_raw(self, path: str, params: dict, resp: httpx.Response, body: Any) -> Path:
        now = self._now()
        day_dir = self.settings.raw_dir / now.strftime("%Y%m%d")
        day_dir.mkdir(parents=True, exist_ok=True)
        key = request_key(path, params)
        self._seq += 1
        fname = (f"{now.strftime('%H%M%S%f')}_{self._seq:05d}_{_safe_name(path)}"
                 f"_{key_hash(key)}_{resp.status_code}.json")
        out = day_dir / fname
        record = {
            "request": {"path": path, "params": params, "key": key},
            "status": resp.status_code,
            "fetched_at_utc": now.isoformat(),
            "headers": _kept_headers(resp.headers),
            "body": body,
        }
        out.write_text(json.dumps(record, ensure_ascii=False, indent=1), encoding="utf-8")
        return out

    @staticmethod
    def _parse(resp: httpx.Response) -> Any:
        if not resp.content:
            return None
        try:
            return resp.json()
        except ValueError:
            return {"_non_json_text": resp.text[:20000]}

    # --- 공개 -----------------------------------------------------------

    def get(self, path: str, params: dict | None = None, use_cache: bool = True) -> ApiResponse:
        path = "" if path in ("", "/") else "/" + path.lstrip("/")
        p = self._params(path, params)
        key = request_key(path, p)
        cached = self.cache.get(key) if use_cache else None

        attempt = 0
        while True:
            self.guard.check()  # 상한이면 BudgetExceeded
            self.bucket.acquire()
            req_headers = {"If-None-Match": cached[0]} if cached else {}
            resp = self._http.get(path, params=p, headers=req_headers)
            self.guard.record(path, resp.status_code)

            if resp.status_code == 304 and cached:
                log.info("304 %s (캐시 사용)", key)
                return ApiResponse(path, p, 304, self.cache.load_body(cached[1]),
                                   _kept_headers(resp.headers), cached[1], True)

            body = self._parse(resp)
            raw_path = self._save_raw(path, p, resp, body)

            self._adapt_rate(resp)

            if resp.status_code == 503:
                attempt += 1
                if attempt > self.settings.max_retries_429:
                    raise ApiError(503, path, _error_code(body), "503 재시도 횟수 초과")
                self._sleep(self._retry_after(resp))
                continue

            if resp.status_code == 429:
                code = _error_code(body)
                if code == "QUOTA_EXCEEDED":
                    raise QuotaExceeded(f"서버 쿼터 초과(QUOTA_EXCEEDED): {path}")
                attempt += 1
                if attempt > self.settings.max_retries_429:
                    raise RateLimitRetriesExhausted(429, path, code, "재시도 횟수 초과")
                wait = self._retry_after(resp)
                log.warning("429 %s code=%s, %.0f초 대기 후 재시도 %d/%d",
                            path, code, wait, attempt, self.settings.max_retries_429)
                self.bucket.drain()
                self._sleep(wait)
                continue

            if resp.status_code >= 400:
                raise ApiError(resp.status_code, path, _error_code(body), str(body)[:300])

            etag = resp.headers.get("etag")
            if etag:
                self.cache.put(key, etag, raw_path, self._now().isoformat())
            return ApiResponse(path, p, resp.status_code, body,
                               _kept_headers(resp.headers), raw_path, False)

    def _adapt_rate(self, resp: httpx.Response) -> None:
        """서버가 알려준 분당 한도(X-RateLimit-Limit)가 설정보다 낮으면 그 아래로 낮춘다."""
        lim = resp.headers.get("x-ratelimit-limit")
        if not lim or not lim.isdigit():
            return
        safe = max(1, int(lim) - 2) if int(lim) > 3 else 1
        if safe < self.bucket_rate:
            log.warning("서버 분당 한도 %s건 → 수집기 속도를 분당 %d건으로 낮춤", lim, safe)
            self.bucket_rate = safe
            self.bucket = TokenBucket(safe, clock=self._clock, sleep=self._sleep)
            self.bucket.drain()

    def _retry_after(self, resp: httpx.Response) -> float:
        ra = resp.headers.get("retry-after")
        if ra:
            try:
                return max(1.0, float(ra))
            except ValueError:
                pass
        return self.settings.default_retry_after_s
