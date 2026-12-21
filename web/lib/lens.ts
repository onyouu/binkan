// 기업·키워드 화면용 가공. 순수 함수라 서버·스냅숏 스크립트·테스트에서 함께 쓴다.
import { level } from "./metrics";
import type { EntityHit } from "./types";

export interface RankPoint {
  week: string;
  rank: number;
  total: number;
  version: string;
}

export interface HistoryCategory {
  category: { key: string; name_ko: string; level: number };
  points: { week_start: string; methodology_version: string; rank: number; total: number }[];
}

export type KeywordTag = "up" | "down" | "top" | "shaky" | null;

/** 기업 화면의 키워드 한 줄: 한 브랜드가 한 키워드(카테고리)에서 받은 순위와 흐름 */
export interface KeywordRow {
  key: string;
  name: string;
  member: string;
  memberId: string;
  rank: number;
  total: number;
  points: RankPoint[];
  /** 지난주 순위 - 이번 주 순위(양수면 올라감). 지난주 값이 없거나 계산법 주 버전이 다르면 null */
  week1: number | null;
  /** 같은 주 버전 계산법 안에서 가장 이른 주 대비 변화 */
  since: { week: string; rank: number; change: number } | null;
  /** 같은 계산법 구간에서 주마다 백분위가 평균 몇 %p 움직였는지 */
  swing: number | null;
  /** 같은 계산법 구간에서 가장 좋았던 백분위(순위/전체). 0.5보다 크면 늘 하위권이었다는 뜻 */
  peak: number;
  tag: KeywordTag;
}

export interface Member {
  id: string;
  name: string;
  questions: number;
  mentions: number;
  trials: number;
}

export interface NameSpread {
  /** 검색어가 들어간 서로 다른 이름 수(검색 상위 20개 기준) */
  count: number;
  measured: number;
  groups: { base: string; names: string[] }[];
}

export interface CompanyLens {
  kind: "company";
  query: string;
  weekStart: string | null;
  members: Member[];
  keywords: KeywordRow[];
  names: NameSpread;
  /** 사용자가 직접 더한 브랜드 이름 */
  added?: string[];
  rivals: { name: string; with: number }[];
  sources: { domain: string; type: string; answers: number }[];
  savedAt?: string | null;
}

export interface Branch {
  key: string;
  name: string;
  level: number;
  match: string;
  brands: number;
  questions: number;
  regional: number;
  top: { name: string; rank: number; prev: number | null }[];
  highlight: { name: string; rank: number | null } | null;
  /** AI별 4주 언급(상위 5개 + 고른 이름) */
  matrix?: Matrix | null;
  /** 전국 질문 몇 개의 빈칸 점수 */
  national: { n: number; avg: number | null; max: number | null; worst: string | null };
}

export interface Matrix {
  surfaces: { id: string; name: string }[];
  rows: { name: string; rank: number | null; pinned: boolean; share: (number | null)[] }[];
}

export type GridCell =
  | { state: "blank"; blank: number | null; slug: string }
  | { state: "measured"; slug: string }
  | { state: "unpublished" }
  | { state: "sub"; count: number }
  | { state: "none" }
  | { state: "national-only" };

export interface GridRow {
  name: string;
  slug: string;
  focus: boolean;
  cells: GridCell[];
}

export interface KeywordLens {
  kind: "keyword";
  query: string;
  topic: string;
  weekStart: string | null;
  region: { name: string; slug: string } | null;
  branches: Branch[];
  grid: GridRow[];
  movers: { name: string; branch: string; from: number; to: number }[];
  savedAt?: string | null;
}

const norm = (s: string) => s.replace(/\s+/g, "").toLowerCase();
const major = (v: string) => v.split(".")[0];

/** 상품 하나를 가리키는 이름은 묶음에서 뺀다(브랜드·회사만 남긴다) */
const PRODUCT_TYPE = /product|제품|상품|shake|supplement|probiotic|car model|smartwatch|power_bank|air conditioner/i;

/**
 * 검색 결과에서 기업 묶음 후보를 고른다. 이름이 검색어로 시작하고, 측정 카테고리가 있고, 상품이 아닌 것.
 * 이름이 검색어보다 너무 길면(상품명일 가능성) 뺀다. 정확히 같은 이름이 맨 앞.
 */
