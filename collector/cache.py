"""ETag 캐시. 요청 키(경로+정렬된 파라미터)별 마지막 ETag와 원본 파일 경로를 기억한다."""

from __future__ import annotations

import hashlib
import json
import sqlite3
from pathlib import Path
from urllib.parse import urlencode


def request_key(path: str, params: dict | None) -> str:
    items = sorted((k, str(v)) for k, v in (params or {}).items() if v is not None)
    return f"{path}?{urlencode(items)}" if items else path


def key_hash(key: str) -> str:
    return hashlib.sha256(key.encode("utf-8")).hexdigest()[:16]


class EtagCache:
    def __init__(self, conn: sqlite3.Connection) -> None:
        self._conn = conn
        self._conn.execute(
            """
            CREATE TABLE IF NOT EXISTS etag_cache (
                request_key TEXT PRIMARY KEY,
                etag TEXT NOT NULL,
                raw_path TEXT NOT NULL,
                fetched_at_utc TEXT NOT NULL
            )
            """
        )
        self._conn.commit()

    def get(self, key: str) -> tuple[str, Path] | None:
        row = self._conn.execute(
            "SELECT etag, raw_path FROM etag_cache WHERE request_key = ?", (key,)
        ).fetchone()
        if not row:
            return None
        etag, raw_path = row
        p = Path(raw_path)
        if not p.exists():  # 원본이 지워졌으면 조건부 요청을 하지 않는다
            return None
        return etag, p

    def put(self, key: str, etag: str, raw_path: Path, fetched_at_utc: str) -> None:
        self._conn.execute(
            """
            INSERT INTO etag_cache (request_key, etag, raw_path, fetched_at_utc)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(request_key) DO UPDATE SET
                etag = excluded.etag, raw_path = excluded.raw_path,
                fetched_at_utc = excluded.fetched_at_utc
            """,
            (key, etag, str(raw_path), fetched_at_utc),
        )
        self._conn.commit()

    @staticmethod
    def load_body(raw_path: Path):
        return json.loads(raw_path.read_text(encoding="utf-8"))["body"]
