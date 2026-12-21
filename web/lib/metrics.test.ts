import { describe, expect, it } from "vitest";
import {
  blankScore,
  consensus,
  currentCells,
  level,
  demand,
  disagreement,
  expectedJaccard,
  hhi,
  jaccard,
  sourceWeakness,
  topSets,
  topSourceType,
} from "./metrics";
import type { Cell, QuestionResults, ResponseRow } from "./types";

// 합성 데이터만 쓴다.
const cell = (model: string, entity: string, mentions: number, rank: number | null = 1): Cell => ({
  model_id: model,
  entity_id: entity,
  trials: 4,
  mentions,
  mean_rank: rank,
  cited: null,
});

describe("jaccard / expectedJaccard", () => {
  it("jaccard 기본값", () => {
    expect(jaccard(new Set(["a", "b"]), new Set(["b", "c"]))).toBeCloseTo(1 / 3);
    expect(jaccard(new Set(), new Set())).toBe(1);
  });

  it("풀이 k와 같으면 기대 자카드는 1", () => {
    expect(expectedJaccard(5, 5, 5)).toBeCloseTo(1);
  });

  it("풀이 커질수록 기대 자카드는 줄어든다", () => {
    const e10 = expectedJaccard(10, 5, 5);
    const e100 = expectedJaccard(100, 5, 5);
    expect(e10).toBeGreaterThan(e100);
    expect(e100).toBeLessThan(0.05);
  });

  it("몬테카를로와 맞는다", () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const pick = (n: number, k: number) => {
      const a = [...Array(n).keys()];
      for (let i = n - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return new Set(a.slice(0, k).map(String));
    };
    let s = 0;
    const N = 20000;
    for (let i = 0; i < N; i++) s += jaccard(pick(12, 5), pick(12, 4));
    expect(s / N).toBeCloseTo(expectedJaccard(12, 5, 4), 2);
  });
});

describe("topSets", () => {
  it("언급 수, 평균 순위 순으로 상위 k개, 언급 0은 제외", () => {
    const cells = [
      cell("m1", "a", 4, 2),
      cell("m1", "b", 4, 1),
      cell("m1", "c", 1, 1),
      cell("m1", "d", 0, null),
    ];
    expect(topSets(cells, 2).get("m1")).toEqual(["b", "a"]);
    expect(topSets(cells, 5).get("m1")).toEqual(["b", "a", "c"]);
  });
});

describe("disagreement", () => {
  it("모든 AI가 같은 5개를 말하면 엇갈림 0", () => {
    const cells = ["m1", "m2", "m3"].flatMap((m) => ["a", "b", "c", "d", "e"].map((e) => cell(m, e, 4)));
    const d = disagreement(cells)!;
    expect(d.D).toBe(0);
    expect(d.consensus).toBe(5);
    expect(d.Dprime).toBe(0);
  });

  it("함께 꼽은 곳이 있으면 같은 겹침이라도 엇갈림이 낮다", () => {
    // 4개 AI. split: 서로 다 다름. agree: 'a'와 'b'를 3곳이 함께 꼽음
    const uniq = (m: string, p: string) => [1, 2, 3, 4, 5].map((i) => cell(m, `${p}${i}`, 4));
    const split = disagreement(["m1", "m2", "m3", "m4"].flatMap((m) => uniq(m, m)))!;
    const agree = disagreement([
      ...["m1", "m2", "m3"].flatMap((m) => [cell(m, "a", 4), cell(m, "b", 4), ...uniq(m, m).slice(0, 3)]),
      ...uniq("m4", "m4"),
    ])!;
    expect(split.consensus).toBe(0);
    expect(agree.consensus).toBe(2);
    expect(agree.Dprime).toBeLessThan(split.Dprime);
  });

  it("서로 전혀 안 겹치면 엇갈림이 최대", () => {
    const cells = [
      ...["a", "b", "c", "d", "e"].map((e) => cell("m1", e, 4)),
      ...["f", "g", "h", "i", "j"].map((e) => cell("m2", e, 4)),
    ];
    const d = disagreement(cells)!;
    expect(d.D).toBe(1);
    expect(d.Dprime).toBe(1);
  });

  it("같은 겹침이라도 후보 풀이 넓으면 보정 후 엇갈림이 더 낮다", () => {
    // 두 AI가 5개 중 2개를 공유. 좁은 질문은 풀 8개, 넓은 질문은 다른 AI들이 말한 대상이 많아 풀 40개.
    const base = [
      ...["a", "b", "c", "d", "e"].map((e) => cell("m1", e, 4)),
      ...["a", "b", "f", "g", "h"].map((e) => cell("m2", e, 4)),
    ];
    const narrow = disagreement(base)!;
    const wide = disagreement([
      ...base,
      ...Array.from({ length: 32 }, (_, i) => cell("m1", `x${i}`, 1, 9)),
    ])!;
    expect(narrow.D).toBeCloseTo(wide.D);
    expect(wide.pool).toBeGreaterThan(narrow.pool);
    expect(wide.Dprime).toBeLessThan(narrow.Dprime);
  });

  it("언급 있는 표면이 2개 미만이면 판단하지 않는다", () => {
    expect(disagreement([cell("m1", "a", 2)])).toBeNull();
  });
});

