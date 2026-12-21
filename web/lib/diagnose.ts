// 검색어 하나를 받아 GenRank API를 필요한 만큼만 부르고, 질문별 지표와 렌즈(주제·지역·브랜드)를 만든다.
// 검색 한 번에 보통 요청 3~5건, 일 쿼터 약 10건.
import "server-only";

import { api, GenRankError } from "./genrank";
import { josa } from "./josa";
import { isPlaceName } from "./places";
import { parseQuery } from "./query";
import type { Category, EntityHit, QuestionListItem, QuestionResults, Region } from "./types";
import { buildView, prevWeekOf, regionSummary, weeklyBlank, type BrandLens, type Diagnosis } from "./view";

export type { Diagnosis } from "./view";

export const MAX_QUESTIONS = 8;
export const MAX_BRAND_QUESTIONS = 6;

export function pickCategory(cats: Category[]): Category | null {
  const strong = cats.filter((c) => c.match?.kind === "exact" || c.match?.kind === "name");
  if (!strong.length) return null;
  return [...strong].sort((a, b) => (b.match?.score ?? 0) - (a.match?.score ?? 0) || b.level - a.level)[0];
}

const norm = (s: string) => s.replace(/\s+/g, "").toLowerCase();

/** 질문 문장 매치 점수가 이 값 이상이면 이름이 일부만 겹치는 브랜드보다 주제로 본다 */
export const LOOSE_TOPIC_SCORE = 0.4;

function pickBrand(hits: EntityHit[], topic: string, exactOnly: boolean): EntityHit | null {
  const t = norm(topic);
  if (t.length < 2) return null;
  const names = (h: EntityHit) => [h.name, ...(h.aliases ?? [])].map(norm);
  if (exactOnly) return hits.find((h) => names(h).includes(t)) ?? null;
  return hits.find((h) => names(h).some((n) => n.includes(t))) ?? null;
}

/** 시·군·구라면 위로 올라가 시·도 slug를 찾는다(지도 강조용). */
export function sidoOf(region: Region, regions: Region[]): string | null {
  let r: Region | undefined = region;
  for (let i = 0; r && i < 4; i++) {
    if (r.level === "sido") return r.slug;
    r = regions.find((x) => x.id === r!.parent_id);
  }
  return null;
}

/** 이름이 맞는 주제, 없으면 질문 문장 매치 점수가 충분한 주제 */
function usableCategory(cats: Category[]): Category | null {
  return pickCategory(cats) ?? (cats[0] && (cats[0].match?.score ?? 0) >= LOOSE_TOPIC_SCORE ? cats[0] : null);
}

function withRegionNotice(out: Diagnosis, hit: EntityHit, region: Region | null): Diagnosis {
  if (region) out.notice = `${josa(hit.name, "은")} 브랜드라서 지역을 나누지 않고 전국 기준으로 보여 드려요.`;
  return out;
}

function domainOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url.startsWith("http") ? url : `https://${url}`).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

export function emptyDiagnosis(query: string): Diagnosis {
  return {
    query,
    kind: "none",
    topic: "",
    region: null,
    category: null,
    brand: null,
    regionLens: null,
    children: [],
    questions: [],
    gaps: [],
    notice: null,
    weekStart: null,
    savedAt: null,
  };
}

async function regionOnly(out: Diagnosis, region: Region, regions: Region[]): Promise<Diagnosis> {
  out.kind = "region";
  const published = region.leaves.filter((l) => l.published);
  const unpublished = region.leaves.length - published.length;
  if (!region.leaves.length) {
    // 시·도 단위로는 측정하지 않고 시·군·구로 측정하는 곳(서울, 경기 등)
    out.children = regions
      .filter((r) => r.parent_id === region.id && r.leaves.length)
      .map((r) => ({ name: r.name_ko, slug: r.slug, topics: r.leaves.filter((l) => l.published).length }))
      .sort((a, b) => b.topics - a.topics);
    if (!out.children.length) out.gaps.push(`${josa(region.name_ko, "은")} 아직 지역 단위로 측정하지 않아요.`);
    return out;
  }
  if (unpublished) out.gaps.push(`${region.name_ko}: 측정은 하지만 아직 공개 기준에 못 미친 주제가 ${unpublished}개 있어요.`);
  const pick = published.slice(0, MAX_QUESTIONS);
  if (!pick.length) return out;
  const bulk = await api.bulkResults(pick.map((l) => `${l.key}--${region.slug}`), region.id);
  out.questions = bulk.results.map((r) => buildView(r, undefined, null));
  out.regionLens = regionSummary(out.questions, region.leaves.length, unpublished);
  return out;
}

