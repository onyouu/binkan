"""수집기 설정. 값은 환경변수(.env)에서 읽는다. API 키는 repr/로그에 나오지 않는다."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path


def _load_dotenv() -> None:
    try:
        from dotenv import load_dotenv
    except ImportError:  # python-dotenv가 없으면 환경변수만 쓴다
        return
    load_dotenv(override=False)


@dataclass(frozen=True)
class Settings:
    api_key: str = field(default="", repr=False)
    base_url: str = "https://www.genrank.com/api/v2"
    language: str = "ko"
    per_minute: int = 18
    daily_limit: int = 950
    monthly_limit: int = 7500
    data_dir: Path = Path("data")
    max_retries_429: int = 3
    default_retry_after_s: float = 61.0
    timeout_s: float = 30.0

    @property
    def raw_dir(self) -> Path:
        return self.data_dir / "raw"

    @property
    def db_path(self) -> Path:
        return self.data_dir / "collector.sqlite"

    @classmethod
    def from_env(cls) -> "Settings":
        _load_dotenv()
        env = os.environ
        return cls(
            api_key=env.get("GENRANK_API_KEY", "").strip(),
            base_url=env.get("GENRANK_BASE_URL", cls.base_url).rstrip("/"),
            language=env.get("GENRANK_LANGUAGE", cls.language),
            per_minute=int(env.get("GENRANK_PER_MINUTE", cls.per_minute)),
            daily_limit=int(env.get("GENRANK_DAILY_LIMIT", cls.daily_limit)),
            monthly_limit=int(env.get("GENRANK_MONTHLY_LIMIT", cls.monthly_limit)),
            data_dir=Path(env.get("GENRANK_DATA_DIR", "data")),
        )
