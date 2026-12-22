// Something to doodle to, going round for as long as someone's drawing. Our own tune, in G. It leaves
// plenty of gaps, as people are thinking and calling things out over it.

const oom = (...chords) => chords.flatMap(([low, high, chord], bar) => [[bar * 4, low], [bar * 4 + 2, high]].map(([at, note]) => [at, note, 0.5]));
const pah = (...chords) => chords.flatMap(([, , chord], bar) => [[bar * 4 + 1, chord, 0.2], [bar * 4 + 3, chord, 0.2]]);

const G = ['G2', 'D3', 'B3 D4'];
const Em = ['E2', 'B2', 'B3 E4'];
const C = ['C3', 'G2', 'C4 E4'];
const D = ['D3', 'A2', 'A3 F#4'];
const Am = ['A2', 'E3', 'C4 E4'];

const under = (...chords) => [['bass', 0.5, oom(...chords)], ['pluck', 0.36, pah(...chords)], ['hat', 0.12, '..x.']];

const parts = {
  first: {
    beats: 32,
    lines: [
      ...under(G, Em, C, D, G, Em, Am, D),
      ['pluck', 0.6, [
        [0, 'B4'], [0.5, 'D5'], [1.5, 'G4'], [5, 'E5'], [5.5, 'D5'], [6.5, 'B4'], [8, 'C5'], [8.5, 'E5'], [9.5, 'G4'], [13, 'A4'], [14, 'D5'],
        [16, 'B4'], [16.5, 'D5'], [17.5, 'G5'], [21, 'E5'], [21.5, 'D5'], [22.5, 'B4'], [24, 'C5'], [24.5, 'B4'], [25.5, 'A4'], [29, 'F#4'], [30, 'A4'],
      ]],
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
      ['block', 0.16, '..............x.'],
    ],
  },
  rest: { beats: 16, lines: under(G, Em, C, D) },
};

export default { gain: 0.085, beat: 0.56, parts, order: ['rest', 'first', 'second'] };
