import Link from "next/link";
import { COMPANY_EXAMPLES, KEYWORD_EXAMPLES } from "@/lib/examples";
import { api } from "@/lib/genrank";
import { TAG_KO } from "@/lib/lens";
import { savedLens } from "@/lib/snapshot";
import type { Region } from "@/lib/types";
import { Spark } from "./lens";
import { KoreaMap } from "./map";
import { Footer, Icon, Method, SearchForm } from "./ui";

// 첫 화면은 정적으로 만들고 12시간마다 다시 만든다. 지역 현황과 기준 주차에 API 요청 2건, 미리보기는 저장본.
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

function ChipRow({ label, items }: { label: string; items: readonly string[] }) {
  return (
    <p className="chips">
      <span className="group">{label}</span>
      {items.map((q) => (
        <Link key={q} href={`/search?q=${encodeURIComponent(q)}`} className="chip">
          {q}
        </Link>
      ))}
    </p>
  );
}

export default async function Home() {
  const [regions, week] = await Promise.all([api.regions().catch(() => [] as Region[]), api.latestWeek().catch(() => null)]);
  const counts = sidoCounts(regions);
  const company = savedLens(COMPANY_EXAMPLES[0]);
  const keyword = savedLens(KEYWORD_EXAMPLES[0]);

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
          기업 이름을 넣으면 우리 브랜드들이 AI 추천에서 오르내리는 키워드를, 키워드를 넣으면 카테고리·지역마다 AI가 엇갈리는 빈칸을
          보여 드려요. 기업·지자체 정보 담당자가 보완할 공식 정보를 찾는 도구예요.
        </p>
        <SearchForm />
        <ChipRow label="기업" items={COMPANY_EXAMPLES} />
        <ChipRow label="키워드·지역" items={KEYWORD_EXAMPLES} />
      </section>

      <section className="home-duo">
        {company?.kind === "company" && (
          <div className="card">
            <h2>
              기업으로 보기 · {company.query} <small>키워드 {company.keywords.length}개 중 움직임 큰 4개</small>
            </h2>
            <div className="kw-grid">
              {company.keywords.slice(0, 4).map((r) => (
                <Link key={r.key} href={`/search?cat=${encodeURIComponent(r.key)}&hl=${encodeURIComponent(r.member)}`} className="kw">
                  <span className="kw-name">{r.name}</span>
                  <span className="kw-who">
                    {r.member}
                    {r.tag ? ` · ${TAG_KO[r.tag]}` : ""}
                  </span>
                  <span className="kw-rank">
                    <b>{r.rank}위</b> <small>/ {r.total}</small>
                  </span>
                  <Spark points={r.points} w={150} h={32} />
                </Link>
              ))}
            </div>
            <p className="hint">
              <Link href={`/search?q=${encodeURIComponent(company.query)}`}>{company.query} 전체 보기</Link> · {company.weekStart} 주 저장본
            </p>
          </div>
        )}
        {keyword?.kind === "keyword" && (
          <div className="card">
            <h2>
              키워드로 보기 · {keyword.topic} <small>{keyword.branches.length}갈래</small>
            </h2>
            {keyword.branches.map((b) => (
              <div key={b.key} className="mini-branch">
                <b>{b.name}</b>
                <span className="muted small"> {b.top.slice(0, 3).map((t) => t.name).join(" · ") || "지역 질문만 측정"}</span>
              </div>
            ))}
            <p className="hint">
              <Link href={`/search?q=${encodeURIComponent(keyword.query)}`}>
                {keyword.topic} 갈래별 순위와 지역 빈칸 보기 <Icon name="arrow" size={14} />
              </Link>
            </p>
          </div>
        )}
      </section>

      <section className="card map-card single">
        <h2>지역으로 보기</h2>
        <KoreaMap values={counts} />
        <p className="hint">색이 진할수록 GenRank가 측정하는 지역 주제가 많아요. 빈칸 점수가 아니라 측정 범위예요. 지역을 누르면 진단해요.</p>
      </section>

      <Method />
      <Footer week={week} />
    </main>
  );
}
