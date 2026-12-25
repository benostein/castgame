#!/usr/bin/env python3
"""Turns MIDI files into songs for the quiz to play, for people to name. Only for ones we have permission to use.

    python3 -I tools/build_songs.py --tracks <file.mid>     # what's in a file, to find who has the tune
    python3 -I tools/build_songs.py <folder>                # make them all

For more than a few, tools/find_tunes.py writes the list below, and works out the last three things on each line.

The folder has the MIDI files and a list of them, songs.txt, with a line for each:

    dancing.mid | Name of the Song | Who sang it | pop | easy | 4 | 32 | 32

That's the file, its name, who it's by, what sort of music it is (the wrong answers are more of the same, so have at
least four of each), easy or hard, the channel with the tune, how many beats in to start, and how many beats to play.
A beat's a quarter note, as the file counts them. Start at the part everybody knows. It has to last 3 to 21 seconds.

It only takes the tune, one note at a time: where there's a chord, the top of it. They go in the engine's resources, in
songs.txt, which isn't in git, as the repo is public and permission to use a song isn't permission to hand it out. The
quiz does without if it isn't there, so make them again before building the app from a fresh copy.
"""
import sys
from collections import Counter
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "engine/src/main/resources/quiz/songs.txt"
NAMES = ["C", "Cs", "D", "Ds", "E", "F", "Fs", "G", "Gs", "A", "As", "B"]
LEVELS = ["easy", "hard"]
TO_PICK_FROM = 4
DRUMS = 10
GRID = 24          # parts of a beat, so both quavers in three and semiquavers land on one
GAP = 1 / 8        # of a beat. Any less between two notes is only how it was played
CHORD = 1 / 12     # of a beat, near enough together
MIDDLE = 72        # C5, about where the other tunes are
LOWEST, HIGHEST = 36, 95        # C2 to B6, which is all the quiz takes


def number(data, at):
    """A number as MIDI writes them, 7 bits at a time, and where it ends."""
    value = 0
    while True:
        byte = data[at]
        at += 1
        value = value << 7 | byte & 0x7F
        if byte < 0x80:
            return value, at


def read(path):
    """(notes as [channel, pitch, start, end] in beats, tempos as [beat, seconds a beat], track names by channel)."""
    data = path.read_bytes()
    if data[:4] != b"MThd":
        raise ValueError(f"{path.name} isn't a MIDI file")
    division = int.from_bytes(data[12:14], "big")
    if division & 0x8000:
        raise ValueError(f"{path.name} keeps time in film frames, not beats")
    notes, tempos, names = [], [], {}
    at = 8 + int.from_bytes(data[4:8], "big")
    while at + 8 <= len(data):
        kind, size = data[at:at + 4], int.from_bytes(data[at + 4:at + 8], "big")
        at += 8
        end = min(at + size, len(data))
        if kind != b"MTrk":
            at = end
            continue
        now, status, held, title = 0, 0, {}, ""
        while at < end:
            wait, at = number(data, at)
            now += wait
            beat = now / division
            if data[at] >= 0x80:
                status = data[at]
                at += 1
            if status == 0xFF:
                meta = data[at]
                size, at = number(data, at + 1)
                body = data[at:at + size]
                at += size
                if meta == 0x51:
                    tempos.append([beat, int.from_bytes(body, "big") / 1e6])
                elif meta == 0x03:
                    title = body.decode("latin-1").strip()
            elif status in (0xF0, 0xF7):
                size, at = number(data, at)
                at += size
            else:
                what, channel = status >> 4, (status & 15) + 1
                first = data[at]
                second = data[at + 1] if what not in (0xC, 0xD) else 0
                at += 1 if what in (0xC, 0xD) else 2
                if what not in (8, 9):
                    continue
                names.setdefault(channel, title)
                if (channel, first) in held:
                    notes.append([channel, first, held.pop((channel, first)), beat])
                if what == 9 and second:
                    held[channel, first] = beat
        notes += [[channel, pitch, start, now / division] for (channel, pitch), start in held.items()]
        at = end
    return sorted(notes, key=lambda n: n[2]), sorted(tempos), names


def tempo_at(tempos, beat):
    return next((seconds for start, seconds in reversed(tempos) if start <= beat), 0.5)


def tempo_over(tempos, start, beats):
    """Seconds a beat on average, as some files slow down and speed up the way the band did."""
    changes = [start, *(beat for beat, _ in tempos if start < beat < start + beats), start + beats]
    return sum((b - a) * tempo_at(tempos, a) for a, b in zip(changes, changes[1:])) / beats


