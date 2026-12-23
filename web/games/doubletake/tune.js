// Looking about for something, on tiptoe. Our own tune, in G like the sounds, so a card being won lands on
// top of it nicely. It goes round until the last card, so it's light and there's plenty of space in it.

/** Two bars on each chord: a low note, then two plucks off the beat. */
const under = (...chords) => [
  ['bass', 0.42, chords.flatMap(([low, fifth], i) => [[i * 4, low, 0.5], [i * 4 + 2, fifth, 0.5]])],
  ['pluck', 0.26, chords.flatMap(([, , chord], i) => [[i * 4 + 1, chord, 0.2], [i * 4 + 2.5, chord, 0.2], [i * 4 + 3, chord, 0.2]])],
  ['glow', 0.16, chords.map(([, , chord], i) => [i * 4, chord, 3.7])],
];

const G = ['G2', 'D3', 'B3 D4 G4'];
const Em = ['E2', 'B2', 'B3 E4 G4'];
const C = ['C3', 'G2', 'C4 E4 G4'];
const D = ['D3', 'A2', 'A3 D4 F#4'];
const Am = ['A2', 'E3', 'A3 C4 E4'];

const steps = [['hat', 0.13, '..x...x.'], ['shaker', 0.16, 'o.xo'], ['kick', 0.2, 'x.......']];

const parts = {
  rest: { beats: 16, lines: [...under(G, Em, C, D), ...steps, ['block', 0.1, '......x.........']] },
  first: {
    beats: 16,
    lines: [
      ...under(G, Em, C, D), ...steps,
      ['bell', 0.18, [[3, 'G5'], [7, 'B5'], [15.5, 'D6']]],
      ['bar', 0.38, [[0, 'D5'], [0.5, 'B4'], [1.5, 'G4'], [4, 'E5'], [4.5, 'B4'], [5.5, 'G4'], [8, 'E5'], [8.5, 'G5'], [9.5, 'E5'], [10.5, 'C5'], [12, 'D5', 1], [14, 'A4']]],
    ],
  },
  second: {
    beats: 16,
    lines: [
      ...under(Am, D, G, Em), ...steps,
      ['bell', 0.18, [[3.5, 'A5'], [7.5, 'A5'], [15, 'E6'], [15.5, 'B5']]],
      ['bar', 0.38, [[0.5, 'C5'], [1, 'E5'], [2.5, 'C5'], [4.5, 'A4'], [5, 'D5'], [6.5, 'F#5'], [8, 'G5', 1], [10, 'D5'], [10.5, 'B4'], [12.5, 'G4'], [13, 'B4', 1]]],
      ['block', 0.1, '..........x.....'],
    ],
  },
  third: {
    beats: 16,
    lines: [
      ...under(C, G, Am, D), ...steps,
      ['bell', 0.18, [[2.5, 'G5'], [3, 'C6'], [10.5, 'A5'], [14.5, 'D6'], [15, 'A5']]],
      ['bar', 0.38, [[0, 'G4'], [1, 'C5'], [1.5, 'E5'], [4, 'D5'], [5, 'B4'], [5.5, 'G4'], [8, 'A4'], [9, 'C5'], [9.5, 'E5'], [12, 'F#5'], [13, 'D5'], [13.5, 'A4']]],
    ],
  },
};

export default { gain: 0.045, beat: 0.44, parts, order: ['rest', 'first', 'second', 'rest', 'first', 'third', 'second', 'third'] };
