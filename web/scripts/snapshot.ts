// 예시 검색어의 진단 결과(화면용 파생 지표만)를 data/examples.json에 저장한다.
// 한도가 막히거나 데이터 서버가 응답하지 않을 때, 그리고 홈 첫 화면에 쓴다.
// 실행: GENRANK_API_KEY=... npm run snapshot   (검색어 하나에 일 쿼터 약 10건)
import { writeFileSync } from "node:fs";
import { diagnose } from "../lib/diagnose";
import { EXAMPLES } from "../lib/examples";

async function main() {
  const out: Record<string, unknown> = {};
  for (const q of EXAMPLES) {
    await new Promise((r) => setTimeout(r, 15000)); // 분당 한도를 넘지 않게
    const d = await diagnose(q);
    out[q] = { ...d, savedAt: d.weekStart };
    console.log(q, d.kind, d.questions.length, "questions");
  }
  writeFileSync(new URL("../data/examples.json", import.meta.url), JSON.stringify(out, null, 1) + "\n");
}

main().catch((e) => {
  console.error(String(e).slice(0, 200));
  process.exit(1);
});
