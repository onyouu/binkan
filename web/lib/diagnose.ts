// 검색어 하나를 받아 GenRank API를 필요한 만큼만 부르고, 질문별 지표와 렌즈(주제·지역·브랜드)를 만든다.
// 검색 한 번에 보통 요청 3~5건, 일 쿼터 약 10건.
import "server-only";

import { api, GenRankError } from "./genrank";
import { josa } from "./josa";
import { parseQuery } from "./query";
import type { Category, EntityHit, QuestionListItem, QuestionResults, Region } from "./types";
import { buildView, prevWeekOf, regionSummary, weeklyBlank, type BrandLens, type Diagnosis } from "./view";

export type { Diagnosis } from "./view";

export const MAX_QUESTIONS = 8;
export const MAX_BRAND_QUESTIONS = 6;

function pickCategory(cats: Category[]): Category | null {
  const strong = cats.filter((c) => c.match?.kind === "exact" || c.match?.kind === "name");
  if (!strong.length) return null;
  return [...strong].sort((a, b) => (b.match?.score ?? 0) - (a.match?.score ?? 0) || b.level - a.level)[0];
}

const norm = (s: string) => s.replace(/\s+/g, "").toLowerCase();

/** 질문 문장 매치 점수가 이 값 이상이면 이름이 일부만 겹치는 브랜드보다 주제로 본다 */
const LOOSE_TOPIC_SCORE = 0.4;

function pickBrand(hits: EntityHit[], topic: string, exactOnly: boolean): EntityHit | null {
  const t = norm(topic);
  if (t.length < 2) return null;
  const names = (h: EntityHit) => [h.name, ...(h.aliases ?? [])].map(norm);
  if (exactOnly) return hits.find((h) => names(h).includes(t)) ?? null;
  return hits.find((h) => names(h).some((n) => n.includes(t))) ?? null;
}

/** 시·군·구라면 위로 올라가 시·도 slug를 찾는다(지도 강조용). */
function sidoOf(region: Region, regions: Region[]): string | null {
  let r: Region | undefined = region;
  for (let i = 0; r && i < 4; i++) {
    if (r.level === "sido") return r.slug;
    r = regions.find((x) => x.id === r!.parent_id);
  }
  return null;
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

async function topicLens(out: Diagnosis, cat: Category, region: Region | null): Promise<Diagnosis> {
  out.kind = "topic";
  out.category = { key: cat.key, name: cat.name_ko };
  const list: QuestionListItem[] = (await api.categoryQuestions(cat.key)).filter(
    (q) => q.status === "active" && !q.region_id,
  );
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

  // "제천 카페"처럼 앞말이 측정하지 않는 지역 이름일 때: 뒷말을 주제로 보고 전국 결과를 보여 준다
  const words = topic.split(/\s+/).filter(Boolean);
  if (!region && words.length >= 2) {
    const place = words[0];
    const rest = words.slice(1).join(" ");
    const restCat = pickCategory(await api.searchCategories(rest));
    // 앞말이 브랜드 이름이면 지역으로 보지 않는다(예: "스타벅스 라떼")
    const placeIsBrand = restCat ? pickBrand(await api.searchEntities(place), place, true) : null;
    if (restCat && !placeIsBrand) {
      out.notice = `${josa(`"${place}"`, "은")} GenRank가 지역 단위로 측정하지 않는 곳이에요. 이 지역의 AI 답변이 비었다는 뜻은 아니에요. 대신 전국 "${restCat.name_ko}" 결과를 보여 드려요.`;
      out.gaps.push(`${place}: 지역 측정 데이터 없음(측정 공백)`);
      out.actions = [
        { label: `전국 ${rest} 진단`, href: `/search?q=${encodeURIComponent(rest)}` },
        { label: "지도에서 지역 고르기", href: "/" },
      ];
      return finish(await topicLens(out, restCat, null));
    }
  }

  const hits = await api.searchEntities(topic);
  const exact = pickBrand(hits, topic, true);
  if (exact) return finish(await brandLens(withRegionNotice(out, exact, region), exact));

  // 이름이 같은 주제·브랜드가 없으면, 질문 문장에 그 말이 자주 들어간 주제를 먼저 쓴다
  const loose = cats[0];
  if (loose && (loose.match?.score ?? 0) >= LOOSE_TOPIC_SCORE) {
    out.notice = `${josa(`"${topic}"`, "과")} 이름이 같은 주제는 없어서, 질문에 ${josa(`"${topic}"`, "이")} 자주 들어간 "${loose.name_ko}" 주제로 보여 드려요.`;
    return finish(await topicLens(out, loose, region));
  }
  const partial = pickBrand(hits, topic, false);
  if (partial) return finish(await brandLens(withRegionNotice(out, partial, region), partial));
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
