// 공용 화면 조각. 모두 서버 컴포넌트라 자바스크립트 없이 HTML로 그려진다.
import Link from "next/link";
import { BLANK_HIGH, BLANK_MID, level } from "@/lib/metrics";
import { typeLabel, type QuestionView } from "@/lib/view";

export const pct = (x: number | null | undefined) =>
  x === null || x === undefined || Number.isNaN(x) ? "–" : `${Math.round(x * 100)}`;

// AI 표면마다 파스텔 톤 하나
const TONE: Record<string, string> = {
  "openai/gpt-6-luna": "mint",
  "serpapi/naver-ai-overview": "lilac",
  "anthropic/claude-haiku-5.5": "pink",
  "google/gemini-3.5-flash-lite": "purple",
  "serpapi/google-ai-overview": "orange",
  "serpapi/naver-ai-mode": "cream",
};
export const toneOf = (modelId: string) => TONE[modelId] ?? "cream";

export function Icon({ name, size = 18 }: { name: "search" | "pin" | "info" | "arrow" | "link"; size?: number }) {
  const p = {
    search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>,
    pin: <><path d="M12 21s-6-5.3-6-10a6 6 0 0 1 12 0c0 4.7-6 10-6 10Z" /><circle cx="12" cy="11" r="2" /></>,
    info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></>,
    arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
    link: <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></>,
  }[name];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {p}
    </svg>
  );
}

export function Header({ q = "" }: { q?: string }) {
  return (
    <header className="header">
      <Link href="/" className="logo" aria-label="빈칸 첫 화면">
        Bink<span className="hollow">a</span>n
      </Link>
      <SearchForm defaultValue={q} compact />
    </header>
  );
}

export function SearchForm({ defaultValue = "", compact = false }: { defaultValue?: string; compact?: boolean }) {
  return (
    <form action="/search" method="get" className={compact ? "search compact" : "search"} role="search">
      <label htmlFor={compact ? "q2" : "q"} className="sr-only">
        주제, 지역, 브랜드
      </label>
      <span className="search-icon"><Icon name="search" /></span>
      <input
        id={compact ? "q2" : "q"}
        name="q"
        defaultValue={defaultValue}
        placeholder="주제, 지역, 브랜드를 넣어 보세요 (예: 부산 카페)"
        maxLength={60}
        required
        autoComplete="off"
      />
      <button type="submit">진단하기</button>
    </form>
  );
}

export function Chips({ items }: { items: readonly string[] }) {
  return (
    <p className="chips">
      {items.map((q) => (
        <Link key={q} href={`/search?q=${encodeURIComponent(q)}`} className="chip">
          {q}
        </Link>
      ))}
    </p>
  );
}

export function Footer({ week }: { week: string | null }) {
  return (
    <footer className="footer">
      <p>
        <strong>출처: GenRank.com</strong> · GenRank 데이터 기반 자체 분석 · 데이터 기준 주차{" "}
        {week ? `${week} 주 (일요일 시작)` : "확인 중"}
      </p>
      <p className="muted">
        빈칸은 GenRank.com과 관계없는 공모전 출품작이에요. 계산 방법은 <Link href="/#method">첫 화면 아래</Link>에 있어요.
      </p>
    </footer>
  );
}

export function Bar({ label, value, tone, hint }: { label: string; value: number | null; tone: string; hint: string }) {
  return (
    <div className={`meter t-${tone}`}>
      <div className="meter-head">
        <span>{label}</span>
        <b>{pct(value)}</b>
      </div>
      <div className="bar" role="img" aria-label={`${label} ${pct(value)}점`}>
        <i style={{ width: `${Math.round((value ?? 0) * 100)}%` }} />
      </div>
      <p className="meter-hint">{hint}</p>
    </div>
  );
}

export function Badge({ blank }: { blank: number | null }) {
  const l = level(blank);
  const cls = l === "높음" ? "hi" : l === "보통" ? "mid" : l === "낮음" ? "lo" : "na";
  return <span className={`badge ${cls}`}>빈칸 {l}</span>;
}

