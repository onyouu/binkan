// 검색어 하나를 받아 GenRank API를 필요한 만큼만 부르고(보통 요청 3~5건), 질문별 지표를 계산한다.
import "server-only";

import { api, GenRankError } from "./genrank";
import {
  blankScore,
  currentCells,
  demand,
  disagreement,
  SOURCE_TYPE_KO,
  sourceWeakness,
  topSets,
  topSourceType,
  type Disagreement,
  type SourceWeakness,
} from "./metrics";
import { parseQuery } from "./query";
import type { Category, EntityHit, QuestionListItem, QuestionResults, Region } from "./types";

export const MAX_QUESTIONS = 8;

export interface SurfaceView {
  modelId: string;
  name: string;
  top: { name: string; mentions: number; trials: number }[];
  citations: number;
  topType: string | null;
  brand: { mentions: number; trials: number } | null;
}

export interface QuestionView {
  slug: string;
  text: string;
  regional: boolean;
  weekStart: string;
  window: { from: string; to: string };
  methodology: string;
  demand: number | null;
  d: Disagreement | null;
  s: SourceWeakness | null;
  blank: number | null;
  surfaces: SurfaceView[];
  sourceTypes: { type: string; label: string; count: number }[];
  todo: string;
}

export interface Diagnosis {
  query: string;
  topic: string;
  region: { name: string; slug: string } | null;
  category: { key: string; name: string } | null;
  brand: { name: string; id: string } | null;
  questions: QuestionView[];
  gaps: string[]; // 측정 공백: 답변 공백과 따로 보여 준다
  notice: string | null;
}

function pickCategory(cats: Category[]): Category | null {
  const strong = cats.filter((c) => c.match?.kind === "exact" || c.match?.kind === "name");
  const pool = strong.length ? strong : cats;
  return [...pool].sort((a, b) => b.level - a.level || (b.match?.score ?? 0) - (a.match?.score ?? 0))[0] ?? null;
}

function pickBrand(hits: EntityHit[], topic: string): EntityHit | null {
  const t = topic.replace(/\s+/g, "").toLowerCase();
  return (
    hits.find((h) => [h.name, ...(h.aliases ?? [])].some((n) => n.replace(/\s+/g, "").toLowerCase() === t)) ?? null
  );
}

function brandCategory(e: EntityHit): { key: string; name_ko: string } | null {
  const leaf = e.categories.filter((c) => c.level === 3);
  return leaf[0] ?? e.categories.find((c) => c.level === 2 && c.key !== "orgs-brands") ?? null;
}

function todoLine(types: { type: string; label: string; count: number }[], s: SourceWeakness | null): string {
  if (!s) return "답변이 없어 판단할 수 없습니다.";
  const useful = types.filter((t) => t.type !== "other").slice(0, 2);
  if (s.noCitationRate >= 0.5 || useful.length === 0) {
    return "AI들이 근거로 삼을 출처가 거의 없습니다. 공식 웹사이트에 정확한 공식 정보를 직접 게시하세요.";
  }
  return `AI들은 주로 ${useful.map((t) => t.label).join("·")} 출처를 인용합니다. 그곳의 공식 정보(이름, 위치, 운영 정보)를 정확하게 갖춰 두세요.`;
}

export function viewQuestion(
  r: QuestionResults,
  meta: QuestionListItem | undefined,
  brandId: string | null,
): QuestionView {
  const cells = currentCells(r);
  const names = new Map(r.entities.map((e) => [e.id, e.name]));
  const tops = topSets(cells);
  const latest = r.responses.filter((x) => x.week_start === r.week_start);
  const d = disagreement(cells);
  const s = sourceWeakness(latest);

  const typeCount = new Map<string, number>();
  for (const resp of latest) for (const c of resp.citations) typeCount.set(c.type ?? "other", (typeCount.get(c.type ?? "other") ?? 0) + 1);
  const sourceTypes = [...typeCount]
    .map(([type, count]) => ({ type, label: SOURCE_TYPE_KO[type] ?? type, count }))
    .sort((a, b) => b.count - a.count);

  const surfaces: SurfaceView[] = [...r.models]
    .sort((a, b) => b.weight - a.weight)
    .map((m) => {
      const mine = cells.filter((c) => c.model_id === m.model_id);
      const byId = new Map(mine.map((c) => [c.entity_id, c]));
      const resp = latest.find((x) => x.model_id === m.model_id);
      const b = brandId ? byId.get(brandId) : undefined;
      return {
        modelId: m.model_id,
        name: m.name,
        top: (tops.get(m.model_id) ?? []).map((id) => ({
          name: names.get(id) ?? id,
          mentions: byId.get(id)?.mentions ?? 0,
          trials: byId.get(id)?.trials ?? 0,
        })),
        citations: resp?.citations.length ?? 0,
        topType: resp ? topSourceType(resp.citations) : null,
        brand: brandId ? { mentions: b?.mentions ?? 0, trials: b?.trials ?? mine[0]?.trials ?? 0 } : null,
      };
    });

  return {
    slug: r.question.slug,
    text: r.question.text,
    regional: !!r.question.region_id,
    weekStart: r.week_start,
    window: { from: r.cells_4w.from_week, to: r.cells_4w.to_week },
    methodology: r.methodology_version,
    demand: demand(meta?.signals ?? null),
    d,
    s,
    blank: blankScore(d, s),
    surfaces,
    sourceTypes,
    todo: todoLine(sourceTypes, s),
  };
}

