// Off and running. Our own tune, in G: a bass that trots along with a tune hopping about on top, a stop to look
// both ways, and a clock for the last stretch.

/** The root, a hop up to the fifth, and back round to the next one. */
const trot = (...bars) => bars.flatMap(([root, fifth, next], bar) => [[bar * 4, root, 0.4], [bar * 4 + 1.5, fifth, 0.3], [bar * 4 + 2, root, 0.4], [bar * 4 + 3, fifth, 0.3], [bar * 4 + 3.5, next, 0.3]]);
/** Two short chords a bar, off the beat. */
const chop = (...chords) => chords.flatMap((chord, bar) => [[bar * 4 + 1, chord, 0.15], [bar * 4 + 2.5, chord, 0.15]]);
const held = (...chords) => ['glow', 0.16, chords.map((chord, bar) => [bar * 4, chord, 3.7])];

const G = ['G2', 'D3', 'F#2'];
const Em = ['E2', 'B2', 'D3'];
const C = ['C3', 'G2', 'B2'];
const D = ['D3', 'A2', 'F#2'];
const Am = ['A2', 'E3', 'C3'];
const Bm = ['B2', 'F#2', 'A2'];

const beat = [['shaker', 0.12, 'o.xo'], ['kick', 0.2, 'x.......']];

