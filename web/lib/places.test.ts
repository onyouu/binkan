import { describe, expect, it } from "vitest";
import { isPlaceName } from "./places";

describe("isPlaceName", () => {
  it("시·군·구 이름을 알아본다", () => {
    for (const w of ["제천", "제천시", "가평군", "해운대", "해운대구", "중구", "울릉"]) expect(isPlaceName(w)).toBe(true);
  });
  it("꾸미는 말이나 일반 낱말은 지역이 아니다", () => {
    for (const w of ["조용한", "분위기", "가성비", "가구", "중", "동", "스타벅스"]) expect(isPlaceName(w)).toBe(false);
  });
});
