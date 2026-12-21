import type { Metadata } from "next";
import Link from "next/link";
import { diagnose, errorMessage } from "@/lib/diagnose";
import { EXAMPLES } from "@/lib/examples";
import { api } from "@/lib/genrank";
import { level } from "@/lib/metrics";
import { savedDiagnosis } from "@/lib/snapshot";
import { typeLabel, type Diagnosis } from "@/lib/view";
import { KoreaMap } from "../map";
import { Chips, Delta, delta, Footer, Header, Icon, pct, Quadrant, QuestionCard } from "../ui";

type Props = { searchParams: Promise<{ q?: string; open?: string }> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { q } = await searchParams;
  return { title: q ? `${q} 진단 · 빈칸` : "진단 · 빈칸" };
}

function summary(d: Diagnosis) {
  const hi = (qs: Diagnosis["questions"]) => qs.filter((q) => level(q.blank) === "높음").length;
  const local = d.questions.filter((q) => q.regional);
  const national = d.questions.filter((q) => !q.regional);
  if (local.length && national.length) {
    return (
      <>
        {d.region?.name} 질문 {local.length}개 · 전국 공통 질문 {national.length}개 · 빈칸 높음 지역 <b>{hi(local)}</b>개, 전국{" "}
        <b>{hi(national)}</b>개
      </>
    );
  }
  return (
    <>
      질문 {d.questions.length}개 · 빈칸 높음 <b>{hi(d.questions)}</b>개
    </>
  );
}

function Lead({ d }: { d: Diagnosis }) {
  const where = [d.region?.name, d.category?.name, d.brand?.name].filter(Boolean).join(" · ");
  return (
    <section className="lens-head">
      <p className="eyebrow">
        {d.kind === "brand" ? "브랜드" : d.kind === "region" ? "지역" : "주제"}
        {where && ` · ${where}`}
      </p>
      <h1>{d.query}</h1>
      {d.questions.length > 0 && <p className="lead">{summary(d)}</p>}
    </section>
  );
}

