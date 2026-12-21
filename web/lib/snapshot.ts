// 저장해 둔 예시. 화면용 파생 지표만 담겨 있다(답변 원문 없음).
import data from "../data/examples.json";
import lensData from "../data/lenses.json";
import type { Lens } from "./explore";
import type { Diagnosis } from "./view";

const SNAP = data as unknown as Record<string, Diagnosis>;
const LENS = lensData as unknown as Record<string, Lens>;

const keyOf = (q: string) => q.trim().replace(/\s+/g, " ");

export function savedDiagnosis(q: string): Diagnosis | null {
  return SNAP[keyOf(q)] ?? null;
}

export function savedAll(): Diagnosis[] {
  return Object.values(SNAP);
}

export function savedLens(q: string): Lens | null {
  return LENS[keyOf(q)] ?? null;
}
