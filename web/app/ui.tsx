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
        placeholder="주제, 지역, 브랜드 (예: 부산 카페)"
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
      <p className="muted">빈칸은 GenRank.com과 관계없는 공모전 출품작이에요.</p>
    </footer>
  );
}

export function Bar({ label, value, tone }: { label: string; value: number | null; tone: string }) {
  return (
    <div className={`meter t-${tone}`}>
      <div className="meter-head">
        <span>{label}</span>
        <b>{pct(value)}</b>
      </div>
      <div className="bar" role="img" aria-label={`${label} ${pct(value)}점`}>
        <i style={{ width: `${Math.round((value ?? 0) * 100)}%` }} />
      </div>
    </div>
  );
}

export function Badge({ blank }: { blank: number | null }) {
  const l = level(blank);
  const cls = l === "높음" ? "hi" : l === "보통" ? "mid" : l === "낮음" ? "lo" : "na";
  return <span className={`badge ${cls}`}>{l}</span>;
}

export function QuestionCard({
  q,
  brand,
  open = false,
  scope = false,
}: {
  q: QuestionView;
  brand?: string | null;
  open?: boolean;
  scope?: boolean;
}) {
  return (
    <article className="qcard" id={q.slug}>
      <details open={open}>
        <summary>
          <Badge blank={q.blank} />
          <span className="qtext">
            {q.text}
            {q.regional ? <em className="tag">지역</em> : scope && <em className="tag gray">전국</em>}
            {q.brandShaky && <em className="tag pink">흔들림</em>}
          </span>
          <b className="qscore" title="빈칸 점수">{pct(q.blank)}</b>
        </summary>

        <div className="qbody">
          <div className="meters">
            <Bar label="엇갈림" value={q.d?.Dprime ?? null} tone="purple" />
            <Bar label="출처 빈약" value={q.s?.S ?? null} tone="orange" />
            <Bar label="빈칸" value={q.blank} tone="pink" />
          </div>

          <p className="agreed">
            <span className="label">함께 꼽은 곳</span>
            {q.agreed.length ? (
              q.agreed.map((a) => (
                <span key={a.name} className="agree-chip">
                  {a.name}
                </span>
              ))
            ) : (
              <span className="none">없음</span>
            )}
          </p>

          <div className="surfaces">
            {q.surfaces.map((s) => (
              <section key={s.modelId} className={`surface t-${toneOf(s.modelId)}`}>
                <h4>
                  {s.name}
                  {brand && s.brand && <small className={s.brand.mentions ? "on" : "off"}>{s.brand.mentions}/{s.brand.trials || 4}</small>}
                </h4>
                {s.top.length ? (
                  <ol>
                    {s.top.slice(0, 3).map((t) => (
                      <li key={t.id} className={t.agreed ? "agreed-item" : undefined}>
                        {t.name}
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="muted small">꼽은 곳 없음</p>
                )}
              </section>
            ))}
          </div>

          {q.sourceTypes.length > 0 && <SourceBar types={q.sourceTypes} />}

          <dl className="advice">
            <dt>왜</dt>
            <dd>{q.why}</dd>
            <dt>할 일</dt>
            <dd>{q.todo}</dd>
          </dl>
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
      <span className="label">인용 출처 {total}개</span>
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
    <details className="method" id="method">
      <summary>점수는 이렇게 계산해요</summary>
      <dl>
        <dt>엇갈림</dt>
        <dd>AI별 4주 상위 5곳이 얼마나 안 겹치는지(우연히 겹칠 몫은 뺌)와, 절반 이상이 함께 꼽은 곳이 적은 정도의 평균</dd>
        <dt>출처 빈약</dt>
        <dd>인용 없는 답변 비율, 한 사이트 쏠림, 인용 사이트 수 부족의 평균</dd>
        <dt>빈칸</dt>
        <dd>
          엇갈림 × 출처 빈약. {Math.round(BLANK_HIGH * 100)} 이상 높음, {Math.round(BLANK_MID * 100)} 이상 보통
        </dd>
        <dt>측정 공백</dt>
        <dd>아직 측정하지 않았거나 공개 기준에 못 미친 곳. AI 답이 비었다는 뜻은 아니에요</dd>
      </dl>
    </details>
  );
}
