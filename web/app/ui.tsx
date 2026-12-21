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
        기업, 브랜드, 키워드
      </label>
      <span className="search-icon"><Icon name="search" /></span>
      <input
        id={compact ? "q2" : "q"}
        name="q"
        defaultValue={defaultValue}
        placeholder="기업, 브랜드, 키워드 (예: CJ, 카페, 부산 카페)"
        maxLength={60}
        required
        autoComplete="off"
      />
      <button type="submit">찾기</button>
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
          <b className="qscore" title="빈칸 점수(최근 4주 기준)">{pct(q.blank)}</b>
        </summary>

        <div className="qbody">
          <div className="meters">
            <Bar label="엇갈림" value={q.d?.Dprime ?? null} tone="purple" />
            <Bar label="출처 빈약" value={q.s?.S ?? null} tone="orange" />
            <Bar label="빈칸 · 4주 기준" value={q.blank} tone="pink" />
          </div>

          {q.weekly && <WeekLine w={q.weekly} />}
          <Basis q={q} />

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
                    {s.top.map((t) => (
                      <li key={t.id} className={t.agreed ? "agreed-item" : undefined} title={t.name}>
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

          {q.checklist?.length > 0 && (
            <div className="checks">
              <span className="label">점검할 곳</span>
              <ul>
                {q.checklist.map((c) => (
                  <li key={c.domain}>
                    <a href={`https://${c.domain}`} rel="nofollow noopener" target="_blank">
                      {c.domain}
                    </a>
                    <small>
                      {c.label} · AI {c.ais}곳
                    </small>
                    <span>{c.check}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <p className="meta">
            GenRank API 응답 기준 · 출처는 {q.weekStart} 주 답변 · 4주 창 {q.window.from} ~ {q.window.to} · 계산법 {q.methodology}
          </p>
        </div>
      </details>
    </article>
  );
}

export function delta(w: { now: number | null; prev: number | null }): number | null {
  return w.now === null || w.prev === null ? null : Math.round(w.now * 100) - Math.round(w.prev * 100);
}

function WeekLine({ w }: { w: NonNullable<QuestionView["weekly"]> }) {
  const dv = delta(w);
  return (
    <p className="weekline">
      <span className="label">주간 빈칸</span> (한 주치) 지난주 {pct(w.prev)} → 이번 주 {pct(w.now)}
      {dv !== null && <Delta v={dv} />}
      <small>4주 점수와 기간이 달라 숫자가 다를 수 있어요</small>
    </p>
  );
}

export function Delta({ v }: { v: number }) {
  if (v === 0) return <span className="delta same">변화 없음</span>;
  return <span className={`delta ${v > 0 ? "up" : "down"}`}>{v > 0 ? `+${v}` : `${v}`}</span>;
}

/** 점수 밑의 계산 근거. 펼쳐야 보인다. */
function Basis({ q }: { q: QuestionView }) {
  const d = q.d;
  const s = q.s;
  if (!d && !s) return null;
  const pairs = d ? (d.surfaces * (d.surfaces - 1)) / 2 : 0;
  const none = s ? Math.round(s.noCitationRate * s.answers) : 0;
  return (
    <details className="basis">
      <summary>계산 근거</summary>
      <div className="basis-grid">
        {d && (
          <dl>
            <dt>엇갈림 {pct(d.Dprime)}</dt>
            <dd>
              AI {d.surfaces}곳, 두 곳씩 {pairs}쌍 비교
            </dd>
            <dd>
              실제 겹침 {d.agreement.toFixed(2)} · 무작위라면 {d.chance.toFixed(2)} (후보 {d.pool}곳)
            </dd>
            <dd>
              우연 보정 일치도 κ {d.kappa.toFixed(2)} → 불일치 {pct(d.chanceSplit)}
            </dd>
            <dd>절반 이상이 함께 꼽은 곳 {d.consensus}곳 (3곳이면 합의 충분)</dd>
          </dl>
        )}
        {s && (
          <dl>
            <dt>출처 빈약 {pct(s.S)}</dt>
            <dd>
              출처 없이 답한 AI {none}/{s.answers}곳
            </dd>
            <dd>인용된 서로 다른 사이트 {s.domains}곳 (20곳 기준)</dd>
            <dd>한 사이트 쏠림(HHI) {s.hhi === null ? "–" : s.hhi.toFixed(2)}</dd>
            <dd className="note">출처의 양과 다양성을 보는 값이에요. 출처가 정확한지는 따로 판단하지 않아요.</dd>
          </dl>
        )}
      </div>
    </details>
  );
}

/** 정보 공백 4분면. x = 출처 빈약, y = 엇갈림. 분홍 영역은 빈칸 점수(x × y)가 '높음' 기준 이상인 곳이다. */
export const QUAD_X = BLANK_HIGH; // 엇갈림이 최대일 때 빈칸이 높아지는 출처 빈약 값
export const QUAD_Y = 0.5;

export function Quadrant({
  points,
}: {
  points: { slug: string; text: string; x: number; y: number; blank: number | null; href: string }[];
}) {
  const W = 560;
  const H = 320;
  const L = 30;
  const B = 30;
  const T = 14;
  const R = 14;
  const xmax = Math.max(0.6, ...points.map((p) => p.x)) * 1.05;
  const ymax = 1.06;
  const sx = (x: number) => L + (x / xmax) * (W - L - R);
  const sy = (y: number) => H - B - (y / ymax) * (H - B - T);
  // 빈칸 = x × y ≥ BLANK_HIGH 인 영역의 경계(쌍곡선)
  const curve: string[] = [];
  for (let i = 0; i <= 40; i++) {
    const x = BLANK_HIGH / ymax + ((xmax - BLANK_HIGH / ymax) * i) / 40;
    curve.push(`${sx(x).toFixed(1)},${sy(Math.min(ymax, BLANK_HIGH / x)).toFixed(1)}`);
  }
  const hot = `M${curve.join("L")}L${sx(xmax).toFixed(1)},${sy(ymax).toFixed(1)}Z`;
  return (
    <figure className="quad">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="질문별 엇갈림과 출처 빈약 분포">
        <path d={hot} className="quad-hot" />
        <line x1={sx(QUAD_X)} x2={sx(QUAD_X)} y1={sy(0)} y2={sy(ymax)} className="quad-line" />
        <line x1={sx(0)} x2={sx(xmax)} y1={sy(QUAD_Y)} y2={sy(QUAD_Y)} className="quad-line" />
        <line x1={sx(0)} x2={sx(xmax)} y1={sy(0)} y2={sy(0)} className="quad-axisline" />
        <line x1={sx(0)} x2={sx(0)} y1={sy(0)} y2={sy(ymax)} className="quad-axisline" />
        <text x={sx(xmax) - 8} y={sy(ymax) + 16} textAnchor="end" className="quad-label hot">빈칸 의심</text>
        <text x={sx(0) + 8} y={sy(ymax) + 16} className="quad-label">의견이 갈림</text>
        <text x={sx(xmax) - 8} y={sy(0) - 8} textAnchor="end" className="quad-label">합의했지만 근거 빈약</text>
        <text x={sx(0) + 8} y={sy(0) - 8} className="quad-label">안정적 합의</text>
        <text x={sx(xmax)} y={H - 8} textAnchor="end" className="quad-axis">출처 빈약 →</text>
        <text x={sx(0)} y={H - 8} className="quad-axis">0</text>
        <text x={12} y={sy(ymax)} textAnchor="end" className="quad-axis" transform={`rotate(-90 12 ${sy(ymax)})`}>
          엇갈림 →
        </text>
        {points.map((p) => (
          <a key={p.slug} href={p.href}>
            <title>{`${p.text} · 엇갈림 ${pct(p.y)} · 출처 빈약 ${pct(p.x)} · 빈칸 ${pct(p.blank)}`}</title>
            <circle cx={sx(p.x)} cy={sy(p.y)} r={4.5 + 8 * (p.blank ?? 0)} className={`quad-dot ${level(p.blank) === "높음" ? "hi" : ""}`} />
          </a>
        ))}
      </svg>
      <figcaption>
        점 하나가 질문 하나예요. 분홍 영역에 들어간 질문이 빈칸 점수 {Math.round(BLANK_HIGH * 100)} 이상이에요. 점을 누르면 그 질문을 열어요.
      </figcaption>
    </figure>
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
        <dt>키워드 순위</dt>
        <dd>GenRank 카테고리 순위(주 1회). 변화는 같은 계산법(7.x) 구간에서만 비교하고, 크게 오르내리면 급상승·급하락, 주마다 백분위가 평균 8%p 넘게 움직이면 흔들림</dd>
        <dt>이름 갈래</dt>
        <dd>검색어가 들어간 이름이 AI 답변에 몇 가지로 나뉘어 등록됐는지(이름 검색 상위 20개 기준)</dd>
        <dt>측정 공백</dt>
        <dd>아직 측정하지 않았거나 공개 기준에 못 미친 곳. AI 답이 비었다는 뜻은 아니에요</dd>
      </dl>
    </details>
  );
}
