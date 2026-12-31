// Tiptoeing about with something to hide. Our own tune, in D minor: a bass on its toes, a tune that keeps stopping to
// look over its shoulder, and a clock once there's nowhere left to hide.

/** On its toes: a step, a hop up, and a step back. */
const creep = (...bars) => bars.flatMap(([root, fifth, next], bar) => [[bar * 4, root, 0.3], [bar * 4 + 1, fifth, 0.2], [bar * 4 + 2, root, 0.3], [bar * 4 + 3.5, next, 0.2]]);
/** One short chord a bar, just after you'd expect it. */
const peek = (...chords) => chords.map((chord, bar) => [bar * 4 + 2.5, chord, 0.15]);
const held = (...chords) => ['glow', 0.16, chords.map((chord, bar) => [bar * 4, chord, 3.7])];

const Dm = ['D2', 'A2', 'C#3'];
const Gm = ['G2', 'D3', 'F2'];
const Bb = ['Bb2', 'F2', 'A2'];
const A = ['A2', 'E2', 'C#2'];
const F = ['F2', 'C3', 'E2'];

const steps = [['shaker', 0.1, '..x.'], ['block', 0.12, '......x.........']];

const parts = {
  /** Is anyone about? */
  door: { beats: 8, lines: [['bass', 0.46, creep(Dm, Dm)], held('F3 A3', 'F3 A3'), ['block', 0.14, '......x.......x.']] },
  first: {
    beats: 32,
    lines: [
      ['bass', 0.46, creep(Dm, Dm, Gm, A, Dm, Bb, Gm, A)],
      ['pluck', 0.24, peek('F4 A4', 'F4 A4', 'G4 Bb4', 'G4 C#5', 'F4 A4', 'F4 Bb4', 'G4 Bb4', 'G4 C#5')],
      held('F3 A3', 'F3 A3', 'G3 Bb3', 'G3 C#4', 'F3 A3', 'F3 Bb3', 'G3 Bb3', 'G3 C#4'),
      ['bell', 0.15, [[7, 'A5'], [15, 'E5'], [23, 'F5'], [31, 'C#6']]],
      ['pluck', 0.5, [
        [0, 'D5'], [0.5, 'F5'], [1.5, 'A5'], [4, 'G#5'], [4.5, 'A5'], [5.5, 'F5'], [8, 'G5'], [8.5, 'Bb5'], [9.5, 'G5'], [10, 'D5'], [12, 'E5'], [13, 'C#5'],
        [16, 'D5'], [16.5, 'F5'], [17.5, 'A5'], [18, 'D6'], [20, 'Bb5'], [20.5, 'A5'], [21.5, 'F5'], [24, 'G5'], [24.5, 'F5'], [25.5, 'E5'], [26, 'D5'], [28, 'C#5'], [28.5, 'E5'], [29.5, 'A5'],
      ]],
      ...steps,
    ],
  },
  second: {
    beats: 16,
    lines: [
      ['bass', 0.46, creep(Bb, F, Gm, A)],
      ['pluck', 0.24, peek('F4 Bb4', 'F4 C5', 'G4 Bb4', 'G4 C#5')],
      held('F3 Bb3', 'F3 C4', 'G3 Bb3', 'G3 C#4'),
      ['bell', 0.15, [[3, 'D6'], [7, 'C6'], [11, 'Bb5']]],
      ['bar', 0.34, [[0, 'D5'], [1, 'F5'], [1.5, 'Bb5'], [4, 'C5'], [5, 'F5'], [5.5, 'A5'], [8, 'Bb4'], [9, 'D5'], [9.5, 'G5'], [12, 'A5'], [12.5, 'G5'], [13, 'E5'], [13.5, 'C#5']]],
      ...steps,
    ],
  },
  /** Somebody's coming. */
  freeze: { beats: 2, lines: [['bass', 0.5, [[0, 'D2', 0.4]]], ['block', 0.2, '....x.x.']] },
  scurry: {
    beats: 16,
    lines: [
      ['bass', 0.5, creep(Dm, Bb, Gm, A)],
      ['pluck', 0.26, peek('F4 A4', 'F4 Bb4', 'G4 Bb4', 'G4 C#5')],
      held('F3 A3', 'F3 Bb3', 'G3 Bb3', 'G3 C#4'),
      ['pluck', 0.5, [
        [0, 'D5'], [0.5, 'E5'], [1, 'F5'], [2, 'A5'], [3, 'F5'], [4, 'D5'], [4.5, 'F5'], [5, 'Bb5'], [6, 'A5'], [7, 'F5'],
        [8, 'G5'], [8.5, 'A5'], [9, 'Bb5'], [10, 'D6'], [11, 'Bb5'], [12, 'A5'], [12.5, 'G5'], [13, 'E5'], [14, 'C#5'], [15, 'E5'],
      ]],
      ['tick', 0.2, 'x...'], ['kick', 0.22, 'x.......'], ['shaker', 0.12, 'o.xo'],
    ],
  },
  finish: {
    beats: 16,
    lines: [
      ['bass', 0.55, [...[0, 1, 2, 3].map((at) => [at, 'Bb2', 0.4]), ...[4, 5, 6, 7].map((at) => [at, 'G2', 0.4]), ...[8, 9, 10, 11, 12, 13, 14].map((at) => [at, 'A2 A1', 0.4]), [15, 'D2 D3', 1]]],
      held('F3 Bb3', 'G3 Bb3', 'G3 C#4'),
      ['pluck', 0.5, [
        [0, 'F5'], [0.5, 'D5'], [1, 'F5'], [2, 'Bb5'], [2.5, 'A5'], [3, 'F5'], [4, 'G5'], [4.5, 'D5'], [5, 'G5'], [6, 'Bb5'], [6.5, 'A5'], [7, 'G5'],
        [8, 'A5'], [8.5, 'E5'], [9, 'A5'], [9.5, 'G5'], [10, 'E5'], [10.5, 'C#5'], [11, 'E5'], [12, 'G5'], [12.5, 'E5'], [13, 'G5'], [13.5, 'Bb5'], [14, 'A5'], [14.5, 'C#5'],
      ]],
      ['bar', 0.4, [[15, 'D4 F4 A4 D5', 1.5]]],
      ['tick', 0.42, 'x...'], ['tock', 0.36, '..x.'], ['kick', 0.3, 'x...'],
      ['snare', 0.14, `${'.'.repeat(48)}o.o.o.oooxx.....`],
    ],
  },
};

/** One for each time in BitSus.kt. There's only the one. */
const ORDERS = [
  [45, ['door', 'first', 'second', 'freeze', 'scurry', 'finish']],
];

export default {
  gain: 0.067,
  beat: 0.5,
  parts,
  order: (seconds) => ORDERS.reduce((best, next) => (Math.abs(next[0] - seconds) < Math.abs(best[0] - seconds) ? next : best))[1],
};
