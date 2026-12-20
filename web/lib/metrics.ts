// 빈칸 지표. 모두 순수 함수다. 입력은 한 질문의 /results 응답 한 건.
//
// 불일치: AI별 4주 언급 상위 5개 집합의 쌍별 자카드 평균 A, D = 1 - A.
// 넓은 질문 보정: 후보가 많으면 우연히도 덜 겹친다. 같은 후보 풀에서 무작위로 뽑았을 때의
// 기대 자카드 E를 초기하분포로 정확히 계산하고, 우연 대비 일치 kappa = (A - E) / (1 - E)를 구한다.
// 보정된 엇갈림 D' = 1 - kappa (0~1로 자름). 전체 질문을 미리 모으지 않아도 질문 하나만으로 계산된다.
// 출처 빈약 S: 최신 주 답변에서 (인용 없는 답변 비율, 도메인 HHI, 도메인 다양성 부족)의 평균.

import type { Cell, Citation, QuestionResults, ResponseRow } from "./types";

export const TOP_K = 5;

function comb(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  k = Math.min(k, n - k);
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/** 크기 n인 풀에서 독립적으로 고른 k1개, k2개 집합의 기대 자카드. */
export function expectedJaccard(n: number, k1: number, k2: number): number {
  if (k1 === 0 && k2 === 0) return 1;
  if (n <= 0) return 0;
  const total = comb(n, k2);
  let e = 0;
  for (let x = Math.max(0, k1 + k2 - n); x <= Math.min(k1, k2); x++) {
    const p = (comb(k1, x) * comb(n - k1, k2 - x)) / total;
    e += p * (x / (k1 + k2 - x));
  }
  return e;
}

/** 현재 표면(models)만 남긴 셀. 은퇴한 표면이 trials=1로 섞여 오기 때문이다. */
export function currentCells(r: QuestionResults): Cell[] {
  const live = new Set(r.models.map((m) => m.model_id));
  return r.cells_4w.cells.filter((c) => live.has(c.model_id));
}

/** 표면별 상위 k개: 언급 수 내림차순, 같으면 평균 순위 오름차순, 그다음 id. 언급 0은 제외. */
export function topSets(cells: Cell[], k = TOP_K): Map<string, string[]> {
  const by = new Map<string, Cell[]>();
  for (const c of cells) {
    if (c.mentions <= 0) continue;
    const arr = by.get(c.model_id) ?? [];
    arr.push(c);
    by.set(c.model_id, arr);
  }
  const out = new Map<string, string[]>();
  for (const [m, arr] of by) {
    arr.sort(
      (a, b) =>
        b.mentions - a.mentions ||
        (a.mean_rank ?? 99) - (b.mean_rank ?? 99) ||
        a.entity_id.localeCompare(b.entity_id),
    );
    out.set(m, arr.slice(0, k).map((c) => c.entity_id));
  }
  return out;
}

export interface Disagreement {
  surfaces: number; // 언급이 있는 표면 수
  pool: number; // 한 번이라도 언급된 서로 다른 대상 수
  agreement: number; // A
  chance: number; // E
  kappa: number;
  D: number;
  Dprime: number;
}

export function disagreement(cells: Cell[], k = TOP_K): Disagreement | null {
  const tops = topSets(cells, k);
  const models = [...tops.keys()].sort();
  if (models.length < 2) return null;
  const pool = new Set(cells.filter((c) => c.mentions > 0).map((c) => c.entity_id)).size;
  let sumA = 0;
  let sumE = 0;
  let pairs = 0;
  for (let i = 0; i < models.length; i++) {
    for (let j = i + 1; j < models.length; j++) {
      const a = tops.get(models[i])!;
      const b = tops.get(models[j])!;
      sumA += jaccard(new Set(a), new Set(b));
      sumE += expectedJaccard(pool, a.length, b.length);
      pairs++;
    }
  }
  const A = sumA / pairs;
  const E = sumE / pairs;
  const kappa = E >= 1 ? 1 : (A - E) / (1 - E);
  const Dprime = Math.min(1, Math.max(0, 1 - kappa));
  return { surfaces: models.length, pool, agreement: A, chance: E, kappa, D: 1 - A, Dprime };
}

/** 도메인별 비중의 허핀달 지수(0~1). 인용이 없으면 null. */
export function hhi(domains: string[]): number | null {
  if (domains.length === 0) return null;
  const cnt = new Map<string, number>();
  for (const d of domains) cnt.set(d, (cnt.get(d) ?? 0) + 1);
  let s = 0;
  for (const v of cnt.values()) s += (v / domains.length) ** 2;
  return s;
}

export interface SourceWeakness {
  answers: number; // 상태 ok인 답변 수
  noCitationRate: number;
  domains: number;
  hhi: number | null;
  S: number;
}

/** 도메인 다양성의 기준. 서로 다른 도메인이 이 수 이상이면 다양성 부족 항목은 0. */
export const DOMAIN_TARGET = 20;

export function sourceWeakness(responses: ResponseRow[]): SourceWeakness | null {
  const ok = responses.filter((r) => r.status === "ok");
  if (ok.length === 0) return null;
  const noCite = ok.filter((r) => r.citations.length === 0).length / ok.length;
  const doms = ok.flatMap((r) => r.citations.map((c) => c.domain).filter(Boolean));
  const distinct = new Set(doms).size;
  const h = hhi(doms);
  const lackOfVariety = 1 - Math.min(1, distinct / DOMAIN_TARGET);
  const S = (noCite + (h ?? 1) + lackOfVariety) / 3;
  return { answers: ok.length, noCitationRate: noCite, domains: distinct, hhi: h, S };
}

export const SOURCE_TYPE_KO: Record<string, string> = {
  portal: "포털",
  directory: "지도·업체정보",
  shopping: "쇼핑",
  social: "소셜",
  public: "공공기관",
  media: "언론",
  reference: "백과·참고자료",
  community: "커뮤니티",
  other: "기타 웹사이트",
};

/** 표면별로 가장 많이 인용한 출처 유형(같으면 이름순). 인용이 없으면 null. */
export function topSourceType(citations: Citation[]): string | null {
  const cnt = new Map<string, number>();
  for (const c of citations) {
    const t = c.type ?? "other";
    cnt.set(t, (cnt.get(t) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestN = 0;
  for (const [t, n] of [...cnt].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (n > bestN) {
      best = t;
      bestN = n;
    }
  }
  return best;
}

/** 빈칸 점수: 보정된 엇갈림과 출처 빈약이 둘 다 높을 때만 높다. */
export function blankScore(d: Disagreement | null, s: SourceWeakness | null): number | null {
  if (!d || !s) return null;
  return d.Dprime * s.S;
}

export function level(x: number | null): "높음" | "보통" | "낮음" | "판단 불가" {
  if (x === null) return "판단 불가";
  if (x >= 0.5) return "높음";
  if (x >= 0.25) return "보통";
  return "낮음";
}

/** 검색 수요 합계(네이버 PC+모바일+구글). 신호가 없으면 null. */
export function demand(
  signals: { naver_pc: number | null; naver_mobile: number | null; google: number | null } | null,
): number | null {
  if (!signals) return null;
  const v = [signals.naver_pc, signals.naver_mobile, signals.google].filter(
    (x): x is number => typeof x === "number",
  );
  return v.length ? v.reduce((a, b) => a + b, 0) : null;
}