export function pickMembers(query: string, hits: (EntityHit & { type?: string | null })[], max = 6): EntityHit[] {
  const q = norm(query);
  if (!q) return [];
  const ok = hits.filter((h) => {
    const names = [h.name, ...(h.aliases ?? [])].map(norm);
    if (!names.some((n) => n.startsWith(q))) return false;
    if (!h.categories?.length) return false;
    if (h.type && PRODUCT_TYPE.test(h.type)) return false;
    return norm(h.name).length <= q.length + 8;
  });
  const exact = (h: EntityHit) => [h.name, ...(h.aliases ?? [])].map(norm).includes(q);
  const seen = new Set<string>();
  return [...ok]
    .sort((a, b) => Number(exact(b)) - Number(exact(a)) || b.categories.length - a.categories.length)
    .filter((h) => (seen.has(h.id) ? false : (seen.add(h.id), true)))
    .slice(0, max);
}

/** 검색어가 들어간 이름이 몇 갈래로 퍼져 있는지. 검색어 앞뒤의 첫 낱말로 묶는다. */
export function nameSpread(query: string, hits: EntityHit[]): NameSpread {
  const q = norm(query);
  const names = [...new Set(hits.filter((h) => norm(h.name).includes(q)).map((h) => h.name))];
  const measured = hits.filter((h) => norm(h.name).includes(q) && h.categories?.length).length;
  const groups = new Map<string, string[]>();
  for (const n of names) {
    const words = n.split(/\s+/);
    const i = words.findIndex((w) => norm(w).includes(q));
    // 검색어가 첫 낱말이면 다음 낱말까지(CJ 고메), 중간이면 검색어까지(CJ 비비고)
    const end = i === 0 ? Math.min(words.length, 2) : i + 1;
    const base = words.slice(0, end).join(" ").replace(/\s*\(.*$/, "");
    groups.set(base, [...(groups.get(base) ?? []), n]);
  }
  return {
    count: names.length,
    measured,
    groups: [...groups.entries()]
      .map(([base, ns]) => ({ base, names: ns }))
      .sort((a, b) => b.names.length - a.names.length),
  };
}

/** 키워드 줄에서 뺄 넓은 분류(최상위, 기관·브랜드 같은 묶음 분류) */
export function isGenericCategory(key: string, lvl: number): boolean {
  return lvl < 2 || key.startsWith("orgs-");
}

const pctOf = (p: { rank: number; total: number }) => (p.total > 0 ? p.rank / p.total : 1);

export function keywordRow(member: { id: string; name: string }, h: HistoryCategory, latestWeek: string): KeywordRow | null {
  const pts: RankPoint[] = [...h.points]
    .sort((a, b) => a.week_start.localeCompare(b.week_start))
    .map((p) => ({ week: p.week_start, rank: p.rank, total: p.total, version: p.methodology_version }));
  const last = pts[pts.length - 1];
  if (!last || last.week !== latestWeek) return null;
  const same = pts.filter((p) => major(p.version) === major(last.version));
  const prev = pts[pts.length - 2];
  const week1 = prev && major(prev.version) === major(last.version) && daysBetween(prev.week, last.week) === 7 ? prev.rank - last.rank : null;
  const first = same[0];
  const since = first && first !== last ? { week: first.week, rank: first.rank, change: first.rank - last.rank } : null;
  let swing: number | null = null;
  if (same.length >= 3) {
    let s = 0;
    for (let i = 1; i < same.length; i++) s += Math.abs(pctOf(same[i]) - pctOf(same[i - 1]));
    swing = s / (same.length - 1);
  }
  const row: KeywordRow = {
    key: h.category.key,
    name: h.category.name_ko,
    member: member.name,
    memberId: member.id,
    rank: last.rank,
    total: last.total,
    points: pts,
    week1,
    since,
    swing,
    peak: Math.min(...same.map(pctOf)),
    tag: null,
  };
  row.tag = tagOf(row);
  return row;
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

/** 크게 오르거나 내린 키워드, 상위권, 주마다 많이 흔들리는 키워드 */
export const BIG_MOVE = 10;
export const SWING_SHAKY = 0.08;

export function tagOf(r: Pick<KeywordRow, "rank" | "since" | "swing">): KeywordTag {
  const c = r.since?.change ?? 0;
  const ratio = r.since ? r.since.rank / r.rank : 1;
  if (c >= BIG_MOVE && ratio >= 1.5) return "up";
  if (c <= -BIG_MOVE && ratio <= 1 / 1.5) return "down";
  if (r.swing !== null && r.swing >= SWING_SHAKY) return "shaky";
  if (r.rank <= 10) return "top";
  return null;
}

const TAG_ORDER: Record<string, number> = { down: 0, up: 1, shaky: 2, top: 3, none: 4 };

/** 이 백분위보다 늘 아래였던 키워드는 뺀다(우연히 한두 번 언급된 자리) */
export const PEAK_MAX = 0.5;

/** 같은 키워드에 브랜드가 여럿이면 가장 높은 순위만 남기고, 움직임이 큰 순서로 정렬한다 */
export function keywordBoard(rows: KeywordRow[], max = 12): KeywordRow[] {
  const best = new Map<string, KeywordRow>();
  for (const r of rows) {
    if (isGenericCategory(r.key, 2) || r.peak > PEAK_MAX) continue;
    const cur = best.get(r.key);
    if (!cur || pctOf(r) < pctOf(cur)) best.set(r.key, r);
  }
  return [...best.values()]
    .sort(
      (a, b) =>
        TAG_ORDER[a.tag ?? "none"] - TAG_ORDER[b.tag ?? "none"] ||
        Math.abs(b.since?.change ?? 0) - Math.abs(a.since?.change ?? 0) ||
        pctOf(a) - pctOf(b),
    )
    .slice(0, max);
}

export const TAG_KO: Record<string, string> = {
  up: "급상승",
  down: "급하락",
  shaky: "흔들림",
  top: "상위권",
};

/** 지난주 대비 순위가 많이 바뀐 브랜드 */
export function movers(
  branches: { name: string; rows: { name: string; rank: number; previous_rank: number | null }[] }[],
  max = 6,
): KeywordLens["movers"] {
  const all = branches.flatMap((b) =>
    b.rows
      .filter((r) => r.previous_rank !== null && r.previous_rank !== r.rank)
      .map((r) => ({ name: r.name, branch: b.name, from: r.previous_rank as number, to: r.rank })),
  );
  return all.sort((a, b) => Math.abs(b.from - b.to) - Math.abs(a.from - a.to) || a.to - b.to).slice(0, max);
}

export function avgMax(xs: (number | null)[]): { avg: number | null; max: number | null } {
  const v = xs.filter((x): x is number => x !== null);
  if (!v.length) return { avg: null, max: null };
  return { avg: v.reduce((a, b) => a + b, 0) / v.length, max: Math.max(...v) };
}

export const levelOf = level;

/** 4주 동안 이 비율 이상 꼽았으면 "꼽음"으로 본다 */
export const PICK_SHARE = 0.5;

interface RawMatrix {
  surfaces: { model_id: string; name: string }[];
  rows: { name: string; rank: number | null; pinned?: boolean; cells: { model_id: string; trials: number; mentions: number }[] }[];
}

/** 표면별 언급 비율로 바꾼다. 어느 줄에도 측정이 없는 표면(은퇴 등)은 뺀다. */
export function toMatrix(m: RawMatrix): Matrix {
  const live = m.surfaces.filter((s) => m.rows.some((r) => (r.cells.find((c) => c.model_id === s.model_id)?.trials ?? 0) > 0));
  return {
    surfaces: live.map((s) => ({ id: s.model_id, name: s.name })),
    rows: m.rows.map((r) => ({
      name: r.name,
      rank: r.rank,
      pinned: !!r.pinned,
      share: live.map((s) => {
        const c = r.cells.find((x) => x.model_id === s.model_id);
        return c && c.trials > 0 ? c.mentions / c.trials : null;
      }),
    })),
  };
}

/** 한 줄 요약: 고른 이름(없으면 1위)을 꼽은 AI와 빼먹은 AI */
export function matrixInsight(m: Matrix, focus: string | null): { name: string; picked: string[]; missed: string[] } | null {
  const row = (focus ? m.rows.find((r) => r.pinned || r.name === focus) : null) ?? m.rows[0];
  if (!row) return null;
  const picked: string[] = [];
  const missed: string[] = [];
  row.share.forEach((v, i) => {
    if (v === null) return;
    (v >= PICK_SHARE ? picked : missed).push(m.surfaces[i].name);
  });
  return { name: row.name, picked, missed };
}
