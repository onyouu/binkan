"""시·도 경계 GeoJSON을 홈 지도용 SVG 경로로 바꾼다.

원본: southkorea/southkorea-maps의 KOSTAT 2013 시·도 경계(간략화본)
https://github.com/southkorea/southkorea-maps (KOSTAT: Free to share or remix)

사용: python scripts/build_map.py skorea_provinces_geo_simple.json web/data/korea-sido.json
"""
import json
import math
import sys

SLUG = {
    "11": "seoul", "21": "busan", "22": "daegu", "23": "incheon", "24": "gwangju",
    "25": "daejeon", "26": "ulsan", "29": "sejong", "31": "gyeonggi", "32": "gangwon",
    "33": "chungbuk", "34": "chungnam", "35": "jeonbuk", "36": "jeonnam",
    "37": "gyeongbuk", "38": "gyeongnam", "39": "jeju",
}
WIDTH = 400
JEJU_SHIFT = 0.55  # 위도(도)
MIN_STEP = 0.9  # 이보다 가까운 점은 건너뛴다(px)
MIN_AREA = 0.012  # 이보다 작은 섬은 뺀다(경위도² 기준)


def rings(geom):
    if geom["type"] == "Polygon":
        return [geom["coordinates"][0]]
    return [p[0] for p in geom["coordinates"]]


def ring_area(r):
    return 0.5 * abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(r, r[1:] + r[:1])))


def inside(pt, poly):
    x, y = pt
    hit = False
    for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]):
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
            hit = not hit
    return hit


def edge_dist(pt, poly):
    best = float("inf")
    for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]):
        dx, dy = x2 - x1, y2 - y1
        t = 0.0 if dx == dy == 0 else max(0.0, min(1.0, ((pt[0] - x1) * dx + (pt[1] - y1) * dy) / (dx * dx + dy * dy)))
        best = min(best, math.dist(pt, (x1 + t * dx, y1 + t * dy)))
    return best


def label_point(poly, step=2.0):
    """다각형 안에서 경계와 가장 먼 점(라벨이 이웃 지역 위에 놓이지 않게)."""
    xs, ys = [p[0] for p in poly], [p[1] for p in poly]
    best, where = -1.0, (sum(xs) / len(xs), sum(ys) / len(ys))
    y = min(ys)
    while y <= max(ys):
        x = min(xs)
        while x <= max(xs):
            if inside((x, y), poly):
                d = edge_dist((x, y), poly)
                if d > best:
                    best, where = d, (x, y)
            x += step
        y += step
    return where


def main(src, dst):
    feats = json.load(open(src, encoding="utf-8"))["features"]
    for f in feats:
        f["rings"] = [r for r in rings(f["geometry"]) if ring_area(r) >= MIN_AREA]
        if f["properties"]["code"] == "39":  # 제주는 화면을 줄이려고 북쪽으로 당겨 그린다
            f["rings"] = [[(x, y + JEJU_SHIFT) for x, y in r] for r in f["rings"]]
    pts = [pt for f in feats for r in f["rings"] for pt in r]
    lat0 = sum(p[1] for p in pts) / len(pts)
    k = math.cos(math.radians(lat0))
    xs = [p[0] * k for p in pts]
    ys = [-p[1] for p in pts]
    x0, y0 = min(xs), min(ys)
    scale = WIDTH / (max(xs) - x0)
    height = round((max(ys) - y0) * scale)

    def proj(p):
        return ((p[0] * k - x0) * scale, (-p[1] - y0) * scale)

    out = []
    for f in feats:
        code = f["properties"]["code"]
        parts, cx, cy, best = [], 0.0, 0.0, 0.0
        for r in f["rings"]:
            xy = [proj(p) for p in r]
            area = ring_area(xy)
            kept = [xy[0]]
            for p in xy[1:]:
                if math.dist(p, kept[-1]) >= MIN_STEP:
                    kept.append(p)
            if len(kept) < 3:
                continue
            parts.append("M" + "L".join(f"{x:.1f},{y:.1f}" for x, y in kept) + "Z")
            if area > best:
                best = area
                cx, cy = label_point(kept)
        out.append({"slug": SLUG[code], "d": "".join(parts), "cx": round(cx, 1), "cy": round(cy, 1)})
    json.dump({"width": WIDTH, "height": height, "regions": out}, open(dst, "w", encoding="utf-8"), ensure_ascii=False)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
