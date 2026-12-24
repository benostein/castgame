#!/usr/bin/env python3
"""Builds the world map from Natural Earth's 1:50m countries (public domain).

It's flattened, and the coasts are worn smooth, so the countries look like pieces of a game rather than a
survey. Countries share the lines between them, so a border is only there once and there's never a gap along
it. Get the countries with
`npm pack world-atlas@2.0.2` and unpack it.

  python3 -I tools/build_world.py path/to/package

Look at it afterwards at /dev/map.html on the dev server.
"""
import heapq
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web/shared/map/world.js"
# The same again for the engine, which says whether a pin's in a country.
ENGINE = ROOT / "engine/src/main/resources/map/world.json"

# The map is Mercator, so countries are the shape people know them by and a circle round a place is still a
# circle. It's this many units across. projection.js has these too, and the web tests check that they put
# places in the same spot.
WIDTH = 10_000
WEST = -168.5   # in the Bering Strait, so nothing much is cut in two
NORTH = 84.0
SOUTH = -57.0

WORN = 30       # how small a bump has to be to go, in square units
SPECK = 40      # islands smaller than this go too, unless they're all there is of a country
FAMOUS = [(-109.34, -27.12), (73.41, 3.26)]   # or Far Flung asks where they are: Easter Island and the Maldives

LEAVE_OUT = {"Antarctica"}

# Natural Earth draws who controls a place. This is a family game, so these go the way the UN has them.
JOIN = {"N. Cyprus": "Cyprus", "Somaliland": "Somalia"}
SAHARA_NORTH = 27.6667   # where Western Sahara meets Morocco

# Natural Earth's names are cut short to fit on a map. These are what people call them.
CALLED = {
    "Antigua and Barb.": "Antigua and Barbuda", "Bosnia and Herz.": "Bosnia and Herzegovina", "Cabo Verde": "Cape Verde",
    "Central African Rep.": "Central African Republic", "Congo": "Republic of the Congo", "Côte d'Ivoire": "Ivory Coast",
    "Dem. Rep. Congo": "Democratic Republic of the Congo", "Dominican Rep.": "Dominican Republic", "Eq. Guinea": "Equatorial Guinea",
    "Macedonia": "North Macedonia", "Marshall Is.": "Marshall Islands", "S. Sudan": "South Sudan", "Solomon Is.": "Solomon Islands",
    "St. Kitts and Nevis": "Saint Kitts and Nevis", "St. Vin. and Gren.": "Saint Vincent and the Grenadines",
    "São Tomé and Principe": "São Tomé and Príncipe", "United States of America": "United States", "Vatican": "Vatican City",
    "W. Sahara": "Western Sahara", "eSwatini": "Eswatini",
}


def flat(lon, lat):
    up = lambda to: math.log(math.tan(math.pi / 4 + math.radians(to) / 2))
    return (lon - WEST) / 360 * WIDTH, (up(NORTH) - up(lat)) / (2 * math.pi) * WIDTH


def decode(topology):
    (kx, ky), (dx, dy) = topology["transform"]["scale"], topology["transform"]["translate"]
    lines = []
    for arc in topology["arcs"]:
        x = y = 0
        line = []
        for ax, ay in arc:
            x, y = x + ax, y + ay
            line.append((x * kx + dx, y * ky + dy))
        lines.append(line)
    return lines


def unwrapped(line):
    """In one piece, on this side of the map's edge, for a line that crosses the date line."""
    out = [line[0]]
    for lon, lat in line[1:]:
        lon += 360 * round((out[-1][0] - lon) / 360)
        out.append((lon, lat))
    middle = sum(lon for lon, _ in out) / len(out)
    turn = -360 * math.floor((middle - WEST) / 360)
    return [(lon + turn, lat) for lon, lat in out]


def same(a, b):
    return abs((a[0] - b[0] + 180) % 360 - 180) < 1e-6 and abs(a[1] - b[1]) < 1e-6


class World:
    """Lines by number, and countries as rings of them. ~n is line n backwards, as in TopoJSON."""

    def __init__(self, topology):
        self.lines = decode(topology)
        self.countries = {}
        for g in topology["objects"]["countries"]["geometries"]:
            shapes = {"MultiPolygon": g["arcs"], "Polygon": [g["arcs"]]}[g["type"]]
            self.countries[g["properties"]["name"]] = [ring for shape in shapes for ring in shape]

    def ends(self, i):
        line = self.lines[i if i >= 0 else ~i]
        return (line[0], line[-1]) if i >= 0 else (line[-1], line[0])

    def points(self, ring):
        out = []
        for i in ring:
            line = self.lines[i] if i >= 0 else self.lines[~i][::-1]
            out += line[:-1]
        return out

    def join(self, rings):
        """These rings as one shape: a line two of them share goes, and what's left is put back together."""
        left = [i for ring in rings for i in ring]
        left = [i for i in left if ~i not in left]
        out = []
        while left:
            ring = [left.pop(0)]
            while not same(self.ends(ring[-1])[1], self.ends(ring[0])[0]):
                after = next((i for i in left if same(self.ends(i)[0], self.ends(ring[-1])[1])), None)
                if after is None:
                    sys.exit("A shape doesn't close up")
                left.remove(after)
                ring.append(after)
            out.append(ring)
        return out

    def fix_borders(self):
        for part, whole in JOIN.items():
            self.countries[whole] = self.join(self.countries[whole] + self.countries.pop(part))

        # Crimea is a shape of its own in Russia, which shares a line with Ukraine.
        crimea = [ring for ring in self.countries["Russia"]
                  if all(32 < lon < 37 and 44 < lat < 46.3 for lon, lat in self.points(ring))]
        if len(crimea) != 1:
            sys.exit("Crimea isn't where this expects")
        self.countries["Russia"].remove(crimea[0])
        self.countries["Ukraine"] = self.join(self.countries["Ukraine"] + crimea)

        # Morocco has most of Western Sahara. Cut its coast where the border should be, and draw one.
        (morocco,), (sahara,) = self.countries["Morocco"], self.countries["W. Sahara"]
        between = next(i for i in morocco if ~i in sahara)
        coast = next(i for i in morocco if same(self.ends(i)[0], self.ends(between)[1]))
        inland = self.ends(between)[0]
        line = self.lines[coast]
        cut = next(k for k, (_, lat) in enumerate(line) if lat > SAHARA_NORTH)
        south, north, border = coast, len(self.lines), len(self.lines) + 1
        self.lines += [line[cut:], [line[cut], inland]]
        self.lines[south] = line[:cut + 1]
        self.countries["Morocco"] = [[~border if i == between else north if i == coast else i for i in morocco]]
        self.countries["W. Sahara"] = self.join([sahara, [between, south, border]])


