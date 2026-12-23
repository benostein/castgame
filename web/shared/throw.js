// How a throw of dice goes: when each one hits the table, how high it bounces, how far it has left to
// travel and turn. Only sums, with nothing about how they're drawn (cube.js) or what they sound like
// (sound.js), so that the two agree and both can be tested without a browser.
//
// It's how real dice go. In the air a die keeps its speed and its spin, and it only loses some of each
// when it hits something. That's what makes it look heavy, where easing the whole way looks like a slide.

/** Sweeping up the dice that are already down, before they're thrown again. */
export const PICK_UP_MS = 200;

/** In dice per second per second. Real gravity would be over far too soon to see at this size. */
const GRAVITY = 58;

/** From one time hitting the table to the next: how long, how far it turns (degrees), and its share of the way. */
const HOPS = [
  { ms: 340, turn: 490, go: 0.62 },
  { ms: 290, turn: 250, go: 0.27 },
  { ms: 190, turn: 120, go: 0.09 },
  { ms: 105, turn: 50, go: 0.02 },
];
/** How high they're let go from, in dice: as far as they fall before they first hit the table. */
export const DROP = (GRAVITY / 2) * (HOPS[0].ms / 1000) ** 2;

// Nobody lets go of five dice at once, or gives them all the same push.
const LETS_GO = [40, 0, 95, 25, 125, 70];
const PUSH = [1, 1.05, 0.95, 1.08, 1, 0.97];

/** The throw for the `i`th die: when it's let go, and when it stops, in ms. */
const starts = (i) => LETS_GO[i % LETS_GO.length] + 150 * Math.floor(i / LETS_GO.length);
const push = (i) => PUSH[i % PUSH.length];
const total = (what) => HOPS.reduce((sum, hop) => sum + hop[what], 0);
export const stops = (i) => starts(i) + total('ms') * push(i);

/** Until the last of `count` dice is still, in ms. */
export const landsAfter = (count) => Math.max(0, ...Array.from({ length: count }, (_, i) => stops(i)));

/** Every time one of `count` dice hits the table: { at, die, hard }, in ms and from 0 to 1. */
export function knocks(count) {
  return Array.from({ length: count }, (_, die) => {
    let at = starts(die);
    return HOPS.map((hop, n) => {
      at += hop.ms * push(die);
      return { at, die, hard: [1, 0.6, 0.3, 0.12][n] };
    });
  }).flat().sort((a, b) => a.at - b.at);
}

/**
 * Where the `i`th die is through its flight, as a list to go through at an even pace between each:
 * { at, height, turn, go }. `at` is in ms from when it's let go, `height` is off the table, and `turn` and
 * `go` are what's still to come, `go` as a share of the whole way.
 */
export function flight(i, steps = 6) {
  const points = [];
  let at = 0;
  let turn = total('turn');
  let go = total('go');
  HOPS.forEach((hop, n) => {
    const last = n === HOPS.length - 1;
    for (let step = 0; step < steps + (last ? 1 : 0); step++) {
      const u = step / steps;
      const seconds = hop.ms / 1000;
      points.push({
        at: (at + hop.ms * u) * push(i),
        height: n ? (GRAVITY / 2) * seconds ** 2 * u * (1 - u) : DROP * (1 - u ** 2),
        turn: turn - hop.turn * u,
        go: go - hop.go * u,
      });
    }
    at += hop.ms;
    turn -= hop.turn;
    go -= hop.go;
  });
  return { from: starts(i), points };
}
