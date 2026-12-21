/** 마지막 글자에 받침이 있는지에 따라 조사를 고른다. 한글이 아니면 숫자·영문 읽기를 대략 따른다. */
const PAIRS = { 은: ["은", "는"], 이: ["이", "가"], 을: ["을", "를"], 과: ["과", "와"] } as const;

function hasFinal(word: string): boolean {
  // 끝에 붙은 괄호 설명은 건너뛰고 그 앞 낱말을 본다: "포털(22%)" → "포털"
  const ch = word.trim().replace(/\([^()]*\)$/, "").replace(/["'”’)\]]+$/, "").slice(-1);
  const code = ch.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 !== 0;
  if (/[013678]/.test(ch)) return true; // 영, 일, 삼, 육, 칠, 팔
  if (/[lmnr]/i.test(ch)) return true;
  return false;
}

export function josa(word: string, kind: keyof typeof PAIRS): string {
  const [withFinal, without] = PAIRS[kind];
  return word + (hasFinal(word) ? withFinal : without);
}
