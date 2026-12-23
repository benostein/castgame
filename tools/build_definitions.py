#!/usr/bin/env python3
"""Builds the one-line meanings Crosstiles shows on the TV after a word is played.

Source: WordNet 3.1 database files (https://wordnet.princeton.edu/download, licence in
engine/src/main/resources/words/WORDNET-LICENSE.txt). Each word in our word list gets the
commonest meaning WordNet has for it, unless tools/meanings.txt has one of ours. Plurals, past tenses and so on point at their base word
("planes" -> "plane"). Words neither of them knows simply have no meaning to show.

  python3 -I tools/build_definitions.py path/to/wordnet/dict

Output: definitions.txt.gz, sorted lines of "WORD<tab>meaning" or "WORD<tab>=BASE".
"""
import gzip
import re
import sys
from pathlib import Path

RESOURCES = Path(__file__).resolve().parent.parent / "engine/src/main/resources/words"
OURS = Path(__file__).resolve().parent / "meanings.txt"
WORDS = RESOURCES / "words.txt.gz"
OUT = RESOURCES / "definitions.txt.gz"
LONGEST = 110  # one or two lines on the TV

PARTS = [("noun", "n"), ("verb", "v"), ("adj", "a"), ("adv", "r")]
# WordNet's own rules for getting from an inflected word to its base, tried in order.
ENDINGS = {
    "n": [("s", ""), ("ses", "s"), ("xes", "x"), ("zes", "z"), ("ches", "ch"), ("shes", "sh"), ("men", "man"), ("ies", "y")],
    "v": [("s", ""), ("ies", "y"), ("es", "e"), ("es", ""), ("ed", "e"), ("ed", ""), ("ing", "e"), ("ing", "")],
    "a": [("er", ""), ("est", ""), ("er", "e"), ("est", "e")],
    "r": [],
}
SIMPLE = re.compile(r"[a-z]+")


def load(dict_dir):
    """-> index[pos][lemma] = (how often it's used in that sense, [synset offsets]), glosses, exceptions"""
    index, glosses, exceptions = {}, {}, {}
    for name, pos in PARTS:
        entries = {}
        for line in (dict_dir / f"index.{name}").read_text(encoding="utf-8").splitlines():
            if line.startswith(" "):
                continue
            f = line.split()
            lemma, synsets, pointers = f[0], int(f[2]), int(f[3])
            if not SIMPLE.fullmatch(lemma):
                continue
            tagged = int(f[5 + pointers])
            entries[lemma] = (tagged, f[6 + pointers:6 + pointers + synsets])
        index[pos] = entries

        meanings = {}
        for line in (dict_dir / f"data.{name}").read_text(encoding="utf-8").splitlines():
            if line.startswith(" ") or " | " not in line:
                continue
            head, gloss = line.split(" | ", 1)
            f = head.split()
            count = int(f[3], 16)
            members = [f[4 + 2 * i] for i in range(count)]
            meanings[f[0]] = (members, gloss.strip())
        glosses[pos] = meanings

        exceptions[pos] = dict(
            line.split()[:2] for line in (dict_dir / f"{name}.exc").read_text(encoding="utf-8").splitlines() if line.strip()
        )
    return index, glosses, exceptions


def load_ours():
    """-> our meanings by word, and the base word of each form that's listed with one"""
    meanings, forms = {}, {}
    for number, line in enumerate(OURS.read_text(encoding="utf-8").splitlines(), 1):
        if not line or line.startswith("#"):
            continue
        names, colon, text = line.partition(": ")
        word, *others = names.split(", ")
        if not colon or not text or word in meanings or len(text) > LONGEST:
            sys.exit(f"{OURS.name}:{number} is too long, there twice or not \"word: meaning\": {line}")
        meanings[word] = text
        forms.update(dict.fromkeys(others, word))
    return meanings, forms


def tidy(gloss):
    """The meaning without its example sentences, cut to a line or two."""
    parts = [p.strip() for p in gloss.split(";")]
    text = next((p for p in parts if p and not p.startswith('"')), "")
    text = re.sub(r"\s+", " ", text)
    if len(text) > LONGEST:
        text = text[:LONGEST].rsplit(" ", 1)[0].rstrip(",:") + "…"
    return text


def meaning(lemma, index, glosses):
    """The commonest meaning of a base word, across nouns, verbs, adjectives and adverbs."""
    best = None
    for order, (_, pos) in enumerate(PARTS):
        entry = index[pos].get(lemma)
        if not entry:
            continue
        tagged, offsets = entry
        for offset in offsets:
            members, gloss = glosses[pos][offset]
            # Skip names (China, Turkey): a capitalised member means this sense isn't the plain word.
            plain = any(m.split("(")[0] == lemma for m in members)
            text = tidy(gloss)
            if plain and text:
                if best is None or (tagged, -order) > best[0]:
                    best = ((tagged, -order), text)
                break
    return best[1] if best else None


def base(word, index, exceptions):
    """The base word an inflected one comes from, if WordNet has it."""
    for _, pos in PARTS:
        found = exceptions[pos].get(word)
        if found and found in index[pos]:
            return found
    return stripped(word, index)


def stripped(word, index):
    """The word left once an ending is taken off, if it's in the index."""
    for _, pos in PARTS:
        for ending, replacement in ENDINGS[pos]:
            if word.endswith(ending) and len(word) > len(ending) + 1:
                candidate = word[: len(word) - len(ending)] + replacement
                if candidate in index[pos]:
                    return candidate
    return None


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    index, glosses, exceptions = load(Path(sys.argv[1]))
    ours, forms = load_ours()
    with gzip.open(WORDS, "rt", encoding="ascii") as f:
        words = f.read().lower().split()

    lines, direct, pointed = [], 0, 0
    cache = {}

    def lookup(lemma):
        if lemma not in cache:
            cache[lemma] = ours.get(lemma) or meaning(lemma, index, glosses)
        return cache[lemma]

    listed = set(words)
    if unknown := {*ours, *forms} - listed:
        sys.exit(f"Not in the word list: {' '.join(sorted(unknown))}")
    # The two-letter ones list all their forms, or "gied" would be a judo suit.
    short = {word for word in ours if len(word) == 2}
    plain = {pos: ours.keys() - short for _, pos in PARTS}
    for word in words:
        text = None if word in forms else lookup(word)
        if text:
            lines.append(f"{word.upper()}\t{text}")
            direct += 1
            continue
        lemma = forms.get(word) or base(word, index, exceptions) or stripped(word, plain)
        if lemma in short and word not in forms:
            lemma = None
        if lemma and lookup(lemma):
            if lemma in listed:
                lines.append(f"{word.upper()}\t={lemma.upper()}")
            else:
                # The base isn't a playable word itself, so there's no line to point at.
                lines.append(f"{word.upper()}\t({lemma}) {lookup(lemma)}")
            pointed += 1

    lines.sort(key=lambda line: line.split("\t", 1)[0])
    with gzip.GzipFile(OUT, "wb", mtime=0) as f:
        f.write(("\n".join(lines) + "\n").encode("utf-8"))
    print(f"{len(words)} words: {direct} with a meaning, {pointed} via their base word, {len(words) - direct - pointed} without")
    print(f"wrote {OUT} ({OUT.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