async function brandLens(out: Diagnosis, hit: EntityHit): Promise<Diagnosis> {
  out.kind = "brand";
  const ov = await api.entityOverview(hit.id);
  const website = domainOf(ov.entity.website);
  const sources = ov.sources.map((s) => ({ domain: s.domain, type: s.type, answers: s.answers }));
  const official = website ? sources.some((s) => s.domain.replace(/^www\./, "").endsWith(website)) : null;
  const lens: BrandLens = {
    id: ov.entity.id,
    name: ov.entity.name,
    website,
    officialCited: official,
    ranks: ov.categories
      .filter((c) => c.level >= 2 && c.questions > 0)
      .sort((a, b) => a.rank / a.total - b.rank / b.total)
      .slice(0, 4)
      .map((c) => ({ key: c.key, name: c.name_ko, rank: c.rank, total: c.total })),
    sources: sources.slice(0, 6),
    rivals: ov.co_mentions.slice(0, 6).map((c) => c.name),
  };
  out.brand = lens;
  const slugs = ov.questions
    .filter((q) => q.status === "active")
    .map((q) => q.slug)
    .slice(0, MAX_BRAND_QUESTIONS);
  if (!slugs.length) {
    out.gaps.push(`${josa(lens.name, "은")} 아직 전국 질문 답변에 나온 적이 없어요.`);
    return out;
  }
  const bulk = await api.bulkResults(slugs);
  out.questions = bulk.results.map((r) => buildView(r, undefined, lens.id));
  return out;
}

async function topicLens(out: Diagnosis, cat: Category, region: Region | null, prefer: string[] = []): Promise<Diagnosis> {
  out.kind = "topic";
  out.category = { key: cat.key, name: cat.name_ko };
  const has = (t: string) => prefer.some((m) => t.includes(m));
  const list: QuestionListItem[] = (await api.categoryQuestions(cat.key))
    .filter((q) => q.status === "active" && !q.region_id)
    .sort((a, b) => Number(has(b.text)) - Number(has(a.text)));
  const meta = new Map(list.map((q) => [q.slug, q]));
  let national = list.slice(0, MAX_QUESTIONS).map((q) => q.slug);

  let regional: QuestionResults[] = [];
  if (region) {
    const pair = region.leaves.find((l) => l.key === cat.key);
    if (pair && !pair.published) {
      out.gaps.push(`${region.name_ko} ${cat.name_ko}: 측정은 하지만 아직 공개 기준에 못 미쳐서 전국 결과를 보여 드려요.`);
    } else if (pair) {
      national = national.slice(0, MAX_QUESTIONS - 1);
      regional = (await api.bulkResults([`${cat.key}--${region.slug}`], region.id)).results;
    } else {
      out.gaps.push(`${region.name_ko}에서는 ${josa(`"${cat.name_ko}"`, "을")} 지역 단위로 측정하지 않아요. 전국 결과를 보여 드려요.`);
    }
  }
  if (!national.length && !regional.length) {
    out.gaps.push(`${cat.name_ko}: 지금 측정 중인 질문이 없어요.`);
    return out;
  }
  const bulk = national.length ? await api.bulkResults(national) : { results: [], missing: [] };
  out.questions = [
    ...regional.map((r) => buildView(r, undefined, null)),
    ...bulk.results.map((r) => buildView(r, meta.get(r.question.slug), null)),
  ];
  return out;
}

