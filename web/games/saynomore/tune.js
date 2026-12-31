// Something to think to. Our own tune, in A minor, creeping about on its toes and going round until the
// game's over. People are talking and staring at a board, so it's mostly bass and gaps.

/** The bass tiptoes: a low note, a rest, and two more on the way to the next. */
const creep = (...bars) => ['bass', 0.4, bars.flatMap((notes, bar) => {
  const [low, a, b] = notes.split(' ');
  return [[bar * 4, low, 0.6], [bar * 4 + 2.5, a, 0.4], [bar * 4 + 3, b, 0.5]];
})];
/** Held underneath, and touched again just off the beat. */
const chords = (...list) => [
  ['glow', 0.16, list.map((chord, bar) => [bar * 4, chord, 3.7])],
  ['pluck', 0.17, list.map((chord, bar) => [bar * 4 + 1.5, chord, 0.2])],
];
const toes = [['shaker', 0.12, '..o...x.'], ['kick', 0.16, 'x.......'], ['block', 0.06, '..........x.....']];

const Am = 'A3 C4 E4';
const Dm = 'A3 D4 F4';
const F = 'A3 C4 F4';
const E = 'G#3 B3 E4';
const C = 'G3 C4 E4';
const G = 'G3 B3 D4';

const parts = {
  rest: { beats: 16, lines: [creep('A2 E2 G2', 'A2 C3 B2', 'D3 A2 C3', 'E2 G#2 B2'), ...chords(Am, Am, Dm, E), ...toes] },
  first: {
    beats: 16,
    lines: [
      creep('A2 E2 G2', 'F2 A2 C3', 'D3 A2 C3', 'E2 G#2 B2'), ...chords(Am, F, Dm, E), ...toes,
      ['bar', 0.33, [[0.5, 'E4'], [1, 'A4'], [2, 'C5', 1.5], [5, 'B4'], [5.5, 'C5'], [6, 'A4', 1.5], [9, 'F4'], [10, 'A4'], [10.5, 'D5', 1.5], [13, 'C5'], [14, 'B4', 1.5]]],
      ['bell', 0.14, [[7, 'E5'], [15, 'G#5']]],
    ],
  },
  second: {
    beats: 16,
    lines: [
      creep('C3 G2 B2', 'G2 B2 D3', 'F2 C3 A2', 'E2 B2 G#2'), ...chords(C, G, F, E), ...toes,
      ['bar', 0.33, [[0, 'E5', 1.5], [2, 'D5'], [2.5, 'C5'], [4.5, 'D5', 1.5], [6, 'B4'], [8, 'C5', 1.5], [10, 'B4'], [10.5, 'A4'], [12.5, 'G#4', 1.5], [14, 'E4']]],
      ['bell', 0.14, [[3.5, 'G5'], [11.5, 'A5'], [12, 'E5']]],
    ],
  },
  third: {
    beats: 16,
    lines: [
      creep('D3 A2 F2', 'A2 E2 C3', 'D3 F2 A2', 'E2 G#2 B2'), ...chords(Dm, Am, Dm, E), ...toes,
      ['bell', 0.16, [[1, 'F5'], [2, 'D5'], [5, 'E5'], [6, 'C5'], [9, 'A5'], [10, 'F5'], [13, 'E5'], [13.5, 'D5'], [14, 'B4']]],
    ],
  },
};

export default { gain: 0.062, beat: 0.6, parts, order: ['rest', 'first', 'rest', 'second', 'first', 'third', 'rest', 'second', 'third'] };
