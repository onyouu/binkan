import type { Metadata } from "next";
import { diagnose, diagnoseCategory, errorMessage } from "@/lib/diagnose";
import { KEYWORD_EXAMPLES } from "@/lib/examples";
import { api } from "@/lib/genrank";
import { savedDiagnosis } from "@/lib/snapshot";
import type { Diagnosis } from "@/lib/view";
import { DiagnosisBody } from "../diagnosis";
import { Chips, Footer, Header, Icon } from "../ui";

// 질문 단위 진단. 키워드 화면의 칸(카테고리 × 지역)이나 브랜드 이름에서 들어온다.
type Props = { searchParams: Promise<{ q?: string; cat?: string; region?: string; open?: string }> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { q, cat } = await searchParams;
  return { title: `${q ?? cat ?? "질문"} 질문 진단 · 빈칸` };
}

export default async function QuestionsPage({ searchParams }: Props) {
  const { q = "", cat, region, open } = await searchParams;
  const self = cat
    ? `/questions?cat=${encodeURIComponent(cat)}${region ? `&region=${encodeURIComponent(region)}` : ""}`
    : `/questions?q=${encodeURIComponent(q)}`;
  let d: Diagnosis | null = null;
  let err: string | null = null;
  if (cat || q.trim()) {
    try {
      d = cat ? await diagnoseCategory(cat, region ?? null) : await diagnose(q);
    } catch (e) {
      err = errorMessage(e);
      d = cat ? null : savedDiagnosis(q);
    }
  }
  const week = d?.weekStart ?? (await api.latestWeek().catch(() => null));
  return (
    <main className="wrap">
      <Header q={d?.query ?? q} />
      {err && (
        <div className="notice soft">
          <Icon name="info" />
          <div>
            <p>{d?.savedAt ? `지금은 새로 불러올 수 없어서 ${d.savedAt} 주에 저장해 둔 결과를 보여 드려요.` : err}</p>
            {!d && <Chips items={KEYWORD_EXAMPLES} />}
          </div>
        </div>
      )}
      {d && <DiagnosisBody d={d} open={open ?? null} self={self} />}
      <Footer week={week} />
    </main>
  );
}