def smooth(line, worn, least):
    """
    Visvalingam's way: takes the smallest bumps off first, until the ones left are bigger than `worn`. Going by
    how far a line strays instead keeps the tip of every spike. `least` points stay, whatever their size.
    """
    before = [i - 1 for i in range(len(line))]
    after = [i + 1 for i in range(len(line))]
    size = lambda i: area([line[before[i]], line[i], line[after[i]]])
    sizes = {i: size(i) for i in range(1, len(line) - 1)}
    queue = [(big, i) for i, big in sizes.items()]
    heapq.heapify(queue)
    while queue and len(sizes) + 2 > least:
        big, i = heapq.heappop(queue)
        if sizes.get(i) != big:
            continue
        if big >= worn:
            break
        del sizes[i]
        after[before[i]], before[after[i]] = after[i], before[i]
        for k in (before[i], after[i]):
            if k in sizes:
                # Never less than the one that's gone, or a long gentle curve would go bit by bit.
                sizes[k] = max(big, size(k))
                heapq.heappush(queue, (sizes[k], k))
    return [line[i] for i in (0, *sorted(sizes), len(line) - 1)]


def area(points):
    return abs(sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(points, points[1:] + points[:1]))) / 2


def is_famous(points):
    middle = [sum(p[k] for p in points) / len(points) for k in (0, 1)]
    return any(math.dist(middle, flat(*place)) < 5 for place in FAMOUS)


def rounded(line):
    out = []
    for x, y in line:
        point = (round(x), round(y))
        if not out or point != out[-1]:
            out.append(point)
    return out if len(out) > 1 else out * 2


def island(line):
    """The same for one that's all one line. The smallest would come down to nothing, so they're a square."""
    out = rounded(line)
    if len(set(out)) > 2:
        return out
    x, y = out[0]
    return [(x, y - 1), (x + 1, y), (x, y + 1), (x - 1, y), (x, y - 1)]


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    world = World(json.loads((Path(sys.argv[1]) / "countries-50m.json").read_text()))
    for name in LEAVE_OUT:
        del world.countries[name]
    world.fix_borders()
    for short, name in CALLED.items():
        world.countries[name] = world.countries.pop(short)
    world.lines = [[flat(*point) for point in unwrapped(line)] for line in world.lines]

    keep, countries = {}, []
    for name, rings in sorted(world.countries.items()):
        for ring in rings:
            for i, after in zip(ring, ring[1:] + ring[:1]):
                (x1, y1), (x2, y2) = world.ends(i)[1], world.ends(after)[0]
                if math.hypot(x2 - x1, y2 - y1) > 0.01:
                    sys.exit(f"{name} comes apart at the edge of the map")
        biggest = max(rings, key=lambda ring: area(world.points(ring)))
        rings = [ring for ring in rings if ring is biggest or area(world.points(ring)) >= SPECK or is_famous(world.points(ring))]
        for ring in rings:
            for i in ring:
                n = i if i >= 0 else ~i
                if n not in keep:
                    alone = len(ring) == 1
                    keep[n] = (island if alone else rounded)(smooth(world.lines[n], WORN, 6 if alone else 2))
        countries.append((name, rings))

    place = {n: k for k, n in enumerate(sorted(keep))}
    lines = []
    for n in sorted(keep):
        line = keep[n]
        steps = [*line[0]] + [v for a, b in zip(line, line[1:]) for v in (b[0] - a[0], b[1] - a[1])]
        lines.append(json.dumps(steps, separators=(",", ":")))
    rows = [json.dumps([name, [[place[i] if i >= 0 else ~place[~i] for i in ring] for ring in rings]],
                       separators=(",", ":"), ensure_ascii=False) for name, rings in countries]

    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(
        "// Made by tools/build_world.py, so change that instead. The map is from Natural Earth, which is in the public domain.\n\n"
        "/** Every coast and border, as [x, y, then how far to each point after]. In the units projection.js uses. */\n"
        "export const LINES = [\n" + ",\n".join(lines) + ",\n];\n\n"
        "/** Every country's name and its shapes: which lines go round each, with ~n for line n backwards. */\n"
        "export const COUNTRIES = [\n" + ",\n".join(rows) + ",\n];\n")
    ENGINE.parent.mkdir(exist_ok=True)
    ENGINE.write_text('{"lines":[\n' + ",\n".join(lines) + '\n],"countries":[\n' + ",\n".join(rows) + "\n]}\n")
    print(f"{len(countries)} countries, {sum(map(len, keep.values()))} points, {OUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
