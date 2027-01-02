#!/usr/bin/env python3
"""Reduce an OpenStreetMap Overpass extract to the compact Valencia 3D scene.

Input: Overpass JSON with way geometry and tags (`out tags geom`).
Output: production-snapshot/valencia/ciudad-3d.json

The scene is centered on the tower above the south end of the Jardín del Turia.
Coordinates remain in metres so the view keeps real city scale.
"""

from __future__ import annotations

import json
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "production-snapshot" / "valencia" / "ciudad-3d.json"
ORIGIN_LAT = 39.4465
ORIGIN_LON = -0.3500
METRES_PER_LAT = 111_132.0
METRES_PER_LON = 111_320.0 * math.cos(math.radians(ORIGIN_LAT))
MAX_RADIUS = 4_250.0
LANDMARK_EXCLUSIONS = [
    (39.45515, -0.3522, 370),  # Ciutat de les Arts complex and its reflecting basins
    (39.4538, -0.3492, 115),   # Assut de l'Or bridge
    (39.47545, -0.37555, 42),  # Cathedral / Miguelete
    (39.4720, -0.3782, 65),    # Central Market
    (39.47842, -0.37644, 75),  # Serranos towers
    (ORIGIN_LAT, ORIGIN_LON, 50),  # office tower
]
LANDMARK_XZ = [( (lon - ORIGIN_LON) * METRES_PER_LON,
                 (ORIGIN_LAT - lat) * METRES_PER_LAT, radius)
               for lat, lon, radius in LANDMARK_EXCLUSIONS]


def point(node: dict) -> tuple[float, float]:
    return ((node["lon"] - ORIGIN_LON) * METRES_PER_LON,
            (ORIGIN_LAT - node["lat"]) * METRES_PER_LAT)


def area(poly: list[tuple[float, float]]) -> float:
    return abs(sum(poly[i][0] * poly[(i + 1) % len(poly)][1]
                   - poly[(i + 1) % len(poly)][0] * poly[i][1]
                   for i in range(len(poly))) * 0.5) if len(poly) >= 3 else 0.0


def simplify(points: list[tuple[float, float]], tolerance: float) -> list[tuple[float, float]]:
    """Radial prefilter plus Ramer-Douglas-Peucker for compact block outlines."""
    if len(points) < 4:
        return points
    kept = [points[0]]
    for p in points[1:-1]:
        if math.dist(p, kept[-1]) >= tolerance:
            kept.append(p)
    kept.append(points[-1])
    if len(kept) <= 4:
        return kept

    def rdp(items: list[tuple[float, float]]) -> list[tuple[float, float]]:
        a, b = items[0], items[-1]
        dx, dz = b[0] - a[0], b[1] - a[1]
        denom = dx * dx + dz * dz
        best, index = -1.0, -1
        for i, p in enumerate(items[1:-1], 1):
            if denom:
                t = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / denom))
                d = math.dist(p, (a[0] + t * dx, a[1] + t * dz))
            else:
                d = math.dist(p, a)
            if d > best:
                best, index = d, i
        if best > tolerance and index > 0:
            return rdp(items[:index + 1])[:-1] + rdp(items[index:])
        return [a, b]

    out = rdp(kept)
    if len(out) > 40:
        stride = math.ceil(len(out) / 40)
        out = out[::stride]
    return out


def closed_way(element: dict) -> list[tuple[float, float]] | None:
    geom = element.get("geometry") or []
    if len(geom) < 4 or geom[0].get("lat") != geom[-1].get("lat") or geom[0].get("lon") != geom[-1].get("lon"):
        return None
    return [point(p) for p in geom[:-1]]


def within(poly: list[tuple[float, float]], radius: float = MAX_RADIUS) -> bool:
    if not poly:
        return False
    cx = sum(p[0] for p in poly) / len(poly)
    cz = sum(p[1] for p in poly) / len(poly)
    return cx * cx + cz * cz <= radius * radius


def at_landmark(poly: list[tuple[float, float]]) -> bool:
    cx = sum(p[0] for p in poly) / len(poly)
    cz = sum(p[1] for p in poly) / len(poly)
    return any((cx - x) ** 2 + (cz - z) ** 2 < radius ** 2 for x, z, radius in LANDMARK_XZ)


