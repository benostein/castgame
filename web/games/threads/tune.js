// In and out, like a needle. Our own tune, in F and mostly on five notes: a small stitch that goes up through one
// bar and down through the next, over a treadle that never stops. The last bars pull it tight.

/** The treadle: down on the beat and back up between, two bars for each pair of roots. */
const treadle = (...bars) => bars.flatMap(([low, high], bar) => [[bar * 4, low, 0.5], [bar * 4 + 1, high, 0.25], [bar * 4 + 2, low, 0.5], [bar * 4 + 3, high, 0.25], [bar * 4 + 3.5, high, 0.25]]);
const held = (level, ...chords) => ['glow', level, chords.map((chord, bar) => [bar * 4, chord, 3.7])];
const dabs = (level, ...chords) => ['pluck', level, chords.flatMap((chord, bar) => [[bar * 4 + 1.5, chord, 0.2], [bar * 4 + 3, chord, 0.2]])];

const F = ['F2', 'C3'];
const Dm = ['D2', 'A2'];
const Bb = ['Bb2', 'F3'];
const C = ['C3', 'G3'];
const Gm = ['G2', 'D3'];

const machine = [['shaker', 0.14, 'x.o.'], ['tock', 0.1, '..x.']];

const parts = {
  /** Threading the needle. */
  wind: { beats: 8, lines: [['bass', 0.46, treadle(F, C)], held(0.2, 'A3 C4', 'G3 C4'), ['bar', 0.34, [[4, 'C5'], [4.5, 'D5'], [5, 'F5'], [6, 'G5'], [7, 'C6']]], ['shaker', 0.14, 'x.o.']] },
  stitch: {
    beats: 16,
    lines: [
      ['bass', 0.5, treadle(F, Dm, Bb, C)],
      held(0.18, 'A3 C4', 'A3 D4', 'Bb3 D4', 'G3 C4'),
      dabs(0.24, 'A4 C5', 'A4 D5', 'Bb4 D5', 'G4 C5'),
      ['bar', 0.46, [[0, 'F4'], [0.5, 'A4'], [1, 'C5'], [2, 'F5'], [4, 'D5'], [4.5, 'C5'], [5, 'A4'], [6, 'D4'], [8, 'D4'], [8.5, 'F4'], [9, 'Bb4'], [10, 'D5'], [12, 'C5'], [12.5, 'A4'], [13, 'G4', 1.5]]],
      ...machine,
    ],
  },
  /** The same going the other way, and further. */
  back: {
    beats: 16,
    lines: [
      ['bass', 0.5, treadle(Bb, F, Gm, C)],
      held(0.18, 'Bb3 D4', 'A3 C4', 'Bb3 D4', 'G3 C4'),
      dabs(0.24, 'Bb4 D5', 'A4 C5', 'Bb4 D5', 'G4 E5'),
      ['bar', 0.46, [[0, 'F5'], [0.5, 'D5'], [1, 'Bb4'], [2, 'F4'], [4, 'A4'], [4.5, 'C5'], [5, 'F5'], [6, 'A5'], [8, 'G5'], [8.5, 'F5'], [9, 'D5'], [10, 'Bb4'], [12, 'C5'], [12.5, 'D5'], [13, 'E5'], [14, 'G5']]],
      ['bell', 0.18, [[3, 'D6'], [7, 'C6'], [11, 'Bb5'], [15, 'E6']]],
      ...machine,
    ],
  },
  /** Only the treadle and a few high notes, for a rest. */
  hem: {
    beats: 16,
    lines: [
      ['bass', 0.46, treadle(Dm, Bb, Gm, C)],
      held(0.22, 'A3 D4', 'Bb3 D4', 'Bb3 D4', 'G3 C4'),
      ['bell', 0.24, [[1, 'A5'], [3, 'F5'], [5, 'D6'], [9, 'Bb5'], [11, 'G5'], [13, 'C6']]],
      ['shaker', 0.12, 'x...'],
    ],
  },
  hurry: {
    beats: 16,
    lines: [
      ['bass', 0.56, treadle(Dm, Bb, Gm, C)],
      held(0.18, 'A3 D4', 'Bb3 D4', 'Bb3 D4', 'Bb3 E4'),
      dabs(0.28, 'A4 D5', 'Bb4 D5', 'Bb4 D5', 'G4 E5'),
      ['bar', 0.48, [
        [0, 'D5'], [0.5, 'F5'], [1, 'A5'], [1.5, 'F5'], [2, 'D5'], [3, 'A4'], [4, 'D5'], [4.5, 'F5'], [5, 'Bb5'], [5.5, 'F5'], [6, 'D5'], [7, 'Bb4'],
        [8, 'D5'], [8.5, 'G5'], [9, 'Bb5'], [9.5, 'G5'], [10, 'D5'], [11, 'Bb4'], [12, 'E5'], [12.5, 'G5'], [13, 'Bb5'], [13.5, 'G5'], [14, 'E5'], [15, 'C5'],
      ]],
      ['kick', 0.24, 'x...'], ['hat', 0.12, '..x.'], ...machine,
    ],
  },
  /** Pulled tight, and a knot in it. */
  knot: {
    beats: 16,
    lines: [
      ['bass', 0.58, [...[0, 1, 2, 3].map((at) => [at, 'Bb2', 0.4]), ...[4, 5, 6, 7].map((at) => [at, 'B2', 0.4]), ...[8, 9, 10, 11, 12, 13, 14].map((at) => [at, 'C3', 0.4]), [15, 'F2 F3', 1]]],
      held(0.2, 'Bb3 D4', 'B3 D4', 'Bb3 E4'),
      ['bar', 0.46, [
        [0, 'D5'], [0.5, 'F5'], [1, 'Bb5'], [2, 'F5'], [3, 'D5'], [4, 'D5'], [4.5, 'G5'], [5, 'B5'], [6, 'G5'], [7, 'D5'],
        [8, 'C5'], [8.5, 'E5'], [9, 'G5'], [10, 'C5'], [10.5, 'E5'], [11, 'Bb5'], [12, 'G5'], [12.5, 'Bb5'], [13, 'C6'], [13.5, 'Bb5'], [14, 'G5'], [14.5, 'E5'], [15, 'F4 A4 C5 F5', 1.5],
      ]],
      ['tick', 0.4, 'x...'], ['tock', 0.34, '..x.'], ['kick', 0.3, 'x...'], ['shaker', 0.14, 'x.o.'],
    ],
  },
};

const seam = ['stitch', 'back'];

/** One for each choice of time in LooseThreads.kt. */
const ORDERS = [
  [60, ['wind', ...seam, 'hem', ...seam, 'hurry', 'knot']],
  [120, ['wind', ...seam, 'hem', ...seam, 'hem', ...seam, 'hem', 'wind', ...seam, 'hurry', 'hurry', 'knot']],
  [180, ['wind', ...seam, 'hem', ...seam, 'hem', ...seam, 'hem', ...seam, 'hem', ...seam, 'hem', ...seam, 'hem', 'hurry', 'hurry', 'back', 'knot']],
];

export default {
  gain: 0.067,
  beat: 0.5,
  parts,
  order: (seconds) => ORDERS.reduce((best, next) => (Math.abs(next[0] - seconds) < Math.abs(best[0] - seconds) ? next : best))[1],
};
