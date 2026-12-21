import { describe, expect, it } from "vitest";
import { josa } from "./josa";

describe("josa", () => {
  it("받침에 따라 고른다", () => {
    expect(josa("맛집 투어", "은")).toBe("맛집 투어는");
    expect(josa("강남구", "은")).toBe("강남구는");
    expect(josa("스타벅스", "이")).toBe("스타벅스가");
    expect(josa("커뮤니티", "을")).toBe("커뮤니티를");
    expect(josa("포털", "을")).toBe("포털을");
    expect(josa("부산", "과")).toBe("부산과");
  });
  it("따옴표 안 낱말도 본다", () => {
    expect(josa('"맛집"', "이")).toBe('"맛집"이');
    expect(josa('"카페"', "을")).toBe('"카페"를');
    expect(josa("포털(22%)", "을")).toBe("포털(22%)을");
    expect(josa("쇼핑(35%)", "을")).toBe("쇼핑(35%)을");
  });
});
