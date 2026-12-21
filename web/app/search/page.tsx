import type { Metadata } from "next";
import { diagnose, errorMessage } from "@/lib/diagnose";
import { COMPANY_EXAMPLES, KEYWORD_EXAMPLES } from "@/lib/examples";
import { explore, exploreCategory, type Lens } from "@/lib/explore";
import { api } from "@/lib/genrank";
import { savedDiagnosis, savedLens } from "@/lib/snapshot";
import type { Diagnosis } from "@/lib/view";
import { DiagnosisBody } from "../diagnosis";
import { CompanyView, KeywordView } from "../lens";
import { Chips, Footer, Header, Icon } from "../ui";

type Props = { searchParams: Promise<{ q?: string; cat?: string; hl?: string; hlid?: string; add?: string; open?: string }> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { q } = await searchParams;
  return { title: q ? `${q} · 빈칸` : "찾기 · 빈칸" };
}

const ALL = [...COMPANY_EXAMPLES, ...KEYWORD_EXAMPLES];

export default async function SearchPage({ searchParams }: Props) {
  const { q = "", cat, hl, hlid, add = "", open } = await searchParams;
  const adds = add
    .split(/[,，]/)
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 3);
  let lens: Lens | null = null;
  let d: Diagnosis | null = null;
  let err: string | null = null;
  let saved: string | null = null;
  if (cat || q.trim()) {
    try {
      if (cat) lens = await exploreCategory(cat, hl ? { name: hl, id: hlid ?? null } : null);
      else {
        lens = await explore(q, adds);
        if (!lens) d = await diagnose(q);
      }
    } catch (e) {
      err = errorMessage(e);
      lens = cat || adds.length ? null : savedLens(q);
      d = lens || cat ? null : savedDiagnosis(q);
      saved = lens?.savedAt ?? d?.savedAt ?? null;
    }
  }
  const week = lens?.weekStart ?? d?.weekStart ?? (await api.latestWeek().catch(() => null));

  return (
    <main className="wrap">
      <Header q={q} />

      {!q.trim() && !cat && (
        <section className="empty-state">
          <p>기업이나 키워드를 넣어 보세요.</p>
          <Chips items={ALL} />
        </section>
      )}

      {err && (
        <div className="notice soft">
          <Icon name="info" />
          <div>
            <p>{saved ? `지금은 새로 불러올 수 없어서 ${saved} 주에 저장해 둔 결과를 보여 드려요.` : err}</p>
            {!lens && !d && <Chips items={ALL} />}
          </div>
        </div>
      )}

      {lens?.kind === "company" && <CompanyView l={lens} />}
      {lens?.kind === "keyword" && <KeywordView l={lens} />}
      {d && <DiagnosisBody d={d} open={open ?? null} self={`/search?q=${encodeURIComponent(q)}`} />}

      <Footer week={week} />
    </main>
  );
}
