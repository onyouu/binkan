"""예산 가드·캐시·429 처리 테스트. 모든 응답은 합성 데이터다(실제 API 호출 없음)."""

from __future__ import annotations

import json
import logging
from datetime import datetime, timedelta, timezone

import httpx
import pytest

from collector.budget import BudgetExceeded, BudgetGuard, TokenBucket, UsageStore, kst_date
from collector.client import GenRankClient, QuotaExceeded, RateLimitRetriesExhausted
from collector.config import Settings

FAKE_KEY = "grk_TESTSECRET_should_never_leak"


class FakeTime:
    def __init__(self) -> None:
        self.t = 1000.0
        self.slept: list[float] = []

    def clock(self) -> float:
        return self.t

    def sleep(self, s: float) -> None:
        self.slept.append(s)
        self.t += s


class FakeNow:
    def __init__(self, dt: datetime) -> None:
        self.dt = dt

    def __call__(self) -> datetime:
        return self.dt


def make_client(tmp_path, handler, now=None, **overrides):
    ft = FakeTime()
    s = Settings(api_key=FAKE_KEY, data_dir=tmp_path, **overrides)
    c = GenRankClient(
        s,
        transport=httpx.MockTransport(handler),
        clock=ft.clock,
        sleep=ft.sleep,
        now=now or FakeNow(datetime(2026, 12, 21, 3, 0, tzinfo=timezone.utc)),
    )
    return c, ft


# --- 토큰 버킷 --------------------------------------------------------------

def test_token_bucket_limits_to_rate_per_minute():
    ft = FakeTime()
    b = TokenBucket(18, clock=ft.clock, sleep=ft.sleep)
    start = ft.t
    for _ in range(37):
        b.acquire()
    # 고른 간격: 37건째는 36건분(=2분 + 1% 여유) 뒤에 나간다
    assert ft.t - start == pytest.approx(120.0 * 1.01, rel=1e-6)


def test_token_bucket_never_exceeds_rate_in_any_minute():
    ft = FakeTime()
    b = TokenBucket(18, clock=ft.clock, sleep=ft.sleep)
    stamps = []
    for _ in range(100):
        b.acquire()
        stamps.append(ft.t)
    for i, t0 in enumerate(stamps):
        in_window = [t for t in stamps[i:] if t < t0 + 60.0]
        assert len(in_window) <= 18


# --- 사용량/상한 ------------------------------------------------------------

def test_kst_date_boundary():
    # UTC 14:59 = KST 23:59 같은 날, UTC 15:00 = KST 다음 날 00:00
    assert kst_date(datetime(2026, 12, 20, 14, 59, tzinfo=timezone.utc)) == "2026-12-20"
    assert kst_date(datetime(2026, 12, 20, 15, 0, tzinfo=timezone.utc)) == "2026-12-21"


def test_daily_limit_stops_and_resets_next_kst_day(tmp_path):
    now = FakeNow(datetime(2026, 12, 21, 14, 0, tzinfo=timezone.utc))  # KST 23:00
    store = UsageStore(tmp_path / "u.sqlite")
    g = BudgetGuard(store, daily_limit=950, monthly_limit=10_000, now=now)
    for _ in range(950):
        g.check()
        g.record("/x", 200)
    with pytest.raises(BudgetExceeded, match="일 상한"):
        g.check()
    now.dt += timedelta(hours=1)  # KST 00:00 다음 날
    g.check()


def test_monthly_limit(tmp_path):
    now = FakeNow(datetime(2026, 12, 1, 0, 0, tzinfo=timezone.utc))
    store = UsageStore(tmp_path / "u.sqlite")
    g = BudgetGuard(store, daily_limit=950, monthly_limit=20, now=now)
    for day in range(3):
        now.dt = datetime(2026, 12, 1 + day, 3, 0, tzinfo=timezone.utc)
        for _ in range(7):
            try:
                g.check()
            except BudgetExceeded:
                break
            g.record("/x", 200)
    assert store.month_count("2026-12-03") == 20
    with pytest.raises(BudgetExceeded, match="월 상한"):
        g.check()
    now.dt = datetime(2027, 1, 1, 3, 0, tzinfo=timezone.utc)  # 새 달
    g.check()


