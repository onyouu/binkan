// 검색어 하나를 받아 GenRank API를 필요한 만큼만 부르고, 질문별 지표와 렌즈(주제·지역·브랜드)를 만든다.
// 검색 한 번에 보통 요청 3~5건, 일 쿼터 약 10건.
import "server-only";

import { api, GenRankError } from "./genrank";
import { parseQuery } from "./query";
import type { Category, EntityHit, QuestionListItem, QuestionResults, Region } from "./types";
import { buildView, regionSummary, type BrandLens, type Diagnosis } from "./view";

export type { Diagnosis } from "./view";

export const MAX_QUESTIONS = 8;
export const MAX_BRAND_QUESTIONS = 6;

function pickCategory(cats: Category[]): Category | null {
  const strong = cats.filter((c) => c.match?.kind === "exact" || c.match?.kind === "name");
  if (!strong.length) return null;
  return [...strong].sort((a, b) => (b.match?.score ?? 0) - (a.match?.score ?? 0) || b.level - a.level)[0];
}

const norm = (s: string) => s.replace(/\s+/g, "").toLowerCase();

function pickBrand(hits: EntityHit[], topic: string): EntityHit | null {
  const t = norm(topic);
  if (t.length < 2) return null;
  return (
    hits.find((h) => [h.name, ...(h.aliases ?? [])].some((n) => norm(n) === t)) ??
    hits.find((h) => [h.name, ...(h.aliases ?? [])].some((n) => norm(n).includes(t))) ??
    null
  );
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
    if (!out.children.length) out.gaps.push(`${region.name_ko}은 아직 지역 단위로 측정하지 않아요.`);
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
    out.gaps.push(`${lens.name}은 아직 전국 질문 답변에 나온 적이 없어요.`);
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
    if (pair) {
      if (!pair.published) out.gaps.push(`${region.name_ko} ${cat.name_ko}: 측정은 하지만 아직 공개 기준에 못 미쳤어요.`);
      national = national.slice(0, MAX_QUESTIONS - 1);
      regional = (await api.bulkResults([`${cat.key}--${region.slug}`], region.id)).results;
    } else {
      out.gaps.push(`${region.name_ko}에서는 "${cat.name_ko}"을 지역 단위로 측정하지 않아요. 전국 결과를 보여 드려요.`);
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

function finish(out: Diagnosis): Diagnosis {
  for (const q of out.questions) {
    const partial = q.surfaces.filter((s) => s.trials > 0 && s.trials < 4).length;
    if (partial) out.gaps.push(`"${q.text}": 4주 측정이 다 차지 않은 AI가 ${partial}곳 있어요.`);
  }
  out.questions.sort((a, b) => Number(b.regional) - Number(a.regional) || (b.blank ?? -1) - (a.blank ?? -1));
  out.weekStart = out.questions[0]?.weekStart ?? null;
  return out;
}

export async function diagnose(raw: string): Promise<Diagnosis> {
  const query = raw.trim().slice(0, 60);
  const out = emptyDiagnosis(query);
  if (!query) return out;
  const regions = await api.regions();
  const { topic, region } = parseQuery(query, regions);
  out.topic = topic;
  out.region = region ? { name: region.name_ko, slug: region.slug } : null;

  if (!topic && region) return finish(await regionOnly(out, region, regions));

  const cats = await api.searchCategories(topic);
  const cat = pickCategory(cats);
  if (cat) return finish(await topicLens(out, cat, region));

  const hit = pickBrand(await api.searchEntities(topic), topic);
  if (hit) {
    if (region) out.notice = `${hit.name}은 지역별 진단을 아직 지원하지 않아 전국 기준으로 보여 드려요.`;
    return finish(await brandLens(out, hit));
  }
  // 이름이 맞는 주제가 없으면 질문 문장에서 찾은 주제를 쓴다
  if (cats[0]) {
    out.notice = `"${topic}"과 이름이 같은 주제가 없어서, 질문에 "${topic}"이 들어간 "${cats[0].name_ko}" 주제를 보여 드려요.`;
    return finish(await topicLens(out, cats[0], region));
  }
  out.notice = `"${topic}"에 맞는 주제나 브랜드를 찾지 못했어요. 다른 말로 찾아보세요.`;
  out.gaps.push(`"${topic}"은 GenRank가 아직 질문으로 측정하지 않아요.`);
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
