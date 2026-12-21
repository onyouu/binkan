// 화면 수치와 API 응답 대조.
// 저장본(data/examples.json)에 든 질문마다 같은 주의 API 응답을 새로 받아 지표를 다시 계산하고,
// 화면에 보이는 값(엇갈림, 출처 빈약, 빈칸)과 같은지 확인한다. 결과는 ../docs/verify.md에 파생 수치만 적는다.
// 실행: GENRANK_API_KEY=... npm run verify   (질문 하나에 요청 1건)
import { writeFileSync } from "node:fs";
import { api } from "../lib/genrank";
import { BLANK_HIGH, level } from "../lib/metrics";
import { savedAll } from "../lib/snapshot";
import { buildView, type QuestionView } from "../lib/view";

const pct = (x: number | null | undefined) => (x === null || x === undefined ? "–" : String(Math.round(x * 100)));

/** 순위 상관(Spearman). 같은 값은 평균 순위. */
function spearman(a: number[], b: number[]): number {
  const rank = (v: number[]) => {
    const idx = v.map((x, i) => [x, i] as const).sort((p, q) => p[0] - q[0]);
    const r = new Array<number>(v.length);
    for (let i = 0; i < idx.length; ) {
      let j = i;
      while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
      for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2 + 1;
      i = j + 1;
    }
    return r;
  };
  const ra = rank(a);
  const rb = rank(b);
  const m = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
  const ma = m(ra);
  const mb = m(rb);
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < ra.length; i++) {
    num += (ra[i] - ma) * (rb[i] - mb);
    da += (ra[i] - ma) ** 2;
    db += (rb[i] - mb) ** 2;
  }
  return num / Math.sqrt(da * db);
}

async function main() {
  const seen = new Map<string, QuestionView>();
  for (const d of savedAll()) for (const q of d.questions) if (!seen.has(q.slug)) seen.set(q.slug, q);
  const rows: string[] = [];
  let same = 0;
  for (const q of seen.values()) {
    await new Promise((r) => setTimeout(r, 2500)); // 분당 한도 아래로
    const r = await api.questionResults(q.slug, q.weekStart);
    const v = buildView(r, undefined, null);
    const ok = pct(v.d?.Dprime) === pct(q.d?.Dprime) && pct(v.s?.S) === pct(q.s?.S) && pct(v.blank) === pct(q.blank);
    if (ok) same++;
    rows.push(
      `| ${q.text} | ${q.weekStart} | ${pct(q.d?.Dprime)} / ${pct(v.d?.Dprime)} | ${pct(q.s?.S)} / ${pct(v.s?.S)} | ${pct(q.blank)} / ${pct(v.blank)} | ${ok ? "같음" : "다름"} |`,
    );
    console.log(q.slug, ok ? "same" : "DIFF");
  }

  const qs = [...seen.values()].filter((q) => q.d && q.s);
  const rho = spearman(
    qs.map((q) => q.d!.Dprime),
    qs.map((q) => q.s!.S),
  );
  const quad = { hot: 0, split: 0, thin: 0, stable: 0 };
  for (const q of qs) {
    const hiD = q.d!.Dprime >= 0.5;
    const hiS = q.s!.S >= BLANK_HIGH;
    if (hiD && hiS) quad.hot++;
    else if (hiD) quad.split++;
    else if (hiS) quad.thin++;
    else quad.stable++;
  }
  const hi = qs.filter((q) => level(q.blank) === "높음").length;

  const md = `# 화면 수치와 API 응답 대조

\`npm run verify\`로 만든 기록이다. 저장본(예시 검색 5개)의 질문 ${seen.size}개마다 같은 주의 \`/questions/{slug}/results?week=\` 응답을 새로 받아
지표를 다시 계산하고, 화면에 보이는 값(0~100 반올림)과 비교했다. 답변 원문은 적지 않는다.

- 일치: **${same} / ${seen.size}**
- 실행: ${new Date().toISOString().slice(0, 10)}

| 질문 | 기준 주 | 엇갈림 (화면 / API) | 출처 빈약 (화면 / API) | 빈칸 (화면 / API) | 결과 |
| --- | --- | --- | --- | --- | --- |
${rows.join("\n")}

## 표본에서 본 지표의 성질

질문 ${qs.length}개 기준.

- 엇갈림과 출처 빈약의 순위 상관(Spearman): **${rho.toFixed(2)}**. 근거 출처가 빈약한 질문일수록 AI 추천도 엇갈리는 경향이 보인다. 다만 같은 값은 아니어서, 곱(빈칸 점수)은 둘 다 높은 질문을 골라낸다. 표본이 ${qs.length}개라 경향으로만 본다.
- 4분면(엇갈림 50, 출처 빈약 ${Math.round(BLANK_HIGH * 100)} 기준): 빈칸 의심 ${quad.hot}개, 의견이 갈림 ${quad.split}개, 합의했지만 근거 빈약 ${quad.thin}개, 안정적 합의 ${quad.stable}개.
- 빈칸 높음(${Math.round(BLANK_HIGH * 100)} 이상): ${hi}개.
`;
  writeFileSync(new URL("../../docs/verify.md", import.meta.url), md);
  console.log(`same ${same}/${seen.size}, rho ${rho.toFixed(2)}`);
}

main().catch((e) => {
  console.error(String(e).slice(0, 200));
  process.exit(1);
});