/** 주간 비교는 빈칸 점수 상위 몇 개만(질문 하나당 요청 1건). */
const WEEKLY_MAX = 3;

async function finish(out: Diagnosis): Promise<Diagnosis> {
  const partial = out.questions.filter((q) => q.surfaces.some((s) => s.trials > 0 && s.trials < 4));
  if (partial.length === 1) {
    out.gaps.push(`${josa(`"${partial[0].text}"`, "은")} 아직 4주치 측정이 다 차지 않았어요.`);
  } else if (partial.length > 1) {
    out.gaps.push(`질문 ${partial.length}개는 아직 4주치 측정이 다 차지 않았어요. 최근에 측정을 시작한 질문이라 값이 더 흔들릴 수 있어요.`);
  }
  out.questions.sort((a, b) => (b.blank ?? -1) - (a.blank ?? -1));
  out.weekStart = out.questions[0]?.weekStart ?? null;
  await addWeekly(out);
  return out;
}

async function addWeekly(out: Diagnosis) {
  // 지역 질문을 먼저 넣고, 나머지는 빈칸 점수 순으로 채운다
  const pick = out.questions
    .filter((q) => q.blank !== null)
    .sort((a, b) => Number(b.regional) - Number(a.regional))
    .slice(0, WEEKLY_MAX);
  await Promise.all(
    pick.map(async (q) => {
      const prevWeek = prevWeekOf(q.weekStart);
      try {
        const prev = await api.questionResults(q.slug, prevWeek);
        q.weekly = { week: q.weekStart, now: q.weekNow ?? null, prevWeek, prev: weeklyBlank(prev, prevWeek) };
      } catch {
        q.weekly = null; // 지난주 결과를 못 받아도 진단은 그대로 보여 준다
      }
    }),
  );
}