export function QuestionCard({ q, brand, open = false }: { q: QuestionView; brand?: string | null; open?: boolean }) {
  return (
    <article className="qcard" id={q.slug}>
      <details open={open}>
        <summary>
          <Badge blank={q.blank} />
          <span className="qtext">
            {q.text}
            {q.regional && <em className="tag">지역 질문</em>}
            {q.brandShaky && <em className="tag pink">흔들리는 자리</em>}
          </span>
          <span className="qscores">
            엇갈림 {pct(q.d?.Dprime)} · 출처 빈약 {pct(q.s?.S)} · 빈칸 {pct(q.blank)}
          </span>
        </summary>

        <div className="qbody">
          <div className="meters">
            <Bar label="엇갈림" value={q.d?.Dprime ?? null} tone="purple" hint={`함께 꼽은 곳 ${q.d?.consensus ?? 0}개, 후보 ${q.d?.pool ?? 0}개`} />
            <Bar label="출처 빈약" value={q.s?.S ?? null} tone="orange" hint={`인용 없는 답변 ${pct(q.s?.noCitationRate)}%, 인용 도메인 ${q.s?.domains ?? 0}곳`} />
            <Bar label="빈칸 점수" value={q.blank} tone="pink" hint="엇갈림 × 출처 빈약" />
          </div>

          <div className="agreed">
            <span className="label">AI 절반 이상이 함께 꼽은 곳</span>
            {q.agreed.length ? (
              q.agreed.map((a) => (
                <span key={a.name} className="agree-chip">
                  {a.name} <small>{a.votes}곳</small>
                </span>
              ))
            ) : (
              <span className="none">없어요. AI마다 추천이 다 달라요.</span>
            )}
          </div>

          <div className="todo">
            <Icon name="info" />
            <p>
              <b>할 일</b> {q.todo}
            </p>
          </div>

          <div className="surfaces">
            {q.surfaces.map((s) => (
              <section key={s.modelId} className={`surface t-${toneOf(s.modelId)}`}>
                <h4>{s.name}</h4>
                {brand && s.brand && (
                  <p className={s.brand.mentions ? "brandline on" : "brandline off"}>
                    {brand} {s.brand.trials ? `4주 중 ${s.brand.mentions}번` : "측정 없음"}
                  </p>
                )}
                {s.top.length ? (
                  <ol>
                    {s.top.map((t) => (
                      <li key={t.id} className={t.agreed ? "agreed-item" : undefined}>
                        <span>{t.name}</span>
                        <small>{t.mentions}/{t.trials}</small>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="muted small">4주 동안 꼽은 곳이 없어요</p>
                )}
                <p className="cite">
                  {s.citations ? `인용 ${s.citations}개 · 주로 ${typeLabel(s.topType ?? "other")}` : "인용 없음"}
                </p>
              </section>
            ))}
          </div>

          {q.sourceTypes.length > 0 && <SourceBar types={q.sourceTypes} />}

          <p className="meta">
            4주 창 {q.window.from} ~ {q.window.to} · 출처는 {q.weekStart} 주 답변 · 계산법 {q.methodology}
            {q.demand !== null && ` · 네이버·구글 검색 수요 ${q.demand.toLocaleString("ko-KR")}`}
          </p>
        </div>
      </details>
    </article>
  );
}

const TYPE_TONE: Record<string, string> = {
  portal: "lilac",
  directory: "mint",
  shopping: "orange",
  social: "pink",
  public: "purple",
  media: "cream",
  reference: "mint",
  community: "pink",
  other: "gray",
};

export function SourceBar({ types }: { types: { type: string; label: string; count: number }[] }) {
  const total = types.reduce((a, b) => a + b.count, 0);
  return (
    <div className="sourcebar">
      <span className="label">AI들이 인용한 출처 유형 (인용 {total}개)</span>
      <div className="stack" role="img" aria-label={types.map((t) => `${t.label} ${t.count}`).join(", ")}>
        {types.map((t) => (
          <i key={t.type} className={`t-${TYPE_TONE[t.type] ?? "gray"}`} style={{ width: `${(t.count / total) * 100}%` }} />
        ))}
      </div>
      <p className="legend">
        {types.map((t) => (
          <span key={t.type}>
            <i className={`dot t-${TYPE_TONE[t.type] ?? "gray"}`} />
            {t.label} {t.count}
          </span>
        ))}
      </p>
    </div>
  );
}

export function Method() {
  return (
    <section className="method" id="method">
      <h2>계산 방법</h2>
      <div className="method-grid">
        <div>
          <h3>엇갈림</h3>
          <p>
            AI마다 최근 4주 동안 가장 많이 꼽은 5곳을 모아요. 두 AI씩 짝지어 겹치는 정도를 재고, 후보가 많아서 우연히 덜 겹치는
            만큼은 초기하분포로 계산해 빼요. 여기에 AI 절반 이상이 함께 꼽은 곳이 3곳에 못 미치는 정도를 더해 평균 내요.
          </p>
        </div>
        <div>
          <h3>출처 빈약</h3>
          <p>
            최신 주 답변에서 인용이 없는 답변 비율, 인용이 한 사이트에 쏠린 정도, 서로 다른 사이트가 20곳에 못 미치는 정도를
            평균 내요.
          </p>
        </div>
        <div>
          <h3>빈칸 점수</h3>
          <p>
            엇갈림 × 출처 빈약이에요. 둘 다 높을 때만 높아요. {Math.round(BLANK_HIGH * 100)} 이상이면 높음,{" "}
            {Math.round(BLANK_MID * 100)} 이상이면 보통이에요.
          </p>
        </div>
        <div>
          <h3>측정 공백</h3>
          <p>
            GenRank가 아직 측정하지 않거나 공개 기준에 못 미친 지역과 주제예요. AI의 답이 비어 있다는 뜻은 아니라서 따로 보여
            드려요.
          </p>
        </div>
      </div>
    </section>
  );
}
