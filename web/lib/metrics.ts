// 빈칸 지표. 모두 순수 함수다. 입력은 한 질문의 /results 응답 한 건.
//
// 불일치: AI별 4주 언급 상위 5개 집합의 쌍별 자카드 평균 A, D = 1 - A.
// 넓은 질문 보정: 후보가 많으면 우연히도 덜 겹친다. 같은 후보 풀에서 무작위로 뽑았을 때의
// 기대 자카드 E를 초기하분포로 정확히 계산하고, 우연 대비 일치 kappa = (A - E) / (1 - E)를 구한다.
// 우연 대비 엇갈림 = 1 - kappa (0~1로 자름). 전체 질문을 미리 모으지 않아도 질문 하나만으로 계산된다.
// 실제 데이터에서는 kappa가 대개 0~0.3이라, 'AI 절반 이상이 함께 꼽은 곳의 수'(합의)를 더해 변별력을 얻는다.
// 엇갈림 D' = (우연 대비 엇갈림 + 합의 부족) / 2, 합의 부족 = 1 - min(1, 함께 꼽은 곳 / 3).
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

/**
 * 한 주치 답변을 셀 모양으로 바꾼다(언급 1, 시도 1, 순위 = 답변 속 순위).
 * 4주 셀과 같은 함수로 엇갈림을 계산해 주간 비교에 쓴다.
 */
export function weekCells(responses: ResponseRow[], live: Set<string>): Cell[] {
  const out: Cell[] = [];
  for (const r of responses) {
    if (r.status !== "ok" || !live.has(r.model_id)) continue;
    const seen = new Set<string>();
    for (const e of r.entities) {
      if ((e.role && e.role !== "answer") || seen.has(e.id)) continue;
      seen.add(e.id);
      out.push({ entity_id: e.id, model_id: r.model_id, trials: 1, mentions: 1, mean_rank: e.rank, cited: null });
    }
  }
  return out;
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

/** 표면 절반 이상(올림, 최소 2곳)이 상위 k개에 함께 꼽은 대상 id. 많이 꼽힌 순. */
export function consensus(tops: Map<string, string[]>): { id: string; votes: number }[] {
  const n = tops.size;
  if (n < 2) return [];
  const need = Math.max(2, Math.ceil(n / 2)); // 적어도 두 곳
  const votes = new Map<string, number>();
  for (const ids of tops.values()) for (const id of ids) votes.set(id, (votes.get(id) ?? 0) + 1);
  return [...votes]
    .filter(([, v]) => v >= need)
    .map(([id, v]) => ({ id, votes: v }))
    .sort((a, b) => b.votes - a.votes || a.id.localeCompare(b.id));
}

/** 함께 꼽은 곳이 이 수 이상이면 '합의 부족' 항목은 0. */
export const CONSENSUS_TARGET = 3;

export interface Disagreement {
  surfaces: number; // 언급이 있는 표면 수
  consensus: number; // 절반 이상이 함께 꼽은 대상 수
  chanceSplit: number; // 1 - kappa, 0~1 (우연 대비 엇갈림)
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
  const chanceSplit = Math.min(1, Math.max(0, 1 - kappa));
  const agreed = consensus(tops).length;
  const lackOfConsensus = 1 - Math.min(1, agreed / CONSENSUS_TARGET);
  // 최종 엇갈림: 우연 대비 엇갈림과 합의 부족의 평균. 후보가 넓어도 여러 AI가 함께 꼽는 곳이 있으면 낮아진다.
  const Dprime = (chanceSplit + lackOfConsensus) / 2;
  return {
    surfaces: models.length,
    consensus: agreed,
    chanceSplit,
    pool,
    agreement: A,
    chance: E,
    kappa,
    D: 1 - A,
    Dprime,
  };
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

/** 빈칸 점수 구간. 예시 검색 질문들의 분포(2026-12-20 주)를 보고 정한 값. */
export const BLANK_HIGH = 0.2;
export const BLANK_MID = 0.1;

export function level(x: number | null): "높음" | "보통" | "낮음" | "판단 불가" {
  if (x === null) return "판단 불가";
  // 화면에 보이는 점수(0~100 반올림)와 등급이 어긋나지 않게 같은 반올림으로 비교한다
  const shown = Math.round(x * 100);
  if (shown >= Math.round(BLANK_HIGH * 100)) return "높음";
  if (shown >= Math.round(BLANK_MID * 100)) return "보통";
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
