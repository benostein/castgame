// Setting off somewhere, with a map out. Our own tune, in D, going round until everyone's found the place. It keeps
// walking: a step on every beat, and a melody that climbs a bit further each time.

/** Two bars on each chord: left foot, right foot, and a strum off the beat. */
const under = (...chords) => [
  ['bass', 0.4, chords.flatMap(([low, fifth], i) => [[i * 4, low, 0.8], [i * 4 + 2, fifth, 0.8]])],
  ['pluck', 0.25, chords.flatMap(([, , chord], i) => [[i * 4 + 1, chord], [i * 4 + 2.5, chord], [i * 4 + 3, chord]])],
  ['glow', 0.15, chords.map(([, , chord], i) => [i * 4, chord, 3.7])],
];

const D = ['D3', 'A2', 'A3 D4 F#4'];
const G = ['G2', 'D3', 'B3 D4 G4'];
const A = ['A2', 'E3', 'A3 C#4 E4'];
const Bm = ['B2', 'F#3', 'B3 D4 F#4'];
const Em = ['E2', 'B2', 'B3 E4 G4'];

const steps = [['shaker', 0.15, 'o.x.'], ['kick', 0.2, 'x.......'], ['hat', 0.08, '....x...']];

const parts = {
  rest: { beats: 16, lines: [...under(D, G, D, A), ...steps, ['bell', 0.16, [[6, 'D6'], [14, 'E6']]]] },
  first: {
    beats: 16,
    lines: [
      ...under(D, G, D, A), ...steps,
      ['bell', 0.17, [[3, 'F#5'], [7, 'B5'], [15, 'E6']]],
      ['bar', 0.4, [[0, 'D4'], [1, 'F#4'], [1.5, 'A4'], [2.5, 'D5', 1.5], [4.5, 'B4'], [5.5, 'D5'], [6, 'B4', 1.5], [8, 'A4'], [9, 'F#4'], [9.5, 'A4'], [10.5, 'D5'], [12, 'C#5', 1.5], [14, 'A4']]],
    ],
  },
  second: {
    beats: 16,
    lines: [
      ...under(Bm, G, Em, A), ...steps,
      ['bell', 0.17, [[3.5, 'B5'], [7.5, 'D6'], [15.5, 'C#6']]],
      ['bar', 0.4, [[0, 'D5'], [1, 'F#5', 1.5], [2.5, 'E5'], [3, 'D5'], [4, 'B4'], [5, 'D5', 1.5], [8, 'E5'], [9, 'G5'], [9.5, 'F#5'], [10.5, 'E5'], [12, 'C#5'], [13, 'E5', 1.5]]],
      ['block', 0.09, '......x.........'],
    ],
  },
  third: {
    beats: 16,
    lines: [
      ...under(G, D, Em, A), ...steps,
      ['bell', 0.17, [[2.5, 'D6'], [10.5, 'G5'], [14.5, 'E6']]],
      ['bar', 0.4, [[0, 'B4'], [0.5, 'D5'], [1.5, 'G5', 1.5], [4, 'F#5'], [5, 'D5'], [5.5, 'A4'], [8, 'G4'], [9, 'B4'], [9.5, 'E5', 1.5], [12, 'E5'], [13, 'C#5'], [13.5, 'A4']]],
    ],
  },
};

export default { gain: 0.045, beat: 0.5, parts, order: ['rest', 'first', 'second', 'first', 'third', 'second'] };
