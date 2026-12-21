// 검색어를 기업 화면 또는 키워드 화면으로 나눠 GenRank API를 부른다.
// 기업: 이름 검색 1건 + 브랜드별 순위 기록·개요 최대 12건. 키워드: 카테고리 검색 1건 + 갈래별 순위·질문 목록 + 결과 묶음 2~3건.
import "server-only";

import { pickCategory, LOOSE_TOPIC_SCORE } from "./diagnose";
import { api } from "./genrank";
import {
  avgMax,
  keywordBoard,
  keywordRow,
  movers,
  nameSpread,
  pickMembers,
  toMatrix,
  type Branch,
  type CompanyLens,
  type GridCell,
  type GridRow,
  type KeywordLens,
  type KeywordRow,
  type Member,
} from "./lens";
import { parseQuery } from "./query";
import type { Category, EntityHit, EntityOverview, Region } from "./types";
import { buildView } from "./view";

export type Lens = CompanyLens | KeywordLens;

const norm = (s: string) => s.replace(/\s+/g, "").toLowerCase();
const MAX_MEMBERS = 6;
const BRANDISH = /company|brand|organi[sz]ation|retail|franchise|chain|corporat|maker|manufactur|store|platform|app|기업|브랜드|회사/i;
const MAX_OVERVIEWS = 4;
const MAX_BRANCHES = 3;
const NATIONAL_PER_BRANCH = 2;
/** 지역 칸 중 빈칸 점수를 바로 계산하는 수(질문 하나당 일 쿼터 1). 나머지는 눌렀을 때 계산한다. */
const MAX_GRID_CELLS = 8;

/** 검색어 하나를 기업 또는 키워드 화면으로. 지역만 넣었거나 아무것도 못 찾으면 null(질문 진단으로 넘긴다). */
export async function explore(raw: string, add: string[] = []): Promise<Lens | null> {
  const query = raw.trim().replace(/\s+/g, " ").slice(0, 60);
  if (!query) return null;
  const regions = await api.regions();
  const { topic, region } = parseQuery(query, regions);
  if (!topic) return null;
  const cats = await api.searchCategories(topic);
  const usable = usableBranches(cats);
  if (region) return usable.length ? keywordLens(query, topic, usable, region, regions, null) : null;

  const strong = pickCategory(cats);
  const hits = await api.searchEntitiesWide(topic);
  const members = pickMembers(topic, hits, MAX_MEMBERS);
  const first = members[0];
  const exactBrand =
    first && [first.name, ...(first.aliases ?? [])].map(norm).includes(norm(topic)) && BRANDISH.test(first.type ?? "");
  // "카페", "치과"처럼 같은 이름의 대상이 있어도 장소·서비스 같은 일반 명사면 키워드로 본다
  if (strong && (strong.match?.kind === "exact" || !exactBrand)) return keywordLens(query, topic, usable, null, regions, null);
  if (members.length) {
    const lens = await companyLens(query, topic, hits, members, add);
    if (lens.keywords.length) return lens;
  }
  return usable.length ? keywordLens(query, topic, usable, null, regions, null) : null;
}

/** 기업 화면에서 키워드를 누르면 그 카테고리 하나로 키워드 화면을 만든다. */
export async function exploreCategory(key: string, highlight: Highlight | null): Promise<KeywordLens> {
  const [cat, regions] = await Promise.all([api.category(key), api.regions()]);
  return keywordLens(cat.name_ko, cat.name_ko, [cat], null, regions, highlight);
}

/** 기업 화면에서 넘어온 브랜드(이름과 id). 순위와 AI별 언급 표에 한 줄로 넣는다. */
export interface Highlight {
  name: string;
  id: string | null;
}

/** 이름 하나로 묶음에 넣을 브랜드를 찾는다(정확히 같은 이름 우선). 검색 1건. */
async function findBrand(name: string): Promise<EntityHit | null> {
  const hits = await api.searchEntities(name).catch(() => []);
  return pickMembers(name, hits, 1)[0] ?? null;
}

const MAX_ADD = 3;

function usableBranches(cats: Category[]): Category[] {
  const ok = cats.filter(
    (c) => c.level >= 2 && (c.match?.kind === "exact" || c.match?.kind === "name" || (c.match?.score ?? 0) >= LOOSE_TOPIC_SCORE),
  );
  const rank = (c: Category) => (c.match?.kind === "exact" ? 0 : c.match?.kind === "name" ? 1 : 2);
  return [...ok].sort((a, b) => rank(a) - rank(b) || (b.match?.score ?? 0) - (a.match?.score ?? 0)).slice(0, MAX_BRANCHES);
}

