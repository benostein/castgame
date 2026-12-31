// Somebody very sure of themselves, making it all up as they go along. Our own tune, a slightly lopsided waltz in
// D minor: a bass that takes one step to everyone else's two, a tune that keeps changing its mind, and a clock for
// the last few bars.

/** One low note, then the chord twice, for each bar. */
const step = (...roots) => ['bass', 0.46, roots.map((root, bar) => [bar * 3, root, 0.8])];
const sway = (...chords) => ['pluck', 0.22, chords.flatMap((chord, bar) => [[bar * 3 + 1, chord, 0.2], [bar * 3 + 2, chord, 0.2]])];
const held = (...chords) => ['glow', 0.17, chords.map((chord, bar) => [bar * 3, chord, 2.8])];
const brush = ['shaker', 0.1, '....x...o...'];

const parts = {
  /** Clearing their throat. */
  ahem: { beats: 6, lines: [step('D3', 'A2'), sway('F3 A3', 'E3 G3'), held('D3 A3', 'C#3 A3')] },
  claim: {
    beats: 24,
    lines: [
      step('D3', 'A2', 'G2', 'D3', 'Bb2', 'F2', 'E2', 'A2'),
      sway('F3 A3', 'F3 A3', 'Bb3 D4', 'F3 A3', 'D4 F4', 'A3 C4', 'G3 Bb3', 'G3 C#4'),
      held('F3 A3', 'F3 A3', 'G3 Bb3', 'F3 A3', 'F3 Bb3', 'F3 A3', 'E3 Bb3', 'E3 A3'),
      ['pluck', 0.52, [
        [0, 'A4'], [1.5, 'D5'], [2, 'E5'], [3, 'F5'], [5, 'D5'], [6, 'Bb4'], [7, 'D5'], [8, 'G5'], [9, 'F5'], [10.5, 'E5'], [11, 'D5'],
        [12, 'F5'], [13, 'D5'], [14, 'Bb4'], [15, 'C5'], [16.5, 'A4'], [17, 'F4'], [18, 'G4'], [19, 'Bb4'], [20, 'E5'], [21, 'C#5'], [23, 'A4'],
      ]],
      ['bell', 0.16, [[4.5, 'A5'], [11.5, 'A5'], [22, 'E6']]],
      brush,
    ],
  },
  /** With examples. */
  detail: {
    beats: 24,
    lines: [
      step('F2', 'C3', 'D3', 'A2', 'Bb2', 'F2', 'G2', 'A2'),
      sway('A3 C4', 'G3 C4', 'F3 A3', 'E3 A3', 'D4 F4', 'A3 C4', 'Bb3 D4', 'G3 C#4'),
      held('F3 C4', 'E3 C4', 'F3 A3', 'E3 A3', 'F3 Bb3', 'F3 A3', 'G3 Bb3', 'E3 A3'),
      ['pluck', 0.52, [
        [0, 'C5'], [1, 'F5'], [2, 'A5'], [3, 'G5'], [4.5, 'E5'], [5, 'C5'], [6, 'A5'], [7, 'F5'], [8, 'D5'], [9, 'E5'], [10, 'C5'], [11, 'A4'],
        [12, 'D5'], [12.5, 'F5'], [13.5, 'Bb5'], [15, 'A5'], [16, 'F5'], [17, 'C5'], [18, 'Bb4'], [19, 'D5'], [20, 'G5'], [21, 'E5'], [22, 'C#5'], [23, 'E5'],
      ]],
      ['bell', 0.16, [[5.5, 'G5'], [14.5, 'D6'], [17.5, 'F5']]],
      ['block', 0.11, '........x...........o...'],
      brush,
    ],
  },
  /** Not so sure now. */
  doubt: {
    beats: 12,
    lines: [
      step('Bb2', 'A2', 'G2', 'A2'),
      held('F3 D4', 'E3 C#4', 'D3 Bb3', 'E3 C#4'),
      ['bar', 0.27, [[1, 'D5'], [1.5, 'F5'], [4, 'C#5'], [4.5, 'E5'], [7, 'Bb4'], [7.5, 'D5'], [10, 'E5'], [10.5, 'A5']]],
      ['bell', 0.16, [[2.5, 'Bb5'], [8.5, 'G5']]],
      ['block', 0.12, '........x...'],
    ],
  },
  /** A long pause, and a look round the room. */
  pause: {
    beats: 12,
    lines: [step('D3', 'D3', 'C3', 'A2'), held('F3 A3', 'F3 A3', 'E3 G3', 'E3 C#4'), ['bell', 0.17, [[2, 'A5'], [5, 'F5'], [8, 'G5'], [11, 'E5']]], ['hat', 0.09, '....x...x...']],
  },
  /** Six bars with the clock in them, and out on the last beat but two. */
  finish: {
    beats: 18,
    lines: [
      step('G2', 'D3', 'E2', 'A2', 'A2'),
      ['bass', 0.55, [[15, 'D2 D3', 1.6]]],
      sway('Bb3 D4', 'F3 A3', 'G3 Bb3', 'G3 C#4', 'G3 C#4'),
      held('G3 Bb3', 'F3 A3', 'E3 Bb3', 'E3 A3', 'E3 A3'),
      ['pluck', 0.52, [
        [0, 'G4'], [0.5, 'Bb4'], [1, 'D5'], [2, 'G5'], [3, 'F5'], [4, 'D5'], [5, 'A4'], [6, 'E5'], [6.5, 'F5'], [7, 'G5'], [8, 'Bb5'], [9, 'A5'], [10, 'E5'], [11, 'C#5'],
        [12, 'E5'], [12.5, 'F5'], [13, 'G5'], [13.5, 'E5'], [14, 'C#5'], [14.5, 'E5'],
      ]],
      ['bar', 0.4, [[15, 'D4 F4 A4 D5', 1.5]]],
      ['tick', 0.36, 'x...........'], ['tock', 0.3, '....x...x...'], ['kick', 0.24, 'x...........'],
    ],
  },
};

/** One for each choice of time to write in LooselyDefined.kt. The vote has as long as the shortest. */
const ORDERS = [
  [60, ['ahem', 'claim', 'detail', 'claim', 'doubt', 'pause', 'finish']],
  [90, ['ahem', 'claim', 'detail', 'doubt', 'claim', 'detail', 'pause', 'claim', 'doubt', 'finish']],
  [120, ['ahem', 'claim', 'detail', 'doubt', 'claim', 'detail', 'pause', 'claim', 'detail', 'doubt', 'claim', 'pause', 'finish']],
];

export default {
  gain: 0.067,
  beat: 0.5,
  bar: 3,
  parts,
  order: (seconds) => ORDERS.reduce((best, next) => (Math.abs(next[0] - seconds) < Math.abs(best[0] - seconds) ? next : best))[1],
};