def height_for(tags: dict, way_id: int) -> float:
    height = re.search(r"\d+(?:[.,]\d+)?", tags.get("height", ""))
    if height:
        return max(3.0, min(260.0, float(height.group().replace(",", "."))))
    levels = re.search(r"\d+(?:[.,]\d+)?", tags.get("building:levels", ""))
    if levels:
        return max(3.0, min(220.0, float(levels.group().replace(",", ".")) * 3.05))
    kind = tags.get("building", "")
    base = {
        "house": 7.0, "detached": 7.0, "terrace": 9.0, "apartments": 17.0,
        "residential": 12.5, "commercial": 17.0, "office": 20.0,
        "industrial": 10.0, "warehouse": 9.0, "retail": 9.0,
        "church": 22.0, "cathedral": 38.0, "school": 12.0,
        "hotel": 25.0, "hospital": 22.0, "garage": 3.3, "garages": 3.3,
    }.get(kind, 10.0)
    # Stable variation prevents a field of same-height procedural blocks.
    jitter = ((way_id * 2_654_435_761) & 0xFFFF) / 0xFFFF
    return round(max(3.0, min(55.0, base * (0.78 + jitter * 0.48))), 1)


def main(source: Path) -> None:
    raw = json.loads(source.read_text(encoding="utf-8"))
    buildings: list[list] = []
    roads: list[list] = []
    parks: list[list] = []
    water: list[list] = []
    seen: set[int] = set()

    for element in raw.get("elements", []):
        if element.get("type") != "way" or element["id"] in seen:
            continue
        seen.add(element["id"])
        tags = element.get("tags", {})
        poly = closed_way(element)
        hw = tags.get("highway")

        if "building" in tags and poly:
            size = area(poly)
            center = (sum(p[0] for p in poly) / len(poly), sum(p[1] for p in poly) / len(poly))
            dist = math.hypot(*center)
            minimum_area = 50 if dist < 2_000 else 110 if dist < 3_000 else 250
            if size >= minimum_area and within(poly) and not at_landmark(poly):
                poly = simplify(poly, 0.65 if dist < 2_000 else 1.4 if dist < 3_000 else 2.4)
                buildings.append([[[round(x, 1), round(z, 1)] for x, z in poly],
                                  height_for(tags, element["id"]),
                                  1 if tags.get("building") in {"glass", "office", "commercial"} else 0])
            continue

        if hw:
            geom = element.get("geometry") or []
            if len(geom) >= 2:
                line = [point(p) for p in geom]
                if within(line, 4_400):
                    code = {"motorway": 6, "trunk": 6, "primary": 5, "secondary": 4,
                            "tertiary": 3, "residential": 2, "living_street": 2,
                            "pedestrian": 1, "cycleway": 1, "footway": 0,
                            "service": 0}.get(hw, 1)
                    roads.append([code, 1 if tags.get("bridge") == "yes" else 0,
                                  [[round(x, 1), round(z, 1)] for x, z in line]])
            continue

        if not poly:
            continue
        landuse, leisure, natural = tags.get("landuse", ""), tags.get("leisure", ""), tags.get("natural", "")
        is_water = natural == "water" or tags.get("water") in {"lake", "pond", "basin"} or landuse == "basin"
        is_green = leisure in {"park", "garden", "recreation_ground"} or landuse in {
            "grass", "forest", "meadow", "recreation_ground", "village_green", "orchard"} or natural in {"wood", "grassland"}
        if is_water or is_green:
            size = area(poly)
            if size >= (90 if is_water else 170) and within(poly):
                poly = simplify(poly, 1.25 if size < 20_000 else 3.0)
                target = water if is_water else parks
                target.append([[[round(x, 1), round(z, 1)] for x, z in poly],
                               1 if leisure in {"park", "garden", "recreation_ground"} else 0])

    result = {"origin": [ORIGIN_LAT, ORIGIN_LON], "b": buildings, "r": roads, "p": parks, "w": water}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(result, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print(f"{OUT}: {len(buildings)} buildings, {len(roads)} roads, {len(parks)} green areas, {len(water)} water features")
    print(f"{OUT.stat().st_size / 1_000_000:.2f} MB")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python scripts/build_valencia_city.py <overpass-city.json>")
    main(Path(sys.argv[1]))
