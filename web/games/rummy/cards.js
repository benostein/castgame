// The cards, and what's said about them, for phones and the TV. See melds.js for how a card is written.

import { h } from '../../shared/client.js';
import { addStyle, nameFor } from '../../shared/ui.js';
import { isJoker, rankOf, suitOf } from './melds.js';

// Drawn here, as phones turn the characters for these into emoji.
const SHAPES = {
  S: 'M12 2C6.500 7.500 3 10.500 3 14.200a4.600 4.600 0 007.900 3.200c-.3 1.900-1 3.300-2.400 4.600h7c-1.400-1.300-2.100-2.700-2.400-4.600A4.600 4.600 0 0021 14.200C21 10.500 17.500 7.500 12 2z',
  H: 'M12 21.500C5.500 16 2 12.500 2 8.300A5.300 5.300 0 0112 5.700a5.300 5.300 0 0110 2.600c0 4.200-3.500 7.700-10 13.200z',
  D: 'M12 1.500L20 12l-8 10.500L4 12z',
  C: 'M12 2a4.700 4.700 0 00-3.900 7.300 4.700 4.700 0 102.900 7.800c-.2 2-1 3.600-2.500 4.900h7c-1.500-1.300-2.300-2.900-2.500-4.900a4.700 4.700 0 102.900-7.800A4.700 4.700 0 0012 2z',
  joker: 'M12 1.800l3.100 6.700 7.300.9-5.400 5 1.400 7.200L12 18l-6.400 3.600L7 14.400l-5.400-5 7.300-.9z',
};
const SUIT_NAMES = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' };
const FACES = { 1: ['A', 'ace'], 11: ['J', 'jack'], 12: ['Q', 'queen'], 13: ['K', 'king'] };

// In a hand, so the two reds aren't side by side.
const HAND_SUITS = 'SHCD';

// Everything about a card goes by the size of its number, as in rummy.css. These are in em.
export const TALL = 3.1;
const WIDE = 2.3;
const SHOWING = 1.35;   // of a card with another on top of it
const GAP = 0.45;       // between melds, both ways

const NS = 'http://www.w3.org/2000/svg';

export const loadStyle = (onLoad) => addStyle(new URL('./rummy.css', import.meta.url), onLoad);

function shape(name, cls) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', cls);
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', SHAPES[name]);
  svg.append(path);
  return svg;
}

/** "7 of hearts" */
export const cardName = (card) => (isJoker(card) ? 'joker' : `${FACES[rankOf(card)]?.[1] ?? rankOf(card)} of ${SUIT_NAMES[suitOf(card)]}`);

/** A card face up. Its size goes by the size of the text around it. `spec` is for a different element, or more classes. */
export function cardFace(card, spec = 'span', attrs) {
  const joker = isJoker(card);
  const suit = joker ? 'joker' : suitOf(card);
  return h(`${spec}.rm-card${suit === 'H' || suit === 'D' ? '.red' : ''}${joker ? '.joker' : ''}`, attrs,
    h('span.corner', !joker && h('b', FACES[rankOf(card)]?.[0] ?? String(rankOf(card))), shape(suit, 'suit')),
    shape(suit, 'pip'));
}

/** The pack, face down. */
export const cardBack = (spec = 'span', attrs) => h(`${spec}.rm-card.back`, attrs);

export const widthOf = (meld) => WIDE + (meld.length - 1) * SHOWING;

/** Whether these all fit on a table with cards this size. `size`, `width` and `height` are in the same units. */
export function fits(size, melds, { width, height }) {
  let rows = 1;
  let used = 0;
  for (const meld of melds) {
    const wide = widthOf(meld) * size;
    if (wide > width) return false;
    if (used + wide > width) { rows++; used = 0; }
    used += wide + GAP * size;
  }
  return rows * (TALL + GAP) * size <= height + GAP * size;
}

/** A hand put in order, with the same suit or the same rank together. Jokers go last. */
export function sorted(cards, by) {
  const suit = (card) => (isJoker(card) ? 9 : HAND_SUITS.indexOf(suitOf(card)));
  const rank = (card) => (isJoker(card) ? 99 : rankOf(card));
  const [first, second] = by === 'suit' ? [suit, rank] : [rank, suit];
  return [...cards].sort((a, b) => first(a) - first(b) || second(a) - second(b) || (a < b ? -1 : 1));
}

/** How a round ended: "Ann goes out and gets 34". */
export function roundResult(state) {
  const { out, gain } = state.public;
  if (!out) return 'The pack ran out, so nobody scores';
  return out === state.you ? `You go out and get ${gain}` : `${nameFor(state, out)} goes out and gets ${gain}`;
}
