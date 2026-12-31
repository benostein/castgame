// Pretending to know what's going on. Our own tune, in C minor: a bass that tiptoes, a melody that keeps stopping to
// check, and an answer up high from somebody who does know. It goes round until everyone's given a clue.

const bassA = [[0, 'C3', 0.4], [1.5, 'Eb3', 0.3], [2, 'G2', 0.4], [3.5, 'B2', 0.3], [4, 'C3', 0.4], [5.5, 'G2', 0.3], [6, 'Ab2', 0.4], [7, 'G2', 0.6]];
const bassB = [[0, 'F2', 0.4], [1.5, 'Ab2', 0.3], [2, 'C3', 0.4], [3.5, 'Ab2', 0.3], [4, 'G2', 0.4], [5.5, 'D3', 0.3], [6, 'G2', 0.4], [7, 'B2', 0.6]];
const later = (notes, by) => notes.map(([at, ...note]) => [at + by, ...note]);
const under = [...bassA, ...later(bassB, 8)];

const chords = [[1, 'Eb4 G4', 0.2], [3, 'D4 G4', 0.2], [5, 'Eb4 G4', 0.2], [9, 'F4 Ab4', 0.2], [11, 'F4 Ab4', 0.2], [13, 'F4 B4', 0.2]];
const held = [[0, 'C4 Eb4', 3.8], [4, 'C4 Eb4', 3.8], [8, 'C4 F4', 3.8], [12, 'B3 F4', 3.8]];

const ask = [[0.5, 'G4', 0.4], [1, 'C5', 0.4], [1.5, 'D5', 0.4], [2, 'Eb5', 0.9], [4.5, 'D5', 0.4], [5, 'C5', 0.4], [5.5, 'G4', 0.9], [8.5, 'Ab4', 0.4], [9, 'C5', 0.4], [9.5, 'F5', 0.4], [10, 'Eb5', 0.9], [12.5, 'D5', 0.4], [13, 'B4', 0.4], [13.5, 'D5', 0.9]];
const guess = [[0, 'Eb5', 0.4], [0.5, 'D5', 0.4], [1, 'C5', 0.9], [3.5, 'B4', 0.4], [4, 'C5', 0.9], [6, 'Eb5', 0.4], [6.5, 'G5', 0.9], [8, 'F5', 0.4], [8.5, 'Eb5', 0.4], [9, 'C5', 0.9], [11.5, 'Ab4', 0.4], [12, 'B4', 0.9], [14, 'G4', 0.9]];
const glints = [[3, 'G5'], [7, 'C6'], [11, 'Ab5'], [15, 'D6']];

const steps = ['tick', 0.2, 'x...'];
const brush = ['shaker', 0.12, '..o.'];
const knock = ['block', 0.16, '..........x..x..'];

const parts = {
  creep: { beats: 16, lines: [['bass', 0.6, under], steps, ['glow', 0.16, held]] },
  wait: { beats: 16, lines: [['bass', 0.6, under], steps, brush, ['pluck', 0.28, chords], ['glow', 0.18, held], ['bell', 0.16, glints]] },
  ask: { beats: 16, lines: [['bass', 0.62, under], steps, brush, knock, ['pluck', 0.24, chords], ['glow', 0.18, held], ['bar', 0.42, ask]] },
  guess: { beats: 16, lines: [['bass', 0.62, under], steps, brush, knock, ['pluck', 0.24, chords], ['glow', 0.18, held], ['bar', 0.42, guess], ['bell', 0.14, [[15, 'G5']]]] },
};

export default { gain: 0.055, beat: 0.52, parts, order: ['creep', 'ask', 'wait', 'guess', 'creep', 'guess', 'wait', 'ask'] };