async function companyLens(
  query: string,
  topic: string,
  hits: EntityHit[],
  picked: EntityHit[],
  add: string[],
): Promise<CompanyLens> {
  // 이름이 달라 자동으로 묶이지 않는 브랜드(예: CJ의 올리브영)는 사용자가 더한다
  const extra = (await Promise.all(add.slice(0, MAX_ADD).map(findBrand))).filter((h): h is EntityHit => h !== null);
  const members = [...picked.slice(0, MAX_MEMBERS - extra.length), ...extra.filter((e) => !picked.some((p) => p.id === e.id))];
  const overviews = new Map<string, EntityOverview>();
  await Promise.all(
    members.slice(0, MAX_OVERVIEWS).map(async (m) => {
      const ov = await api.entityOverview(m.id).catch(() => null);
      if (ov) overviews.set(m.id, ov);
    }),
  );
  // 함께 추천된 이름 중 검색어로 시작하는 것(예: CJ 고메 → CJ제일제당)도 묶음에 넣는다
  const q = norm(topic);
  const known = new Set(members.map((m) => m.id));
  for (const ov of overviews.values()) {
    for (const c of ov.co_mentions) {
      if (members.length >= MAX_MEMBERS) break;
      if (known.has(c.id) || !norm(c.name).startsWith(q)) continue;
      known.add(c.id);
      members.push({ id: c.id, slug: c.id, name: c.name, aliases: [], website: null, categories: [] });
    }
  }
  await Promise.all(
    members
      .filter((m) => !overviews.has(m.id))
      .map(async (m) => {
        const ov = await api.entityOverview(m.id).catch(() => null);
        if (ov) overviews.set(m.id, ov);
      }),
  );
  const histories = await Promise.all(members.map((m) => api.entityHistory(m.id).catch(() => [])));
  const latest = histories
    .flat()
    .map((h) => h.points.map((p) => p.week_start))
    .flat()
    .sort()
    .pop() ?? null;

  const rows: KeywordRow[] = [];
  members.forEach((m, i) => {
    for (const h of histories[i]) {
      const r = latest ? keywordRow(m, h, latest) : null;
      if (r) rows.push(r);
    }
  });
  const memberRows: Member[] = members
    .map((m, i) => {
      const ss = overviews.get(m.id)?.entity.score_summary;
      return {
        id: m.id,
        name: m.name,
        questions: ss?.questions ?? 0,
        mentions: ss?.mentions_4w ?? 0,
        trials: ss?.trials_4w ?? 0,
        keywords: histories[i].length,
      };
    })
    .filter((m) => m.keywords > 0)
    .map(({ keywords: _k, ...m }) => m);

  const memberIds = new Set(members.map((m) => m.id));
  const rivals = new Map<string, { name: string; with: number; answers: number }>();
  const sources = new Map<string, { domain: string; type: string; answers: number }>();
  for (const ov of overviews.values()) {
    for (const c of ov.co_mentions) {
      if (memberIds.has(c.id) || norm(c.name).startsWith(q)) continue;
      const cur = rivals.get(c.name) ?? { name: c.name, with: 0, answers: 0 };
      cur.with += 1;
      cur.answers += c.answers;
      rivals.set(c.name, cur);
    }
    for (const s of ov.sources) {
      const cur = sources.get(s.domain) ?? { domain: s.domain, type: s.type, answers: 0 };
      cur.answers += s.answers;
      sources.set(s.domain, cur);
    }
  }
  return {
    kind: "company",
    query,
    weekStart: latest,
    members: memberRows,
    keywords: keywordBoard(rows),
    names: nameSpread(topic, hits),
    added: extra.map((e) => e.name),
    rivals: [...rivals.values()]
      .sort((a, b) => b.with - a.with || b.answers - a.answers)
      .slice(0, 6)
      .map(({ name, with: w }) => ({ name, with: w })),
    sources: [...sources.values()].sort((a, b) => b.answers - a.answers).slice(0, 6),
  };
}

const SIDO_ORDER = ["seoul", "busan", "daegu", "incheon", "gwangju", "daejeon", "ulsan", "sejong", "gyeonggi", "gangwon", "chungbuk", "chungnam", "jeonbuk", "jeonnam", "gyeongbuk", "gyeongnam", "jeju"];

function rowRegions(regions: Region[], focus: Region | null): { region: Region; focus: boolean }[] {
  const at = (r: Region) => (SIDO_ORDER.indexOf(r.slug) + 100) % 100;
  const sidos = regions.filter((r) => r.level === "sido").sort((a, b) => at(a) - at(b));
  const rows = sidos.map((r) => ({ region: r, focus: false }));
  if (!focus) return rows;
  const i = rows.findIndex((x) => x.region.id === focus.id);
  if (i >= 0) {
    const [f] = rows.splice(i, 1);
    return [{ ...f, focus: true }, ...rows];
  }
  return [{ region: focus, focus: true }, ...rows];
}

