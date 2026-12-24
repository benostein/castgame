#!/usr/bin/env python3
"""Builds the pictures on Double Take's cards from Phosphor's icons (MIT licence).

They all come from one set, so they look like one family: the set's own outline in ink, with the areas
inside it filled in. The outline is what makes a picture stand out from the card, so the colour doesn't
have to.

Which areas are coloured and which are left the colour of the card comes from the set's solid version
of the same icon. That can't be used as it is: its gaps don't quite line up with the outline, so slivers
of the wrong colour show along the lines. Each area takes whichever it mostly is there, and COLOURED has
the ones where that looks like a mistake. Get the set with `npm pack @phosphor-icons/core@2.1.1` and unpack it.

  python3 -I tools/build_pictures.py path/to/package

Look at them afterwards at /dev/pictures.html on the dev server, for two that could be mistaken for
each other. There have to be exactly 57, and saved games know them by their place, so swap one for
another rather than moving them about.
"""
import math
import re
import shutil
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "web/games/doubletake"

# What each is called, and which icon it is if that's something else.
PICTURES = {
    "red": "alarm clock:alarm, cherries, gift, heart, house:house-line, magnet, pepper, rocket",
    "orange": "boot, carrot, cat, fire, guitar, pizza, traffic cone",
    "yellow": "bell, bus, crown, hamburger, key, light bulb:lightbulb, lightning, star",
    "green": "beetle:bug-beetle, cactus, clover, jigsaw piece:puzzle-piece, leaf, tent, trainer:sneaker",
    "teal": "camera, flying saucer, ice lolly:popsicle, padlock:lock, paw print, robot",
    "blue": "bird, coffee, fish, moon, plane:airplane-tilt, sailing boat:sailboat",
    "purple": "bomb, butterfly, castle:castle-turret, ghost, horse, planet, skull, umbrella",
    "pink": "balloon, beach ball, cake, flower, ice cream, piggy bank, rabbit",
}

# Areas to colour that the solid version leaves out, by a spot inside each: without them there's a bit of
# the back cherry missing, say.
COLOURED = {
    "cherries": [(150, 103)],
    "fish": [(173, 111)],
    "rabbit": [(62, 49), (194, 49)],
}


def paths(source, style, icon):
    """An icon's shape, as one path."""
    name = icon if style == "regular" else f"{icon}-{style}"
    svg = (source / "assets" / style / f"{name}.svg").read_text()
    found = re.findall(r'<path d="([^"]+)"/>', svg)
    if not found or len(found) != svg.count("<path"):
        sys.exit(f"{name}.svg isn't drawn the way this expects")
    return "".join(found)


ARGS = {"M": 2, "L": 2, "H": 1, "V": 1, "C": 6, "S": 4, "Q": 4, "T": 2, "A": 7, "Z": 0}
NUMBER = re.compile(r"[\s,]*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)", re.I)
FLAG = re.compile(r"[\s,]*([01])")


def arc(start, rx, ry, turn, large, sweep, end):
    """Points along an SVG arc: the sum in the SVG spec, appendix B.2.4."""
    (x1, y1), (x2, y2) = start, end
    if not rx or not ry or start == end:
        return [end]
    phi = math.radians(turn)
    cos, sin = math.cos(phi), math.sin(phi)
    dx, dy = (x1 - x2) / 2, (y1 - y2) / 2
    x, y = cos * dx + sin * dy, cos * dy - sin * dx
    rx, ry = abs(rx), abs(ry)
    grow = math.sqrt(max(1, (x / rx) ** 2 + (y / ry) ** 2))
    rx, ry = rx * grow, ry * grow
    under = (rx * y) ** 2 + (ry * x) ** 2
    k = math.sqrt(max(0, (rx * ry) ** 2 - under) / under) * (-1 if large == sweep else 1)
    cx, cy = k * rx * y / ry, -k * ry * x / rx
    a = math.atan2((y - cy) / ry, (x - cx) / rx)
    by = math.atan2((-y - cy) / ry, (-x - cx) / rx) - a
    if sweep and by < 0:
        by += 2 * math.pi
    elif not sweep and by > 0:
        by -= 2 * math.pi
    mx, my = (x1 + x2) / 2, (y1 + y2) / 2
    out = []
    for i in range(1, 13):
        px, py = rx * math.cos(a + by * i / 12) + cx, ry * math.sin(a + by * i / 12) + cy
        out.append((cos * px - sin * py + mx, sin * px + cos * py + my))
    return out


