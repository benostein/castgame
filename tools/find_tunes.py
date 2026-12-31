#!/usr/bin/env python3
"""Works out where the tune is in MIDI files, and which part of it people know, for tools/build_songs.py to make songs from.

    python3 -I tools/find_tunes.py <folder>

The folder has songs.csv (artist, title and file, with whatever else) and the MIDI files. Each song that isn't in the
folder's songs.txt yet gets a line there. Fill in its two question marks: what sort of music it is, and easy or hard.
Lines that are there already are never touched, so put right by hand any that it gets wrong. A song it can't find a tune
in, or isn't sure about, goes in with a # in front and the reason. To use it, correct the line and take both off.

Which channel has the tune is known for sure if the file has the words in it, as they're sung on the same beats, or if a
track's called something like Melody. Otherwise it goes by what a sung line looks like (WEIGHTS, learned from 290 files
where it was known). On files it hadn't seen, it was right about 19 times in 20 when it was as sure as SURE.

Which part to play is the words of the title, if they're in the file. If not, it's a stretch that comes back, starts
after a breath and ends on one. That's often the chorus, but not always.
"""
import csv
import math
import re
import statistics
import sys
import unicodedata
from bisect import bisect_right
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_songs import DRUMS, GRID, number, read  # noqa: E402

SURE = 0.7
SHORTEST, LONGEST, USUAL = 8, 17, 12.5      # seconds
TUNE = re.compile(r"melod|vocal|\bvoc\b|^voc-|\bvox\b|sing|canto|gesang", re.I)
BACKING = re.compile(r"back|bg|b vocals|grp|group|harm|choir|ooh|chorus|synvox|toms|www|@|bu\b|double", re.I)
# For each thing `looks` measures: how much it counts, and how much its square does.
WEIGHTS = [
    (-4.014, 4.065),    # one note at a time
    (-4.741, 4.334),    # notes running into the next
    (-0.729, -0.261),   # how far from F#4
    (-0.775, -0.777),   # how low
    (-1.94, 0.408),     # size of steps
    (5.879, -8.861),    # same note again
    (-2.916, 6.971),    # big leaps
    (3.337, -3.161),    # rests
    (7.328, -4.783),    # bars that aren't repeats
    (6.836, -2.259),    # how much of the song it's in
    (-2.273, 1.276),    # how far that is from 60%
    (-1.023, -0.251),   # how far from 6 notes a bar
    (0.108, 0.008),     # off the beat
    (8.957, -11.65),    # different lengths
    (-0.619, 0.077),    # how late it starts
    (0.046, -0.36),     # there from the start
    (2.363, -1.568),    # different notes
]


def words(path):
    """[beat, syllable] for the words in the file, if it's one for singing along to."""
    data = path.read_bytes()
    division = int.from_bytes(data[12:14], "big")
    most, at = [], 8 + int.from_bytes(data[4:8], "big")
    while at + 8 <= len(data):
        kind, size = data[at:at + 4], int.from_bytes(data[at + 4:at + 8], "big")
        at += 8
        end = min(at + size, len(data))
        now, status, found = 0, 0, []
        while kind == b"MTrk" and at < end:
            wait, at = number(data, at)
            now += wait
            if data[at] >= 0x80:
                status = data[at]
                at += 1
            if status == 0xFF:
                meta = data[at]
                size, at = number(data, at + 1)
                text = data[at:at + size].decode("latin-1")
                at += size
                # At the very start it's who made the file, and @ and % are notes for a karaoke machine.
                if meta in (1, 5) and now and text.strip() and text.strip()[0] not in "@%":
                    found.append((now / division, text))
            elif status in (0xF0, 0xF7):
                size, at = number(data, at)
                at += size
            else:
                at += 1 if status >> 4 in (0xC, 0xD) else 2
        at = end
        most = max(most, found, key=len)
    return most


