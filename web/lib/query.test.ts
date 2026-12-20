import { describe, expect, it } from "vitest";
import { parseQuery } from "./query";
import type { Region } from "./types";

const R = (slug: string, name_ko: string, level: Region["level"], aliases: string[] = []): Region => ({
  id: slug,
  slug,
  level,
  parent_id: null,
  name_ko,
  aliases,
  leaves: [],
});

const regions = [R("seoul", "서울특별시", "sido"), R("busan", "부산광역시", "sido"), R("gangnam", "강남구", "sigungu")];

describe("parseQuery", () => {
  it("지역 없이 주제만", () => {
    expect(parseQuery("치과", regions)).toEqual({ topic: "치과", region: null });
  });
  it("짧은 지역명을 떼어 낸다", () => {
    const p = parseQuery("부산 카페", regions);
    expect(p.region?.slug).toBe("busan");
    expect(p.topic).toBe("카페");
  });
  it("시·군·구가 시·도보다 우선", () => {
    const p = parseQuery("서울 강남 치과", regions);
    expect(p.region?.slug).toBe("gangnam");
    expect(p.topic).toBe("치과");
  });
  it("지역만 넣으면 주제는 빈 문자열", () => {
    expect(parseQuery("강남구", regions)).toEqual({ topic: "", region: regions[2] });
  });
});