def test_usage_persists_across_restarts(tmp_path):
    now = FakeNow(datetime(2026, 12, 21, 3, 0, tzinfo=timezone.utc))
    db = tmp_path / "u.sqlite"
    s1 = UsageStore(db)
    BudgetGuard(s1, 950, 7500, now=now).record("/a", 200)
    s1.close()
    s2 = UsageStore(db)
    assert s2.day_count("2026-12-21") == 1


def test_client_stops_at_daily_limit_without_sending(tmp_path):
    sent = []

    def handler(req):
        sent.append(req)
        return httpx.Response(200, json={"ok": True})

    c, _ = make_client(tmp_path, handler, daily_limit=5)
    for i in range(5):
        c.get(f"/models", {"n": i})
    with pytest.raises(BudgetExceeded):
        c.get("/models", {"n": 99})
    assert len(sent) == 5


# --- 요청 형태 --------------------------------------------------------------

def test_language_default_and_auth_header(tmp_path):
    seen = []

    def handler(req):
        seen.append(req)
        return httpx.Response(200, json={})

    c, _ = make_client(tmp_path, handler)
    c.get("/categories", {"limit": 1000})
    c.get("/openapi.json")
    c.get("")
    assert seen[0].url.params["language"] == "ko"
    assert seen[0].url.params["limit"] == "1000"
    assert "language" not in seen[1].url.params
    assert "language" not in seen[2].url.params
    assert seen[0].headers["authorization"] == f"Bearer {FAKE_KEY}"


# --- ETag 캐시 --------------------------------------------------------------

def test_etag_304_returns_cached_body(tmp_path):
    calls = []

    def handler(req):
        calls.append(req)
        if req.headers.get("if-none-match") == '"v1"':
            return httpx.Response(304, headers={"ETag": '"v1"'})
        return httpx.Response(200, json={"items": [1, 2, 3]}, headers={"ETag": '"v1"'})

    c, _ = make_client(tmp_path, handler)
    r1 = c.get("/regions")
    r2 = c.get("/regions")
    assert r1.status == 200 and not r1.from_cache
    assert r2.status == 304 and r2.from_cache
    assert r2.body == {"items": [1, 2, 3]}
    assert "if-none-match" not in calls[0].headers
    assert calls[1].headers["if-none-match"] == '"v1"'
    # 304도 사용량에 센다(보수적)
    assert c.store.day_count("2026-12-21") == 2


def test_etag_changed_content_updates_cache(tmp_path):
    version = {"v": 1}

    def handler(req):
        tag = f'"v{version["v"]}"'
        if req.headers.get("if-none-match") == tag:
            return httpx.Response(304, headers={"ETag": tag})
        return httpx.Response(200, json={"v": version["v"]}, headers={"ETag": tag})

    c, _ = make_client(tmp_path, handler)
    assert c.get("/runs").body == {"v": 1}
    version["v"] = 2
    assert c.get("/runs").body == {"v": 2}
    assert c.get("/runs").from_cache


def test_params_order_does_not_change_cache_key(tmp_path):
    def handler(req):
        if req.headers.get("if-none-match"):
            return httpx.Response(304, headers={"ETag": '"e"'})
        return httpx.Response(200, json={"a": 1}, headers={"ETag": '"e"'})

    c, _ = make_client(tmp_path, handler)
    c.get("/questions/x/results", {"region_id": 1, "week": "2026-12-14"})
    r = c.get("/questions/x/results", {"week": "2026-12-14", "region_id": 1})
    assert r.from_cache


# --- 429 처리 ---------------------------------------------------------------

