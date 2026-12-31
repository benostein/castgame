// Tracing a word with a finger or a mouse, for any game with a square of letters to find them in. Drag
// across the letters and let go to play it, or tap them one at a time and tap the last one again (or the
// game's own button). Sliding back over the letter before takes the last one off.

// Any part of a tile counts when a word starts. After that only its middle does, so a diagonal
// doesn't pick up the tiles it passes between.
const ANYWHERE = 1;
const MIDDLE = 0.42;

/** A finger that's gone this far, in pixels, isn't only tapping. */
const MOVED = 8;

/** The shortest word that counts. The same as in Grid.kt. */
export const MIN_WORD = 3;

/**
 * Where things are on a square board that's `size()` cells each way: { cellAt(x, y, slack), touching(a, b) }.
 * cellAt is the cell at a point on the page, or -1. `slack` is how far from the middle still counts, in
 * cells: under half leaves gaps at the corners, so a finger can cut between two.
 */
export function squares(el, size) {
  return {
    cellAt(x, y, slack) {
      const n = size();
      const box = el.getBoundingClientRect();
      const col = ((x - box.left) / box.width) * n;
      const row = ((y - box.top) / box.height) * n;
      if (!(col >= 0 && row >= 0 && col < n && row < n)) return -1;
      const [c, r] = [Math.floor(col), Math.floor(row)];
      return Math.hypot(col - c - 0.5, row - r - 0.5) <= slack ? r * n + c : -1;
    },
    touching: (a, b) => a !== b
      && Math.abs(Math.floor(a / size()) - Math.floor(b / size())) <= 1 && Math.abs((a % size()) - (b % size())) <= 1,
  };
}

/**
 * createTracer(board, handlers) -> { clear(), submit(), destroy() }
 * handlers: canTrace(), change(path, tapping), play(path), and reach(x, y) for a line that follows the finger: where it
 * is on the page, or nothing once it's lifted
 */
export function createTracer(board, { canTrace, change, play, reach = () => {} }) {
  let path = [];
  let press = null;       // { id, x, y, from, dragged, again }
  let tapping = false;    // building the word a tap at a time

  function set(next, taps = tapping) {
    path = next;
    tapping = taps && path.length > 0;
    change(path, tapping);
  }

  function submit() {
    const word = path;
    set([]);
    if (word.length) play(word);
  }

  function step(cell) {
    const at = path.indexOf(cell);
    if (at === path.length - 1) return;
    press.dragged = true;
    if (at === path.length - 2 && at >= 0) set(path.slice(0, -1));
    else if (at < 0 && board.touching(path[path.length - 1], cell)) set([...path, cell]);
  }

  function onDown(e) {
    if (press || !canTrace() || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const cell = board.cellAt(e.clientX, e.clientY, ANYWHERE);
    if (cell < 0) return;
    e.preventDefault();
    try { board.el.setPointerCapture(e.pointerId); } catch { /* the pointer has already gone */ }
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, from: [e.clientX, e.clientY], dragged: false, again: false };
    const at = path.indexOf(cell);
    if (at >= 0 && at === path.length - 1) press.again = true;
    else if (at >= 0) set(path.slice(0, at + 1));
    else if (path.length && board.touching(path[path.length - 1], cell)) set([...path, cell]);
    else set([cell]);
  }

  function onMove(e) {
    if (!press || e.pointerId !== press.id) return;
    // A quick finger can cross a whole tile between two events, so check along the way.
    const dx = e.clientX - press.x;
    const dy = e.clientY - press.y;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 6));
    for (let i = 1; i <= steps; i++) {
      const cell = board.cellAt(press.x + (dx * i) / steps, press.y + (dy * i) / steps, MIDDLE);
      if (cell >= 0) step(cell);
    }
    press.x = e.clientX;
    press.y = e.clientY;
    if (press.dragged || Math.hypot(e.clientX - press.from[0], e.clientY - press.from[1]) > MOVED) reach(e.clientX, e.clientY);
  }

  function onUp(e) {
    if (!press || e.pointerId !== press.id) return;
    const { dragged, again } = press;
    press = null;
    reach();
    if (dragged || again) submit(); else set(path, true);
  }

  function onCancel(e) {
    if (!press || e.pointerId !== press.id) return;
    press = null;
    reach();
    set([]);
  }

  const events = [['pointerdown', onDown], ['pointermove', onMove], ['pointerup', onUp], ['pointercancel', onCancel]];
  for (const [name, fn] of events) board.el.addEventListener(name, fn);

  return {
    submit,
    clear() { press = null; reach(); if (path.length) set([]); },
    destroy() { for (const [name, fn] of events) board.el.removeEventListener(name, fn); },
  };
}
