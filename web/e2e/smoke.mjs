// 배포 빌드를 실제 브라우저로 여는 점검. API가 한도에 걸린 상황(mock-api.mjs)에서 실행한다.
// 확인: 휴대폰 너비에서 가로 넘침 없음, 출처 표기, 한도 초과 때 저장본과 안내 표시.
// 사용: BASE=http://localhost:3100 node e2e/smoke.mjs [스크린샷 폴더]
import { chromium } from "playwright";
import assert from "node:assert/strict";

const BASE = process.env.BASE ?? "http://localhost:3100";
const shots = process.argv[2];
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const results = [];

async function check(name, viewport, path, fn) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  await page.route(/cdn\.jsdelivr\.net/, (r) => r.abort()); // 글꼴은 점검과 무관
  await page.goto(BASE + path, { waitUntil: "load" });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `${name}: 가로 넘침 ${overflow}px`);
  const body = await page.textContent("body");
  assert.ok(body.includes("출처: GenRank.com"), `${name}: 출처 표기 없음`);
  await fn(page, body);
  if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false });
  await page.close();
  results.push(name);
}

const phone = { width: 390, height: 844 };
const desk = { width: 1280, height: 900 };

await check("phone-home", phone, "/", async (_p, body) => {
  assert.ok(body.includes("기업으로 보기"), "홈 기업 미리보기가 없음");
  assert.ok(body.includes("키워드로 보기"), "홈 키워드 미리보기가 없음");
});
await check("phone-company-fallback", phone, "/search?q=CJ", async (page, body) => {
  assert.ok(body.includes("저장해 둔 결과"), "한도 초과 때 저장본 안내가 없음");
  assert.ok((await page.locator(".kw").count()) > 0, "키워드 순위 타일이 없음");
});
await check("desktop-keyword-fallback", desk, "/search?q=" + encodeURIComponent("카페"), async (page, body) => {
  assert.ok(body.includes("갈래로 나뉘어요"), "키워드 갈래 제목이 없음");
  assert.ok((await page.locator("table.kgrid tbody tr").count()) > 0, "지역 × 갈래 표가 없음");
});
await check("phone-questions-fallback", phone, "/questions?q=" + encodeURIComponent("부산 카페"), async (page, body) => {
  assert.ok(body.includes("부산광역시 질문"), "저장본 질문 카드가 없음");
  assert.ok((await page.locator("details[open] .qtext").count()) === 1, "첫 질문 카드가 펼쳐져 있지 않음");
});
await check("phone-quota-message", phone, "/search?q=" + encodeURIComponent("가평 펜션"), async (_p, body) => {
  assert.ok(body.includes("오늘 볼 수 있는 양을 다 썼어요"), "한도 초과 안내가 없음");
});

await browser.close();
console.log(`ok ${results.length}: ${results.join(", ")}`);
