import type { Metadata } from "next";
import Link from "next/link";
import { diagnose, errorMessage } from "@/lib/diagnose";
import { EXAMPLES } from "@/lib/examples";
import { api } from "@/lib/genrank";
import { BLANK_HIGH } from "@/lib/metrics";
import { savedDiagnosis } from "@/lib/snapshot";
import { typeLabel, type Diagnosis } from "@/lib/view";
import { Chips, Footer, Header, Icon, pct, QuestionCard } from "../ui";

type Props = { searchParams: Promise<{ q?: string }> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { q } = await searchParams;
  return { title: q ? `${q} 진단 · 빈칸` : "진단 · 빈칸" };
}

function Lead({ d }: { d: Diagnosis }) {
  const top = d.questions.find((q) => !q.regional) ?? d.questions[0];
  const where = [d.region?.name, d.category?.name, d.brand?.name].filter(Boolean).join(" · ");
  const hi = d.questions.filter((q) => (q.blank ?? 0) >= BLANK_HIGH).length;
  return (
    <section className="lens-head">
      <p className="eyebrow">
        {d.kind === "brand" ? "브랜드 진단" : d.kind === "region" ? "지역 진단" : "주제 진단"}
        {where && ` · ${where}`}
      </p>
      <h1>{d.query}</h1>
      {!top && d.children.length > 0 && (
        <p className="lead">이 지역은 시·군·구 {d.children.length}곳으로 나눠 측정해요. 아래에서 한 곳을 골라 보세요.</p>
      )}
      {top && (
        <p className="lead">
          질문 {d.questions.length}개를 살펴봤어요. 빈칸이 높은 질문은 {hi}개예요.{" "}
          {top.agreed.length
            ? `"${top.text}"에서는 AI 절반 이상이 ${top.agreed.length}곳을 함께 꼽았어요.`
            : `"${top.text}"에서는 AI들이 함께 꼽은 곳이 한 곳도 없어요.`}
        </p>
      )}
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
        {b.rivals.length > 0 && <p className="small muted">함께 자주 나오는 이름: {b.rivals.join(", ")}</p>}
      </div>
      <div className="panel t-pink">
        <h3>흔들리는 자리</h3>
        {shaky.length ? (
          <ul className="plain">
            {shaky.map((q) => (
              <li key={q.slug}>
                <a href={`#${q.slug}`}>{q.text}</a>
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
          <p className="small">AI마다 크게 다르게 나오는 질문은 없어요.</p>
        )}
        <p className="small muted">어떤 AI는 4주 내내 꼽고 어떤 AI는 거의 꼽지 않는 질문이에요. 점 하나가 AI 한 곳이에요.</p>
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
        <p className="small">
          {b.officialCited === null
            ? "공식 사이트 주소가 등록되어 있지 않아 공식 사이트가 인용되는지는 알 수 없어요."
            : b.officialCited
              ? `공식 사이트(${b.website})가 근거로 쓰이고 있어요.`
              : `공식 사이트(${b.website})는 근거 상위 사이트에 없어요. 공식 정보가 정확한지 먼저 확인하세요.`}
        </p>
      </div>
    </section>
  );
}

function RegionPanel({ d }: { d: Diagnosis }) {
  const r = d.regionLens!;
  return (
    <section className="stats">
      <div className="stat t-mint">
        <span>측정하는 주제</span>
        <b>{r.measured}</b>
      </div>
      <div className="stat t-orange">
        <span>공개 기준 미달</span>
        <b>{r.unpublished}</b>
      </div>
      <div className="stat t-purple">
        <span>공공기관 출처 비율</span>
        <b>{pct(r.publicShare)}%</b>
      </div>
      <div className="stat t-pink">
        <span>평균 빈칸 점수</span>
        <b>{pct(r.avgBlank)}</b>
      </div>
      <p className="small muted span-all">
        측정하는 주제 {r.measured}개 가운데 {d.questions.length}개를 살펴봤어요. 공공기관 출처 비율은 AI 답변의 인용 가운데 공공기관
        사이트가 차지하는 몫이에요.
      </p>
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
      d = savedDiagnosis(q);
    }
  }
  const week = d?.weekStart ?? (await api.latestWeek().catch(() => null));

  return (
    <main className="wrap">
      <Header q={q} />

      {!q.trim() && (
        <section className="empty-state">
          <p>무엇을 진단해 볼까요? 아래 예시를 눌러 봐도 좋아요.</p>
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
          </div>
        </div>
      )}

      {d && (d.questions.length > 0 || d.children.length > 0) && <Lead d={d} />}
      {d?.kind === "brand" && d.brand && <BrandPanel d={d} />}
      {d?.kind === "region" && d.regionLens && <RegionPanel d={d} />}

      {d && d.children.length > 0 && (
        <section className="children">
          <h2>{d.region?.name}의 시·군·구</h2>
          <p className="chips">
            {d.children.map((c) => (
              <Link key={c.slug} href={`/search?q=${encodeURIComponent(c.name)}`} className="chip">
                <Icon name="pin" size={14} /> {c.name} <small>주제 {c.topics}</small>
              </Link>
            ))}
          </p>
        </section>
      )}

      {d && d.gaps.length > 0 && (
        <section className="gaps">
          <h2>측정 공백</h2>
          <p className="small muted">AI의 답이 비어 있다는 뜻이 아니라, 아직 측정하지 않았거나 공개 기준에 못 미친 곳이에요.</p>
          <ul>
            {d.gaps.map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
        </section>
      )}

      {d && d.questions.length > 0 && (
        <section className="questions">
          <h2>질문별 진단</h2>
          <p className="sub">
            {d.questions.some((x) => x.regional) ? "지역 질문을 먼저, " : ""}빈칸 점수가 높은 순서예요. 카드를 누르면 펼쳐져요.
          </p>
          {d.questions.map((qv, i) => (
            <QuestionCard key={qv.slug} q={qv} brand={d!.brand?.name ?? null} open={i === 0} />
          ))}
        </section>
      )}

      <Footer week={week} />
    </main>
  );
}
