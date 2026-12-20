// 저장해 둔 예시 진단. 화면용 파생 지표만 담겨 있다(답변 원문 없음).
import data from "../data/examples.json";
import type { Diagnosis } from "./view";

const SNAP = data as unknown as Record<string, Diagnosis>;

export function savedDiagnosis(q: string): Diagnosis | null {
  const key = q.trim().replace(/\s+/g, " ");
  return SNAP[key] ?? null;
}

export function savedAll(): Diagnosis[] {
  return Object.values(SNAP);
}
