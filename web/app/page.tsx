import Link from "next/link";
import { api } from "@/lib/genrank";
import { EXAMPLES } from "@/lib/examples";
import { savedAll } from "@/lib/snapshot";
import type { QuestionView } from "@/lib/view";
import type { Region } from "@/lib/types";
import { Badge, Chips, Footer, Icon, Method, pct, QuestionCard, SearchForm } from "./ui";

// 첫 화면은 정적으로 만들고 12시간마다 다시 만든다. 지역 현황과 주제 목록, 기준 주차에 API 요청 3건.
export const revalidate = 43200;

// 시·도 타일 지도 배치 (열, 행). 경계 데이터 없이 대략의 위치만 따른다.
const TILES: Record<string, [number, number, string]> = {
  gyeonggi: [1, 0, "경기"],
  gangwon: [2, 0, "강원"],
  incheon: [0, 1, "인천"],
  seoul: [1, 1, "서울"],
  chungbuk: [2, 1, "충북"],
  chungnam: [0, 2, "충남"],
  sejong: [1, 2, "세종"],
  daejeon: [2, 2, "대전"],
  gyeongbuk: [3, 2, "경북"],
  jeonbuk: [0, 3, "전북"],
  daegu: [2, 3, "대구"],
  ulsan: [3, 3, "울산"],
  gwangju: [0, 4, "광주"],
  jeonnam: [1, 4, "전남"],
  gyeongnam: [2, 4, "경남"],
  busan: [3, 4, "부산"],
  jeju: [0, 5, "제주"],
};

interface Tile {
  slug: string;
  name: string;
  col: number;
  row: number;
  published: number;
  pending: number;
  places: number;
}

function tiles(regions: Region[]): Tile[] {
  return regions
    .filter((r) => r.level === "sido" && TILES[r.slug])
    .map((r) => {
      const fam = [r, ...regions.filter((c) => c.parent_id === r.id)];
      const leaves = fam.flatMap((x) => x.leaves);
      const [col, row, name] = TILES[r.slug];
      return {
        slug: r.slug,
        name,
        col,
        row,
        published: leaves.filter((l) => l.published).length,
        pending: leaves.filter((l) => !l.published).length,
        places: fam.filter((x) => x.leaves.length).length,
      };
    });
}

function topBlanks(): { q: QuestionView; from: string }[] {
  const seen = new Set<string>();
  const all = savedAll().flatMap((d) => d.questions.map((q) => ({ q, from: d.query })));
  return all
    .sort((a, b) => (b.q.blank ?? -1) - (a.q.blank ?? -1))
    .filter(({ q }) => (seen.has(q.slug) ? false : (seen.add(q.slug), true)))
    .slice(0, 5);
}

export default async function Home() {
  const [regions, cats, week] = await Promise.all([
    api.regions().catch(() => [] as Region[]),
    api.topCategories().catch(() => []),
    api.latestWeek().catch(() => null),
  ]);
  const t = tiles(regions);
  const max = Math.max(1, ...t.map((x) => x.published));
  const top = topBlanks();
  const lead = top[0];
  const savedCount = savedAll().reduce((a, d) => a + d.questions.length, 0);

  return (
    <main className="wrap">
      <header className="header home">
        <Link href="/" className="logo" aria-label="빈칸 첫 화면">
          Bink<span className="hollow">a</span>n
        </Link>
      </header>

      <section className="hero">
        <p className="eyebrow">기업·지자체 정보 담당자를 위한 AI 답변 진단</p>
        <h1>AI가 아직 못 채운 곳을 찾아요</h1>
        <p className="lead">
          사람들이 AI에게 &ldquo;어디가 좋아?&rdquo;라고 물을 때, 6개 AI 서비스의 추천이 서로 엇갈리고 근거 출처도 빈약한 질문이
          있어요. 주제, 지역, 브랜드 이름을 넣으면 그 자리에서 진단하고, 정확한 공식 정보를 어디에 갖춰야 할지 알려 드려요.
        </p>
        <SearchForm />
        <Chips items={EXAMPLES} />
      </section>

      {lead && (
        <section className="spotlight">
          <h2>지금 가장 큰 빈칸</h2>
          <p className="sub">
            예시 검색 {savedCount}개 질문 가운데 AI들이 가장 엇갈리면서 근거도 빈약한 질문이에요. 카드를 눌러 6개 AI의 답을 비교해
            보세요.
          </p>
          <QuestionCard q={lead.q} open />
          <ol className="ranklist">
            {top.slice(1).map(({ q, from }) => (
              <li key={q.slug}>
                <Link href={`/search?q=${encodeURIComponent(from)}#${q.slug}`}>
                  <Badge blank={q.blank} />
                  <span className="rtext">{q.text}</span>
                  <span className="rscore">
                    엇갈림 {pct(q.d?.Dprime)} · 출처 빈약 {pct(q.s?.S)}
                  </span>
                  <Icon name="arrow" size={16} />
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}

      <section className="regions">
        <h2>지역별 측정 현황</h2>
        <p className="sub">
          GenRank가 지역 단위로 측정하는 주제 수예요. 색이 진할수록 측정하는 주제가 많고, 점선 칸은 아직 공개 기준에 못 미친 주제가
          있는 곳이에요. 지역을 누르면 그 지역의 질문을 진단해요.
        </p>
        <div className="tilemap" style={{ gridTemplateRows: "repeat(6, 1fr)" }}>
          {t.map((x) => (
            <Link
              key={x.slug}
              href={`/search?q=${encodeURIComponent(x.name)}`}
              className={`tile${x.pending ? " pending" : ""}${x.published ? "" : " empty"}`}
              style={{ gridColumn: x.col + 1, gridRow: x.row + 1, ["--a" as string]: `${0.12 + 0.6 * (x.published / max)}` }}
            >
              <b>{x.name}</b>
              <span>{x.published ? `주제 ${x.published}` : "측정 없음"}</span>
              {x.pending > 0 && <small>대기 {x.pending}</small>}
            </Link>
          ))}
        </div>
        {!t.length && <p className="muted">지역 현황을 잠깐 불러올 수 없어요.</p>}
      </section>

      {cats.length > 0 && (
        <section className="browse">
          <h2>주제 둘러보기</h2>
          <p className="chips">
            {cats.map((c) => (
              <Link key={c.key} href={`/search?q=${encodeURIComponent(c.name_ko)}`} className="chip">
                {c.name_ko} <small>{c.questions}</small>
              </Link>
            ))}
          </p>
        </section>
      )}

      <section className="how">
        <h2>이렇게 써요</h2>
        <ol className="steps">
          <li>
            <b>주제</b>를 넣으면 그 주제의 질문마다 6개 AI가 꼽은 곳, 함께 꼽은 곳, 인용 출처를 비교해요. 예: 치과, 커피
          </li>
          <li>
            <b>지역과 주제</b>를 함께 넣으면 지역 질문을 먼저 보여 줘요. 예: 부산 카페, 강남 치과
          </li>
          <li>
            <b>지역</b>만 넣으면 그 지역에서 측정하는 주제와 측정 공백, 공공기관 출처 비율을 보여 줘요. 예: 강남구
          </li>
          <li>
            <b>브랜드</b>를 넣으면 그 브랜드가 AI마다 다르게 나오는 흔들리는 자리와 근거로 쓰인 사이트를 보여 줘요. 예: 스타벅스
          </li>
        </ol>
      </section>

      <Method />
      <Footer week={week} />
    </main>
  );
}