def looks(own, total):
    """What a channel's notes are like, as numbers for WEIGHTS."""
    starts = [n[2] for n in own]
    places = [round(at * GRID) for at in starts]
    pitches = [n[1] for n in own]
    middle = statistics.median(pitches)
    pairs = list(zip(own, own[1:]))
    steps = [abs(a[1] - b[1]) for a, b in pairs]
    bars = defaultdict(list)
    for _, pitch, at, _ in own:
        bars[int(at // 4)].append((round(at % 4 * 4), pitch))
    covers = len(bars) / max(1, total / 4)
    lengths = {round(n[3] - n[2], 1) for n in own}
    return [
        len(set(places)) / len(own),
        sum(a[3] > b[2] + 0.15 for a, b in pairs) / len(own),
        abs(middle - 66) / 12,
        max(0, 55 - middle) / 12,
        sum(steps) / len(steps) / 5,
        sum(s == 0 for s in steps) / len(steps),
        sum(s > 9 for s in steps) / len(steps),
        min(sum(b[2] - a[3] >= 0.75 for a, b in pairs) / len(own), 0.4) * 4,
        len({tuple(bar) for bar in bars.values()}) / len(bars),
        covers,
        (covers - 0.6) ** 2 * 4,
        abs(len(set(places)) / len(bars) - 6) / 6,
        sum(p % (GRID // 2) != 0 for p in places) / len(places),
        min(len(lengths) / len(own) ** 0.5, 3) / 3,
        starts[0] / total * 5,
        float(starts[0] / total < 0.02),
        len(set(pitches)) / 15,
    ]


def who_sings(channels, names, sung, total):
    """(the channel with the tune, how sure that is from 0 to 1)."""
    able = {c: own for c, own in channels.items() if c != DRUMS and len(own) >= 40 and len({n[1] for n in own}) >= 4}
    if not able:
        return None, 0
    if len(sung) > 60:
        on_words = {round(beat * GRID) for beat, _ in sung}
        near = lambda at, places: any(at + k in places for k in (-1, 0, 1))
        fits = []
        for channel, own in able.items():
            places = {round(n[2] * GRID) for n in own}
            hit = sum(near(round(beat * GRID), places) for beat, _ in sung) / len(sung)
            back = sum(near(p, on_words) for p in places) / len(places)
            fits.append((2 * hit * back / (hit + back) if hit + back else 0, channel))
        fits.sort(reverse=True)
        if fits[0][0] > 0.6 and (len(fits) == 1 or fits[0][0] - fits[1][0] > 0.1):
            return fits[0][1], 1
    called = [c for c in able if TUNE.search(names[c]) and not BACKING.search(names[c])]
    if len(called) == 1 and len(set(names.values())) > 2:
        return called[0], 1
    scores = {c: sum(a * x + b * x * x for (a, b), x in zip(WEIGHTS, looks(own, total))) for c, own in able.items()}
    best = max(scores, key=scores.get)
    # The same tune's often on two instruments at once, and then it doesn't matter which.
    tune = {(round(n[2] * GRID / 4), n[1] % 12) for n in able[best]}
    copies = [c for c, own in able.items() if sum((round(n[2] * GRID / 4), n[1] % 12) in tune for n in own) > 0.7 * len(own)]
    chances = {c: math.exp(s - scores[best]) for c, s in scores.items()}
    return best, sum(chances[c] for c in copies) / sum(chances.values())


def clock(tempos):
    """Turns beats into seconds."""
    beats, passed, speeds = [0], [0], [0.5]
    for beat, speed in tempos:
        passed.append(passed[-1] + (beat - beats[-1]) * speeds[-1])
        beats.append(beat)
        speeds.append(speed)

    def at(beat):
        i = max(0, bisect_right(beats, beat) - 1)
        return passed[i] + (beat - beats[i]) * speeds[i]
    return at


def letters(text):
    plain = unicodedata.normalize("NFD", text.lower().replace("&", "and")).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]", "", plain)


def title_sung(sung, title):
    """The beats the title starts on."""
    name = letters(re.sub(r"\(.*?\)", "", title)) or letters(title)
    text, beats = "", []
    for beat, syllable in sung:
        text += letters(syllable)
        beats += [beat] * (len(text) - len(beats))
    return [beats[m.start()] for m in re.finditer(f"(?={re.escape(name)})", text)] if len(name) > 2 else []


def best_part(own, tempos, title_at):
    """(first beat, how many beats) of the part to play, or a reason there isn't one."""
    top = {}
    for _, pitch, start, end in own:
        # Notes a hair apart are one chord.
        at = next((k for k in (round(start * GRID) + d for d in (0, -1, 1)) if k in top), round(start * GRID))
        if at not in top or pitch > top[at][0]:
            top[at] = (pitch, end)
    line = [(at / GRID, *top[at]) for at in sorted(top)]
    count, second = len(line), clock(tempos)
    begins = [second(n[0]) for n in line] + [math.inf]
    ends = [min(second(max(n[2], n[0] + 0.05)), begins[i + 1]) for i, n in enumerate(line)]
    pitches = [n[1] for n in line]
    middle = statistics.median(pitches)
    rest = [9, *(begins[i] - ends[i - 1] for i in range(1, count)), 3]
    placed = {(round(at * 6), pitch) for at, pitch, _ in line}
    same = defaultdict(list)
    for i, pitch in enumerate(pitches):
        same[pitch].append(i)
    found = []
    for i in range(count):
        if rest[i] < 0.22 and i and begins[i] - begins[i - 1] < 0.8:
            continue
        stops = [j for j in range(i + 8, count) if SHORTEST <= ends[j] - begins[i] <= LONGEST]
        if not stops:
            continue
        settled = lambda j: min(rest[j + 1], 1.2) + 0.4 * min(begins[j + 1] - begins[j], 2) - 0.06 * abs(ends[j] - begins[i] - USUAL)
        j = max(stops, key=settled)
        part, first = line[i:j + 1], line[i][0]
        heard = pitches[i:j + 1]
        steps = [abs(a - b) for a, b in zip(heard, heard[1:])]
        # What makes it a poor tune to name: one note over and over, or chords and flourishes that aren't a tune at all.
        if max(Counter(heard).values()) > 0.55 * len(heard) or len(set(heard)) < 4:
            continue
        if sum(s > 9 for s in steps) > 0.12 * len(steps) or len(heard) > 5.5 * (ends[j] - begins[i]):
            continue
        chords = sum(first <= n[2] < part[-1][0] + 0.1 for n in own) / len(part)
        if chords > 1.35:
            continue
        again, last = 0, -math.inf
        for k in same[pitches[i]]:
            at = line[k][0]
            if abs(at - first) < part[-1][0] - first - 4 or at - last < 4:
                continue
            if sum(any((round((at + n[0] - first) * 6) + d, n[1]) in placed for d in (-1, 0, 1)) for n in part) >= 0.7 * len(part):
                again, last = again + 1, at
        score = 0.35 * min(again, 4) + (1 if again else 0) + 0.12 * (max(heard) - middle) / 7 + 0.35 * settled(j)
        score += 0.2 * min(rest[i], 3) + 0.08 * len(set(heard)) - 2 * abs(chords - 1)
        long = min(part[-1][2], line[j + 1][0] if j + 1 < count else math.inf) - first
        if any(first - 0.6 <= beat <= first + 0.8 * long for beat in title_at):
            score += 10
        # From a whole quarter of a beat, so that what's on the beat stays on it.
        start = math.floor(first * 4) / 4
        found.append((score, start, math.ceil((first + long - start) * 4) / 4))
    return max(found)[1:] if found else "no part of it's enough of a tune"


def find(path, title):
    """(channel, start, beats, what's wrong with it if anything is)."""
    try:
        notes, tempos, names = read(path)
        sung = words(path)
    except (ValueError, IndexError, OSError) as e:
        return 0, 0, 0, str(e)
    if not notes:
        return 0, 0, 0, "it's empty"
    channels = defaultdict(list)
    for note in notes:
        channels[note[0]].append(note)
    channel, sure = who_sings(channels, names, sung, max(n[3] for n in notes))
    if channel is None:
        return 0, 0, 0, "no channel looks like a tune"
    part = best_part(channels[channel], tempos, title_sung(sung, title))
    if isinstance(part, str):
        return channel, 0, 0, part
    return channel, *part, "" if sure >= SURE else "not sure which channel has the tune"


def main(folder):
    with open(folder / "songs.csv", encoding="utf-8", newline="") as file:
        songs = list(csv.DictReader(file))
    out = folder / "songs.txt"
    was = out.read_text(encoding="utf-8") if out.exists() else "# file | name | who by | sort | easy or hard | channel | start beat | beats\n"
    done = {line.lstrip("# ").split("|")[0].strip() for line in was.splitlines()}
    new = [song for song in songs if song["file"] not in done]
    shared = {name for name, times in Counter(song["title"].lower() for song in songs).items() if times > 1}
    with ProcessPoolExecutor() as pool:
        found = list(pool.map(find, [folder / song["file"] for song in new], [song["title"] for song in new], chunksize=8))
    lines = []
    for song, (channel, start, beats, wrong) in zip(new, found):
        title, artist = song["title"], song["artist"]
        # Two songs with one name need telling apart, when a name's all there is to pick from.
        name = f"{title} ({artist})" if title.lower() in shared else title
        line = f"{song['file']} | {name} | {artist} | ? | ? | {channel} | {start:g} | {beats:g}"
        lines.append(f"# {line} | {wrong}" if wrong else line)
    if lines:
        out.write_text(was.rstrip("\n") + "\n" + "\n".join(lines) + "\n", encoding="utf-8")
    print(f"{sum(not f[3] for f in found)} added to {out}")
    for wrong, times in Counter(f[3] for f in found if f[3]).most_common():
        print(f"{times} left out: {wrong}")


if __name__ == "__main__":
    if len(sys.argv) != 2 or sys.argv[1].startswith("-"):
        sys.exit(__doc__)
    main(Path(sys.argv[1]))
