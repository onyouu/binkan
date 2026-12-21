// 기업 화면과 키워드 화면. 서버 컴포넌트라 자바스크립트 없이 HTML로 그려진다.
import Link from "next/link";
import {
  matrixInsight,
  TAG_KO,
  type CompanyLens,
  type Matrix,
  type GridCell,
  type KeywordLens,
  type KeywordRow,
  type RankPoint,
} from "@/lib/lens";
import { level } from "@/lib/metrics";
import { josa } from "@/lib/josa";
import { typeLabel } from "@/lib/view";
import { SIDO_SHORT } from "./map";
import { Badge, pct } from "./ui";

const major = (v: string) => v.split(".")[0];
const short = (w: string) => w.slice(5).replace("-", "/");

/** 순위 흐름. 위로 갈수록 좋은 순위. 계산법 주 버전이 바뀐 앞 구간은 흐리게 그린다. */
export function Spark({
  points,
  w = 168,
  h = 40,
}: {
  points: RankPoint[];
  w?: number;
  h?: number;
}) {
  if (points.length < 2) return null;
  const ys = points.map((p) => p.rank / p.total);
  const lo = Math.min(...ys);
  const hi = Math.max(...ys);
  const x = (i: number) => 4 + (i * (w - 8)) / (points.length - 1);
  const y = (v: number) => 4 + ((v - lo) / (hi - lo || 1)) * (h - 8);
  const cut = points.findIndex(
    (p) => major(p.version) === major(points[points.length - 1].version),
  );
  const seg = (a: number, b: number) =>
    points
      .slice(a, b)
      .map((p, i) => `${x(a + i).toFixed(1)},${y(p.rank / p.total).toFixed(1)}`)
      .join(" ");
  const last = points.length - 1;
  return (
    <svg
      className="spark"
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      role="img"
      aria-label={`순위 흐름 ${points.map((p) => p.rank).join(", ")}`}
    >
      {cut > 0 && <polyline points={seg(0, cut + 1)} className="old" />}
      {cut > 0 && (
        <line x1={x(cut)} x2={x(cut)} y1={0} y2={h} className="cut" />
      )}
      <polyline points={seg(Math.max(0, cut), points.length)} />
      <circle cx={x(last)} cy={y(ys[last])} r={3.5} />
    </svg>
  );
}

function Change({
  n,
  unit = "",
  quiet = false,
}: {
  n: number | null | undefined;
  unit?: string;
  quiet?: boolean;
}) {
  if (n === null || n === undefined) return <span className="chg same">–</span>;
  if (n === 0)
    return <span className="chg same">{quiet ? "–" : "변화 없음"}</span>;
  return n > 0 ? (
    <span className="chg up">
      ▲{n}
      {unit}
    </span>
  ) : (
    <span className="chg down">
      ▼{-n}
      {unit}
    </span>
  );
}

const TAG_TONE: Record<string, string> = {
  up: "mint",
  down: "pink",
  shaky: "orange",
  top: "lilac",
};

function Tile({ r }: { r: KeywordRow }) {
  return (
    <Link
      href={`/search?cat=${encodeURIComponent(r.key)}&hl=${encodeURIComponent(r.member)}&hlid=${encodeURIComponent(r.memberId)}`}
      className="kw"
    >
      <span className="kw-name">{r.name}</span>
      <span className="kw-who">{r.member}</span>
      <span className="kw-rank">
        <b>{r.rank}위</b> <small>/ {r.total}</small>{" "}
        {r.since && <Change n={r.since.change} />}
      </span>
      <Spark points={r.points} />
      <span className="kw-foot">
        {r.tag && <i className={`tag t-${TAG_TONE[r.tag]}`}>{TAG_KO[r.tag]}</i>}
        <small>
          지난주 대비 <Change n={r.week1} />
        </small>
      </span>
    </Link>
  );
}