function BrandPanel({ d }: { d: Diagnosis }) {
  const b = d.brand!;
  const shaky = d.questions.filter((q) => q.brandShaky);
  const maxAns = Math.max(1, ...b.sources.map((s) => s.answers));
  return (
    <section className="panels">
      <div className="panel t-mint">
        <h3>순위에 오른 주제</h3>
        <ul className="plain">
          {b.ranks.map((r) => (
            <li key={r.key}>
              <span>{r.name}</span>
              <b>
                {r.rank}위 <small>/ {r.total}</small>
              </b>
            </li>
          ))}
        </ul>
        {b.rivals.length > 0 && <p className="hint">함께 나오는 이름: {b.rivals.slice(0, 4).join(", ")}</p>}
      </div>
      <div className="panel t-pink">
        <h3>흔들리는 자리</h3>
        {shaky.length ? (
          <ul className="plain">
            {shaky.map((q) => (
              <li key={q.slug}>
                <a href={`/search?q=${encodeURIComponent(d.query)}&open=${q.slug}#${q.slug}`}>{q.text}</a>
                <span className="dots" aria-label="AI별 4주 언급">
                  {q.surfaces.map((s) => {
                    const m = s.brand?.mentions ?? 0;
                    return (
                      <i
                        key={s.modelId}
                        title={`${s.name} 4주 중 ${m}번`}
                        className={`dot t-${m >= 3 ? "mint" : m >= 1 ? "cream" : "gray"}`}
                      />
                    );
                  })}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="small">없어요</p>
        )}
        <p className="hint dots-legend">
          점 하나가 AI 하나, 4주 중 이 브랜드를 꼽은 횟수예요. <i className="dot t-mint" /> 3~4번 <i className="dot t-cream" /> 1~2번{" "}
          <i className="dot t-gray" /> 0번
        </p>
      </div>
      <div className="panel t-lilac">
        <h3>근거로 쓰인 사이트</h3>
        <ul className="plain bars">
          {b.sources.map((s) => (
            <li key={s.domain}>
              <span>
                {s.domain} <small>{typeLabel(s.type)}</small>
              </span>
              <i style={{ width: `${(s.answers / maxAns) * 100}%` }} />
            </li>
          ))}
        </ul>
        <p className="hint">
          {b.officialCited === null
            ? "공식 사이트 정보 없음"
            : b.officialCited
              ? `공식 사이트(${b.website}) 인용됨`
              : `공식 사이트(${b.website})는 상위 근거에 없어요`}
        </p>
      </div>
    </section>
  );
}

function RegionPanel({ d }: { d: Diagnosis }) {
  const r = d.regionLens!;
  return (
    <section className="region-lens">
      {d.region?.sido && <KoreaMap highlight={d.region.sido} small />}
      <div className="stats">
        <div className="stat t-mint">
          <span>측정 주제</span>
          <b>{r.measured}</b>
        </div>
        <div className="stat t-orange">
          <span>공개 기준 미달</span>
          <b>{r.unpublished}</b>
        </div>
        <div className="stat t-purple">
          <span>공공기관 출처</span>
          <b>{pct(r.publicShare)}%</b>
          <small>살펴본 질문의 인용 기준</small>
        </div>
        <div className="stat t-pink">
          <span>평균 빈칸</span>
          <b>{pct(r.avgBlank)}</b>
          <small>살펴본 질문 {d.questions.length}개 기준</small>
        </div>
      </div>
    </section>
  );
}

function WeekTable({ d }: { d: Diagnosis }) {
  const rows = d.questions.filter((q) => q.weekly && (q.weekly.now !== null || q.weekly.prev !== null));
  if (!rows.length) return null;
  return (
    <section className="weektable">
      <h2>
        지난주와 비교 <small>질문 {rows.length}개, 한 주치 답변 기준</small>
      </h2>
      <table>
        <thead>
          <tr>
            <th>질문</th>
            <th>{rows[0].weekly!.prevWeek.slice(5)} 주</th>
            <th>{rows[0].weekly!.week.slice(5)} 주</th>
            <th>변화</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((q) => {
            const v = delta(q.weekly!);
            return (
              <tr key={q.slug}>
                <td>
                  <Link href={`/search?q=${encodeURIComponent(d.query)}&open=${q.slug}#${q.slug}`}>{q.text}</Link>
                </td>
                <td>{pct(q.weekly!.prev)}</td>
                <td>{pct(q.weekly!.now)}</td>
                <td>{v === null ? "–" : <Delta v={v} />}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="hint">4주 점수와 같은 산식을 한 주치 답변에만 적용했어요. 표본이 작아 주마다 크게 흔들릴 수 있어요.</p>
    </section>
  );
}

function QuadFor({ d }: { d: Diagnosis }) {
  const pts = d.questions
    .filter((q) => q.d && q.s)
    .map((q) => ({
      slug: q.slug,
      text: q.text,
      x: q.s!.S,
      y: q.d!.Dprime,
      blank: q.blank,
      href: `/search?q=${encodeURIComponent(d.query)}&open=${q.slug}#${q.slug}`,
    }));
  if (pts.length < 2) return null;
  return (
    <section className="quad-wrap">
      <h2>
        한눈에 보기 <small>살펴본 질문 {pts.length}개</small>
      </h2>
      <Quadrant points={pts} />
    </section>
  );
}

function Questions({ d, open }: { d: Diagnosis; open: string | null }) {
  const local = d.questions.filter((x) => x.regional);
  const national = d.questions.filter((x) => !x.regional);
  // 링크로 고른 질문이 있으면 그것을, 없으면 첫 질문을 펼친다
  const first = open && d.questions.some((x) => x.slug === open) ? open : (local[0] ?? national[0])?.slug;
  const brand = d.brand?.name ?? null;
  const groups = [
    { key: "local", title: `${d.region?.name ?? "지역"} 질문`, items: local },
    { key: "national", title: local.length ? "전국 공통 질문" : "질문", items: national },
  ].filter((g) => g.items.length);
  return (
    <>
      {groups.map((g) => (
        <section key={g.key} className="questions">
          <h2>
            {g.title} <small>빈칸 점수 순</small>
          </h2>
          {g.key === "national" && local.length > 0 && <p className="hint">지역을 나누지 않고 전국 기준으로 묻는 질문이에요.</p>}
          {g.items.map((qv) => (
            <QuestionCard key={qv.slug} q={qv} brand={brand} open={qv.slug === first} scope={local.length > 0} />
          ))}
        </section>
      ))}
    </>
  );
}

export default async function SearchPage({ searchParams }: Props) {
  const { q = "", open } = await searchParams;
  let d: Diagnosis | null = null;
  let err: string | null = null;
  if (q.trim()) {
    try {
      d = await diagnose(q);
    } catch (e) {
      err = errorMessage(e);
      d = savedDiagnosis(q);
    }
  }
  const week = d?.weekStart ?? (await api.latestWeek().catch(() => null));

  return (
    <main className="wrap">
      <Header q={q} />

      {!q.trim() && (
        <section className="empty-state">
          <p>무엇을 진단해 볼까요?</p>
          <Chips items={EXAMPLES} />
        </section>
      )}

      {err && (
        <div className="notice soft">
          <Icon name="info" />
          <div>
            <p>{d?.savedAt ? `지금은 새로 불러올 수 없어서 ${d.savedAt} 주에 저장해 둔 결과를 보여 드려요.` : err}</p>
            {!d && <Chips items={EXAMPLES} />}
          </div>
        </div>
      )}
      {d?.notice && (
        <div className="notice">
          <Icon name="info" />
          <div>
            <p>{d.notice}</p>
            {d.kind === "none" && <Chips items={EXAMPLES} />}
            {d.actions && (
              <p className="chips">
                {d.actions.map((a) => (
                  <Link key={a.href} href={a.href} className="chip">
                    {a.label}
                  </Link>
                ))}
              </p>
            )}
          </div>
        </div>
      )}

      {d && (d.questions.length > 0 || d.children.length > 0) && <Lead d={d} />}
      {d?.kind === "brand" && d.brand && <BrandPanel d={d} />}
      {d?.kind === "region" && d.regionLens && <RegionPanel d={d} />}

      {d && d.children.length > 0 && (
        <section className="children">
          {d.region?.sido && !d.regionLens && <KoreaMap highlight={d.region.sido} small />}
          <h2>{d.region?.name}의 시·군·구</h2>
          <p className="chips">
            {d.children.map((c) => (
              <Link key={c.slug} href={`/search?q=${encodeURIComponent(c.name)}`} className="chip">
                {c.name} <small>{c.topics}</small>
              </Link>
            ))}
          </p>
        </section>
      )}

      {d && d.gaps.length > 0 && (
        <details className="gaps">
          <summary>측정 공백 {d.gaps.length}건</summary>
          <ul>
            {d.gaps.map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
        </details>
      )}

      {d && d.questions.length > 0 && (
        <>
          <QuadFor d={d} />
          <WeekTable d={d} />
          <Questions d={d} open={open ?? null} />
        </>
      )}

      <Footer week={week} />
    </main>
  );
}
