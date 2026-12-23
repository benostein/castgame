// Creeping about, then running for it. Our own tune, in E minor: a bass line that everything else joins
// one at a time as the clock runs down.

// Two bars each, one asking and one answering.
const bassA = [[0, 'E2', 0.6], [0.75, 'E2', 0.2], [1.5, 'G2'], [2, 'A2'], [2.5, 'Bb2'], [3, 'A2'], [3.5, 'G2'], [4, 'E2', 0.8], [5.5, 'D2'], [6, 'E2', 0.8]];
const bassB = [[0, 'A2', 0.6], [0.75, 'A2', 0.2], [1.5, 'C3'], [2, 'D3'], [2.5, 'Eb3'], [3, 'D3'], [3.5, 'C3'], [4, 'B2', 0.8], [5.5, 'A2'], [6, 'B2', 0.8]];
const chordsA = [[1, 'G4 B4', 0.2], [3, 'G4 B4', 0.2], [5, 'G4 B4', 0.2], [6.5, 'G4 B4', 0.2]];
const chordsB = [[1, 'E4 C5', 0.2], [3, 'E4 C5', 0.2], [5, 'D#4 A4', 0.2], [6.5, 'D#4 A4', 0.2]];
const tuneA = [[0.5, 'B4'], [1, 'E5'], [1.5, 'D5'], [2.5, 'B4'], [4.5, 'A4'], [5, 'Bb4'], [5.5, 'B4', 1.2]];
const tuneB = [[0.5, 'C5'], [1, 'E5'], [1.5, 'D5'], [2.5, 'C5'], [4.5, 'B4'], [5, 'A4'], [5.5, 'F#4', 1.2]];

const darkA = [[0, 'E3 B3', 7.7]];
const darkB = [[0, 'A3 E4', 3.8], [4, 'B3 D#4', 3.8]];
const glintA = [[3.5, 'G5'], [7.5, 'E6']];
const glintB = [[3.5, 'A5'], [7.5, 'D#6']];

const tick = ['tick', 0.34, 'x...'];
const tock = ['tock', 0.3, '..x.'];
const hats = ['hat', 0.3, 'x.ox'];
const shaker = ['shaker', 0.2, 'o.xo'];
const blocks = ['block', 0.3, '......x...x.....'];

/** Each step has everything from the one before. */
const steps = (bass, chords, tune, dark, glint) => [
  [['bass', 0.6, bass], tick],
  [['bass', 0.6, bass], tick, tock, ['pluck', 0.3, chords]],
  [['bass', 0.65, bass], tick, tock, ['pluck', 0.36, chords], blocks, hats, shaker, ['glow', 0.2, dark]],
  [['bass', 0.7, bass], tick, tock, ['pluck', 0.36, chords], blocks, hats, shaker, ['glow', 0.22, dark], ['bar', 0.42, tune], ['bell', 0.22, glint], ['kick', 0.3, 'x.......']],
  [['bass', 0.8, bass], tick, tock, ['pluck', 0.4, chords], blocks, hats, shaker, ['glow', 0.24, dark], ['bar', 0.5, tune], ['bell', 0.25, glint], ['brass', 0.1, chords], ['kick', 0.5, 'x...']],
];

const parts = {
  end: {
    beats: 8,
    lines: [
      ['bass', 0.7, [[0, 'E2'], [0.5, 'F#2'], [1, 'G2'], [1.5, 'A2'], [2, 'B2'], [2.5, 'C3'], [3, 'C#3'], [3.5, 'D3'], [4, 'D#3', 0.8], [5, 'D#3', 0.8], [6, 'D#3'], [6.5, 'D#3'], [7, 'E2 E3', 1]]],
      ['bar', 0.5, [[4, 'B4 D#5', 0.8], [5, 'B4 F#5', 0.8], [6, 'B4 A5'], [6.5, 'B4 A5'], [7, 'E4 G4 B4 E5 G5', 1.5]]],
      ['brass', 0.15, [[4, 'B3 D#4', 0.8], [5, 'B3 F#4', 0.8], [6, 'B3 A4'], [6.5, 'B3 A4'], [7, 'E3 G3 B3 E4', 0.9]]],
      ['tick', 0.4, 'x...'], ['tock', 0.36, '..x.'], ['kick', 0.5, 'x...'],
      ['snare', 0.3, '................o.o.o.o.oxxxx...'],
    ],
  },
};
['a', 'b'].forEach((half, i) => {
  steps(...[[bassA, chordsA, tuneA, darkA, glintA], [bassB, chordsB, tuneB, darkB, glintB]][i]).forEach((lines, step) => { parts[`${half}${step + 1}`] = { beats: 8, lines }; });
});

/** Four bars at a time, climbing a step every so often. In a long game it drops back now and then, for a rest. */
function order(seconds) {
  // How many times two bars go into it, at two seconds a bar, after the two at the end.
  const pairs = Math.max(2, Math.round((seconds / 2 - 2) / 2));
  const phrases = Math.floor(pairs / 2);
  const out = [];
  for (let i = 0; i < phrases; i++) {
    const share = i / phrases;
    const rest = i % 4 === 3 && share < 0.75;
    const step = Math.max(1, Math.min(5, Math.floor(share * 5) + 1 + (i ? 1 : 0)) - (rest ? 2 : 0));
    out.push(`a${step}`, `b${step}`);
  }
  return [...out, ...(pairs % 2 ? ['a5'] : []), 'end'];
}

export default { gain: 0.052, beat: 0.5, parts, order };
