// 화면용 가공. 순수 함수라 서버·스냅숏 스크립트·테스트에서 함께 쓴다.
import { josa } from "./josa";
import {
  blankScore,
  consensus,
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
import type { QuestionListItem, QuestionResults } from "./types";

export interface SurfaceView {
  modelId: string;
  name: string;
  trials: number;
  top: { id: string; name: string; mentions: number; trials: number; agreed: boolean }[];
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
  agreed: { name: string; votes: number }[];
  surfaces: SurfaceView[];
  sourceTypes: { type: string; label: string; count: number }[];
  publicShare: number | null;
  todo: string;
  brandShaky: boolean | null;
}

export interface BrandLens {
  id: string;
  name: string;
  website: string | null;
  officialCited: boolean | null;
  ranks: { key: string; name: string; rank: number; total: number }[];
  sources: { domain: string; type: string; answers: number }[];
  rivals: string[];
}

export interface RegionLens {
  measured: number;
  unpublished: number;
  publicShare: number | null;
  avgBlank: number | null;
  highBlank: number;
}

export interface Diagnosis {
  query: string;
  kind: "topic" | "region" | "brand" | "none";
  topic: string;
  region: { name: string; slug: string } | null;
  category: { key: string; name: string } | null;
  brand: BrandLens | null;
  regionLens: RegionLens | null;
  children: { name: string; slug: string; topics: number }[];
  questions: QuestionView[];
  gaps: string[];
  notice: string | null;
  weekStart: string | null;
  savedAt: string | null; // 저장본을 보여 줄 때 그 기준 주차
}

export const typeLabel = (t: string) => SOURCE_TYPE_KO[t] ?? t;

export function todoLine(types: { type: string; label: string; count: number }[], s: SourceWeakness | null): string {
  if (!s) return "답변이 모자라 아직 판단하기 어려워요.";
  const useful = types.filter((t) => t.type !== "other").slice(0, 2);
  if (s.noCitationRate >= 0.5 || useful.length === 0) {
    return "AI들이 근거로 삼을 출처가 거의 없어요. 공식 웹사이트에 정확한 공식 정보를 직접 올려 두세요.";
  }
  return `AI들은 주로 ${josa(useful.map((t) => t.label).join(", "), "을")} 근거로 써요. 그곳에 있는 공식 정보(이름, 위치, 운영 정보)가 정확한지 먼저 확인하세요.`;
}

export function buildView(r: QuestionResults, meta: QuestionListItem | undefined, brandId: string | null): QuestionView {
  const cells = currentCells(r);
  const names = new Map(r.entities.map((e) => [e.id, e.name]));
  const tops = topSets(cells);
  const agreedIds = new Set(consensus(tops).map((c) => c.id));
  const latest = r.responses.filter((x) => x.week_start === r.week_start);
  const d = disagreement(cells);
  const s = sourceWeakness(latest);

  const typeCount = new Map<string, number>();
  for (const resp of latest)
    for (const c of resp.citations) typeCount.set(c.type ?? "other", (typeCount.get(c.type ?? "other") ?? 0) + 1);
  const sourceTypes = [...typeCount]
    .map(([type, count]) => ({ type, label: typeLabel(type), count }))
    .sort((a, b) => b.count - a.count);
  const totalCites = sourceTypes.reduce((a, b) => a + b.count, 0);
  const publicShare = totalCites ? (typeCount.get("public") ?? 0) / totalCites : null;

  const surfaces: SurfaceView[] = [...r.models]
    .sort((a, b) => b.weight - a.weight)
    .map((m) => {
      const mine = cells.filter((c) => c.model_id === m.model_id);
      const byId = new Map(mine.map((c) => [c.entity_id, c]));
      const resp = latest.find((x) => x.model_id === m.model_id);
      const trials = mine.reduce((a, c) => Math.max(a, c.trials), 0);
      const b = brandId ? byId.get(brandId) : undefined;
      return {
        modelId: m.model_id,
        name: m.name,
        trials,
        top: (tops.get(m.model_id) ?? []).map((id) => ({
          id,
          name: names.get(id) ?? id,
          mentions: byId.get(id)?.mentions ?? 0,
          trials: byId.get(id)?.trials ?? 0,
          agreed: agreedIds.has(id),
        })),
        citations: resp?.citations.length ?? 0,
        topType: resp ? topSourceType(resp.citations) : null,
        brand: brandId ? { mentions: b?.mentions ?? 0, trials: b?.trials ?? trials } : null,
      };
    });

  let brandShaky: boolean | null = null;
  if (brandId) {
    const rates = surfaces.filter((x) => x.brand && x.brand.trials).map((x) => x.brand!.mentions / x.brand!.trials);
    brandShaky = rates.length > 1 ? Math.max(...rates) - Math.min(...rates) >= 0.75 : null;
  }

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
    agreed: consensus(tops).map((c) => ({ name: names.get(c.id) ?? c.id, votes: c.votes })),
    surfaces,
    sourceTypes,
    publicShare,
    todo: todoLine(sourceTypes, s),
    brandShaky,
  };
}

export function regionSummary(qs: QuestionView[], measured: number, unpublished: number): RegionLens {
  const blanks = qs.map((q) => q.blank).filter((x): x is number => x !== null);
  const shares = qs.map((q) => q.publicShare).filter((x): x is number => x !== null);
  return {
    measured,
    unpublished,
    publicShare: shares.length ? shares.reduce((a, b) => a + b, 0) / shares.length : null,
    avgBlank: blanks.length ? blanks.reduce((a, b) => a + b, 0) / blanks.length : null,
    highBlank: blanks.filter((b) => b >= 0.5).length,
  };
}
