import Link from "next/link";
import { api } from "@/lib/genrank";
import { EXAMPLES } from "@/lib/examples";
import { savedAll } from "@/lib/snapshot";
import type { QuestionView } from "@/lib/view";
import type { Region } from "@/lib/types";
import { KoreaMap } from "./map";
import { Badge, Chips, Footer, Icon, Method, pct, SearchForm } from "./ui";

// 첫 화면은 정적으로 만들고 12시간마다 다시 만든다. 지역 현황과 주제 목록, 기준 주차에 API 요청 3건.
export const revalidate = 43200;

/** 시·도마다 (자기 + 아래 시·군·구) 공개된 측정 주제 수 */
function sidoCounts(regions: Region[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of regions.filter((x) => x.level === "sido")) {
    const fam = [r, ...regions.filter((c) => c.parent_id === r.id)];
    out[r.slug] = fam.flatMap((x) => x.leaves).filter((l) => l.published).length;
  }
  return out;
}

function topBlanks(): { q: QuestionView; from: string }[] {
  const seen = new Set<string>();
  return savedAll()
    .flatMap((d) => d.questions.map((q) => ({ q, from: d.query })))
    .sort((a, b) => (b.q.blank ?? -1) - (a.q.blank ?? -1))
    .filter(({ q }) => (seen.has(q.slug) ? false : (seen.add(q.slug), true)))
    .slice(0, 6);
}

export default async function Home() {
  const [regions, cats, week] = await Promise.all([
    api.regions().catch(() => [] as Region[]),
    api.topCategories().catch(() => []),
    api.latestWeek().catch(() => null),
  ]);
  const counts = sidoCounts(regions);
  const top = topBlanks();

  return (
    <main className="wrap">
      <header className="header home">
        <Link href="/" className="logo" aria-label="빈칸 첫 화면">
          Bink<span className="hollow">a</span>n
        </Link>
      </header>

      <section className="hero">
        <h1>AI가 아직 못 채운 곳을 찾아요</h1>
        <p className="lead">AI 6곳의 추천이 엇갈리고 근거도 빈약한 질문을 찾아 드려요.</p>
        <SearchForm />
        <Chips items={EXAMPLES} />
      </section>

      <section className="duo">
        <div className="card">
          <h2>지역</h2>
          <KoreaMap values={counts} />
          <p className="hint">색이 진할수록 측정하는 주제가 많아요. 지역을 누르면 진단해요.</p>
        </div>

        <div className="card">
          <h2>지금 가장 큰 빈칸</h2>
          <ol className="ranklist">
            {top.map(({ q, from }) => (
              <li key={q.slug}>
                <Link href={`/search?q=${encodeURIComponent(from)}&open=${q.slug}#${q.slug}`}>
                  <Badge blank={q.blank} />
                  <span className="rtext">{q.text}</span>
                  <b className="rscore">{pct(q.blank)}</b>
                  <Icon name="arrow" size={16} />
                </Link>
              </li>
            ))}
          </ol>
          {cats.length > 0 && (
            <>
              <h2 className="mt">주제</h2>
              <p className="chips">
                {cats.map((c) => (
                  <Link key={c.key} href={`/search?q=${encodeURIComponent(c.name_ko)}`} className="chip">
                    {c.name_ko}
                  </Link>
                ))}
              </p>
            </>
          )}
        </div>
      </section>

      <Method />
      <Footer week={week} />
    </main>
  );
}
