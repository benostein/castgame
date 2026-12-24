#!/usr/bin/env python3
"""Fetches the flags Far Flung asks about, from flag-icons (MIT). Get it with `npm pack flag-icons@7.5.0` and unpack it.

  python3 -I tools/build_flags.py path/to/package

Which ones is up to engine/src/main/resources/farflung/flags.txt.
"""
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LIST = ROOT / "engine/src/main/resources/farflung/flags.txt"
OUT = ROOT / "web/games/farflung/flags"


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    package = Path(sys.argv[1])
    lines = (line.split("#")[0] for line in LIST.read_text().splitlines())
    codes = [line.split("|")[1].strip() for line in lines if "|" in line]
    OUT.mkdir(exist_ok=True)
    for old in OUT.glob("*.svg"):
        old.unlink()
    for code in codes:
        shutil.copyfile(package / "flags/4x3" / f"{code}.svg", OUT / f"{code}.svg")
    shutil.copyfile(package / "LICENSE", OUT / "LICENSE.txt")
    print(f"{len(codes)} flags, {sum(f.stat().st_size for f in OUT.iterdir()) // 1024} KB")


if __name__ == "__main__":
    main()
