"""KST 날짜별 API 사용량 출력. API를 호출하지 않는다.  python -m scripts.usage"""

from collector.budget import UsageStore
from collector.config import Settings


def main() -> None:
    s = Settings.from_env()
    if not s.db_path.exists():
        print("아직 기록 없음")
        return
    store = UsageStore(s.db_path)
    total = 0
    print("KST 날짜     요청  429  304")
    for d, n, rej, nm in store.summary():
        total += n
        print(f"{d}  {n:5d} {rej:4d} {nm:4d}")
    print(f"합계 {total}건 (일 상한 {s.daily_limit}, 월 상한 {s.monthly_limit})")


if __name__ == "__main__":
    main()