def test_429_waits_retry_after_then_succeeds(tmp_path):
    n = {"i": 0}

    def handler(req):
        n["i"] += 1
        if n["i"] == 1:
            return httpx.Response(429, json={"error": {"code": "RATE_LIMITED"}},
                                  headers={"Retry-After": "7"})
        return httpx.Response(200, json={"ok": 1})

    c, ft = make_client(tmp_path, handler)
    r = c.get("/models")
    assert r.body == {"ok": 1}
    assert 7.0 in ft.slept
    # 거절된 요청도 기록된다
    assert c.store.summary()[0][1:3] == (2, 1)


def test_429_retries_are_bounded(tmp_path):
    sent = []

    def handler(req):
        sent.append(req)
        return httpx.Response(429, json={"code": "RATE_LIMITED"})

    c, _ = make_client(tmp_path, handler, max_retries_429=3)
    with pytest.raises(RateLimitRetriesExhausted):
        c.get("/models")
    assert len(sent) == 4  # 첫 시도 + 재시도 3번


def test_quota_exceeded_stops_without_retry(tmp_path):
    sent = []

    def handler(req):
        sent.append(req)
        return httpx.Response(429, json={"error": {"code": "QUOTA_EXCEEDED"}})

    c, _ = make_client(tmp_path, handler)
    with pytest.raises(QuotaExceeded):
        c.get("/models")
    assert len(sent) == 1


# --- 원본 저장과 키 보호 -----------------------------------------------------

def test_raw_saved_and_key_never_written_or_logged(tmp_path, caplog):
    caplog.set_level(logging.DEBUG)

    def handler(req):
        if req.url.path.endswith("/bad"):
            return httpx.Response(429, json={"code": "RATE_LIMITED"}, headers={"Retry-After": "1"})
        return httpx.Response(200, json={"hello": "세계"}, headers={"ETag": '"x"'})

    c, _ = make_client(tmp_path, handler, max_retries_429=1)
    r = c.get("/categories", {"limit": 5})
    with pytest.raises(RateLimitRetriesExhausted):
        c.get("/bad")

    saved = json.loads(r.raw_path.read_text(encoding="utf-8"))
    assert saved["body"] == {"hello": "세계"}
    assert saved["request"]["params"]["language"] == "ko"
    assert saved["headers"]["etag"] == '"x"'

    raw_files = list((tmp_path / "raw").rglob("*.json"))
    assert len(raw_files) == 3  # 200 1건 + 429 2건
    for f in raw_files:
        assert FAKE_KEY not in f.read_text(encoding="utf-8")
        assert "authorization" not in f.read_text(encoding="utf-8").lower()
    db_bytes = (tmp_path / "collector.sqlite").read_bytes()
    assert FAKE_KEY.encode() not in db_bytes
    assert FAKE_KEY not in caplog.text
    assert FAKE_KEY not in repr(c) and FAKE_KEY not in repr(c.settings)


def test_missing_key_refuses_to_start(tmp_path):
    with pytest.raises(RuntimeError, match="GENRANK_API_KEY"):
        GenRankClient(Settings(api_key="", data_dir=tmp_path))


def test_rate_adapts_to_server_limit_header(tmp_path):
    def handler(req):
        return httpx.Response(200, json={}, headers={"X-RateLimit-Limit": "10"})

    c, _ = make_client(tmp_path, handler)
    c.get("/models")
    assert c.bucket_rate == 8


def test_503_retry_is_bounded(tmp_path):
    sent = []

    def handler(req):
        sent.append(req)
        return httpx.Response(503, json={"error": "x", "code": "UNAVAILABLE"}, headers={"Retry-After": "2"})

    c, _ = make_client(tmp_path, handler, max_retries_429=2)
    with pytest.raises(Exception):
        c.get("/models")
    assert len(sent) == 3


def test_documented_429_body_shape(tmp_path):
    def handler(req):
        return httpx.Response(429, json={"error": "quota", "code": "QUOTA_EXCEEDED",
                                         "retry_after_seconds": 3600}, headers={"Retry-After": "3600"})

    c, ft = make_client(tmp_path, handler)
    with pytest.raises(QuotaExceeded):
        c.get("/models")
    assert ft.slept == []
