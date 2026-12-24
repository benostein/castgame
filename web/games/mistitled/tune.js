// Tiptoeing round a gallery after closing time. Our own tune, in A minor: a creeping bass, a few notes that
// stop and look round, and in the last few seconds a clock and a scramble for the door.

const creep = (...bars) => bars.flatMap(([a, b, c], bar) => [[bar * 4, a, 0.3], [bar * 4 + 1.5, b, 0.3], [bar * 4 + 3, c, 0.3]]);
const stabs = (...chords) => chords.map((chord, bar) => [bar * 4 + 2, chord, 0.2]);

const Am = ['A2', 'E3', 'C3'];
const F = ['F2', 'C3', 'A2'];
const Dm = ['D3', 'A2', 'F2'];
const E = ['E2', 'B2', 'G#2'];

/** The dark behind it all. */
const dark = (...chords) => ['glow', 0.22, chords.map((chord, bar) => [bar * 4, chord, 3.7])];
const rustle = ['shaker', 0.1, '..o.'];

const under = [['bass', 0.5, creep(Am, Am, F, E)], ['pluck', 0.3, stabs('C4 E4', 'C4 E4', 'A3 C4', 'G#3 B3')], ['block', 0.12, '......x.........'], dark('E3 C4', 'E3 C4', 'F3 C4', 'E3 B3'), rustle];
const lower = [['bass', 0.5, creep(Dm, Am, F, E)], ['pluck', 0.3, stabs('D4 F4', 'C4 E4', 'A3 C4', 'B3 D4')], ['block', 0.12, '..............x.'], dark('D3 A3', 'E3 C4', 'F3 C4', 'E3 B3'), rustle];
/** The same four bars again, after the first. */
const again = (lines, by = 16) => lines.map(([voice, force, notes]) => (
  [voice, force, typeof notes === 'string' ? notes : [...notes, ...notes.map(([at, ...rest]) => [at + by, ...rest])]]));

const parts = {
  hush: { beats: 8, lines: [['bass', 0.5, creep(Am, E)], ['hat', 0.1, '........x.......'], dark('E3 C4', 'E3 B3')] },
  tiptoe: {
    beats: 32,
    lines: [
      ...again(under),
      ['bell', 0.18, [[3.5, 'E6'], [11.5, 'C6'], [19.5, 'E6'], [31, 'B5']]],
      ['pluck', 0.6, [
        [0, 'A4'], [1, 'C5'], [1.5, 'B4'], [2.5, 'A4'], [5, 'E5'], [6.5, 'D#5'], [7, 'E5'], [8, 'F5'], [9, 'E5'], [9.5, 'C5'], [10.5, 'A4'], [13, 'B4'], [14.5, 'G#4'],
        [16, 'A4'], [17, 'C5'], [17.5, 'B4'], [18.5, 'A4'], [21, 'A5'], [22.5, 'G#5'], [23, 'A5'], [24, 'F5'], [25, 'D5'], [25.5, 'C5'], [26.5, 'A4'], [28, 'G#4'], [29, 'B4'], [30, 'E4'],
      ]],
    ],
  },
  corner: {
    beats: 32,
    lines: [
      ...again(lower),
      ['bell', 0.18, [[15, 'G#5'], [15.5, 'B5'], [20, 'A5'], [31, 'E6']]],
      ['pluck', 0.6, [
        [1, 'D5'], [1.5, 'F5'], [3, 'D5'], [5, 'C5'], [5.5, 'E5'], [7, 'C5'], [8, 'A4'], [8.5, 'C5'], [9, 'F5'], [11, 'E5'], [12.5, 'D5'], [14, 'B4'],
        [17, 'F5'], [17.5, 'A5'], [19, 'F5'], [21, 'E5'], [21.5, 'A5'], [23, 'E5'], [24, 'C5'], [25.5, 'A4'], [27, 'F4'], [28, 'E4'], [28.5, 'G#4'], [29, 'B4'], [30, 'D5'],
      ]],
      ['hat', 0.1, '..x.'],
    ],
  },
  peek: {
    beats: 16,
    lines: [...under, ['bell', 0.18, [[3, 'C6'], [11, 'C6']]], ['bar', 0.3, [[1, 'E5'], [1.5, 'A5'], [6, 'E5'], [6.5, 'C5'], [9, 'F5'], [9.5, 'A5'], [14, 'G#5'], [14.5, 'B4']]]],
  },
  freeze: { beats: 4, lines: [['bass', 0.5, [[0, 'E2', 0.5]]], ['block', 0.2, '....x..x........']] },
  /** Somebody's coming. */
  footsteps: {
    beats: 16,
    lines: [
      ...lower,
      ['pluck', 0.55, [[0, 'D5'], [1, 'F5'], [2, 'E5'], [3, 'D5'], [4, 'C5'], [5, 'E5'], [6, 'D5'], [7, 'C5'], [8, 'A4'], [9, 'C5'], [10, 'F5'], [11, 'A5'], [12, 'G#5'], [13, 'E5'], [14, 'D5'], [15, 'B4']]],
      ['tick', 0.2, 'x...'], ['kick', 0.24, 'x...'],
    ],
  },
  run: {
    beats: 12,
    lines: [
      ['bass', 0.55, [...[0, 1, 2, 3].map((at) => [at, 'D3', 0.4]), ...[4, 5, 6, 7].map((at) => [at, 'F2 F3', 0.4]), ...[8, 9, 10].map((at) => [at, 'E2 E3', 0.4]), [11, 'A2 A3', 1]]],
      ['pluck', 0.5, [[0, 'D5'], [0.5, 'E5'], [1, 'F5'], [2, 'D5'], [2.5, 'E5'], [3, 'F5'], [4, 'F5'], [4.5, 'G5'], [5, 'A5'], [6, 'F5'], [6.5, 'G5'], [7, 'A5'], [8, 'G#5'], [8.5, 'B5'], [9, 'G#5'], [9.5, 'E5'], [10, 'G#5'], [10.5, 'B5']]],
      ['bar', 0.4, [[11, 'A4 C5 E5 A5', 1.5]]],
      ['tick', 0.42, 'x...'], ['tock', 0.36, '..x.'], ['kick', 0.32, 'x...'],
      ['snare', 0.14, `${'.'.repeat(32)}o.o.o.o.ooxx....`],
    ],
  },
};

/**
 * One for the vote, and one for each choice of drawing time in Mistitled.kt. Making up titles has as long as the shortest.
 * They're all within a hair of the same speed.
 */
const ORDERS = [
  // The vote in apps from before it was longer: this page can be newer than the app.
  [25, ['peek', 'freeze', 'footsteps', 'run']],
  [45, ['hush', 'tiptoe', 'peek', 'freeze', 'footsteps', 'run']],
  [60, ['hush', 'tiptoe', 'corner', 'peek', 'footsteps', 'run']],
  [90, ['hush', 'tiptoe', 'corner', 'peek', 'tiptoe', 'hush', 'peek', 'footsteps', 'run']],
  [120, ['hush', 'tiptoe', 'corner', 'peek', 'tiptoe', 'corner', 'peek', 'tiptoe', 'freeze', 'footsteps', 'run']],
];

export default {
  gain: 0.067,
  beat: 25 / 48,
  parts,
  order: (seconds) => ORDERS.reduce((best, next) => (Math.abs(next[0] - seconds) < Math.abs(best[0] - seconds) ? next : best))[1],
};