async function keywordLens(
  query: string,
  topic: string,
  cats: Category[],
  region: Region | null,
  regions: Region[],
  highlight: Highlight | null,
): Promise<KeywordLens> {
  const ranks = await Promise.all(cats.map((c) => api.rankings(c.key, highlight ? 50 : 20).catch(() => null)));
  // AI별 언급 표는 첫 갈래 하나만(요청 1건)
  const matrix = await api
    .matrix(cats[0].key, highlight?.id)
    .then(toMatrix)
    .catch(() => null);
  const lists = await Promise.all(cats.map((c) => api.categoryQuestions(c.key).catch(() => [])));
  const nationalSlugs = lists.map((l) =>
    l
      .filter((q) => q.status === "active" && !q.region_id)
      .slice(0, NATIONAL_PER_BRANCH)
      .map((q) => q.slug),
  );

  // 지역 × 갈래 칸: 공개된 지역 질문만 결과를 받아 빈칸 점수를 계산한다
  const rows = rowRegions(regions, region);
  const cellSlugs: string[] = [];
  const grid: GridRow[] = rows.map(({ region: r, focus }) => ({
    name: r.name_ko,
    slug: r.slug,
    focus,
    cells: cats.map((c): GridCell => {
      const leaf = r.leaves.find((l) => l.key === c.key);
      if (leaf?.published) {
        const slug = `${c.key}--${r.slug}`;
        if (cellSlugs.length >= MAX_GRID_CELLS) return { state: "measured", slug };
        cellSlugs.push(slug);
        return { state: "blank", blank: null, slug };
      }
      if (leaf) return { state: "unpublished" };
      const sub = regions.filter((x) => x.parent_id === r.id && x.leaves.some((l) => l.key === c.key && l.published)).length;
      if (sub) return { state: "sub", count: sub };
      if (!c.regional_questions) return { state: "national-only" };
      return { state: "none" };
    }),
  }));

  const all = [...nationalSlugs.flat(), ...cellSlugs];
  const results = [];
  for (let i = 0; i < all.length; i += 50) {
    if (!all.slice(i, i + 50).length) continue;
    results.push(...(await api.bulkResults(all.slice(i, i + 50))).results);
  }
  const views = new Map(results.map((r) => [r.question.slug, buildView(r, undefined, null)]));
  for (const row of grid) {
    for (const cell of row.cells) if (cell.state === "blank") cell.blank = views.get(cell.slug)?.blank ?? null;
  }

  const branches: Branch[] = cats.map((c, i) => {
    const rk = ranks[i];
    const nv = nationalSlugs[i].map((s) => views.get(s)).filter((v) => v !== undefined);
    const { avg, max } = avgMax(nv.map((v) => v.blank));
    const worst = [...nv].sort((a, b) => (b.blank ?? -1) - (a.blank ?? -1))[0];
    const hl = highlight
      ? (rk?.rankings.find((r) => r.id === highlight.id || norm(r.name) === norm(highlight.name)) ?? null)
      : null;
    return {
      key: c.key,
      name: c.name_ko,
      level: c.level,
      match: c.match?.kind ?? "direct",
      brands: rk?.total ?? c.brands ?? 0,
      questions: c.questions,
      regional: c.regional_questions,
      top: (rk?.rankings ?? []).slice(0, 5).map((r) => ({ name: r.name, rank: r.rank, prev: r.previous_rank })),
      highlight: highlight
        ? { name: highlight.name, rank: hl?.rank ?? (i === 0 ? (matrix?.rows.find((r) => r.pinned)?.rank ?? null) : null) }
        : null,
      matrix: i === 0 ? matrix : null,
      national: { n: nv.length, avg, max, worst: worst?.text ?? null },
    };
  });
  const weekStart = ranks.find((r) => r)?.week_start ?? results[0]?.week_start ?? null;
  return {
    kind: "keyword",
    query,
    topic,
    weekStart,
    region: region ? { name: region.name_ko, slug: region.slug } : null,
    branches,
    grid: grid.filter((r) => r.focus || r.cells.some((c) => c.state !== "none" && c.state !== "national-only")),
    movers: movers(
      cats.map((c, i) => ({
        name: c.name_ko,
        rows: (ranks[i]?.rankings ?? []).slice(0, 20).map((r) => ({ name: r.name, rank: r.rank, previous_rank: r.previous_rank })),
      })),
    ),
  };
}

