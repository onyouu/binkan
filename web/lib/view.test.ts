import { describe, expect, it } from "vitest";
import type { Disagreement, SourceWeakness } from "./metrics";
import { todoLine, whyLine } from "./view";

const s = (o: Partial<SourceWeakness>): SourceWeakness => ({ answers: 6, noCitationRate: 0, domains: 20, hhi: 0.1, S: 0.2, ...o });
const d = (o: Partial<Disagreement>): Disagreement => ({
  surfaces: 6, consensus: 3, chanceSplit: 0.3, pool: 30, agreement: 0.4, chance: 0.1, kappa: 0.7, D: 0.6, Dprime: 0.2, ...o,
});

describe("todoLine", () => {
  it("비율이 작은 유형은 할 일로 꼽지 않는다", () => {
    const types = [
      { type: "other", label: "기타 웹사이트", count: 13 },
      { type: "portal", label: "포털", count: 7 },
      { type: "public", label: "공공기관", count: 1 },
      { type: "community", label: "커뮤니티", count: 1 },
    ];
    const line = todoLine(types, s({}));
    expect(line).toContain("포털(32%)");
    expect(line).not.toContain("공공기관");
  });
  it("기타 웹사이트만 많으면 공식 웹사이트를 권한다", () => {
    const line = todoLine([{ type: "other", label: "기타 웹사이트", count: 10 }, { type: "portal", label: "포털", count: 1 }], s({}));
    expect(line).toContain("개별 웹사이트");
  });
  it("인용 없는 답변이 절반 이상이면 출처가 없다고 말한다", () => {
    expect(todoLine([], s({ noCitationRate: 0.5 }))).toContain("근거 출처가 거의 없어요");
  });
});

describe("whyLine", () => {
  it("합의 없음과 인용 없음을 함께 설명한다", () => {
    expect(whyLine(d({ consensus: 0, Dprime: 1 }), s({ noCitationRate: 0.5 }))).toBe(
      "AI 절반 이상이 함께 꼽은 곳이 없어요. 답변의 50%에 인용이 없어요.",
    );
  });
  it("특별한 이유가 없으면 고른 편이라고 말한다", () => {
    expect(whyLine(d({}), s({}))).toContain("고른 편");
  });
});