def tune(notes, start, beats):
    """The notes from `start`, one at a time, as [pitch or None for a gap, beats]."""
    snap = lambda beat: round((beat - start) * GRID) / GRID
    top = {}
    for _, pitch, begins, ends in notes:
        at = snap(begins)
        # Played by hand, the notes of a chord don't quite come together.
        at = next((near for near in top if 0 < at - near <= CHORD), at)
        if 0 <= at < beats and (at not in top or pitch > top[at][0]):
            top[at] = (pitch, max(snap(ends), at + 1 / GRID))
    if not top:
        raise ValueError("there's nothing there on that channel")
    out = []
    times = sorted(top)
    # From the first note, as the quiz leaves a gap of its own.
    for at, following in zip(times, [*times[1:], beats]):
        pitch, ends = top[at]
        ends = min(ends, following)
        if following - ends < GAP:
            ends = following
        out.append([pitch, ends - at])
        if following > ends:
            out.append([None, following - ends])
    middle = sum(pitch * long for pitch, long in out if pitch) / sum(long for pitch, long in out if pitch)
    shift = round((MIDDLE - middle) / 12) * 12
    # A stray note can still be far from the rest.
    fit = lambda pitch: pitch + 12 * max(0, -((pitch - LOWEST) // 12)) - 12 * max(0, -((HIGHEST - pitch) // 12))
    return [[pitch and fit(pitch + shift), long] for pitch, long in out]


def written(pitch, long):
    name = "-" if pitch is None else f"{NAMES[pitch % 12]}{pitch // 12 - 1}"
    return name if long == 1 else f"{name}:{long:.4f}".rstrip("0").rstrip(".")


def show(path):
    notes, tempos, names = read(path)
    print(f"{path.name}: {max(n[3] for n in notes):.0f} beats, {tempo_at(tempos, 0):.3f} seconds each")
    for channel in sorted({n[0] for n in notes}):
        own = [n for n in notes if n[0] == channel]
        pitches = [n[1] for n in own]
        chords = len(own) - len({round(n[2] * GRID) for n in own})
        what = "drums" if channel == DRUMS else f"{written(min(pitches), 1)} to {written(max(pitches), 1)}, {chords} in chords"
        print(f"  channel {channel:2}  {names[channel] or '(no name)':24} {len(own):5} notes from beat {own[0][2]:.0f}, {what}")


def build(folder):
    levels = {level: [] for level in LEVELS}
    problems = []
    old = (OUT.parent / "tunes.txt").read_text(encoding="utf-8").splitlines()
    sorts = Counter(line.split("|")[2].strip() for line in old if line.count("|") == 4 and not line.startswith("#"))
    for line in (folder / "songs.txt").read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        parts = [part.strip() for part in line.split("|")]
        try:
            if len(parts) != 8:
                raise ValueError("it needs eight parts")
            file, name, by, sort, level, channel, start, beats = parts
            if level not in levels:
                raise ValueError(f"{level} isn't one of {', '.join(LEVELS)}")
            if not name or "#" in name + by + sort:
                raise ValueError("a name can't be empty or have a # in it")
            if not (folder / file).resolve().is_relative_to(folder.resolve()):
                raise ValueError("the file has to be in the folder")
            notes, tempos, _ = read(folder / file)
            found = tune([n for n in notes if n[0] == int(channel)], float(start), float(beats))
            beat = tempo_over(tempos, float(start), float(beats))
            seconds = beat * sum(long for _, long in found)
            if not 3 <= seconds <= 21:
                raise ValueError(f"it lasts {seconds:.1f} seconds")
            sorts[sort] += 1
            levels[level].append(f"{name} | {by} | {sort} | {beat:.4f} | {' '.join(written(*note) for note in found)}")
        except (ValueError, OSError, IndexError) as e:
            problems.append(f"{parts[0]}: {e}")
    problems += [f"{sort}: there are only {count}, and it takes {TO_PICK_FROM}" for sort, count in sorts.items() if count < TO_PICK_FROM]
    if problems:
        sys.exit("Nothing written:\n  " + "\n  ".join(problems))
    text = "# Made by tools/build_songs.py, which says how. Not for git: see there.\n"
    for level, lines in levels.items():
        if lines:
            text += f"\n[{level}]\n" + "\n".join(lines) + "\n"
    OUT.write_text(text, encoding="utf-8")
    print(f"{sum(map(len, levels.values()))} songs in {OUT}. Listen to them on /dev/sounds.html.")


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--tracks":
        show(Path(sys.argv[2]))
    elif len(sys.argv) == 2 and not sys.argv[1].startswith("-"):
        build(Path(sys.argv[1]))
    else:
        sys.exit(__doc__)
