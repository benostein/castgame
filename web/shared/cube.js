// Draws a die at any angle, with round edges and corners. CSS can turn a cube, but only one with sharp
// edges: round its sides and there are holes where they meet. So this works out what can be seen and paints
// it. All lengths are in dice, and turning is a matrix: three rows of three, with y going down the screen.

/** How round the edges are. The same as a die at rest (dice.css), so nothing jumps when it lands. */
const ROUND = 0.2;
const CORE = 0.5 - ROUND;
const PIP = 0.1;
/** From the edge between two sides to the flat part of one, in degrees. */
const CURVE = [45, 36, 27, 18, 9, 0];

/** Which way each side faces, and which way is across and down it. In the order of sidesOf() in dice.js. */
const SIDES = [
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
  [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
  [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
  [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
];

const A = 0.23;
const PIPS = [[], [[0, 0]], [[-A, -A], [A, A]], [[-A, -A], [0, 0], [A, A]], [[-A, -A], [A, -A], [-A, A], [A, A]],
  [[-A, -A], [A, -A], [0, 0], [-A, A], [A, A]], [[-A, -0.25], [A, -0.25], [-A, 0], [A, 0], [-A, 0.25], [A, 0.25]]];

/** The most a die can stick out from its middle, whichever way it's turned. */
export const REACH = Math.sqrt(3) * CORE + ROUND;

/** Turning by `degrees` about an axis, which has to be 1 long. */
export function turned([x, y, z], degrees) {
  const a = (degrees * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const t = 1 - c;
  return [
    [t * x * x + c, t * x * y - s * z, t * x * z + s * y],
    [t * x * y + s * z, t * y * y + c, t * y * z - s * x],
    [t * x * z - s * y, t * y * z + s * x, t * z * z + c],
  ];
}

/** One turn and then another. */
export const then = (first, second) =>
  second.map((row) => [0, 1, 2].map((i) => row[0] * first[0][i] + row[1] * first[1][i] + row[2] * first[2][i]));

const apply = (matrix, v) => matrix.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
const mix = (a, b, much) => a.map((n, i) => n + (b[i] - n) * much);

/** How lit a side is, from 0 to 1, by a lamp over the table and a little above. Facing you it's fully lit. */
export const light = ([, y, z]) => Math.max(0, Math.min(1, z + (1 - z) * (0.45 - 0.4 * y)));

function roundSquare(ctx, half, round) {
  ctx.moveTo(-half + round, -half);
  ctx.arcTo(half, -half, half, half, round);
  ctx.arcTo(half, half, -half, half, round);
  ctx.arcTo(-half, half, -half, -half, round);
  ctx.arcTo(-half, -half, half, -half, round);
  ctx.closePath();
}

/**
 * Draws one in the middle of a square canvas. `size` is a die across, in the canvas's own pixels, `values`
 * is what's on each side, and `colours` is { lit, dark, pip }, the first two as [r, g, b].
 */
export function drawDie(ctx, size, values, turn, { lit, dark, pip }) {
  const middle = ctx.canvas.width / 2;
  const seen = SIDES.map(([out, across, down], i) => ({ n: values[i], out: apply(turn, out), across: apply(turn, across), down: apply(turn, down) }))
    .filter(({ out }) => out[2] > 0.001);
  for (const side of seen) side.colour = mix(dark, lit, light(side.out));
  // Corners are lit by a bit of everything around them.
  const total = seen.reduce((sum, { out }) => sum + out[2], 0);
  const corner = seen.reduce((sum, { out, colour }) => sum.map((n, i) => n + (colour[i] * out[2]) / total), [0, 0, 0]);
  const paint = (colour) => `rgb(${colour.map(Math.round).join()})`;
  /** Everything after this is drawn on a slice through the die, `deep` from its middle on that side. */
  const on = ({ out, across, down }, deep) => ctx.setTransform(
    across[0] * size, across[1] * size, down[0] * size, down[1] * size, middle + out[0] * deep * size, middle + out[1] * deep * size);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);

  // The outline: a smaller, sharp cube, and as far again all round as the edges are round.
  ctx.beginPath();
  for (const side of seen) {
    on(side, CORE);
    ctx.rect(-CORE, -CORE, CORE * 2, CORE * 2);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.lineJoin = 'round';
  ctx.lineWidth = ROUND * 2 * size;
  ctx.fillStyle = ctx.strokeStyle = paint(corner);
  ctx.fill();
  ctx.stroke();

  // Then up over the edges to the flat of each side, a step at a time.
  for (const degrees of CURVE) {
    const a = (degrees * Math.PI) / 180;
    for (const side of seen) {
      on(side, CORE + ROUND * Math.cos(a));
      ctx.beginPath();
      roundSquare(ctx, CORE + ROUND * Math.sin(a), ROUND * Math.sin(a));
      ctx.fillStyle = paint(mix(side.colour, corner, degrees / 55));
      ctx.fill();
    }
  }

  ctx.fillStyle = pip;
  for (const side of seen) {
    on(side, 0.5);
    ctx.beginPath();
    for (const [x, y] of PIPS[side.n]) {
      ctx.moveTo(x + PIP, y);
      ctx.arc(x, y, PIP, 0, Math.PI * 2);
    }
    ctx.fill();
  }
}
