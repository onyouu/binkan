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
  weekCells,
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
  why: string;
  checklist: CheckItem[];
  weekly?: Weekly | null;
  weekNow?: number | null; // 이번 주 한 주치 답변만으로 계산한 빈칸
  brandShaky: boolean | null;
}

/** 한 주치 답변만으로 계산한 빈칸(4주 점수와 같은 산식, 창만 1주). */
export interface Weekly {
  week: string;
  now: number | null;
  prevWeek: string;
  prev: number | null;
}

export function weeklyBlank(r: QuestionResults, week: string): number | null {
  const live = new Set(r.models.map((m) => m.model_id));
  const rows = r.responses.filter((x) => x.week_start === week);
  return blankScore(disagreement(weekCells(rows, live)), sourceWeakness(rows));
}

export function prevWeekOf(week: string): string {
  const t = new Date(`${week}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - 7);
  return t.toISOString().slice(0, 10);
}

export interface CheckItem {
  domain: string;
  type: string;
  label: string;
  ais: number; // 이 도메인을 인용한 AI 수
  cites: number;
  check: string;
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
  region: { name: string; slug: string; sido?: string | null } | null;
  category: { key: string; name: string } | null;
  brand: BrandLens | null;
  regionLens: RegionLens | null;
  children: { name: string; slug: string; topics: number }[];
  questions: QuestionView[];
  gaps: string[];
  notice: string | null;
  actions?: { label: string; href: string }[]; // 안내와 함께 보여 줄 다음 검색
  weekStart: string | null;
  savedAt: string | null; // 저장본을 보여 줄 때 그 기준 주차
}

export const typeLabel = (t: string) => SOURCE_TYPE_KO[t] ?? t;

/** 출처 유형별로 확인할 공식 정보. 정확한 정보를 갖추는 일만 적는다. */
const CHECK_BY_TYPE: Record<string, string> = {
  directory: "주소·전화번호·운영시간이 공식 정보와 같은지",
  portal: "소개·연락처·위치 정보가 최신인지",
  public: "기관이 공개한 정보가 최신인지",
  shopping: "상품명·판매처 정보가 공식 정보와 같은지",
  social: "공식 계정의 안내가 최신인지",
  community: "이전 주소나 끝난 안내처럼 오래된 정보가 남아 있지 않은지",
  media: "기사 속 이름·위치·연락처가 정확한지",
  reference: "기본 정보가 공식 정보와 같은지",
  other: "이 사이트의 정보가 공식 정보와 같은지",
};

/** 최신 주 답변에서 가장 많이 인용된 사이트와 점검할 내용. */
export function checklist(responses: QuestionResults["responses"], limit = 5): CheckItem[] {
  const by = new Map<string, { type: string; models: Set<string>; cites: number }>();
  for (const r of responses) {
    if (r.status !== "ok") continue;
    for (const c of r.citations) {
      if (!c.domain) continue;
      const e = by.get(c.domain) ?? { type: c.type ?? "other", models: new Set<string>(), cites: 0 };
      e.models.add(r.model_id);
      e.cites += 1;
      by.set(c.domain, e);
    }
  }
  return [...by]
    .sort((a, b) => b[1].models.size - a[1].models.size || b[1].cites - a[1].cites || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([domain, e]) => ({
      domain,
      type: e.type,
      label: typeLabel(e.type),
      ais: e.models.size,
      cites: e.cites,
      check: CHECK_BY_TYPE[e.type] ?? CHECK_BY_TYPE.other,
    }));
}

/** 할 일로 꼽을 만큼 쓰인 출처 유형의 최소 비율 */
export const TODO_MIN_SHARE = 0.2;

export function todoLine(types: { type: string; label: string; count: number }[], s: SourceWeakness | null): string {
  if (!s) return "답변이 모자라 아직 판단하기 어려워요.";
  if (s.noCitationRate >= 0.5) return "출처를 안 단 AI가 많아요. 공식 웹사이트에 정확한 공식 정보를 올려 두세요.";
  const total = types.reduce((a, t) => a + t.count, 0);
  if (!total) return "인용된 출처가 없어요. 공식 웹사이트에 정확한 공식 정보를 올려 두세요.";
  const share = (t: { count: number }) => Math.round((t.count / total) * 100);
  const main = [...types].sort((a, b) => b.count - a.count).filter((t) => t.count / total >= TODO_MIN_SHARE).slice(0, 2);
  const parts = (main.length ? main : [[...types].sort((a, b) => b.count - a.count)[0]])
    .map((t) => `${t.label} ${share(t)}%`)
    .join(", ");
  const target = main.find((t) => t.type !== "other");
  const hasOther = main.some((t) => t.type === "other");
  const act = target
    ? `${target.label}에서 ${CHECK_BY_TYPE[target.type] ?? CHECK_BY_TYPE.other} 확인하세요.`
    : "공식 웹사이트의 정보를 정확하게 갖춰 두세요.";
  const extra = target && hasOther ? " 공식 웹사이트 정보도 정확하게 갖춰 두세요." : "";
  return `인용 출처는 ${parts}예요. ${act}${extra}`;
}

/** 빈칸 점수가 왜 그렇게 나왔는지 한 줄로. */
export function whyLine(d: Disagreement | null, s: SourceWeakness | null): string {
  const out: string[] = [];
  if (d) {
    if (d.consensus === 0) out.push("AI 절반 이상이 함께 꼽은 곳이 없어요");
    else if (d.Dprime >= 0.6) out.push(`AI 절반 이상이 함께 꼽은 곳이 ${d.consensus}곳뿐이에요`);
  }
  if (s) {
    const none = Math.round(s.noCitationRate * s.answers);
    if (s.noCitationRate >= 0.3) out.push(`AI ${s.answers}곳 중 ${none}곳이 출처 없이 답했어요`);
    else if ((s.hhi ?? 0) >= 0.25) out.push("인용이 몇 사이트에 몰려 있어요");
    else if (s.domains < 10) out.push(`인용된 사이트가 ${s.domains}곳뿐이에요`);
    else if (none > 0 && out.length === 0) out.push(`AI ${s.answers}곳 중 ${none}곳은 출처 없이 답했어요`);
  }
  if (!d && !s) return "답변이 모자라 판단하기 어려워요.";
  if (!out.length) return "AI들이 비슷한 곳을 꼽고, 근거 출처도 고른 편이에요.";
  return out.join(". ") + ".";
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
    why: whyLine(d, s),
    checklist: checklist(latest),
    weekNow: weeklyBlank(r, r.week_start),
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