describe("consensus", () => {
  it("절반 이상(올림)이 꼽은 대상만", () => {
    const tops = new Map([
      ["m1", ["a", "b"]],
      ["m2", ["a", "c"]],
      ["m3", ["b", "d"]],
    ]);
    // 3곳 중 2곳 이상
    expect(consensus(tops)).toEqual([
      { id: "a", votes: 2 },
      { id: "b", votes: 2 },
    ]);
  });
});

describe("currentCells", () => {
  it("은퇴한 표면을 걸러낸다", () => {
    const r = {
      models: [{ model_id: "m1" }],
      cells_4w: { cells: [cell("m1", "a", 1), cell("old", "a", 1)] },
    } as unknown as QuestionResults;
    expect(currentCells(r).map((c) => c.model_id)).toEqual(["m1"]);
  });
});

describe("sourceWeakness", () => {
  const resp = (domains: string[], status: ResponseRow["status"] = "ok"): ResponseRow => ({
    model_id: "m",
    week_start: "2026-12-20",
    status,
    entities: [],
    citations: domains.map((d) => ({ url: `https://${d}/`, domain: d, title: null, type: "other" })),
  });

  it("인용이 하나도 없으면 S=1", () => {
    expect(sourceWeakness([resp([]), resp([])])!.S).toBeCloseTo(1);
  });

  it("다양한 도메인을 고르게 인용하면 S가 낮다", () => {
    const many = Array.from({ length: 20 }, (_, i) => `d${i}.kr`);
    const s = sourceWeakness([resp(many.slice(0, 10)), resp(many.slice(10))])!;
    expect(s.noCitationRate).toBe(0);
    expect(s.domains).toBe(20);
    expect(s.S).toBeLessThan(0.05);
  });

  it("실패한 답변은 세지 않는다", () => {
    const s = sourceWeakness([resp(["a.kr"]), resp([], "failed")])!;
    expect(s.answers).toBe(1);
    expect(s.noCitationRate).toBe(0);
  });

  it("ok 답변이 없으면 null", () => {
    expect(sourceWeakness([resp([], "failed")])).toBeNull();
  });
});

describe("기타", () => {
  it("hhi", () => {
    expect(hhi(["a", "a"])).toBe(1);
    expect(hhi(["a", "b"])).toBe(0.5);
    expect(hhi([])).toBeNull();
  });

  it("topSourceType", () => {
    const c = (type: string | null) => ({ url: "", domain: "x", title: null, type });
    expect(topSourceType([c("portal"), c("portal"), c("public")])).toBe("portal");
    expect(topSourceType([])).toBeNull();
    expect(topSourceType([c(null)])).toBe("other");
  });

  it("blankScore와 demand", () => {
    expect(blankScore(null, null)).toBeNull();
    expect(demand(null)).toBeNull();
    expect(demand({ naver_pc: 100, naver_mobile: null, google: 5 })).toBe(105);
  });
});

describe("level", () => {
  it("화면 점수 반올림과 같은 기준으로 등급을 매긴다", () => {
    expect(level(0.197)).toBe("높음"); // 화면에는 20
    expect(level(0.194)).toBe("보통"); // 화면에는 19
    expect(level(0.095)).toBe("보통"); // 화면에는 10
    expect(level(0.094)).toBe("낮음");
    expect(level(null)).toBe("판단 불가");
  });
});
