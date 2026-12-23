// Something to roll to. Our own tune, a lazy stroll in G, going round until the
// game's over. Dice land over the top of it every few seconds, so it leaves plenty of gaps for them.

/** Four beats to a bar: the bass walks up on one and three, and the chord answers off the beat. */
const under = (...chords) => [
  ['bass', 0.42, chords.flatMap(([low, high], bar) => [[bar * 4, low, 0.9], [bar * 4 + 2, high, 0.9]])],
  ['pluck', 0.18, chords.flatMap(([, , chord], bar) => [[bar * 4 + 1.5, chord, 0.2], [bar * 4 + 3.5, chord, 0.2]])],
  ['glow', 0.15, chords.map(([, , chord], bar) => [bar * 4, chord, 3.7])],
];
const brush = [['hat', 0.07, '..x...x.'], ['shaker', 0.14, 'o.xo'], ['kick', 0.2, 'x.......']];

const G = ['G2', 'D3', 'B3 D4 G4'];
const Em = ['E2', 'B2', 'B3 E4 G4'];
const C = ['C3', 'G2', 'C4 E4 G4'];
const D = ['D3', 'A2', 'A3 D4 F#4'];
const Am = ['A2', 'E3', 'A3 C4 E4'];
const Bm = ['B2', 'F#3', 'B3 D4 F#4'];

const parts = {
  rest: { beats: 16, lines: [...under(G, Em, C, D), ...brush] },
  first: {
    beats: 16,
    lines: [
      ...under(G, Em, C, D),
      ...brush,
      ['bell', 0.18, [[4.5, 'G5'], [5, 'B5'], [13, 'A5']]],
      ['bar', 0.36, [[0, 'D5'], [1.5, 'B4'], [2, 'G4', 1.5], [6, 'B4'], [7, 'E5', 1.5], [9.5, 'E5'], [10, 'D5'], [11, 'C5', 1.5], [14, 'A4', 1.5]]],
    ],
  },
  second: {
    beats: 16,
    lines: [
      ...under(C, G, Am, D),
      ...brush,
      ['bell', 0.18, [[4, 'B5'], [8, 'C6'], [12.5, 'A5']]],
      ['bar', 0.36, [[0, 'E5'], [1.5, 'G5'], [2, 'E5', 1.5], [5, 'D5'], [6, 'B4', 1.5], [9, 'C5'], [9.5, 'D5'], [10, 'E5', 1.5], [13, 'F#5'], [14, 'D5', 1.5]]],
    ],
  },
  third: {
    beats: 16,
    lines: [
      ...under(Em, Bm, C, D),
      ['bell', 0.18, [[4, 'F#5'], [8, 'G5'], [13, 'A5'], [13.5, 'D6']]],
      ['bar', 0.36, [[1, 'G4'], [2, 'B4', 1.5], [5, 'F#4'], [6, 'D5', 1.5], [9, 'E5'], [10.5, 'D5'], [11, 'C5', 1.5], [15, 'D5']]],
      ['block', 0.07, '......x.....x.x.'],
    ],
  },
};

export default { gain: 0.057, beat: 0.56, parts, order: ['rest', 'first', 'second', 'rest', 'third', 'first', 'rest', 'second', 'third'] };