export function CompanyView({ l }: { l: CompanyLens }) {
  const down = l.keywords.filter((k) => k.tag === "down" || k.tag === "shaky");
  const up = l.keywords.filter((k) => k.tag === "up");
  const srcTotal = l.sources.reduce((a, s) => a + s.answers, 0);
  const lead = l.sources[0];
  const since = l.keywords.find((k) => k.since)?.since?.week;
  return (
    <>
      <section className="lens-head">
        <p className="eyebrow">기업 · 브랜드 묶음</p>
        <h1>AI 속 {l.query} 키워드 지도</h1>
        <p className="lead">
          브랜드 {l.members.length}개가 순위에 오른 키워드 {l.keywords.length}개
          · 급하락·흔들림 <b>{down.length}</b>개 · 급상승{" "}
          <b className="good">{up.length}</b>개
        </p>
      </section>

      <p className="chips members">
        {l.members.map((m) => (
          <Link
            key={m.id}
            href={`/questions?q=${encodeURIComponent(m.name)}`}
            className={l.added?.includes(m.name) ? "chip added" : "chip"}
          >
            {m.name} {m.questions > 0 && <small>질문 {m.questions}</small>}
          </Link>
        ))}
      </p>
      <form action="/search" method="get" className="addform">
        <input type="hidden" name="q" value={l.query} />
        <label htmlFor="add">이름이 다른 계열 브랜드 더하기</label>
        <input
          id="add"
          name="add"
          defaultValue={l.added?.join(", ") ?? ""}
          placeholder="예: 올리브영, 뚜레쥬르 (3개까지)"
          maxLength={60}
        />
        <button type="submit">더하기</button>
      </form>
      <p className="hint">
        이름이 &quot;{l.query}&quot;로 시작하는 브랜드와, 이들과 함께 추천된
        같은 이름의 브랜드를 묶었어요. 계열 관계 데이터가 아니라 이름 기준이라,
        이름이 다른 브랜드는 위에서 직접 더해요. 브랜드를 누르면 그 브랜드가
        나온 질문을 진단해요.
      </p>

      <div className="lens-main">
        <section>
          <h2 className="sec">
            키워드별 순위{" "}
            <small>
              움직임이 큰 순 · 키워드를 누르면 경쟁 순위와 지역별 빈칸
            </small>
          </h2>
          <div className="kw-grid">
            {l.keywords.map((r) => (
              <Tile key={r.key} r={r} />
            ))}
          </div>
          <p className="hint">
            순위는 GenRank 카테고리 순위(주 1회)예요. 변화는 지금 계산법(7.x)
            {since ? `이 적용된 ${short(since)} 주` : ""}부터만 비교하고, 그 전
            구간은 흐린 선으로만 보여 줘요. 늘 하위 절반에 있던 키워드는 뺐어요.
          </p>
        </section>

        <aside className="side">
          <div className="panel t-pink">
            <h3>AI가 {josa(l.query, "을")} 헷갈려하는 곳</h3>
            <ul className="plain">
              {down.slice(0, 3).map((k) => (
                <li key={k.key}>
                  <span>
                    {TAG_KO[k.tag!]} · {k.name}
                  </span>
                  <b>
                    {k.since ? `${k.since.rank}위 → ` : ""}
                    {k.rank}위
                  </b>
                </li>
              ))}
              {l.names.count > 1 && (
                <li>
                  <span>이름 갈래 · &quot;{l.query}&quot;</span>
                  <b>
                    {l.names.count >= 20 ? "20개 이상" : `${l.names.count}개`}
                  </b>
                </li>
              )}
              {lead && srcTotal > 0 && (
                <li>
                  <span>근거 쏠림 · {lead.domain}</span>
                  <b>{pct(lead.answers / srcTotal)}%</b>
                </li>
              )}
            </ul>
            {l.names.groups.length > 1 && (
              <p className="hint">
                AI 답변 속 이름:{" "}
                {l.names.groups
                  .slice(0, 5)
                  .map((g) => `${g.base}(${g.names.length})`)
                  .join(" · ")}
                . 같은 브랜드가 여러 이름으로 나뉘면 순위가 흩어져요.
              </p>
            )}
            <p className="todo">
              할 일: 공식 사이트와 공식 채널에 브랜드·제품 이름을 한 가지로
              정리하고, 흔들리는 키워드의 정확한 공식 정보를 확인해요.
            </p>
          </div>
          {l.rivals.length > 0 && (
            <div className="panel t-lilac">
              <h3>함께 추천되는 이름</h3>
              <p className="hint top">우리 브랜드라면 묶음에 더해 같이 봐요.</p>
              <ul className="plain">
                {l.rivals.map((r) => (
                  <li key={r.name}>
                    <Link href={`/search?q=${encodeURIComponent(r.name)}`}>
                      {r.name}
                    </Link>
                    <small>
                      브랜드 {r.with}개와 ·{" "}
                      <Link
                        href={`/search?q=${encodeURIComponent(l.query)}&add=${encodeURIComponent([...(l.added ?? []), r.name].slice(-3).join(","))}`}
                      >
                        묶음에 더하기
                      </Link>
                    </small>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {l.sources.length > 0 && (
            <div className="panel t-mint">
              <h3>근거로 쓰인 사이트</h3>
              <ul className="plain">
                {l.sources.map((s) => (
                  <li key={s.domain}>
                    <span>
                      {s.domain} <small>{typeLabel(s.type)}</small>
                    </span>
                    <small>답변 {s.answers}</small>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}

function Cell({
  c,
  href,
  regionName,
}: {
  c: GridCell;
  href: (slug: string) => string;
  regionName: string;
}) {
  switch (c.state) {
    case "blank":
      return (
        <td className={`cell ${cellTone(c.blank)}`}>
          <Link href={href(c.slug)}>
            {level(c.blank)} <b>{pct(c.blank)}</b>
          </Link>
        </td>
      );
    case "measured":
      return (
        <td className="cell gray">
          <Link href={href(c.slug)}>측정됨 · 보기</Link>
        </td>
      );
    case "unpublished":
      return <td className="cell gray">공개 기준 미달</td>;
    case "sub":
      return (
        <td className="cell gray">
          <Link href={`/search?q=${encodeURIComponent(regionName)}`}>
            시·군·구 {c.count}곳
          </Link>
        </td>
      );
    case "national-only":
      return <td className="cell none">전국만 측정</td>;
    default:
      return <td className="cell none">측정 없음</td>;
  }
}

const cellTone = (b: number | null) => {
  const l = level(b);
  return l === "높음"
    ? "hi"
    : l === "보통"
      ? "mid"
      : l === "낮음"
        ? "lo"
        : "gray";
};

const pctCell = (v: number | null) =>
  v === null ? "–" : `${Math.round(v * 100)}%`;
const shareTone = (v: number | null) =>
  v === null ? "none" : v >= 0.75 ? "lo" : v >= 0.25 ? "mid" : "hi";

/** AI(표면)마다 4주 동안 그 이름을 꼽은 비율. 고른 브랜드 줄은 순위 밖이어도 넣는다. */
function MatrixCard({
  m,
  branch,
  focus,
}: {
  m: Matrix;
  branch: string;
  focus: string | null;
}) {
  const ins = matrixInsight(m, focus);
  return (
    <section className="card matrixcard">
      <h2>
        AI마다 누구를 꼽았나 <small>{branch} · 4주 동안 답변에 넣은 비율</small>
      </h2>
      {ins && (
        <p className="insight">
          <b>{ins.name}</b>
          {ins.missed.length ? (
            <>
              :{" "}
              {ins.picked.length
                ? `${josa(ins.picked.join(", "), "은")} 자주 꼽고, `
                : ""}
              <b className="bad">{josa(ins.missed.join(", "), "은")}</b> 절반
              미만으로 꼽았어요.
            </>
          ) : (
            <>: 측정된 AI가 모두 절반 이상 꼽았어요.</>
          )}
        </p>
      )}
      <div className="scroll">
        <table className="kgrid matrix">
          <thead>
            <tr>
              <th />
              {m.surfaces.map((s) => (
                <th key={s.id}>{s.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {m.rows.map((r) => (
              <tr
                key={r.name}
                className={r.pinned || r.name === focus ? "focus" : ""}
              >
                <th>
                  {r.rank ? `${r.rank}. ` : ""}
                  {r.name}
                </th>
                {r.share.map((v, i) => (
                  <td key={i} className={`cell ${shareTone(v)}`}>
                    {pctCell(v)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">
        절반 이상 꼽으면 초록, 4번에 1번도 안 되면 분홍이에요. AI마다 다르면 그
        이름에 대한 공식 정보가 고르게 닿지 않았다는 신호예요.
      </p>
    </section>
  );
}

export function KeywordView({ l }: { l: KeywordLens }) {
  const n = l.branches.length;
  const hl = l.branches.find((b) => b.highlight)?.highlight ?? null;
  const cellHref = (slug: string) => {
    const [key, region] = slug.split("--");
    return `/questions?cat=${encodeURIComponent(key)}&region=${encodeURIComponent(region)}`;
  };
  return (
    <>
      <section className="lens-head">
        <p className="eyebrow">키워드{l.region ? ` · ${l.region.name}` : ""}</p>
        <h1>
          {n > 1
            ? `'${l.topic}'는 AI 안에서 ${n}갈래로 나뉘어요`
            : `'${l.topic}' 키워드`}
        </h1>
        <p className="lead">
          {n > 1
            ? "같은 말이라도 카테고리마다 AI가 추천하는 이름과 엇갈림이 달라요. 갈래별 순위 변화와 지역별 빈칸을 함께 봐요."
            : "AI가 이 키워드에서 추천하는 순위와 지난주 대비 변화, 지역별 빈칸을 봐요."}
          {hl && (
            <>
              {" "}
              {hl.name}: <b>{hl.rank ? `${hl.rank}위` : "상위 50위 밖"}</b>
            </>
          )}
        </p>
      </section>

      <section className={`branches n${n}`}>
        {l.branches.map((b) => (
          <div key={b.key} className="card branch">
            <h2>
              {b.name}{" "}
              <small>
                {b.brands ? `이름 ${b.brands}개 · ` : ""}질문{" "}
                {b.questions + b.regional}개
              </small>
            </h2>
            <ol className="toplist">
              {b.top.map((t) => (
                <li
                  key={t.name}
                  className={hl && t.name === hl.name ? "me" : ""}
                >
                  <span>
                    {t.rank}. {t.name}
                  </span>
                  <Change n={t.prev === null ? null : t.prev - t.rank} quiet />
                </li>
              ))}
            </ol>
            {!b.top.length && (
              <p className="small muted">
                전국 순위가 없어요(지역 질문만 측정).
              </p>
            )}
            <p className="branch-foot">
              {b.national.n > 0 ? (
                <>
                  전국 질문 {b.national.n}개 빈칸{" "}
                  <Badge blank={b.national.max} /> <b>{pct(b.national.max)}</b>
                  {b.national.worst && (
                    <span className="worst">
                      가장 높은 질문: {b.national.worst}
                    </span>
                  )}
                </>
              ) : (
                <span className="muted">전국 질문 없음</span>
              )}
            </p>
            <Link
              href={`/questions?cat=${encodeURIComponent(b.key)}`}
              className="more"
            >
              질문별 진단 보기
            </Link>
          </div>
        ))}
      </section>

      {l.branches[0]?.matrix && l.branches[0].matrix.rows.length > 0 && (
        <MatrixCard
          m={l.branches[0].matrix}
          branch={l.branches[0].name}
          focus={hl?.name ?? null}
        />
      )}

      <div className="lens-main">
        {l.grid.length === 0 ? (
          <section className="card gridcard">
            <h2>지역 × 갈래 빈칸</h2>
            <p className="small muted">
              이 키워드는 GenRank가 지역 단위로 묻지 않아요(측정 공백). 전국
              질문은 위 &quot;질문별 진단 보기&quot;에서 볼 수 있어요.
            </p>
          </section>
        ) : (
          <section className="card gridcard">
            <h2>
              지역 × 갈래 빈칸{" "}
              <small>칸을 누르면 그 지역 질문의 6개 AI 추천과 출처</small>
            </h2>
            <div className="scroll">
              <table className="kgrid">
                <thead>
                  <tr>
                    <th />
                    {l.branches.map((b) => (
                      <th key={b.key}>{b.name}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {l.grid.map((r) => (
                    <tr key={r.slug} className={r.focus ? "focus" : ""}>
                      <th>{SIDO_SHORT[r.slug] ?? r.name}</th>
                      {r.cells.map((c, i) => (
                        <Cell
                          key={i}
                          c={c}
                          href={cellHref}
                          regionName={r.name}
                        />
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="hint">
              빈칸 점수 = 엇갈림 × 출처 빈약(4주 창). 한 번에 {8}칸까지 바로
              계산하고, 나머지는 &quot;측정됨 · 보기&quot;를 누르면 계산해요.
              &quot;측정 없음&quot;은 답변이 비었다는 뜻이 아니라 GenRank가 그
              지역 단위로 묻지 않는다는 뜻이에요.
            </p>
          </section>
        )}

        <aside className="side">
          <div className="panel t-lilac">
            <h3>지난주 대비 움직인 이름</h3>
            {l.movers.length ? (
              <ul className="plain">
                {l.movers.map((m) => (
                  <li key={`${m.branch}-${m.name}`}>
                    <span>
                      {m.name} <small>{m.branch}</small>
                    </span>
                    <b className={m.to < m.from ? "good" : "bad"}>
                      {m.from}위 → {m.to}위
                    </b>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="small">상위 20위 안에서는 바뀐 이름이 없어요.</p>
            )}
            <p className="hint">
              각 갈래 전국 순위 상위 20위 기준이에요. 이름을 넣으면 그 브랜드가
              걸친 키워드를 모아 보여 줘요.
            </p>
          </div>
        </aside>
      </div>
    </>
  );
}
