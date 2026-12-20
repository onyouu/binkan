// 검색어에서 지역을 떼어 낸다. 순수 함수.
import type { Region } from "./types";

const SUFFIX = /(특별자치시|특별자치도|광역시|특별시|시|군|구|도)$/;

export function regionNames(r: Region): string[] {
  const names = new Set<string>([r.name_ko, ...(r.aliases ?? [])]);
  const short = r.name_ko.replace(SUFFIX, "");
  if (short.length >= 2) names.add(short);
  return [...names].filter((n) => n && n.length >= 2);
}

export interface ParsedQuery {
  topic: string;
  region: Region | null;
}

/** 공백으로 나눈 토큰 중 지역 이름과 정확히 같은 것을 지역으로 보고 주제에서 뺀다. 시·군·구가 시·도보다 우선. */
export function parseQuery(raw: string, regions: Region[]): ParsedQuery {
  const tokens = raw.trim().split(/\s+/).filter(Boolean);
  const rank = (r: Region) => (r.level === "sido" ? 1 : 2);
  let found: Region | null = null;
  const regionIdx = new Set<number>();
  tokens.forEach((t, i) => {
    for (const r of regions) {
      if (!regionNames(r).includes(t)) continue;
      regionIdx.add(i);
      if (!found || rank(r) > rank(found)) found = r;
    }
  });
  const topic = tokens.filter((_, i) => !regionIdx.has(i)).join(" ");
  return { topic, region: found };
}
