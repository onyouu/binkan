import Link from "next/link";

export function Logo() {
  return (
    <Link href="/" className="logo" aria-label="Binkan 홈">
      Bink<span className="hollow">a</span>n
    </Link>
  );
}

export function SearchForm({ defaultValue = "" }: { defaultValue?: string }) {
  // 일반 GET 폼이라 자바스크립트 없이도 동작한다.
  return (
    <form action="/search" method="get" className="search" role="search">
      <label htmlFor="q" className="sr-only">
        검색어
      </label>
      <input
        id="q"
        name="q"
        defaultValue={defaultValue}
        placeholder="예: 치과, 부산 카페, 스타벅스, 강남구"
        maxLength={60}
        required
      />
      <button type="submit">진단</button>
    </form>
  );
}

export function Footer({ week }: { week: string | null }) {
  return (
    <footer className="footer">
      <p>
        <strong>출처: GenRank.com</strong> · GenRank 데이터 기반 자체 분석 · 데이터 기준 주차:{" "}
        {week ? `${week} 주(일요일 시작)` : "확인 중"}
      </p>
      <p className="muted">빈칸은 GenRank.com과 관계없는 독립 프로젝트입니다. 지표 정의는 화면 아래 &lsquo;계산 방법&rsquo;에 있습니다.</p>
    </footer>
  );
}

export function Meter({ label, value, hint }: { label: string; value: number | null; hint: string }) {
  const pct = value === null ? null : Math.round(value * 100);
  return (
    <div className="meter" title={hint}>
      <div className="meter-head">
        <span>{label}</span>
        <b>{pct === null ? "–" : pct}</b>
      </div>
      <div className="bar">
        <i style={{ width: `${pct ?? 0}%` }} />
      </div>
    </div>
  );
}

export function Method() {
  return (
    <section className="method" id="method">
      <h2>계산 방법</h2>
      <dl>
        <dt>엇갈림</dt>
        <dd>
          AI마다 최근 4주 동안 가장 많이 추천한 5개를 모으고, 두 AI씩 짝지어 겹치는 정도(자카드 유사도)를 평균 냅니다.
          후보가 많은 질문은 우연히도 덜 겹치므로, 같은 후보 수에서 무작위로 골랐을 때의 기대 겹침을 정확히 계산해 빼고
          (우연 대비 일치도) 나머지를 엇갈림으로 씁니다. 0이면 AI들이 같은 답을, 100이면 우연 수준 이하로 서로 다른 답을 냅니다.
        </dd>
        <dt>출처 빈약</dt>
        <dd>
          최신 주 답변에서 인용이 없는 답변 비율, 인용이 한 도메인에 쏠린 정도(허핀달 지수), 서로 다른 도메인이 20개에 못
          미치는 정도를 평균 냅니다.
        </dd>
        <dt>빈칸 점수</dt>
        <dd>엇갈림 × 출처 빈약. 둘 다 높을 때만 높습니다. 50 이상 높음, 25 이상 보통.</dd>
        <dt>측정 공백</dt>
        <dd>
          GenRank가 아직 측정하지 않거나 공개 기준에 못 미친 곳입니다. AI 답이 비어 있다는 뜻이 아니므로 따로 표시합니다.
        </dd>
      </dl>
    </section>
  );
}