export async function diagnose(raw: string): Promise<Diagnosis> {
  const query = raw.trim().slice(0, 60);
  const regions: Region[] = await api.regions();
  const { topic, region } = parseQuery(query, regions);
  const out: Diagnosis = {
    query,
    topic,
    region: region ? { name: region.name_ko, slug: region.slug } : null,
    category: null,
    brand: null,
    questions: [],
    gaps: [],
    notice: null,
  };

  // 지역만 입력: 그 지역에서 측정되는 주제들의 지역 질문
  if (!topic && region) {
    const leaves = region.leaves.filter((l) => l.published).slice(0, MAX_QUESTIONS);
    const unpublished = region.leaves.filter((l) => !l.published).length;
    if (unpublished) out.gaps.push(`${region.name_ko}: 측정 중이지만 아직 공개 기준에 못 미친 주제 ${unpublished}개`);
    if (!leaves.length) {
      out.gaps.push(`${region.name_ko}: 지역 단위로 측정되는 주제가 없습니다`);
      return out;
    }
    const bulk = await api.bulkResults(leaves.map((l) => `${l.key}--${region.slug}`), region.id);
    out.questions = bulk.results.map((r) => viewQuestion(r, undefined, null));
    return finish(out);
  }

  if (!topic) {
    out.notice = "검색어를 입력하세요.";
    return out;
  }

  // 주제 → 카테고리. 카테고리 이름과 맞지 않으면 브랜드(대상) 이름으로 찾는다.
  const cats = await api.searchCategories(topic);
  let cat = pickCategory(cats);
  const strong = cat && (cat.match?.kind === "exact" || cat.match?.kind === "name");
  let brand: EntityHit | null = null;
  if (!strong) {
    brand = pickBrand(await api.searchEntities(topic), topic);
    if (brand) {
      const bc = brandCategory(brand);
      if (bc) cat = { key: bc.key, name_ko: bc.name_ko } as Category;
      out.brand = { name: brand.name, id: brand.id };
    }
  }
  if (!cat) {
    out.notice = `"${topic}"에 맞는 측정 주제나 브랜드를 찾지 못했습니다.`;
    out.gaps.push(`"${topic}": GenRank가 아직 이 주제로 질문을 측정하지 않습니다`);
    return out;
  }
  out.category = { key: cat.key, name: cat.name_ko };

  const list = (await api.categoryQuestions(cat.key)).filter((q) => q.status === "active" && !q.region_id);
  const meta = new Map(list.map((q) => [q.slug, q]));
  let national = list.slice(0, MAX_QUESTIONS).map((q) => q.slug);

  let regionalResults: QuestionResults[] = [];
  if (region) {
    const pair = region.leaves.find((l) => l.key === cat!.key);
    if (pair) {
      if (!pair.published) out.gaps.push(`${region.name_ko} ${cat.name_ko}: 측정 중이지만 아직 공개 기준에 못 미쳤습니다`);
      national = national.slice(0, MAX_QUESTIONS - 1);
      const rb = await api.bulkResults([`${cat.key}--${region.slug}`], region.id);
      regionalResults = rb.results;
    } else {
      out.gaps.push(`${region.name_ko}: "${cat.name_ko}"은 지역 단위로 측정되지 않습니다. 전국 결과를 보여 줍니다`);
    }
  }

  if (!national.length && !regionalResults.length) {
    out.gaps.push(`${cat.name_ko}: 측정 중인 질문이 없습니다`);
    return out;
  }
  const bulk = national.length ? await api.bulkResults(national) : { results: [], missing: [] };
  out.questions = [
    ...regionalResults.map((r) => viewQuestion(r, undefined, null)),
    ...bulk.results.map((r) => viewQuestion(r, meta.get(r.question.slug), brand?.id ?? null)),
  ];
  return finish(out);
}

function finish(out: Diagnosis): Diagnosis {
  for (const q of out.questions) {
    const lowTrials = q.surfaces.filter((s) => s.top.length && Math.max(...s.top.map((t) => t.trials)) < 4).length;
    if (lowTrials) out.gaps.push(`"${q.text}": 4주 측정이 다 차지 않은 AI가 ${lowTrials}개 있습니다`);
  }
  // 지역 질문을 먼저, 그 안에서 빈칸 점수 순
  out.questions.sort((a, b) => Number(b.regional) - Number(a.regional) || (b.blank ?? -1) - (a.blank ?? -1));
  return out;
}

export function errorMessage(e: unknown): string {
  if (e instanceof GenRankError) {
    if (e.code === "QUOTA_EXCEEDED") return "오늘 조회 한도를 다 썼습니다. 내일 다시 시도해 주세요.";
    if (e.code === "RATE_LIMITED") return `요청이 몰렸습니다. ${e.retryAfter ?? 60}초 뒤에 다시 시도해 주세요.`;
    if (e.status === 503) return "데이터 서버가 잠시 응답하지 않습니다. 잠시 뒤 다시 시도해 주세요.";
  }
  return "결과를 불러오지 못했습니다.";
}
