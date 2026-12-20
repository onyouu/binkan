import type { Metadata } from "next";
import Link from "next/link";
import { diagnose, errorMessage, type Diagnosis, type QuestionView } from "@/lib/diagnose";
import { level } from "@/lib/metrics";
import { Footer, Logo, Meter, Method, SearchForm } from "../components";

type Props = { searchParams: Promise<{ q?: string }> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { q } = await searchParams;
  return { title: q ? `${q}: 빈칸 진단` : "빈칸 진단" };
}

const pct = (x: number | null | undefined) => (x === null || x === undefined ? "–" : `${Math.round(x * 100)}`);

function QuestionCard({ q, brand, open }: { q: QuestionView; brand: string | null; open: boolean }) {
  return (
    <article className="card">
      <details open={open}>
        <summary>
          <span className={`badge b-${level(q.blank)}`}>빈칸 {level(q.blank)}</span>
          <span className="qtext">
            {q.text}
            {q.regional && <em className="tag">지역 질문</em>}
          </span>
          <span className="scores">
            엇갈림 {pct(q.d?.Dprime)} · 출처 빈약 {pct(q.s?.S)} · 빈칸 {pct(q.blank)}
          </span>
        </summary>

        <div className="meters">
          <Meter label="엇갈림(보정)" value={q.d?.Dprime ?? null} hint="우연 대비 일치도로 보정한 엇갈림" />
          <Meter label="출처 빈약" value={q.s?.S ?? null} hint="인용 없음, 쏠림, 다양성 부족의 평균" />
          <Meter label="빈칸 점수" value={q.blank} hint="엇갈림 × 출처 빈약" />
        </div>
        <p className="facts">
          후보 {q.d?.pool ?? "–"}개 · AI 간 겹침 {pct(q.d?.agreement)} (우연 기대 {pct(q.d?.chance)}) · 인용 없는 답변{" "}
          {pct(q.s?.noCitationRate)}% · 서로 다른 인용 도메인 {q.s?.domains ?? "–"}개 · 검색 수요{" "}
          {q.demand === null ? "정보 없음" : `${q.demand.toLocaleString("ko-KR")}`}
        </p>

        <p className="todo">
          <b>할 일</b> {q.todo}
        </p>

        <div className="grid">
          {q.surfaces.map((s) => (
            <section key={s.modelId} className="surface">
              <h4>{s.name}</h4>
              {brand && s.brand && (
                <p className={s.brand.mentions ? "brand on" : "brand off"}>
                  {brand} {s.brand.mentions}/{s.brand.trials}주 언급
                </p>
              )}
              {s.top.length ? (
                <ol>
                  {s.top.map((t) => (
                    <li key={t.name}>
                      {t.name} <span className="muted">{t.mentions}/{t.trials}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="muted">4주간 추천한 곳 없음</p>
              )}
              <p className="cite">
                인용 {s.citations}개{s.topType ? ` · 주로 ${typeLabel(s.topType)}` : ""}
              </p>
            </section>
          ))}
        </div>

        {q.sourceTypes.length > 0 && (
          <p className="types">
            인용 출처 유형:{" "}
            {q.sourceTypes.map((t) => `${t.label} ${t.count}`).join(" · ")}
          </p>
        )}
        <p className="muted small">
          측정 {q.window.from} ~ {q.window.to} (4주) · 출처는 {q.weekStart} 주 답변 · 계산법 {q.methodology}
        </p>
      </details>
    </article>
  );
}

const TYPE_KO: Record<string, string> = {
  portal: "포털",
  directory: "지도·업체정보",
  shopping: "쇼핑",
  social: "소셜",
  public: "공공기관",
  media: "언론",
  reference: "백과·참고자료",
  community: "커뮤니티",
  other: "기타 웹사이트",
};
const typeLabel = (t: string) => TYPE_KO[t] ?? t;

function Summary({ d }: { d: Diagnosis }) {
  const parts = [d.region?.name, d.brand ? `브랜드 ${d.brand.name}` : null, d.category ? `주제 ${d.category.name}` : null].filter(Boolean);
  const top = d.questions[0];
  return (
    <section className="summary">
      <h1>
        {d.query} <small>{parts.join(" · ")}</small>
      </h1>
      {top && (
        <p className="lead">
          {d.questions.length}개 질문 가운데 {top.regional ? "지역 질문" : "빈칸이 가장 큰 질문"}은 &ldquo;{top.text}&rdquo;입니다. AI {top.d?.surfaces ?? 0}곳의
          추천 겹침이 우연 기대보다 {top.d && top.d.agreement - top.d.chance < 0.2 ? "크게 높지 않고" : "높고"}, 인용 없는 답변이{" "}
          {pct(top.s?.noCitationRate)}%입니다.
        </p>
      )}
    </section>
  );
}

export default async function SearchPage({ searchParams }: Props) {
  const { q = "" } = await searchParams;
  let d: Diagnosis | null = null;
  let err: string | null = null;
  if (q.trim()) {
    try {
      d = await diagnose(q);
    } catch (e) {
      err = errorMessage(e);
    }
  }
  const week = d?.questions[0]?.weekStart ?? null;
  return (
    <main className="wrap">
      <header className="top">
        <Logo />
        <SearchForm defaultValue={q} />
      </header>

      {!q.trim() && <p className="notice">검색어를 입력하세요.</p>}
      {err && <p className="notice error">{err}</p>}
      {d?.notice && <p className="notice">{d.notice}</p>}

      {d && d.questions.length > 0 && <Summary d={d} />}

      {d && d.gaps.length > 0 && (
        <section className="gaps">
          <h2>측정 공백</h2>
          <ul>
            {d.gaps.map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
        </section>
      )}

      {d && d.questions.length > 0 && (
        <section>
          <h2>질문별 진단 ({d.region ? "지역 질문 먼저, " : ""}빈칸 점수 순)</h2>
          {d.questions.map((qv, i) => (
            <QuestionCard key={qv.slug} q={qv} brand={d!.brand?.name ?? null} open={i === 0} />
          ))}
        </section>
      )}

      <p>
        <Link href="#method">계산 방법</Link>
      </p>
      <Method />
      <Footer week={week} />
    </main>
  );
}
