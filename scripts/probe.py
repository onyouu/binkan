"""Phase 0 확인용 호출 (최대 10건).

실행:  python -m scripts.probe            # .env의 GENRANK_API_KEY 사용
       python -m scripts.probe --dry-run  # 호출 없이 계획만 출력
옵션:  --category KEY --question SLUG --region ID --brand-question SLUG

필드명을 아직 모르므로, 응답에서 카테고리 키·질문 slug·지역 id를 찾을 때 몇 가지 후보 이름을
차례로 본다. 찾지 못하면 멈추고, 옵션으로 직접 지정하라고 알려준다.
응답 원본은 모두 data/raw/에 저장되고, 요약은 data/probe_summary.json에 남는다(둘 다 gitignore).
"""

from __future__ import annotations

import argparse
import json
import logging
import sys
from pathlib import Path
from typing import Any, Iterable

from collector.client import GenRankClient
from collector.config import Settings

MAX_CALLS = 10
BRAND_HINTS = ("커피", "카페", "치킨", "편의점", "스마트폰", "화장품", "자동차", "햄버거",
               "피자", "은행", "카드", "통신", "항공", "호텔", "브랜드")


def iter_dicts(body: Any) -> Iterable[dict]:
    """본문 안의 첫 번째 '딕셔너리 리스트'를 찾아 돌려준다."""
    if isinstance(body, list) and body and isinstance(body[0], dict):
        yield from body
        return
    if isinstance(body, dict):
        for k in ("data", "items", "results", "categories", "questions", "regions", "models"):
            v = body.get(k)
            if isinstance(v, list) and v and isinstance(v[0], dict):
                yield from v
                return
        for v in body.values():
            if isinstance(v, (dict, list)):
                found = list(iter_dicts(v))
                if found:
                    yield from found
                    return


def first_field(d: dict, names: Iterable[str]) -> Any:
    for n in names:
        if d.get(n) not in (None, ""):
            return d[n]
    return None


def shape(x: Any, depth: int = 0, max_depth: int = 4) -> Any:
    """값 대신 구조(키와 타입)만 요약한다. 원문을 화면에 쏟지 않기 위해서다."""
    if depth >= max_depth:
        return type(x).__name__
    if isinstance(x, dict):
        return {k: shape(v, depth + 1, max_depth) for k, v in list(x.items())[:40]}
    if isinstance(x, list):
        return [f"len={len(x)}", shape(x[0], depth + 1, max_depth)] if x else ["len=0"]
    return type(x).__name__


class Probe:
    def __init__(self, client: GenRankClient | None, dry_run: bool) -> None:
        self.client = client
        self.dry_run = dry_run
        self.calls = 0
        self.summary: dict[str, Any] = {}

    def get(self, label: str, path: str, params: dict | None = None) -> Any:
        if self.calls >= MAX_CALLS:
            raise SystemExit(f"확인용 호출 상한 {MAX_CALLS}건에 도달해 멈춥니다")
        self.calls += 1
        print(f"[{self.calls}/{MAX_CALLS}] {label}: GET {path or '/'} {params or ''}")
        if self.dry_run:
            return None
        r = self.client.get(path, params)
        self.summary[label] = {
            "path": path, "params": r.params, "status": r.status,
            "headers": r.headers, "raw_file": str(r.raw_path), "shape": shape(r.body),
        }
        return r.body


def pick_category(categories: list[dict], want: str | None) -> str | None:
    keys = [(first_field(c, ("key", "slug", "id")), c) for c in categories]
    if want:
        return want
    def name(c: dict) -> str:
        return str(first_field(c, ("name", "label", "title", "name_ko")) or "")
    # 잎(leaf) 카테고리이면서 브랜드가 나올 법한 것을 먼저 고른다
    def is_leaf(c: dict) -> bool:
        ch = c.get("children")
        return c.get("is_leaf") is True or c.get("leaf") is True or ch in (None, [], 0)
    for k, c in keys:
        if k and is_leaf(c) and any(h in name(c) for h in BRAND_HINTS):
            return str(k)
    for k, c in keys:
        if k and is_leaf(c):
            return str(k)
    return str(keys[0][0]) if keys and keys[0][0] else None


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--category")
    ap.add_argument("--question")
    ap.add_argument("--region")
    ap.add_argument("--brand-question")
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)  # URL 로그 줄이기

    settings = Settings.from_env()
    client = None if args.dry_run else GenRankClient(settings)
    p = Probe(client, args.dry_run)

    p.get("index", "")
    p.get("openapi", "/openapi.json")
    p.get("models", "/models")
    p.get("methodology", "/methodology")
    regions_body = p.get("regions", "/regions")
    cats_body = p.get("categories", "/categories", {"limit": 1000})

    if args.dry_run:
        cat, q, region, brand_q = (args.category or "{category}", args.question or "{slug}",
                                   args.region or "{region_id}", args.brand_question or "{slug2}")
        p.get("category_questions", f"/categories/{cat}/questions", {"limit": 200})
        p.get("question_results_national", f"/questions/{q}/results")
        p.get("question_results_region", f"/questions/{q}/results", {"region_id": region})
        p.get("brand_question_results", f"/questions/{brand_q}/results")
        print(f"계획 {p.calls}건 (상한 {MAX_CALLS})")
        return 0

    cats = list(iter_dicts(cats_body))
    cat = pick_category(cats, args.category)
    if not cat:
        print("카테고리 키를 찾지 못했습니다. --category 로 지정하세요.", file=sys.stderr)
        return 2
    qs_body = p.get("category_questions", f"/categories/{cat}/questions", {"limit": 200})
    qs = list(iter_dicts(qs_body))
    slugs = [str(s) for s in (first_field(q, ("slug", "question_slug", "id")) for q in qs) if s]
    q = args.question or (slugs[0] if slugs else None)
    if not q:
        print("질문 slug를 찾지 못했습니다. --question 으로 지정하세요.", file=sys.stderr)
        return 2
    p.get("question_results_national", f"/questions/{q}/results")

    region = args.region
    if not region:
        for r in iter_dicts(regions_body):
            rid = first_field(r, ("region_id", "id"))
            if rid not in (None, 0, "0", "national", "KR"):
                region = str(rid)
                break
    if region:
        p.get("question_results_region", f"/questions/{q}/results", {"region_id": region})
    else:
        print("지역 id를 찾지 못해 지역 버전 호출을 건너뜁니다 (--region 으로 지정 가능)")

    brand_q = args.brand_question
    if not brand_q:
        def qtext(d: dict) -> str:
            return str(first_field(d, ("text", "question", "title", "label")) or "")
        cands = [str(first_field(d, ("slug", "question_slug", "id"))) for d in qs
                 if any(h in qtext(d) for h in BRAND_HINTS + ("추천", "어디"))]
        cands = [c for c in cands if c != q] or [s for s in slugs if s != q]
        brand_q = cands[0] if cands else None
    if brand_q:
        p.get("brand_question_results", f"/questions/{brand_q}/results")

    out = settings.data_dir / "probe_summary.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    p.summary["_chosen"] = {"category": cat, "question": q, "region": region, "brand_question": brand_q}
    out.write_text(json.dumps(p.summary, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"완료: {p.calls}건 호출. 요약 {out}")
    print("오늘(KST) 사용량:", client.store.summary()[-1:])
    client.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
