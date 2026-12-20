"""호출 예산: 분당 토큰 버킷 + KST 날짜별 사용량(SQLite 영속) + 일/월 상한."""

from __future__ import annotations

import sqlite3
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Callable

KST = timezone(timedelta(hours=9))


class BudgetExceeded(RuntimeError):
    """일 또는 월 상한에 도달해 수집기가 스스로 멈췄다."""


def kst_date(now_utc: datetime) -> str:
    return now_utc.astimezone(KST).strftime("%Y-%m-%d")


class TokenBucket:
    """분당 rate건 이하. 몰아치기(burst)를 허용하지 않고 60/rate초 간격으로 고르게 보낸다.

    용량을 rate로 두면 쉬었다가 몰아친 뒤 리필분까지 더해 어떤 60초 창에서는 rate+1건이
    나갈 수 있다. 용량 1과 1% 여유로 어느 60초 창에서도 rate건을 넘지 않게 한다.
    """

    def __init__(
        self,
        rate_per_minute: int,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        if rate_per_minute <= 0:
            raise ValueError("rate_per_minute must be positive")
        self.capacity = 1.0
        self.refill_per_s = rate_per_minute / 60.0 / 1.01
        self._clock = clock
        self._sleep = sleep
        self._tokens = 1.0
        self._last = clock()
        self._lock = threading.Lock()

    def _refill(self) -> None:
        now = self._clock()
        self._tokens = min(self.capacity, self._tokens + (now - self._last) * self.refill_per_s)
        self._last = now

    def acquire(self) -> float:
        """토큰 하나를 얻을 때까지 기다린다. 기다린 초를 돌려준다."""
        waited = 0.0
        with self._lock:
            while True:
                self._refill()
                if self._tokens >= 1.0 - 1e-9:  # 부동소수 오차로 무한 대기하지 않도록
                    self._tokens = max(0.0, self._tokens - 1.0)
                    return waited
                need = (1.0 - self._tokens) / self.refill_per_s
                self._sleep(need)
                waited += need

    def drain(self) -> None:
        """429를 받았을 때 남은 토큰을 비워 연속 거절을 막는다."""
        with self._lock:
            self._refill()
            self._tokens = 0.0


class UsageStore:
    """KST 날짜별 요청 수. 거절된 요청(429)과 304도 보수적으로 센다."""

    def __init__(self, db_path: Path | str) -> None:
        self.db_path = str(db_path)
        if self.db_path != ":memory:":
            Path(self.db_path).parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(self.db_path, check_same_thread=False)
        self._conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS usage_daily (
                kst_date TEXT PRIMARY KEY,
                requests INTEGER NOT NULL DEFAULT 0,
                rejected INTEGER NOT NULL DEFAULT 0,
                not_modified INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS usage_log (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                at_utc TEXT NOT NULL,
                kst_date TEXT NOT NULL,
                path TEXT NOT NULL,
                status INTEGER NOT NULL
            );
            """
        )
        self._conn.commit()

    def record(self, now_utc: datetime, path: str, status: int) -> None:
        d = kst_date(now_utc)
        self._conn.execute(
            """
            INSERT INTO usage_daily (kst_date, requests, rejected, not_modified)
            VALUES (?, 1, ?, ?)
            ON CONFLICT(kst_date) DO UPDATE SET
                requests = requests + 1,
                rejected = rejected + excluded.rejected,
                not_modified = not_modified + excluded.not_modified
            """,
            (d, int(status == 429), int(status == 304)),
        )
        self._conn.execute(
            "INSERT INTO usage_log (at_utc, kst_date, path, status) VALUES (?, ?, ?, ?)",
            (now_utc.astimezone(timezone.utc).isoformat(), d, path, status),
        )
        self._conn.commit()

    def day_count(self, d: str) -> int:
        row = self._conn.execute(
            "SELECT requests FROM usage_daily WHERE kst_date = ?", (d,)
        ).fetchone()
        return row[0] if row else 0

    def month_count(self, d: str) -> int:
        row = self._conn.execute(
            "SELECT COALESCE(SUM(requests), 0) FROM usage_daily WHERE substr(kst_date, 1, 7) = ?",
            (d[:7],),
        ).fetchone()
        return row[0]

    def summary(self) -> list[tuple[str, int, int, int]]:
        return self._conn.execute(
            "SELECT kst_date, requests, rejected, not_modified FROM usage_daily ORDER BY kst_date"
        ).fetchall()

    def close(self) -> None:
        self._conn.close()


class BudgetGuard:
    def __init__(
        self,
        store: UsageStore,
        daily_limit: int,
        monthly_limit: int,
        now: Callable[[], datetime] = lambda: datetime.now(timezone.utc),
    ) -> None:
        self.store = store
        self.daily_limit = daily_limit
        self.monthly_limit = monthly_limit
        self._now = now

    def check(self) -> None:
        d = kst_date(self._now())
        used_day = self.store.day_count(d)
        if used_day >= self.daily_limit:
            raise BudgetExceeded(f"일 상한 도달: {d} KST {used_day}/{self.daily_limit}")
        used_month = self.store.month_count(d)
        if used_month >= self.monthly_limit:
            raise BudgetExceeded(f"월 상한 도달: {d[:7]} {used_month}/{self.monthly_limit}")

    def record(self, path: str, status: int) -> None:
        self.store.record(self._now(), path, status)

    def remaining_today(self) -> int:
        d = kst_date(self._now())
        return max(
            0,
            min(
                self.daily_limit - self.store.day_count(d),
                self.monthly_limit - self.store.month_count(d),
            ),
        )
