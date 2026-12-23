// Bits of High Five that phones and the TV both draw.

import { h } from '../../shared/client.js';
import { landsAfter, PICK_UP_MS } from '../../shared/throw.js';
import { addStyle, ranked } from '../../shared/ui.js';

/** Rolls in a turn, and what the top half needs for its bonus. The engine has the same (HighFive.kt, Scoring.kt). */
export const ROLLS = 3;
export const BONUS_FROM = 63;

/** How long what somebody scored stays up on the TV, before the next person's card or the final scores. */
export const HOLD_MS = 2200;

/** The boxes in the order they're on the card. The first six are the top half. */
export const BOXES = [
  ['ones', 'Ones'],
  ['twos', 'Twos'],
  ['threes', 'Threes'],
  ['fours', 'Fours'],
  ['fives', 'Fives'],
  ['sixes', 'Sixes'],
  ['three', 'Three of a kind'],
  ['four', 'Four of a kind'],
  ['house', 'Full house'],
  ['small', 'Small straight'],
  ['large', 'Large straight'],
  ['five', 'High Five'],
  ['chance', 'Chance'],
];
const TOP = 6;

export const boxName = (id) => BOXES.find(([box]) => box === id)[1];

export const loadStyle = () => addStyle(new URL('./highfive.css', import.meta.url));

export const isHighFive = (dice) => dice.length > 1 && dice.every((n) => n === dice[0]);

/** The dice that were thrown in the last roll: all but the ones being kept. */
export const thrown = (p) => p.dice.map((_, i) => i).filter((i) => !p.kept.includes(i));

/** How long the last roll takes: until the dice leave the hand, and until they've all landed. In ms. */
export function throwTime(p) {
  const picked = p.rolls > 1 ? PICK_UP_MS : 0;
  return { leaves: picked, lands: picked + landsAfter(thrown(p).length) };
}

/**
 * When the last turn stops being the news, by the host's clock. Until then the TV keeps it up, and nobody's
 * told who won. 0 if whoever's next has already rolled, or the host stopped the game.
 */
export function heldUntil(p) {
  const stopped = p.over && p.turn < p.sides.length * BOXES.length;
  return p.last && !p.rolls && !stopped ? p.last.at + HOLD_MS : 0;
}

/** How many turns until `id` rolls: 0 if it's them now, or null if they've had their last. */
export function turnsUntil(p, id) {
  const all = p.sides.length * BOXES.length;
  for (let turn = p.turn; turn < all; turn++) {
    const { players } = p.sides[turn % p.sides.length];
    if (players[Math.floor(turn / p.sides.length) % players.length] === id) return turn - p.turn;
  }
  return null;
}

/** Everything the last turn earned, whichever box it's in. */
export const earned = (last) => last.points + last.extra + last.bonus;

/** Everyone's scores, or the two teams', best first. */
export const standings = (p) => ranked(p.sides);

/**
 * A card: the numbers on the left with their bonus, everything else on the right. `onPick(box)` makes the
 * boxes buttons.
 *
 *   update(side, { choices, waiting, picked, just })
 *     choices   what each box would score now, for whoever's choosing: {ones: 3, ...}
 *     waiting   the dice are in the air: they'll be choosing, but there's nothing to choose between yet
 *     picked    the one they've tapped
 *     just      the last turn, if it was this card's, to point out what it filled in
 */
export function createCard({ onPick } = {}) {
  const rows = new Map(BOXES.map(([id, name]) => [id,
    h(onPick ? 'button.hf-box' : 'div.hf-box', onPick && { type: 'button', onclick: () => onPick(id) }, h('span.hf-name', name), h('span.hf-points'))]));
  const bonus = h('div.hf-box.hf-bonus', h('span.hf-name', 'Bonus'), h('span.hf-points'));
  const all = [...rows.values()];
  const el = h('div.hf-card', h('div.hf-half', all.slice(0, TOP), bonus), h('div.hf-half', all.slice(TOP)));
  return {
    el,
    update(side, { choices = {}, waiting = false, picked, just } = {}) {
      for (const [id, row] of rows) {
        const filled = id in side.card;
        const ready = !filled && id in choices;
        const open = ready || (!filled && waiting);
        row.className = `hf-box${filled ? ' filled' : ''}${open ? ' open' : ''}${open && !choices[id] ? ' nothing' : ''}${picked === id ? ' picked' : ''}${just?.box === id ? ' just' : ''}`;
        // Every High Five is counted in its own box, wherever the dice went.
        row.lastChild.textContent = filled ? side.card[id] + (id === 'five' ? side.extra : 0) : ready ? choices[id] : '';
        if (onPick) {
          row.disabled = !ready;
          row.setAttribute('aria-pressed', String(picked === id));
        }
      }
      bonus.className = `hf-box hf-bonus${side.bonus ? ' filled' : ''}${just?.bonus ? ' just' : ''}`;
      bonus.lastChild.textContent = side.bonus || `${side.top}/${BONUS_FROM}`;
    },
  };
}
