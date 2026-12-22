// Doing sums on a phone: tap a number, a sign and another number, and the answer takes their place,
// ready to be used again. Only whole numbers above zero, as Numbers.kt checks.

import { h } from '../../shared/client.js';
import { onTap } from './controls.js';

const SIGNS = [['+', '+', 'plus'], ['-', '\u2212', 'minus'], ['*', '\u00d7', 'times'], ['/', '\u00f7', 'divided by']];

const TOO_BIG = 1e6;

/** One sum, as { value } or, if it isn't allowed, { problem } to show. The same rules as Numbers.apply in Numbers.kt. */
export function work(x, op, y) {
  if (op === '/' && x % y) return { problem: `${y} doesn't go into ${x}` };
  const value = op === '+' ? x + y : op === '-' ? x - y : op === '*' ? x * y : x / y;
  if (value <= 0) return { problem: 'That leaves nothing' };
  return value > TOO_BIG ? { problem: "That's too big" } : { value };
}

/**
 * onNumber({steps, pick, value}) hears every number made or picked up, with the working behind it.
 * onNote(text) hears why a sum can't be done, or '' when there's nothing to say.
 */
export function createSums(numbers, { onNumber, onNote }) {
  // The six numbers, then each result. The host keeps the same row, and steps point into it.
  let row = [...numbers];
  let steps = [];
  let spots = numbers.map((_, i) => i);   // what's in each place on screen: somewhere in the row, or null
  let first = null;                       // the spot picked up
  let sign = null;
  const past = [];

  // Made once and then changed, as in letters.js.
  const tiles = numbers.map((_, spot) => {
    const button = h('button');
    onTap(button, () => pick(spot));
    return button;
  });
  const signs = SIGNS.map(([op, text, label]) => {
    const button = h('button.cd-sign', { 'aria-label': label }, text);
    onTap(button, () => pickSign(op));
    return button;
  });
  const el = h('div.cd-sums', h('div.cd-numbers', tiles), h('div.cd-signs', signs));

  function render(fresh = -1) {
    tiles.forEach((button, spot) => {
      const at = spots[spot];
      const text = at == null ? '' : String(row[at]);
      button.disabled = at == null;
      button.textContent = text;
      button.className = at == null
        ? 'cd-slot'
        : `cd-tile${at >= numbers.length ? ' made' : ''}${spot === first ? ' on' : ''}${spot === fresh ? ' fresh' : ''}${text.length > 4 ? ' long' : ''}`;
      button.setAttribute('aria-pressed', String(at != null && spot === first));
    });
    signs.forEach((button, i) => {
      const on = SIGNS[i][0] === sign;
      button.disabled = first == null;
      button.classList.toggle('on', on);
      button.setAttribute('aria-pressed', String(on));
    });
  }

  function tell(at) {
    onNumber({ steps, pick: at, value: row[at] });
  }

  function pickSign(op) {
    sign = sign === op ? null : op;
    onNote('');
    render();
  }

  function pick(spot) {
    if (spots[spot] == null) return;
    onNote('');
    if (sign == null || first == null || spot === first) {
      first = spot === first ? null : spot;
      sign = null;
      render();
      if (first != null) tell(spots[first]);
      return;
    }
    let a = spots[first];
    let b = spots[spot];
    // Taking a big number from a small one can only mean the other way round.
    if ((sign === '-' || sign === '/') && row[a] < row[b]) [a, b] = [b, a];
    const { value, problem } = work(row[a], sign, row[b]);
    if (problem) return onNote(problem);
    past.push({ row, steps, spots });
    steps = [...steps, [a, sign, b]];
    row = [...row, value];
    spots = spots.map((at, i) => (i === first ? null : i === spot ? row.length - 1 : at));
    // Left picked up, as the next sum usually carries on from here.
    first = spot;
    sign = null;
    render(spot);
    tell(row.length - 1);
  }

  function restore(before) {
    ({ row, steps, spots } = before);
    first = null;
    sign = null;
    onNote('');
    render();
  }

  render();
  return {
    el,
    canUndo: () => past.length > 0,
    canReset: () => steps.length > 0,
    undo() {
      if (past.length) restore(past.pop());
    },
    /** Can be undone too: it's right beside Undo, and there's no time to do it all again. */
    reset() {
      if (!steps.length) return;
      past.push({ row, steps, spots });
      restore(past[0]);
    },
  };
}
