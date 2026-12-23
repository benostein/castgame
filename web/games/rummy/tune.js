// Something to play cards to. Our own tune, an easy swing in F, going round until
// the round's over. It's quiet and leaves gaps, as people talk over cards.

const F = ['F2', 'C3', 'A3 C4 E4'];
const Dm = ['D2', 'A2', 'F3 A3 C4'];
const Gm = ['G2', 'D3', 'Bb3 D4 F4'];
const C = ['C3', 'G2', 'Bb3 E4 G4'];
const Bb = ['Bb2', 'F2', 'Bb3 D4 F4'];
const Am = ['A2', 'E3', 'A3 C4 E4'];

/** Four beats to a bar: two low notes, with the chord held off until just after each. */
const under = (...chords) => [
  ['bass', 0.4, chords.flatMap(([low, other], bar) => [[bar * 4, low, 1.4], [bar * 4 + 2, other, 1.2]])],
  ['pluck', 0.2, chords.flatMap(([, , chord], bar) => [[bar * 4 + 1, chord, 0.2], [bar * 4 + 2.67, chord, 0.2]])],
  ['glow', 0.15, chords.map(([, , chord], bar) => [bar * 4, chord, 3.7])],
  ['shaker', 0.14, '....x...'], ['kick', 0.18, 'x.......'],
];

const parts = {
  rest: { beats: 16, lines: [...under(F, Dm, Gm, C), ['block', 0.07, '....x.......x...']] },
  first: {
    beats: 32,
    lines: [
      ...under(F, Dm, Gm, C, F, Dm, Gm, C),
      ['bell', 0.18, [[3.67, 'C6'], [15, 'G5'], [15.67, 'Bb5'], [24, 'D6']]],
      ['bar', 0.4, [[0, 'C5'], [0.67, 'D5'], [1, 'F5', 1.5], [5, 'D5'], [5.67, 'C5'], [6, 'A4', 1.5], [9, 'Bb4'], [9.67, 'D5'], [10, 'G5', 1.5], [13, 'E5', 1.5],
        [16, 'C5'], [16.67, 'D5'], [17, 'F5'], [18, 'A5', 1.5], [21, 'F5'], [22, 'D5', 1.5], [25, 'Bb4'], [25.67, 'A4'], [26, 'G4', 1.5], [29, 'E4'], [30, 'G4', 1.5]]],
    ],
  },
  second: {
    beats: 32,
    lines: [
      ...under(Bb, C, Am, Dm, Bb, C, F, F),
      ['bell', 0.18, [[11, 'E5'], [11.67, 'A5'], [27, 'A5'], [30.67, 'C6']]],
      ['bar', 0.4, [[1, 'D5'], [1.67, 'F5'], [2, 'D5', 1.5], [5, 'E5'], [5.67, 'G5'], [6, 'E5', 1.5], [9, 'C5', 1.5], [13, 'A4'], [14, 'F4', 1.5],
        [17, 'D5'], [17.67, 'Bb4'], [18, 'F5', 1.5], [21, 'E5'], [21.67, 'D5'], [22, 'C5', 1.5], [25, 'A4', 1.5], [28, 'F4', 1.5]]],
      ['block', 0.07, '....x.......x...'],
    ],
  },
};

export default { gain: 0.06, beat: 0.5, parts, order: ['rest', 'first', 'rest', 'second', 'first', 'rest', 'second'] };
