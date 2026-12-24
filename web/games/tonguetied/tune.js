// Something to think on your feet to. Our own tune, in D minor. People are talking all the way through it, so
// it's mostly a walking bass and a few taps, with the tune only dropping in between. The clock comes in
// for the last stretch.

const walk = (...bars) => bars.flatMap((notes, bar) => notes.split(' ').map((note, i) => [bar * 4 + i, note, 0.5]));
/** A soft chord just off the beat, once a bar. */
const stab = (...chords) => chords.map((chord, bar) => [bar * 4 + 1.5, chord, 0.2]);

const Dm = 'D3 F3 A3 F3';
const Gm = 'G2 Bb2 D3 Bb2';
const A = 'A2 C#3 E3 C#3';
const Bb = 'Bb2 D3 F3 D3';
const down = 'D3 C3 Bb2 A2';
const chords = { Dm: 'F4 A4', Gm: 'G4 Bb4', A: 'E4 G4', Bb: 'F4 Bb4' };

const under = (bass, over) => [
  ['bass', 0.46, walk(...bass)], ['pluck', 0.24, stab(...over.map((c) => chords[c]))], ['hat', 0.1, '..x.'],
  ['glow', 0.15, over.map((c, bar) => [bar * 4, chords[c], 3.7])], ['shaker', 0.14, 'o.xo'], ['kick', 0.18, 'x.......'],
];

const parts = {
  walk: { beats: 16, lines: under([Dm, Gm, A, down], ['Dm', 'Gm', 'A', 'Dm']) },
  first: {
    beats: 32,
    lines: [
      ...under([Dm, Gm, A, down, Dm, Bb, A, Dm], ['Dm', 'Gm', 'A', 'Dm', 'Dm', 'Bb', 'A', 'Dm']),
      ['bell', 0.16, [[6.5, 'Bb5'], [7, 'G5'], [15, 'F5']]],
      ['pluck', 0.42, [[2, 'A4'], [2.5, 'D5'], [3, 'F5'], [10, 'E5'], [10.5, 'C#5'], [11, 'A4'], [18, 'A4'], [18.5, 'D5'], [19, 'E5'], [22, 'D5'], [26, 'C#5'], [26.5, 'E5'], [27, 'A4'], [30, 'D5']]],
    ],
  },
  second: {
    beats: 32,
    lines: [
      ...under([Bb, Gm, Dm, A, Bb, Gm, A, down], ['Bb', 'Gm', 'Dm', 'A', 'Bb', 'Gm', 'A', 'Dm']),
      ['bell', 0.16, [[10.5, 'A5'], [11, 'D6'], [26.5, 'E6'], [27, 'C#6']]],
      ['pluck', 0.42, [[2, 'D5'], [3, 'Bb4'], [6, 'G4'], [6.5, 'Bb4'], [7, 'D5'], [14, 'E5'], [14.5, 'G5'], [15, 'E5'], [18, 'F5'], [19, 'D5'], [22, 'Bb4'], [22.5, 'D5'], [23, 'G5'], [30, 'A4']]],
      ['block', 0.12, '......x.......x.'],
    ],
  },
  /** A bar to breathe. */
  fill: { beats: 4, lines: [['bass', 0.46, [[0, 'A2', 0.5], [2, 'C#3', 0.5]]], ['block', 0.14, '..x...x.x.......'], ['hat', 0.1, '..x.']] },
  hurry: {
    beats: 16,
    lines: [
      ...under([Dm, Bb, Gm, A], ['Dm', 'Bb', 'Gm', 'A']),
      ['tick', 0.2, 'x...'],
      ['pluck', 0.42, [[2, 'D5'], [3, 'F5'], [6, 'D5'], [7, 'F5'], [10, 'D5'], [11, 'G5'], [14, 'C#5'], [15, 'E5']]],
    ],
  },
  end: {
    beats: 12,
    lines: [
      ['bass', 0.5, [...[0, 1, 2, 3].map((at) => [at, 'A2', 0.5]), ...[4, 5, 6, 7].map((at) => [at, 'Bb2', 0.5]), ...[8, 9, 10].map((at) => [at, 'A2 A3', 0.5]), [11, 'D2 D3', 1]]],
      ['pluck', 0.42, [[0, 'C#5'], [2, 'E5'], [4, 'D5'], [6, 'F5'], [8, 'E5'], [9, 'G5'], [10, 'A5'], [10.5, 'C#5']]],
      ['bar', 0.36, [[11, 'D4 F4 A4 D5', 1.5]]],
      ['tick', 0.4, 'x...'], ['tock', 0.34, '..x.'],
    ],
  },
};

/** One for each choice of time in TongueTied.kt, all at close to the same speed. */
const ORDERS = [
  // Still a choice in older apps, and this page can be newer than the app.
  [45, ['walk', 'first', 'hurry', 'end']],
  [60, ['walk', 'fill', 'first', 'fill', 'hurry', 'fill', 'hurry', 'end']],
  [90, ['walk', 'first', 'second', 'walk', 'walk', 'hurry', 'hurry', 'end']],
  [120, ['walk', 'first', 'second', 'walk', 'first', 'second', 'fill', 'hurry', 'hurry', 'end']],
];

export default {
  gain: 0.065,
  beat: 0.58,
  parts,
  order: (seconds) => ORDERS.reduce((best, next) => (Math.abs(next[0] - seconds) < Math.abs(best[0] - seconds) ? next : best))[1],
};
