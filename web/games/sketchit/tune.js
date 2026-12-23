// Something to doodle to. Our own tune, in G. It leaves plenty of gaps, as people are thinking and calling
// things out over it, until the last few seconds, when the clock comes in and it climbs to the end.

const oom = (...chords) => chords.flatMap(([low, high, chord], bar) => [[bar * 4, low], [bar * 4 + 2, high]].map(([at, note]) => [at, note, 0.5]));
const pah = (...chords) => chords.flatMap(([, , chord], bar) => [[bar * 4 + 1, chord, 0.2], [bar * 4 + 3, chord, 0.2]]);

const G = ['G2', 'D3', 'B3 D4'];
const Em = ['E2', 'B2', 'B3 E4'];
const C = ['C3', 'G2', 'C4 E4'];
const D = ['D3', 'A2', 'A3 F#4'];
const Am = ['A2', 'E3', 'C4 E4'];

const held = (...chords) => chords.map(([, , chord], bar) => [bar * 4, chord, 3.7]);

const under = (...chords) => [
  ['bass', 0.5, oom(...chords)], ['pluck', 0.36, pah(...chords)], ['hat', 0.12, '..x.'],
  ['glow', 0.22, held(...chords)], ['shaker', 0.23, 'o.xo'], ['kick', 0.28, 'x.......'],
];

const parts = {
  first: {
    beats: 32,
    lines: [
      ...under(G, Em, C, D, G, Em, Am, D),
      ['pluck', 0.6, [
        [0, 'B4'], [0.5, 'D5'], [1.5, 'G4'], [5, 'E5'], [5.5, 'D5'], [6.5, 'B4'], [8, 'C5'], [8.5, 'E5'], [9.5, 'G4'], [13, 'A4'], [14, 'D5'],
        [16, 'B4'], [16.5, 'D5'], [17.5, 'G5'], [21, 'E5'], [21.5, 'D5'], [22.5, 'B4'], [24, 'C5'], [24.5, 'B4'], [25.5, 'A4'], [29, 'F#4'], [30, 'A4'],
      ]],
      ['bell', 0.2, [[10.5, 'G5'], [11, 'C6'], [15, 'A5'], [26.5, 'C6'], [27, 'E6'], [31, 'D6']]],
    ],
  },
  second: {
    beats: 32,
    lines: [
      ...under(C, G, Am, G, C, G, Am, D),
      ['pluck', 0.6, [
        [1, 'E5'], [1.5, 'E5'], [2.5, 'C5'], [5, 'D5'], [5.5, 'D5'], [6.5, 'B4'], [8, 'A4'], [8.5, 'C5'], [9.5, 'E5'], [12, 'D5'], [14, 'B4'],
        [17, 'E5'], [17.5, 'G5'], [18.5, 'E5'], [21, 'D5'], [21.5, 'B4'], [22.5, 'G4'], [24, 'A4'], [25.5, 'C5'], [28, 'A4'], [29.5, 'F#4'], [30, 'D4'],
      ]],
      ['bell', 0.2, [[3, 'G5'], [3.5, 'C6'], [10.5, 'C6'], [11, 'A5'], [19.5, 'C6'], [26.5, 'E6'], [27, 'C6'], [31, 'A5']]],
      ['block', 0.16, '..............x.'],
    ],
  },
  rest: { beats: 16, lines: under(G, Em, C, D) },
  /** A bar to breathe, before going round again. */
  fill: { beats: 4, lines: [['bass', 0.5, [[0, 'D3', 0.5], [2, 'A2', 0.5]]], ['block', 0.2, '..x...x.x.......'], ['hat', 0.12, '..x.']] },
  /** Time's getting on: the clock can be heard under it. */
  hurry: {
    beats: 16,
    lines: [
      ...under(Em, C, Am, D),
      ['pluck', 0.6, [[0, 'E5'], [0.5, 'G5'], [1.5, 'B4'], [4, 'E5'], [4.5, 'G5'], [5.5, 'C5'], [8, 'C5'], [8.5, 'E5'], [9.5, 'A4'], [12, 'D5'], [12.5, 'F#5'], [13.5, 'A5']]],
      ['tick', 0.2, 'x...'],
    ],
  },
  end: {
    beats: 12,
    lines: [
      ['bass', 0.55, [...[0, 1, 2, 3].map((at) => [at, 'D3', 0.5]), ...[4, 5, 6, 7].map((at) => [at, 'D2 D3', 0.5]), ...[8, 9, 10].map((at) => [at, 'D2 D3', 0.5]), [11, 'G2 G3', 1]]],
      ['pluck', 0.5, [[0, 'A4 C5'], [2, 'A4 C5'], [4, 'B4 D5'], [6, 'B4 D5'], [8, 'C5 E5'], [9, 'C5 E5'], [10, 'C5 F#5'], [10.5, 'C5 F#5']]],
      ['bar', 0.4, [[11, 'G4 B4 D5 G5', 1.5]]],
      ['tick', 0.42, 'x...'], ['tock', 0.36, '..x.'],
      ['snare', 0.16, `${'.'.repeat(32)}o.o.o.o.ooxx....`],
    ],
  },
};

/**
 * One for each choice of drawing time in SketchIt.kt. They're all at exactly the same speed, so the TV can
 * get the tune ready while someone's picking a word, before it knows how long they'll have.
 */
const ORDERS = [
  [60, ['rest', 'first', 'second', 'hurry', 'end']],
  [80, ['rest', 'first', 'fill', 'second', 'first', 'hurry', 'end']],
  [120, ['rest', 'first', 'second', 'fill', 'first', 'rest', 'fill', 'second', 'fill', 'hurry', 'hurry', 'end']],
];

export default {
  gain: 0.067,
  beat: 5 / 9,
  parts,
  order: (seconds) => ORDERS.reduce((best, next) => (Math.abs(next[0] - seconds) < Math.abs(best[0] - seconds) ? next : best))[1],
};
