import Link from "next/link";
import { api } from "@/lib/genrank";
import { Footer, Logo, Method, SearchForm } from "./components";

// 홈은 정적으로 만들고 12시간마다 다시 만든다(기준 주차 표시용 호출 1건).
export const revalidate = 43200;

const EXAMPLES = ["치과", "부산 카페", "스타벅스", "강남구", "캡슐 커피"];

export default async function Home() {
  let week: string | null = null;
  try {
    week = await api.latestWeek();
  } catch {
    week = null;
  }
  return (
    <main className="wrap">
      <header className="top">
        <Logo />
      </header>
      <section className="hero">
        <h1>AI가 아직 못 채운 곳을 찾습니다</h1>
        <p className="lead">
          사람들이 AI에게 &ldquo;어디가 좋아?&rdquo;라고 묻는 질문 가운데, 6개 AI 답변 서비스의 추천이 서로 엇갈리고 근거
          출처도 빈약한 곳이 있습니다. 기업과 지자체의 정보 담당자가 정확한 공식 정보를 어디에 채워야 하는지 알 수 있도록,
          주제·지역·브랜드 이름을 넣으면 그 자리에서 진단합니다.
        </p>
        <SearchForm />
        <p className="examples">
          예시:{" "}
          {EXAMPLES.map((q, i) => (
            <span key={q}>
              {i > 0 && " · "}
              <Link href={`/search?q=${encodeURIComponent(q)}`}>{q}</Link>
            </span>
          ))}
        </p>
      </section>
      <section className="how">
        <h2>무엇을 보여 주나요</h2>
        <ul>
          <li>
            <b>엇갈림</b>: ChatGPT, Claude, Gemini, Google AI 개요, 네이버 AI 브리핑, 네이버 AI 탭이 같은 질문에 서로 다른
            곳을 추천하는 정도. 후보가 많아서 생기는 차이는 보정합니다.
          </li>
          <li>
            <b>출처 빈약</b>: 답변이 인용한 출처가 없거나 한두 곳에 쏠린 정도.
          </li>
          <li>
            <b>할 일</b>: 그 질문에서 AI들이 실제로 인용하는 출처 유형. 정확한 공식 정보를 그곳에 갖추면 됩니다.
          </li>
          <li>
            <b>측정 공백</b>: 아직 측정되지 않은 지역·주제. 답변 공백과 구분해 보여 줍니다.
          </li>
        </ul>
      </section>
      <Method />
      <Footer week={week} />
    </main>
  );
}
