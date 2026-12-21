#!/usr/bin/env python3
"""Builds the Crosstiles word list and prints the tile set derived from it.

Sources, both public domain:
  ENABLE (enable1.txt)       https://github.com/dolph/dictionary
  12dicts 2of4brif.txt       https://github.com/en-wl/wordlist/tree/master/alt12dicts
ENABLE is the base. 2of4brif adds British spellings ENABLE lacks (favourite, colourful).

  python3 tools/build_words.py path/to/enable1.txt path/to/2of4brif.txt
"""
import gzip
import re
import sys
from collections import Counter
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "engine/src/main/resources/crosstiles/words.txt.gz"
PLAYABLE = re.compile(r"[a-z]{2,15}")  # no capitals, hyphens or apostrophes; fits the board
LETTER_TILES = 98
MOST_OF_ONE_LETTER = 11
MOST_S = 5  # plurals make S far commoner in a word list than is fun in a bag


def read(path, encoding):
    return {w for w in Path(path).read_text(encoding=encoding).split() if PLAYABLE.fullmatch(w)}


def tile_set(words):
    letters = Counter(ch for w in words for ch in w)
    total = sum(letters.values())
    share = {ch: n / total for ch, n in letters.items()}
    caps = {ch: MOST_OF_ONE_LETTER for ch in share} | {"s": MOST_S}
    counts = {ch: max(1, min(caps[ch], round(share[ch] * LETTER_TILES))) for ch in share}
    # Nudge to exactly LETTER_TILES, changing whichever letter is furthest from its share.
    while sum(counts.values()) != LETTER_TILES:
        step = 1 if sum(counts.values()) < LETTER_TILES else -1
        able = [ch for ch in counts if 1 <= counts[ch] + step <= caps[ch]]
        ch = max(able, key=lambda ch: step * (share[ch] * LETTER_TILES - counts[ch]))
        counts[ch] += step
    # Rarer letters score more: 1 point for the commonest, up to 10.
    values = {}
    for ch, s in share.items():
        rarity = max(share.values()) / s
        values[ch] = max(1, min(10, round(1 + 2.2 * (rarity ** 0.5 - 1))))
    return counts, values


def main():
    enable, british = sys.argv[1:3]
    words = sorted(read(enable, "ascii") | read(british, "latin-1"))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with gzip.GzipFile(OUT, "wb", mtime=0) as f:
        f.write("\n".join(words).upper().encode("ascii") + b"\n")
    print(f"{len(words)} words -> {OUT} ({OUT.stat().st_size // 1024} KB)")

    counts, values = tile_set(words)
    print("Tile set for Tiles.kt:")
    for ch in sorted(counts):
        print(f"  '{ch.upper()}' to Spec({counts[ch]}, {values[ch]}),")
    print("total", sum(counts.values()))


if __name__ == "__main__":
    main()