def loops(d):
    """Each closed line in a path: how to draw it by itself, and points along it."""
    out, at, here, start, command, last = [], 0, (0.0, 0.0), (0.0, 0.0), "", None
    points, begins, opened = [], 0, False

    def close(until):
        """Ends the line so far. One that's left open is closed all the same, as a browser does when it fills it."""
        text = d[begins:until].strip(" ,")
        if len(points) > 2:
            # What follows the first point keeps its own letter, or it's a line.
            out.append((f"M{start[0]:g},{start[1]:g}" + ("" if text[0].isalpha() else "l" if opened else "L") + text.rstrip("zZ") + "z", points))

    while at < len(d):
        from_here = at
        letter = re.compile(r"[\s,]*([a-zA-Z])").match(d, at)
        if letter:
            command, at = letter.group(1), letter.end()
        elif not d[at:].strip(" ,"):
            break
        kind, near = command.upper(), command.islower()
        args = []
        for i in range(ARGS[kind]):
            found = (FLAG if kind == "A" and i in (3, 4) else NUMBER).match(d, at)
            args.append(float(found.group(1)))
            at = found.end()
        x, y = here
        put = (lambda px, py: (px + x, py + y)) if near else (lambda px, py: (px, py))
        if kind == "M":
            close(from_here)
            here = start = put(*args)
            points, begins, opened, command = [here], at, near, "l" if near else "L"
        elif kind == "Z":
            close(at)
            here, points = start, []
        elif kind in "HV":
            along = args[0] + (here["HV".index(kind)] if near else 0)
            here = (along, y) if kind == "H" else (x, along)
            points.append(here)
        elif kind == "A":
            end = put(*args[5:])
            points += arc(here, *args[:3], args[3], args[4], end)
            here = end
        elif kind in "LT":
            here = put(*args)
            points.append(here)
        else:
            bends = [put(*args[i:i + 2]) for i in range(0, len(args), 2)]
            if kind == "S":
                bends.insert(0, (2 * x - last[0], 2 * y - last[1]) if last else here)
            line = [here, *bends]
            for i in range(1, 13):
                t, row = i / 12, line
                while len(row) > 1:
                    row = [(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t) for p, q in zip(row, row[1:])]
                points.append(row[0])
            here = bends[-1]
            last = bends[-2]
        if kind not in "CS":
            last = None
    close(len(d))
    return out


def winding(shape, x, y):
    """How many times a line goes round a point. Not 0 means it's inside, for a browser too."""
    times = 0
    for (x1, y1), (x2, y2) in zip(shape, shape[1:] + shape[:1]):
        if (y1 <= y) != (y2 <= y) and (x2 - x1) * (y - y1) / (y2 - y1) + x1 > x:
            times += 1 if y2 > y1 else -1
    return times


def inside(shapes, x, y):
    return sum(winding(shape, x, y) for shape in shapes) != 0


def area(shape):
    return abs(sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(shape, shape[1:] + shape[:1]))) / 2


def areas(source, icon):
    """The areas inside the outline, as one path for those to colour and one for the rest."""
    ink = loops(paths(source, "regular", icon))
    lines = [points for _, points in ink]
    solid = [points for _, points in loops(paths(source, "fill", icon))]
    wanted = COLOURED.get(icon, [])
    coloured, blank = [], []
    for text, shape in sorted(ink, key=lambda loop: -area(loop[1])):
        xs, ys = [x for x, _ in shape], [y for _, y in shape]
        step = max(1.0, min(max(xs) - min(xs), max(ys) - min(ys)) / 24)
        spots = [(min(xs) + step * (i + 0.5), min(ys) + step * (j + 0.5))
                 for i in range(int((max(xs) - min(xs)) / step)) for j in range(int((max(ys) - min(ys)) / step))]
        # What's in this loop, but not in one inside it: those are areas of their own, or ink.
        smaller = [other for other in lines if area(other) < area(shape)]
        mine = [(x, y) for x, y in spots if winding(shape, x, y) and not any(winding(other, x, y) for other in smaller)]
        # The outside edge of a line has ink within it.
        if not mine or sum(inside(lines, x, y) for x, y in mine) > len(mine) / 2:
            continue
        asked = [spot for spot in wanted if winding(shape, *spot)]
        wanted = [spot for spot in wanted if spot not in asked]
        (coloured if asked or sum(inside(solid, x, y) for x, y in mine) > len(mine) / 2 else blank).append(text)
    if wanted:
        sys.exit(f"There's no area on the {icon} at {wanted}")
    return "".join(coloured), "".join(blank)


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    source = Path(sys.argv[1])
    rows = []
    for colour, listed in PICTURES.items():
        for item in listed.split(", "):
            name, _, icon = item.partition(":")
            icon = icon or name.replace(" ", "-")
            coloured, blank = areas(source, icon)
            if not coloured:
                sys.exit(f"Nothing to colour on the {name}")
            rows.append(f"  ['{name}', '{colour}', '{coloured}', '{blank}', '{paths(source, 'regular', icon)}'],")
    if len(rows) != 57:
        sys.exit(f"{len(rows)} pictures, not 57")
    (OUT / "pictures.js").write_text(
        "// Made by tools/build_pictures.py, so change that instead.\n"
        "// The shapes are from Phosphor Icons, copyright (c) 2023 Phosphor Icons, MIT licence: see PHOSPHOR-LICENSE.txt.\n\n"
        "/** Every picture: what it's called, its colour, the areas in that colour, the areas left blank, and the lines on top. On a 256 grid. */\n"
        "export const PICTURES = [\n" + "\n".join(rows) + "\n];\n")
    shutil.copyfile(source / "LICENSE", OUT / "PHOSPHOR-LICENSE.txt")
    print(f"{len(rows)} pictures, {(OUT / 'pictures.js').stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