const parts = {
  /** On your marks. */
  ready: { beats: 8, lines: [['bass', 0.46, trot(G, D)], ['pluck', 0.24, chop('B3 D4', 'A3 D4')], held('G3 D4', 'F#3 D4'), ['hat', 0.1, '..x.']] },
  first: {
    beats: 32,
    lines: [
      ['bass', 0.46, trot(G, Em, C, D, G, Em, Am, D)],
      ['pluck', 0.24, chop('B3 D4', 'B3 E4', 'C4 E4', 'A3 D4', 'B3 D4', 'B3 E4', 'C4 E4', 'C4 F#4')],
      held('G3 D4', 'G3 E4', 'G3 E4', 'F#3 D4', 'G3 D4', 'G3 E4', 'A3 E4', 'F#3 D4'),
      ['bell', 0.16, [[7, 'B5'], [15, 'A5'], [23, 'E6'], [30, 'D6'], [31, 'F#5']]],
      ['pluck', 0.5, [
        [0, 'D5'], [0.5, 'B4'], [1.5, 'D5'], [2, 'G5'], [4, 'E5'], [4.5, 'D5'], [5.5, 'B4'], [8, 'C5'], [8.5, 'E5'], [9.5, 'G5'], [10, 'E5'], [12, 'D5'], [13, 'A4'],
        [16, 'D5'], [16.5, 'B4'], [17.5, 'D5'], [18, 'G5'], [20, 'B5'], [20.5, 'G5'], [21.5, 'E5'], [24, 'C5'], [24.5, 'E5'], [25.5, 'A5'], [26, 'G5'], [28, 'F#5'], [29, 'D5'],
      ]],
      ...beat,
    ],
  },
  second: {
    beats: 32,
    lines: [
      ['bass', 0.46, trot(C, D, Bm, Em, C, D, Am, D)],
      ['pluck', 0.24, chop('C4 E4', 'A3 D4', 'B3 D4', 'B3 E4', 'C4 E4', 'A3 D4', 'C4 E4', 'C4 F#4')],
      held('G3 E4', 'F#3 D4', 'F#3 D4', 'G3 E4', 'G3 E4', 'F#3 D4', 'A3 E4', 'F#3 D4'),
      ['bell', 0.16, [[6.5, 'A5'], [7, 'D6'], [14.5, 'B5'], [15, 'E6'], [31, 'D6']]],
      ['pluck', 0.5, [
        [0, 'E5'], [1, 'G5'], [1.5, 'E5'], [2.5, 'C5'], [4, 'F#5'], [5, 'A5'], [5.5, 'F#5'], [8, 'D5'], [9, 'F#5'], [9.5, 'D5'], [10.5, 'B4'], [12, 'E5'], [12.5, 'G5'], [13.5, 'B5'],
        [16, 'E5'], [17, 'G5'], [17.5, 'E5'], [18.5, 'C5'], [20, 'F#5'], [21, 'A5'], [21.5, 'D5'], [24, 'C5'], [24.5, 'B4'], [25, 'C5'], [25.5, 'E5'], [28, 'D5'], [28.5, 'E5'], [29, 'F#5'], [29.5, 'A5'],
      ]],
      ['block', 0.12, '......x.......x.'],
      ...beat,
    ],
  },
  /** Only the bass and a few notes, so there's somewhere to come back from. */
  jog: {
    beats: 16,
    lines: [
      ['bass', 0.46, trot(Em, C, G, D)],
      held('G3 E4', 'G3 E4', 'G3 D4', 'F#3 D4'),
      ['bar', 0.28, [[1, 'E5'], [1.5, 'B5'], [5, 'E5'], [5.5, 'C5'], [9, 'D5'], [9.5, 'B5'], [13, 'A5'], [13.5, 'F#5']]],
      ['bell', 0.16, [[3, 'G5'], [11, 'G5']]],
      ['hat', 0.1, '..x.'], ['block', 0.12, '......x.........'],
    ],
  },
  /** Both ways, then cross. */
  look: { beats: 4, lines: [['bass', 0.5, [[0, 'D2', 0.5]]], ['block', 0.2, '....x..x........'], held('F#3 C4')] },
  push: {
    beats: 16,
    lines: [
      ['bass', 0.5, trot(C, D, Em, D)],
      ['pluck', 0.26, chop('C4 E4', 'A3 D4', 'B3 E4', 'C4 F#4')],
      held('G3 E4', 'F#3 D4', 'G3 E4', 'F#3 C4'),
      ['pluck', 0.5, [[0, 'E5'], [1, 'G5'], [2, 'E5'], [3, 'C5'], [4, 'D5'], [5, 'F#5'], [6, 'A5'], [7, 'F#5'], [8, 'G5'], [9, 'B5'], [10, 'G5'], [11, 'E5'], [12, 'F#5'], [13, 'A5'], [14, 'C6'], [15, 'A5']]],
      ['tick', 0.2, 'x...'], ['kick', 0.24, 'x...'], ['shaker', 0.12, 'o.xo'],
    ],
  },
  finish: {
    beats: 16,
    lines: [
      ['bass', 0.55, [...[0, 1, 2, 3].map((at) => [at, 'C3', 0.4]), ...[4, 5, 6, 7].map((at) => [at, 'A2', 0.4]), ...[8, 9, 10, 11, 12, 13, 14].map((at) => [at, 'D2 D3', 0.4]), [15, 'G2 G3', 1]]],
      held('G3 E4', 'A3 E4', 'F#3 C4'),
      ['pluck', 0.5, [
        [0, 'E5'], [0.5, 'G5'], [1, 'C6'], [2, 'G5'], [2.5, 'E5'], [3, 'G5'], [4, 'E5'], [4.5, 'A5'], [5, 'C6'], [6, 'A5'], [6.5, 'E5'], [7, 'A5'],
        [8, 'F#5'], [8.5, 'A5'], [9, 'D5'], [9.5, 'F#5'], [10, 'A5'], [10.5, 'D5'], [11, 'F#5'], [12, 'A5'], [12.5, 'F#5'], [13, 'A5'], [13.5, 'C6'], [14, 'A5'], [14.5, 'F#5'],
      ]],
      ['bar', 0.4, [[15, 'G4 B4 D5 G5', 1.5]]],
      ['tick', 0.42, 'x...'], ['tock', 0.36, '..x.'], ['kick', 0.3, 'x...'],
      ['snare', 0.14, `${'.'.repeat(48)}o.o.o.oooxx.....`],
    ],
  },
};

/** One for each choice of time in HeadStart.kt. */
const ORDERS = [
  [60, ['ready', 'first', 'second', 'jog', 'push', 'finish']],
  [90, ['ready', 'first', 'second', 'jog', 'look', 'ready', 'first', 'jog', 'push', 'finish']],
  [120, ['ready', 'first', 'second', 'jog', 'look', 'ready', 'first', 'second', 'jog', 'look', 'ready', 'jog', 'push', 'finish']],
];

export default {
  gain: 0.067,
  beat: 0.5,
  parts,
  order: (seconds) => ORDERS.reduce((best, next) => (Math.abs(next[0] - seconds) < Math.abs(best[0] - seconds) ? next : best))[1],
};
