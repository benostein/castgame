// The clock music, for while people think. It's the show's own tune, used with permission.
//
// It's written to last 30 seconds: a two-bar hook played five times with something added each time, a
// bar of drums, a climb, and a last chord as the time runs out. For longer rounds the hook stays at
// each step for longer, so it still builds from start to finish and still ends on zero.

const hook = (last = 4) => [
  [0, 'E3 G3 C4'], [0.75, 'E4 G4 C5'], [1.5, 'G4', 0.25], [2, 'Eb4 G4 Bb4'], [2.75, 'D4 F4 A4'], [3.5, 'G3 E4 G4', 0.25],
  [4, 'E3 G3 C4', last],
];
/** What's added on top, an octave up. */
const above = [[0, 'C5'], [0.75, 'C6'], [1.5, 'G5', 0.25], [4, 'C5', 4]];
const higher = [...above, [2, 'Bb5'], [2.75, 'A5'], [3.5, 'G5', 0.25]];
const highest = [
  [0, 'C5 C6'], [0.75, 'E5 G5 C6 C7'], [1.5, 'G5 G6', 0.25], [2, 'Eb5 G5 Bb5'], [2.75, 'D5 F5 A5'], [3.5, 'E5 G5', 0.25],
  // Back down again, on its own.
  [4, 'C4 C5 C6', 1.5], [4.75, 'C5 C7', 3], [5.5, 'G4 G6', 0.25], [6, 'Bb3 Bb5'], [6.75, 'A3 A5'], [7.5, 'G3 G5', 0.25],
];

// Drums: a character for each quarter of a beat. The clock ticks all the way through.
const tick = ['tick', 0.5, 'x...'];
const tock = ['tock', 0.42, '..x.'];
const tockTock = ['tock', 0.42, '..xo'];
const hat = ['hat', 0.35, 'x...'];
const crash = ['crash', 0.5, 'x...............................'];
/** The last two beats of a bar, getting louder. */
const roll = [['snare', 0.42, '........ooxx'], ['snare', 0.6, '............xxxx'], ['crash', 0.28, '............oxxx']];
const pad = (bars, line) => [line[0], line[1], '.'.repeat((bars - 1) * 16) + line[2].padEnd(16, '.')];

const parts = {
  intro: {
    beats: 8,
    lines: [
      ['swell', 0.3, [[0, 'G5', 8], [0.25, 'C6', 7.75], [0.375, 'E6', 7.625], [0.5625, 'G6', 7.4375], [0.6875, 'C7', 7.3125]]],
      tick, ...roll.map((line) => pad(2, line)), ['tom', 0.6, `${'.'.repeat(31)}x`],
    ],
  },
  hook1: { beats: 8, lines: [['bar', 0.62, hook()], crash, tick, tock] },
  hook2: { beats: 8, lines: [['bar', 0.62, hook()], ['bar', 0.5, above], tick, tockTock] },
  hook3: { beats: 8, lines: [['bar', 0.62, hook()], ['bar', 0.5, higher], ['brass', 0.16, hook(3.8)], tick, tockTock, hat] },
  hook4: { beats: 8, lines: [['bar', 0.7, hook()], ['bar', 0.55, above], ['brass', 0.26, hook(3.8)], ['brass', 0.12, above], tick, tockTock, hat] },
  hook5: {
    beats: 8,
    lines: [
      ['bar', 0.64, hook()], ['bar', 0.54, highest], ['brass', 0.28, hook(3.8)], ['brass', 0.12, above.slice(0, 3)], tick, tockTock,
      ['hat', 0.35, 'x...x...x...x...x...............'],
      ['block', 0.4, '................x.x.xx..x.x.xx..'],
      ['snare', 0.22, '..................x...x...x...x.'],
    ],
  },
  break: {
    beats: 4,
    lines: [['block', 0.8, 'x...'], ['tick', 0.8, 'x...'], ['snare', 0.45, '..x...x.'], ...roll.map(([v, force, notes]) => pad(1, [v, force * 1.5, notes])), ['tom', 0.8, '...............x']],
  },
  climb: {
    beats: 4,
    lines: [
      ['bass', 0.8, [[0, 'C2 C3', 0.6], [0.75, 'Eb2 Eb3', 0.6], [1.5, 'E2 E3', 0.4], [2, 'F2 F3', 0.6], [2.75, 'F#2 F#3', 0.6], [3.5, 'G2 G3', 0.4]]],
      crash, tick, tockTock, ['tom', 0.4, 'x...'], ['block', 0.42, 'x...'],
    ],
  },
  finish: {
    beats: 4,
    lines: [
      ...[['bar', 0.58], ['brass', 0.27]].map(([voice, force]) => [voice, force, [
        [0, 'C4 Eb5 G5 C5 C6', 0.2], [0.25, 'Bb3 Eb5 G5 Bb4 Bb5', 0.3], [1, 'F3 F4 Bb4 D5 F5', 0.2], [1.25, 'G3 G4 B4 D5 G5', 0.3],
        [2, 'F4 Ab4 C5 F5 F6', 0.2], [2.25, 'Eb4 Eb5 Eb6', 0.2], [2.5, 'C4 C5 C6', 0.2], [2.75, 'Eb4 G4 C5 Eb5 Eb6', 1.2],
      ]]),
      ['bass', 0.7, [[0, 'C2', 0.25], [0.25, 'C2', 0.6], [1, 'Bb1', 0.25], [1.25, 'Bb1', 0.6], [2, 'G1', 0.25], [2.25, 'G1', 0.25], [2.5, 'G1', 0.25], [2.75, 'C1', 1.2]]],
      tick, tockTock, ['tom', 0.4, 'x...'], ['block', 0.42, 'x...'], ['kick', 0.6, '...........x....'],
      // The last word, a moment after everyone else has stopped.
      ['boom', 1.2, '...............x'],
    ],
  },
};

const times = (n, ...names) => names.flatMap((name) => Array(n).fill(name));
const END = ['break', 'climb', 'finish'];

/** One for each choice of thinking time in Countdown.kt. Each is within a few hundredths of the tune's own speed. */
const ORDERS = [
  [30, ['intro', 'hook1', 'hook2', 'hook3', 'hook4', 'hook5', ...END]],
  [45, ['intro', ...times(2, 'hook1', 'hook2', 'hook3', 'hook4'), 'hook5', ...END]],
  // Long enough for the drums to come in half-way, and for it to drop back and build up again.
  [60, ['intro', ...times(2, 'hook1', 'hook2', 'hook3'), 'break', 'hook2', 'hook3', ...times(2, 'hook4', 'hook5'), ...END]],
];

export default {
  gain: 0.063,
  beat: 0.5,
  parts,
  order: (seconds) => ORDERS.reduce((best, next) => (Math.abs(next[0] - seconds) < Math.abs(best[0] - seconds) ? next : best))[1],
};
