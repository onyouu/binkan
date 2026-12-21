import Link from "next/link";
import { api } from "@/lib/genrank";
import { EXAMPLES } from "@/lib/examples";
import { savedAll } from "@/lib/snapshot";
import type { QuestionView } from "@/lib/view";
import type { Region } from "@/lib/types";
import { KoreaMap } from "./map";
import { Badge, Chips, Footer, Icon, Method, pct, Quadrant, SearchForm } from "./ui";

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

/** 예시 검색 저장본의 질문(중복 제거). 전체 질문이 아니라 이 표본에서만 고른다. */
function samples(): { q: QuestionView; from: string }[] {
  const seen = new Set<string>();
  return savedAll()
    .flatMap((d) => d.questions.map((q) => ({ q, from: d.query })))
    .sort((a, b) => (b.q.blank ?? -1) - (a.q.blank ?? -1))
    .filter(({ q }) => (seen.has(q.slug) ? false : (seen.add(q.slug), true)));
}

export default async function Home() {
  const [regions, cats, week] = await Promise.all([
    api.regions().catch(() => [] as Region[]),
    api.topCategories().catch(() => []),
    api.latestWeek().catch(() => null),
  ]);
  const counts = sidoCounts(regions);
  const all = samples();
  const top = all.slice(0, 6);
  const href = (from: string, slug: string) => `/search?q=${encodeURIComponent(from)}&open=${slug}#${slug}`;
  const points = all
    .filter(({ q }) => q.d && q.s)
    .map(({ q, from }) => ({ slug: q.slug, text: q.text, x: q.s!.S, y: q.d!.Dprime, blank: q.blank, href: href(from, q.slug) }));

  return (
    <main className="wrap">
      <header className="header home">
        <Link href="/" className="logo" aria-label="빈칸 첫 화면">
          Bink<span className="hollow">a</span>n
        </Link>
      </header>

      <section className="hero">
        <h1>AI가 아직 못 채운 곳을 찾아요</h1>
        <p className="lead">
          우리 브랜드와 지역을 AI는 어떻게 추천할까요? 기업·지자체 정보 담당자를 위해 6개 AI의 답을 비교하고, 보완할 공식 정보를
          찾아 드려요.
        </p>
        <SearchForm />
        <Chips items={EXAMPLES} />
      </section>

      <section className="duo">
        <div className="card map-card">
          <h2>지역</h2>
          <KoreaMap values={counts} />
          <p className="hint">색이 진할수록 GenRank가 측정하는 지역 주제가 많아요. 빈칸 점수가 아니라 측정 범위예요. 지역을 누르면 진단해요.</p>
        </div>

        <div className="card rank-card">
          <h2>예시 진단에서 찾은 빈칸</h2>
          <p className="hint top">예시 검색 {EXAMPLES.length}개에서 살펴본 질문 {all.length}개 가운데 빈칸 점수가 높은 순이에요.</p>
          <ol className="ranklist">
            {top.map(({ q, from }) => (
              <li key={q.slug}>
                <Link href={href(from, q.slug)}>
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

      {points.length > 1 && (
        <section className="card quad-card">
          <h2>
            정보 공백 4분면 <small>예시 질문 {points.length}개</small>
          </h2>
          <Quadrant points={points} />
        </section>
      )}

      <Method />
      <Footer week={week} />
    </main>
  );
}