export async function diagnose(raw: string): Promise<Diagnosis> {
  const query = raw.trim().slice(0, 60);
  const out = emptyDiagnosis(query);
  if (!query) return out;
  const regions = await api.regions();
  const { topic, region } = parseQuery(query, regions);
  out.topic = topic;
  out.region = region ? { name: region.name_ko, slug: region.slug, sido: sidoOf(region, regions) } : null;

  if (!topic && region) return finish(await regionOnly(out, region, regions));

  const cats = await api.searchCategories(topic);
  const cat = pickCategory(cats);
  if (cat) return finish(await topicLens(out, cat, region));

  const hits = await api.searchEntities(topic);
  // 이름만 같고 측정된 질문이 없는 대상(예: 일반 명사로 등록된 이름)은 브랜드로 보지 않는다
  const tryBrand = async (hit: EntityHit | null) => {
    if (!hit) return null;
    const lens = await brandLens(withRegionNotice({ ...out, gaps: [...out.gaps] }, hit, region), hit);
    return lens.questions.length ? lens : null;
  };
  const exact = pickBrand(hits, topic, true);
  const exactLens = await tryBrand(exact);
  if (exactLens) return finish(exactLens);
  const partialHit = pickBrand(hits, topic, false);
  const partialLens = partialHit && partialHit !== exact ? await tryBrand(partialHit) : null;

  const words = topic.split(/\s+/).filter(Boolean);
  if (!region && words.length >= 2) {
    // "제천 카페": 앞말이 측정하지 않는 시·군·구 이름이면 측정 공백으로 알리고 전국 결과를 보여 준다
    if (isPlaceName(words[0])) {
      const place = words[0];
      const rest = words.slice(1).join(" ");
      const restCat = usableCategory(await api.searchCategories(rest));
      if (restCat) {
        out.notice = `${josa(`"${place}"`, "은")} GenRank가 지역 단위로 측정하지 않는 곳이에요. 이 지역의 AI 답변이 비었다는 뜻은 아니에요. 대신 전국 "${restCat.name_ko}" 결과를 보여 드려요.`;
        out.gaps.push(`${place}: 지역 측정 데이터 없음(측정 공백)`);
        out.actions = [
          { label: `전국 ${rest} 진단`, href: `/search?q=${encodeURIComponent(rest)}` },
          { label: "지도에서 지역 고르기", href: "/" },
        ];
        return finish(await topicLens(out, restCat, null));
      }
    }
    // "조용한 카페", "분위기 좋은 카페": 앞말은 조건으로 보고, 뒷말 주제에서 그 말이 든 질문을 먼저 보여 준다
    for (let i = 1; i < words.length; i++) {
      const rest = words.slice(i).join(" ");
      const restCat = usableCategory(await api.searchCategories(rest));
      if (!restCat) continue;
      const mods = words.slice(0, i);
      if (partialLens) break; // "스타벅스 라떼"처럼 브랜드 상품이면 아래 브랜드 진단으로
      await topicLens(out, restCat, null, mods);
      const hit = out.questions.filter((q) => mods.some((m) => q.text.includes(m))).length;
      const cond = josa(`"${mods.join(" ")}"`, "은");
      out.notice = hit
        ? `${cond} 따로 측정하는 조건이 아니라서, "${restCat.name_ko}" 주제에서 그 말이 들어간 질문 ${hit}개를 포함해 보여 드려요.`
        : `${cond} 따로 측정하는 조건이 아니고 그 말이 들어간 질문도 없어서, "${restCat.name_ko}" 주제 전체를 보여 드려요.`;
      out.actions = [{ label: `${rest} 전체 진단`, href: `/search?q=${encodeURIComponent(rest)}` }];
      return finish(out);
    }
  }

  // 이름이 같은 주제·브랜드가 없으면, 질문 문장에 그 말이 자주 들어간 주제를 먼저 쓴다
  const loose = cats[0];
  if (loose && (loose.match?.score ?? 0) >= LOOSE_TOPIC_SCORE) {
    out.notice = `${josa(`"${topic}"`, "과")} 이름이 같은 주제는 없어서, 질문에 ${josa(`"${topic}"`, "이")} 자주 들어간 "${loose.name_ko}" 주제로 보여 드려요.`;
    return finish(await topicLens(out, loose, region));
  }
  if (partialLens) return finish(partialLens);
  if (loose) {
    out.notice = `${josa(`"${topic}"`, "과")} 딱 맞는 주제가 없어서, 가장 가까운 "${loose.name_ko}" 주제를 보여 드려요.`;
    return finish(await topicLens(out, loose, region));
  }
  out.notice = `"${topic}"에 맞는 주제나 브랜드를 찾지 못했어요. 다른 말로 찾아보세요.`;
  out.gaps.push(`${josa(`"${topic}"`, "은")} GenRank가 아직 질문으로 측정하지 않아요.`);
  return out;
}

export function errorMessage(e: unknown): string {
  if (e instanceof GenRankError) {
    if (e.code === "QUOTA_EXCEEDED") return "오늘 볼 수 있는 양을 다 썼어요. 저장해 둔 예시를 보거나 내일 다시 찾아보세요.";
    if (e.code === "RATE_LIMITED") return `찾는 사람이 많아요. ${e.retryAfter ?? 60}초 뒤에 다시 찾아보세요.`;
    if (e.status === 503) return "데이터를 잠깐 불러올 수 없어요. 조금 뒤에 다시 찾아보세요.";
  }
  return "결과를 불러오지 못했어요. 조금 뒤에 다시 찾아보세요.";
}

/** 키워드 화면의 칸 하나(카테고리 × 지역)를 질문 단위로 진단한다. */
export async function diagnoseCategory(key: string, regionSlug: string | null): Promise<Diagnosis> {
  const [cat, regions] = await Promise.all([api.category(key), api.regions()]);
  const region = regionSlug ? (regions.find((r) => r.slug === regionSlug) ?? null) : null;
  const out = emptyDiagnosis(region ? `${region.name_ko} ${cat.name_ko}` : cat.name_ko);
  out.topic = cat.name_ko;
  out.region = region ? { name: region.name_ko, slug: region.slug, sido: sidoOf(region, regions) } : null;
  return finish(await topicLens(out, cat, region));
}
