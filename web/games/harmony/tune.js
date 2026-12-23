// Something to mull things over to. Our own tune, in F, going round until everyone's done. It rocks between
// two chords at a time with plenty of room in it, as people are talking over the top.

/** Four beats to a bar: a low note, then the chord plucked a note at a time, like a hand across strings. */
const under = (...chords) => [
  ['bass', 0.42, chords.map(([low], bar) => [bar * 4, low, 1.6])],
  ['pluck', 0.26, chords.flatMap(([, ...notes], bar) => notes.map((note, i) => [bar * 4 + 1 + i * 0.5, note]))],
];
const held = (...chords) => ['pad', 0.1, chords.map(([, ...notes], bar) => [bar * 4, notes.join(' '), 3.8])];

/** Warmer, for the part without the other. */
const warm = (...chords) => ['glow', 0.16, held(...chords)[2]];
const sway = [['shaker', 0.12, '....o...'], ['kick', 0.16, 'x...............']];

const F = ['F2', 'C4', 'F4', 'A4'];
const Dm = ['D3', 'D4', 'F4', 'A4'];
const Bb = ['Bb2', 'D4', 'F4', 'Bb4'];
const C = ['C3', 'C4', 'E4', 'G4'];
const Gm = ['G2', 'D4', 'G4', 'Bb4'];
const Am = ['A2', 'C4', 'E4', 'A4'];

const parts = {
  first: {
    beats: 32,
    lines: [
      ...under(F, Bb, F, C, Dm, Bb, Gm, C),
      warm(F, Bb, F, C, Dm, Bb, Gm, C), ...sway,
      ['bell', 0.18, [[6, 'F5'], [7, 'Bb5'], [14.5, 'G5'], [15.5, 'C6'], [30.5, 'G5']]],
      ['bar', 0.42, [[0, 'A4', 1.5], [3, 'C5'], [4, 'D5', 1.5], [8, 'C5', 1.5], [11, 'A4'], [12, 'G4', 1.5], [16, 'F4'], [17, 'A4'], [19, 'D5', 1.5], [22, 'C5'], [24, 'Bb4', 1.5], [27, 'D5'], [28, 'C5', 1.5]]],
    ],
  },
  second: {
    beats: 32,
    lines: [
      ...under(Bb, C, Am, Dm, Bb, F, Gm, C),
      held(Bb, C, Am, Dm, Bb, F, Gm, C), ...sway,
      ['bell', 0.18, [[6.5, 'G5'], [7.5, 'C6'], [14.5, 'A5'], [15.5, 'D6'], [22.5, 'A5'], [30.5, 'G5']]],
      ['bar', 0.42, [[1, 'F5', 1.5], [3, 'D5'], [4, 'E5', 1.5], [9, 'C5'], [10, 'E5'], [12, 'D5', 1.5], [17, 'D5'], [18, 'F5'], [20, 'C5', 1.5], [24, 'Bb4'], [25.5, 'A4'], [27, 'G4'], [28, 'C5', 1.5]]],
      ['block', 0.09, '......x.........'],
    ],
  },
  rest: { beats: 16, lines: [...under(F, Dm, Bb, C), held(F, Dm, Bb, C), ['hat', 0.07, '....x...'], ...sway, ['bell', 0.18, [[6, 'A5'], [14, 'G5']]]] },
};

export default { gain: 0.063, beat: 0.6, parts, order: ['first', 'second', 'rest'] };
