#!/usr/bin/env python3
"""Builds the nine-letter words Countdown scrambles for its last round.

The full word list is too obscure for this, so the words come from 12dicts' 2of4brif list (public
domain, the same file build_words.py takes): everyday words with a meaning of their own and no
anagrams. Run it again after changing the word list or the meanings.

  python3 -I tools/build_conundrums.py path/to/2of4brif.txt
"""
import gzip
import re
import sys
from collections import Counter
from pathlib import Path

RESOURCES = Path(__file__).resolve().parent.parent / "engine/src/main/resources"
OUT = RESOURCES / "countdown/conundrums.txt"

# Correct, but no fun to work out: a common ending does half the job, or the front is bolted on.
DULL = re.compile(r".*(NESS|LESS|ABLE|IBLE|INGLY|EDLY|ISING|IZING|ISED|IZED)|(UN|NON|OVER|OUT|MIS|DIS|RE).*(ED|ING)")

# Read through by hand for a game played with children and grandparents in the room.
UNKIND = """
abducting abduction aborigine adulterer asexually bloodbath castrated concubine crippling debauched debauchee
diarrhoea ejaculate erogenous excrement excreting excretion fetishism flophouse fornicate genitalia goddamned
gonorrhea hillbilly holocaust homicidal horseshit hunchback imbecilic impotence jockstrap lactating lactation
lecherous lustfully marihuana marijuana masochist menstrual mescaline methadone mongolism niggardly orgiastic
ovulation pedophile prurience racialism salacious seductive sensually sexuality skinheads smooching sociopath
sphincter stillborn strangled strangler strangles suffocate temptress terrorism terrorist terrorize threesome
titillate tormentor torturing tumescent vasectomy virginity voyeurism womaniser womanizer
""".upper().split()

# American spellings of words most people here would spell another way.
AMERICAN = """
centering checkbook clamoring colorfast counselor favorably flavorful flavoring groveling honorably marvelous
paralyzed plowshare practiced signaling skeptical sniveling spiraling sulfurous traveling willfully
""".upper().split()


def read(name):
    with gzip.open(RESOURCES / "crosstiles" / name, "rt", encoding="utf-8") as f:
        return f.read().splitlines()


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    everyday = {w.strip().upper() for w in Path(sys.argv[1]).read_text(encoding="latin-1").split()}
    nines = [w for w in read("words.txt.gz") if len(w) == 9]
    anagrams = Counter("".join(sorted(w)) for w in nines)
    # "=" and "(" mark a plural, past tense or the like that borrows another word's meaning.
    meanings = dict(line.split("\t", 1) for line in read("definitions.txt.gz"))
    own = {w for w, meaning in meanings.items() if meaning[0] not in "=("}
    dropped = {*UNKIND, *AMERICAN}
    words = [
        w for w in nines
        if w in everyday and w in own and anagrams["".join(sorted(w))] == 1 and w not in dropped and not DULL.fullmatch(w)
    ]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text("\n".join(words) + "\n", encoding="ascii")
    print(f"{len(words)} words -> {OUT}")


if __name__ == "__main__":
    main()
