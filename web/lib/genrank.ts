// GenRank API 호출. 서버에서만 실행된다(키는 환경변수 GENRANK_API_KEY).
// 응답은 Next.js 데이터 캐시에 12시간 보관한다. 측정은 주 1회라 같은 검색이 반복돼도 쿼터를 거의 쓰지 않는다.
import "server-only";

import type { HistoryCategory } from "./lens";
import type { Category, EntityHit, EntityOverview, QuestionListItem, QuestionResults, Region } from "./types";

const BASE = process.env.GENRANK_BASE_URL ?? "https://www.genrank.com/api/v2";
const REVALIDATE_S = 12 * 60 * 60;

export class GenRankError extends Error {
  constructor(
    public status: number,
    public code: string | null,
    message: string,
    public retryAfter: number | null = null,
  ) {
    super(message);
  }
}

async function get<T>(path: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
  const key = process.env.GENRANK_API_KEY;
  if (!key) throw new GenRankError(500, "NO_KEY", "GENRANK_API_KEY가 설정되지 않았습니다");
  const qs = new URLSearchParams({ language: "ko" });
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") qs.set(k, String(v));
  const res = await fetch(`${BASE}${path}?${qs}`, {
    headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
    next: { revalidate: REVALIDATE_S },
  });
  if (!res.ok) {
    let code: string | null = null;
    try {
      code = ((await res.json()) as { code?: string }).code ?? null;
    } catch {
      /* 본문 없음 */
    }
    const ra = res.headers.get("retry-after");
    throw new GenRankError(res.status, code, `GenRank ${res.status} ${code ?? ""}`, ra ? Number(ra) : null);
  }
  return (await res.json()) as T;
}

export const api = {
  latestWeek: () =>
    get<{ runs: { week_start: string; scope: string; status: string }[] }>("/runs", { weeks: 2 }).then(
      (b) => b.runs.find((r) => r.scope === "national" && r.status === "completed")?.week_start ?? null,
    ),
  regions: () => get<{ regions: Region[] }>("/regions").then((b) => b.regions),
  searchCategories: (q: string) =>
    get<{ categories: Category[] }>("/categories", { q, limit: 10 }).then((b) => b.categories),
  categoryQuestions: (key: string, regionId?: string) =>
    get<{ questions: QuestionListItem[] }>(`/categories/${encodeURIComponent(key)}/questions`, {
      region_id: regionId,
      limit: 50,
    }).then((b) => b.questions),
  searchEntities: (q: string) =>
    get<{ entities: EntityHit[] }>("/entities/search", { q, limit: 5 }).then((b) => b.entities),
  /** 이름 검색 상위 20개(API 상한). 기업 묶음과 이름 갈래에 쓴다. */
  searchEntitiesWide: (q: string) =>
    get<{ entities: EntityHit[] }>("/entities/search", { q, limit: 20 }).then((b) => b.entities),
  /** 키워드(카테고리)별 주간 순위. 최근 8주, 키워드 30개까지. */
  entityHistory: (id: string) =>
    get<{ categories: HistoryCategory[] }>(`/entities/${encodeURIComponent(id)}/history`, { weeks: 8, categories: 30 }).then(
      (b) => b.categories,
    ),
  category: (key: string) => get<{ category: Category }>(`/categories/${encodeURIComponent(key)}`).then((b) => b.category),
  /** 전국 순위와 지난주 순위 */
  rankings: (key: string, limit = 20) =>
    get<{ week_start: string; total: number; rankings: { id: string; name: string; rank: number; previous_rank: number | null }[] }>(
      `/categories/${encodeURIComponent(key)}/rankings`,
      { limit },
    ),
  /** AI(표면)별 4주 언급 수. pin으로 순위 밖 이름도 한 줄 넣는다. */
  matrix: (key: string, pin?: string | null) =>
    get<{
      surfaces: { model_id: string; name: string; role?: string | null }[];
      rows: { id: string; name: string; rank: number | null; pinned?: boolean; cells: { model_id: string; trials: number; mentions: number }[] }[];
    }>(`/categories/${encodeURIComponent(key)}/matrix`, { limit: 5, pin: pin ?? undefined }),
  entityOverview: (id: string) => get<EntityOverview>(`/entities/${encodeURIComponent(id)}/overview`),
  topCategories: () =>
    get<{ categories: Category[] }>("/categories", { limit: 1000 }).then((b) => b.categories.filter((c) => c.level === 1)),
  /** 최대 50개 질문의 최신 결과. 질문 하나당 일 쿼터 1을 쓰지만 분당 한도는 요청 1건이다. */
  questionResults: (slug: string, week: string) =>
    get<QuestionResults>(`/questions/${encodeURIComponent(slug)}/results`, { week }),
  bulkResults: (slugs: string[], regionId?: string) =>
    get<{ results: QuestionResults[]; missing: string[] }>("/questions/results", {
      slugs: slugs.join(","),
      region_id: regionId,
    }),
};
