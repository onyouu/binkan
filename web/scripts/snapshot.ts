// 예시 검색어의 결과(화면용 파생 지표만)를 저장한다.
//  - data/lenses.json: 기업·키워드 화면(홈 미리보기, 한도 초과 때 대체)
//  - data/examples.json: 질문 단위 진단(대체 화면, 검증 스크립트 표본)
// 실행: GENRANK_API_KEY=... npm run snapshot   (일 쿼터 약 150건)
import { writeFileSync } from "node:fs";
import { diagnose } from "../lib/diagnose";
import { EXAMPLES, LENS_EXAMPLES } from "../lib/examples";
import { explore } from "../lib/explore";

const pause = () => new Promise((r) => setTimeout(r, 15000)); // 분당 한도를 넘지 않게
const only = process.argv[2]; // "lens" 또는 "questions"만 다시 만들 때

async function main() {
  if (only !== "questions") {
    const lenses: Record<string, unknown> = {};
    for (const q of LENS_EXAMPLES) {
      await pause();
      const l = await explore(q);
      if (l) lenses[q] = { ...l, savedAt: l.weekStart };
      console.log(q, l?.kind ?? "none");
    }
    writeFileSync(new URL("../data/lenses.json", import.meta.url), JSON.stringify(lenses) + "\n");
  }
  if (only !== "lens") {
    const out: Record<string, unknown> = {};
    for (const q of EXAMPLES) {
      await pause();
      const d = await diagnose(q);
      out[q] = { ...d, savedAt: d.weekStart };
      console.log(q, d.kind, d.questions.length, "questions");
    }
    writeFileSync(new URL("../data/examples.json", import.meta.url), JSON.stringify(out, null, 1) + "\n");
  }
}

main().catch((e) => {
  console.error(String(e).slice(0, 200));
  process.exit(1);
});
