"""Phase 0 확인용 호출 (최대 10건, 기본 계획 9건).

실행:  python -m scripts.probe            # .env의 GENRANK_API_KEY 사용
       python -m scripts.probe --dry-run  # 호출 없이 계획만 출력
옵션:  --category KEY --brand-category KEY --region-id ID

`/api/v2` 색인과 `/api/v2/openapi.json`은 키 없이 공개되어 있어 docs/api-ref/에 받아 두었다
(쿼터 사용 없음). 필드명은 그 문서(v2.11.2) 기준이다.
응답 원본은 data/raw/에, 요약은 data/probe_summary.json에 저장된다(둘 다 gitignore).
"""

from __future__ import annotations

import argparse
import json
import logging
from typing import Any

from collector.client import GenRankClient
from collector.config import Settings

MAX_CALLS = 10
BRAND_HINTS = ("커피", "카페", "치킨", "편의점", "햄버거", "피자", "스마트폰", "화장품", "자동차")
BRAND_Q_HINTS = ("브랜드", "프랜차이즈", "체인", "어디", "추천")


def shape(x: Any, depth: int = 0, max_depth: int = 5) -> Any:
    if depth >= max_depth:
        return type(x).__name__
    if isinstance(x, dict):
        return {k: shape(v, depth + 1, max_depth) for k, v in list(x.items())[:50]}
    if isinstance(x, list):
        return [f"len={len(x)}", shape(x[0], depth + 1, max_depth)] if x else ["len=0"]
    return type(x).__name__


class Probe:
    def __init__(self, client: GenRankClient | None) -> None:
        self.client = client
        self.calls = 0
        self.summary: dict[str, Any] = {}

    def get(self, label: str, path: str, params: dict | None = None) -> Any:
        if self.calls >= MAX_CALLS:
            raise SystemExit(f"확인용 호출 상한 {MAX_CALLS}건 도달")
        self.calls += 1
        print(f"[{self.calls}] {label}: GET {path} {params or ''}")
        if self.client is None:
            return None
        r = self.client.get(path, params)
        h = r.headers
        print(f"    → {r.status}  분당 {h.get('x-ratelimit-limit')}  "
              f"일 남음 {h.get('x-quota-remaining')}/{h.get('x-quota-limit')}  "
              f"월 남음 {h.get('x-quota-month-remaining')}/{h.get('x-quota-month-limit')}")
        self.summary[label] = {"path": path, "params": r.params, "status": r.status,
                               "headers": h, "raw_file": str(r.raw_path), "shape": shape(r.body)}
        return r.body


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--category", help="지역 쌍이 있는 잎 카테고리 key")
    ap.add_argument("--brand-category", help="유명 브랜드가 나올 법한 카테고리 key")
    ap.add_argument("--region-id")
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)

    settings = Settings.from_env()
    if args.dry_run:
        p = Probe(None)
        for lab, path, prm in [
            ("models", "/models", None), ("methodology", "/methodology", None),
            ("regions", "/regions", None), ("categories", "/categories", {"limit": 1000}),
            ("category_questions", "/categories/{leaf}/questions", {"limit": 200}),
            ("question_results_national", "/questions/{slug}/results", None),
            ("question_results_region", "/questions/{leaf}--{region_slug}/results", {"region_id": "{id}"}),
            ("brand_category_questions", "/categories/{brand_leaf}/questions", {"limit": 200}),
            ("brand_question_results", "/questions/{brand_slug}/results", None),
        ]:
            p.get(lab, path, prm)
        print(f"계획 {p.calls}건")
        return 0

    client = GenRankClient(settings)
    p = Probe(client)
    p.get("models", "/models")
    p.get("methodology", "/methodology")
    regions = (p.get("regions", "/regions") or {}).get("regions", [])
    cats = (p.get("categories", "/categories", {"limit": 1000}) or {}).get("categories", [])

    parents = {c.get("parent_key") for c in cats}
    leaves = [c for c in cats if c["key"] not in parents]
    leaf_keys = {c["key"] for c in leaves}

    # 공개된 (잎, 지역) 쌍이 있는 잎 카테고리와 그 지역
    pairs = [(lf["key"], r) for r in regions for lf in r.get("leaves", [])
             if lf.get("published") and lf["key"] in leaf_keys]
    if args.category:
        cat = args.category
    else:
        cat = pairs[0][0] if pairs else max(leaves, key=lambda c: c.get("questions") or 0)["key"]
    region = None
    if args.region_id:
        region = next((r for r in regions if str(r["id"]) == str(args.region_id)), None)
    else:
        region = next((r for k, r in pairs if k == cat), None)

    qs = (p.get("category_questions", f"/categories/{cat}/questions", {"limit": 200}) or {}).get("questions", [])
    q = next((x for x in qs if x.get("status") == "active"), qs[0] if qs else None)
    if q:
        p.get("question_results_national", f"/questions/{q['slug']}/results")
    if region:
        p.get("question_results_region", f"/questions/{cat}--{region['slug']}/results",
              {"region_id": region["id"]})

    brand_cat = args.brand_category or next(
        (c["key"] for c in sorted(leaves, key=lambda c: -(c.get("brands") or 0))
         if any(h in (c.get("name_ko") or "") for h in BRAND_HINTS)), None)
    brand_q = None
    if brand_cat:
        bqs = (p.get("brand_category_questions", f"/categories/{brand_cat}/questions",
                     {"limit": 200}) or {}).get("questions", [])
        active = [x for x in bqs if x.get("status") == "active"]
        brand_q = next((x for x in active if any(h in x.get("text", "") for h in BRAND_Q_HINTS)),
                       active[0] if active else None)
        if brand_q:
            p.get("brand_question_results", f"/questions/{brand_q['slug']}/results")

    p.summary["_chosen"] = {
        "category": cat, "question": q and q["slug"],
        "region": region and {"id": region["id"], "slug": region["slug"]},
        "brand_category": brand_cat, "brand_question": brand_q and brand_q["slug"],
    }
    out = settings.data_dir / "probe_summary.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(p.summary, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"완료: {p.calls}건. 요약 {out}")
    print("KST 사용량:", client.store.summary())
    client.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
