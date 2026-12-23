// Something to think to. Our own tune, a slow waltz in D, going round until the
// game's over. A game can last an hour, so it's the quietest of them and says very little.

/** Three beats to a bar: a low note, then the chord twice, barely there. */
const under = (...chords) => [
  ['bass', 0.4, chords.map(([low], bar) => [bar * 3, low, 1.2])],
  ['pluck', 0.2, chords.flatMap(([, chord], bar) => [[bar * 3 + 1, chord, 0.2], [bar * 3 + 2, chord, 0.2]])],
];
const held = (...chords) => ['pad', 0.12, chords.map(([, chord], bar) => [bar * 3, chord, 2.9])];

/** Warmer, for the parts without the other. */
const warm = (...chords) => ['glow', 0.16, held(...chords)[2]];
const sway = ['shaker', 0.1, '....o...o...'];

const D = ['D3', 'A3 D4 F#4'];
const Bm = ['B2', 'B3 D4 F#4'];
const G = ['G2', 'B3 D4 G4'];
const A = ['A2', 'A3 C#4 E4'];
const Fm = ['F#2', 'A3 C#4 F#4'];
const Em = ['E2', 'B3 E4 G4'];

const parts = {
  rest: { beats: 24, lines: [...under(G, D, Em, A, G, D, Em, A), held(G, D, Em, A, G, D, Em, A), sway] },
  first: {
    beats: 24,
    lines: [
      ...under(D, Bm, G, A, D, Fm, G, A),
      warm(D, Bm, G, A, D, Fm, G, A), sway,
      ['bell', 0.16, [[5, 'B5'], [17, 'A5'], [23, 'E6']]],
      ['bar', 0.4, [[0, 'A4', 1.5], [2, 'D5'], [3, 'F#5', 1.5], [6, 'D5'], [7, 'B4', 1.5], [10, 'C#5'], [11, 'E5'], [12, 'F#5', 1.5], [14, 'D5'], [15, 'C#5', 1.5], [18, 'B4'], [19, 'D5', 1.5], [21, 'E5', 1.5]]],
    ],
  },
  second: {
    beats: 24,
    lines: [
      ...under(G, A, Fm, Bm, G, D, Em, A),
      held(G, A, Fm, Bm, G, D, Em, A), sway,
      ['bell', 0.16, [[5, 'C#6'], [11, 'B5'], [17, 'A5']]],
      ['bar', 0.4, [[1, 'B4'], [2, 'D5'], [3, 'E5', 1.5], [7, 'C#5'], [8, 'A4'], [9, 'B4', 1.5], [13, 'D5'], [14, 'G5'], [15, 'F#5', 1.5], [19, 'E5'], [20, 'B4'], [21, 'C#5', 1.5]]],
    ],
  },
  third: {
    beats: 24,
    lines: [
      ...under(Bm, G, D, A, Bm, G, Em, A),
      warm(Bm, G, D, A, Bm, G, Em, A), sway,
      ['bell', 0.16, [[3, 'D6'], [9, 'C#6'], [20, 'B5']]],
      ['bar', 0.4, [[0, 'D5', 1.5], [5, 'B4'], [6, 'A4', 1.5], [11, 'E5'], [12, 'F#5'], [13, 'D5', 1.5], [17, 'B4'], [18, 'G4', 1.5], [22, 'A4']]],
      ['block', 0.08, '....x...x...'],
    ],
  },
};

export default { gain: 0.06, beat: 0.62, bar: 3, parts, order: ['rest', 'first', 'second', 'rest', 'third', 'first', 'rest', 'second', 'third'] };
