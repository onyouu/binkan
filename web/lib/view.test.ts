import { describe, expect, it } from "vitest";
import type { Disagreement, SourceWeakness } from "./metrics";
import { checklist, todoLine, whyLine } from "./view";

const s = (o: Partial<SourceWeakness>): SourceWeakness => ({ answers: 6, noCitationRate: 0, domains: 20, hhi: 0.1, S: 0.2, ...o });
const d = (o: Partial<Disagreement>): Disagreement => ({
  surfaces: 6, consensus: 3, chanceSplit: 0.3, pool: 30, agreement: 0.4, chance: 0.1, kappa: 0.7, D: 0.6, Dprime: 0.2, ...o,
});

describe("todoLine", () => {
  it("기타 웹사이트를 포함한 실제 비율을 쓰고, 작은 유형은 꼽지 않는다", () => {
    const types = [
      { type: "other", label: "기타 웹사이트", count: 14 },
      { type: "shopping", label: "쇼핑", count: 9 },
      { type: "portal", label: "포털", count: 3 },
    ];
    const line = todoLine(types, s({}));
    expect(line).toContain("기타 웹사이트 54%, 쇼핑 35%");
    expect(line).toContain("쇼핑에서 상품명·판매처");
    expect(line).toContain("공식 웹사이트 정보도");
    expect(line).not.toContain("포털");
  });
  it("기타 웹사이트만 많으면 공식 웹사이트를 권한다", () => {
    const line = todoLine([{ type: "other", label: "기타 웹사이트", count: 10 }, { type: "portal", label: "포털", count: 1 }], s({}));
    expect(line).toBe("인용 출처는 기타 웹사이트 91%예요. 공식 웹사이트의 정보를 정확하게 갖춰 두세요.");
  });
  it("인용 없는 답변이 절반 이상이면 출처가 없다고 말한다", () => {
    expect(todoLine([], s({ noCitationRate: 0.5 }))).toContain("출처를 안 단 AI가 많아요");
  });
});

describe("whyLine", () => {
  it("합의 없음과 인용 없음을 함께 설명한다", () => {
    expect(whyLine(d({ consensus: 0, Dprime: 1 }), s({ noCitationRate: 0.5 }))).toBe(
      "AI 절반 이상이 함께 꼽은 곳이 없어요. AI 6곳 중 3곳이 출처 없이 답했어요.",
    );
  });
  it("특별한 이유가 없으면 고른 편이라고 말한다", () => {
    expect(whyLine(d({}), s({}))).toContain("고른 편");
  });
});

describe("checklist", () => {
  const resp = (model: string, cites: [string, string][]) => ({
    model_id: model,
    status: "ok",
    citations: cites.map(([domain, type]) => ({ url: `https://${domain}/x`, domain, title: null, type })),
  });
  it("여러 AI가 인용한 사이트를 먼저, 유형에 맞는 점검 내용을 붙인다", () => {
    const rows = [
      resp("a", [["map.example", "directory"], ["blog.example", "portal"]]),
      resp("b", [["map.example", "directory"], ["map.example", "directory"]]),
      resp("c", [["blog.example", "portal"], ["map.example", "directory"]]),
    ];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const out = checklist(rows as any);
    expect(out[0]).toMatchObject({ domain: "map.example", ais: 3, cites: 4, label: "지도·업체정보" });
    expect(out[0].check).toContain("운영시간");
    expect(out[1]).toMatchObject({ domain: "blog.example", ais: 2 });
  });
});

describe("weekCells", () => {
  it("한 주 답변을 언급 1회 셀로 바꾸고 은퇴 표면은 뺀다", async () => {
    const { weekCells } = await import("./metrics");
    const rows = [
      { model_id: "a", week_start: "w", status: "ok", citations: [], entities: [{ id: "x", slug: "x", name: "X", rank: 1, role: "answer" }, { id: "y", slug: "y", name: "Y", rank: 2, role: "source" }] },
      { model_id: "old", week_start: "w", status: "ok", citations: [], entities: [{ id: "x", slug: "x", name: "X", rank: 1 }] },
    ];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cells = weekCells(rows as any, new Set(["a"]));
    expect(cells).toEqual([{ entity_id: "x", model_id: "a", trials: 1, mentions: 1, mean_rank: 1, cited: null }]);
  });
});
