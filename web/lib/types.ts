// GenRank API v2.11.2 응답 중 이 앱이 쓰는 부분. 필드명은 실제 응답(docs/probe.md)으로 확인했다.

export interface ModelInfo {
  model_id: string;
  name: string;
  provider: string;
  weight: number;
  web_search: boolean;
  collection: "api" | "serp";
}

export interface Citation {
  url: string;
  domain: string;
  title: string | null;
  type: string | null;
}

export interface ResponseRow {
  model_id: string;
  week_start: string;
  status: "ok" | "empty" | "failed";
  entities: { id: string; slug: string; name: string; rank: number; role?: string }[];
  citations: Citation[];
}

export interface Cell {
  entity_id: string;
  model_id: string;
  trials: number;
  mentions: number;
  mean_rank: number | null;
  cited: number | null;
}

export interface QuestionResults {
  question: {
    id: string;
    slug: string;
    text: string;
    status: "active" | "retired";
    region_id: string | null;
    categories: string[];
  };
  week_start: string;
  methodology_version: string;
  models: ModelInfo[];
  responses: ResponseRow[];
  cells_4w: { from_week: string; to_week: string; cells: Cell[] };
  entities: { id: string; slug: string; name: string }[];
}

export interface QuestionListItem {
  id: string;
  slug: string;
  text: string;
  status: "active" | "retired";
  region_id: string | null;
  signals: {
    naver_pc: number | null;
    naver_mobile: number | null;
    google: number | null;
  } | null;
}

export interface Category {
  key: string;
  name_ko: string;
  level: number;
  parent_key: string | null;
  questions: number;
  regional_questions: number;
  brands?: number;
  match?: { kind: "exact" | "name" | "question"; score: number } | null;
}

export interface Region {
  id: string;
  slug: string;
  level: "sido" | "sigungu" | "district";
  parent_id: string | null;
  name_ko: string;
  aliases: string[];
  leaves: { key: string; published: boolean; weeks_measured: number }[];
}

export interface EntityHit {
  id: string;
  slug: string;
  name: string;
  aliases: string[];
  website: string | null;
  type?: string | null;
  categories: { key: string; name_ko: string; level: number }[];
}

export interface EntityOverview {
  entity: {
    id: string;
    slug: string;
    name: string;
    website: string | null;
    score_summary?: { trials_4w: number; mentions_4w: number; questions: number };
  };
  categories: { key: string; name_ko: string; level: number; rank: number; total: number; questions: number }[];
  questions: { slug: string; text: string; status: "active" | "retired" }[];
  co_mentions: { id: string; name: string; answers: number }[];
  sources: { domain: string; type: string; answers: number; questions: number; surfaces: number }[];
}
