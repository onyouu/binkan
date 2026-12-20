// 시·도 경계 지도. 경계: KOSTAT 2013 시·도 경계(southkorea/southkorea-maps), scripts/build_map.py로 SVG 경로로 바꿈.
import geo from "../data/korea-sido.json";

export const SIDO_SHORT: Record<string, string> = {
  seoul: "서울", busan: "부산", daegu: "대구", incheon: "인천", gwangju: "광주", daejeon: "대전",
  ulsan: "울산", sejong: "세종", gyeonggi: "경기", gangwon: "강원", chungbuk: "충북", chungnam: "충남",
  jeonbuk: "전북", jeonnam: "전남", gyeongbuk: "경북", gyeongnam: "경남", jeju: "제주",
};

// 작은 광역시 이름이 겹치지 않게 옮기는 값(px)
const NUDGE: Record<string, [number, number]> = {
  seoul: [2, 2], incheon: [-16, 8], sejong: [-14, -2], daejeon: [10, 8], gwangju: [-6, 2],
  daegu: [0, 0], ulsan: [10, 0], busan: [8, 8], gyeonggi: [22, 26], chungnam: [-6, 0],
};

export function KoreaMap({
  values = {},
  highlight,
  small = false,
}: {
  values?: Record<string, number>;
  highlight?: string | null;
  small?: boolean;
}) {
  const max = Math.max(1, ...Object.values(values));
  return (
    <svg
      className={small ? "kmap small" : "kmap"}
      viewBox={`0 0 ${geo.width} ${geo.height}`}
      role="img"
      aria-label="시·도 지도"
    >
      {geo.regions.map((r) => {
        const v = values[r.slug] ?? 0;
        const name = SIDO_SHORT[r.slug];
        const on = highlight ? r.slug === highlight : v > 0;
        const a = highlight ? (on ? 0.85 : 0.08) : 0.1 + 0.75 * Math.sqrt(v / max);
        const [dx, dy] = small ? [0, 0] : NUDGE[r.slug] ?? [0, 0];
        const shape = (
          <>
            <title>{values[r.slug] !== undefined ? `${name} 측정 주제 ${v}개` : name}</title>
            <path d={r.d} style={{ ["--a" as string]: a }} className={on ? "on" : undefined} />
            {!small && (
              <text x={r.cx + dx} y={r.cy + dy} textAnchor="middle">
                {name}
              </text>
            )}
          </>
        );
        return small ? (
          <g key={r.slug}>{shape}</g>
        ) : (
          <a key={r.slug} href={`/search?q=${encodeURIComponent(name)}`} className="kmap-area">
            {shape}
          </a>
        );
      })}
    </svg>
  );
}
