import { describe, expect, it } from "vitest";
import { matrixInsight, toMatrix, keywordBoard, keywordRow, movers, nameSpread, pickMembers, tagOf, type HistoryCategory } from "./lens";
import type { EntityHit } from "./types";

const hit = (id: string, name: string, cats = 1, type: string | null = "brand"): EntityHit & { type: string | null } => ({
  id,
  slug: id,
  name,
  aliases: [],
  website: null,
  categories: Array.from({ length: cats }, (_, i) => ({ key: `c${i}`, name_ko: `c${i}`, level: 3 })),
  type,
});

describe("pickMembers", () => {
  it("검색어로 시작하는 브랜드·회사만, 상품과 측정 없는 이름은 뺀다", () => {
    const hits = [
      hit("a", "가나 고메", 1),
      hit("b", "가나", 2, "company"),
      hit("c", "가나 고메 탕수육", 1, "frozen food product"),
      hit("d", "가나 엔터", 0, "organization"),
      hit("e", "다라 가나", 3),
      hit("f", "가나 아주아주긴상품이름입니다요", 1, "brand"),
    ];
    expect(pickMembers("가나", hits).map((h) => h.id)).toEqual(["b", "a"]);
  });
  it("빈 검색어는 빈 목록", () => {
    expect(pickMembers(" ", [hit("a", "가나")])).toEqual([]);
  });
});

describe("nameSpread", () => {
  it("검색어가 들어간 이름을 앞뒤 낱말로 묶는다", () => {
    const s = nameSpread("비비고", [
      hit("1", "비비고"),
      hit("2", "CJ 비비고 만두"),
      hit("3", "CJ 비비고 왕교자", 0),
      hit("4", "비비고 사골곰탕"),
      hit("5", "오뚜기"),
    ]);
    expect(s.count).toBe(4);
    expect(s.measured).toBe(3);
    expect(s.groups[0]).toEqual({ base: "CJ 비비고", names: ["CJ 비비고 만두", "CJ 비비고 왕교자"] });
  });
});

const hist = (pts: [string, string, number][], total = 100): HistoryCategory => ({
  category: { key: "k", name_ko: "키워드", level: 3 },
  points: pts.map(([w, v, r]) => ({ week_start: w, methodology_version: v, rank: r, total })),
});

describe("keywordRow", () => {
  const m = { id: "m", name: "브랜드" };
  it("같은 주 버전 계산법 안에서만 변화를 잰다", () => {
    const r = keywordRow(
      m,
      hist([
        ["2026-11-29", "4.3", 5],
        ["2026-12-06", "7.0", 60],
        ["2026-12-13", "7.1", 40],
        ["2026-12-20", "7.2", 20],
      ]),
      "2026-12-20",
    )!;
    expect(r.week1).toBe(20);
    expect(r.since).toEqual({ week: "2026-12-06", rank: 60, change: 40 });
    expect(r.tag).toBe("up");
  });
  it("이번 주 순위가 없으면 뺀다", () => {
    expect(keywordRow(m, hist([["2026-12-13", "7.1", 3]]), "2026-12-20")).toBeNull();
  });
  it("지난주가 비어 있으면 주간 변화는 없다", () => {
    const r = keywordRow(
      m,
      hist([
        ["2026-12-06", "7.0", 10],
        ["2026-12-20", "7.2", 12],
      ]),
      "2026-12-20",
    )!;
    expect(r.week1).toBeNull();
    expect(r.since?.change).toBe(-2);
  });
});

describe("tagOf", () => {
  it("크게 내리면 급하락, 상위 10위는 상위권", () => {
    expect(tagOf({ rank: 130, since: { week: "", rank: 66, change: -64 }, swing: 0.2 })).toBe("down");
    expect(tagOf({ rank: 6, since: { week: "", rank: 11, change: 5 }, swing: 0.01 })).toBe("top");
    expect(tagOf({ rank: 50, since: { week: "", rank: 52, change: 2 }, swing: 0.1 })).toBe("shaky");
    expect(tagOf({ rank: 50, since: null, swing: null })).toBeNull();
  });
});

describe("keywordBoard", () => {
  it("키워드마다 가장 높은 순위의 브랜드만 남기고 묶음 분류는 뺀다", () => {
    const row = (key: string, member: string, rank: number, change = 0) => ({
      key,
      name: key,
      member,
      memberId: member,
      rank,
      total: 200,
      points: [],
      week1: null,
      since: change ? { week: "", rank: rank + change, change } : null,
      swing: null,
      peak: Math.min(rank, rank + change) / 200,
      tag: tagOf({ rank, since: change ? { week: "", rank: rank + change, change } : null, swing: null }),
    });
    const b = keywordBoard([row("food", "a", 30), row("food", "b", 6), row("orgs-brands", "a", 2), row("kimchi", "a", 130, -64), row("snack", "a", 685, -246)]);
    expect(b.map((r) => `${r.key}:${r.member}`)).toEqual(["kimchi:a", "food:b"]);
  });
});

describe("movers", () => {
  it("지난주 대비 많이 바뀐 순서", () => {
    const m = movers([
      {
        name: "커피",
        rows: [
          { name: "가", rank: 1, previous_rank: 1 },
          { name: "나", rank: 6, previous_rank: 11 },
          { name: "다", rank: 4, previous_rank: 3 },
          { name: "라", rank: 9, previous_rank: null },
        ],
      },
    ]);
    expect(m).toEqual([
      { name: "나", branch: "커피", from: 11, to: 6 },
      { name: "다", branch: "커피", from: 3, to: 4 },
    ]);
  });
});

describe("toMatrix / matrixInsight", () => {
  const raw = {
    surfaces: [
      { model_id: "a", name: "가" },
      { model_id: "b", name: "나" },
      { model_id: "old", name: "은퇴" },
    ],
    rows: [
      { name: "일등", rank: 1, cells: [{ model_id: "a", trials: 4, mentions: 4 }, { model_id: "b", trials: 4, mentions: 0 }, { model_id: "old", trials: 0, mentions: 0 }] },
      { name: "우리", rank: null, pinned: true, cells: [{ model_id: "a", trials: 4, mentions: 1 }, { model_id: "b", trials: 4, mentions: 3 }] },
    ],
  };
  it("측정 없는 표면은 빼고 비율로 바꾼다", () => {
    const m = toMatrix(raw);
    expect(m.surfaces.map((s) => s.id)).toEqual(["a", "b"]);
    expect(m.rows[1]).toEqual({ name: "우리", rank: null, pinned: true, share: [0.25, 0.75] });
  });
  it("고른 이름을 꼽은 AI와 빼먹은 AI", () => {
    const m = toMatrix(raw);
    expect(matrixInsight(m, "우리")).toEqual({ name: "우리", picked: ["나"], missed: ["가"] });
    expect(matrixInsight(m, null)).toEqual({ name: "일등", picked: ["가"], missed: ["나"] });
  });
});
