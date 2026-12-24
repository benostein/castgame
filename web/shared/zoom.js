// The sums for zooming about something with two fingers, for Crosstiles' board and the drawing pad.

/**
 * Where something can sit along one side: centred while it fits, and otherwise never leaving a gap
 * at either end. `at` is where its edge would like to be.
 */
export function settle(at, size, space) {
  return size <= space ? (space - size) / 2 : Math.min(0, Math.max(space - size, at));
}

/** Where its edge has to go for the spot under `from` to end up under `to`. */
export function keepUnder(edge, from, to, ratio) {
  return to - (from - edge) * ratio;
}

/** What two fingers did when one of them went from `was` to `now`: how much they spread, and where their middle went. */
export function pinch(was, now, other) {
  // Never quite touching, or a hair's movement would be a huge zoom.
  const apart = (p) => Math.max(20, Math.hypot(p.x - other.x, p.y - other.y));
  const between = (p) => ({ x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 });
  return { ratio: apart(now) / apart(was), from: between(was), to: between(now) };
}
