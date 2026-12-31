// The board, and what else Say No More's phones and TV both use.

import { fill, h } from '../../shared/client.js';
import { icon } from '../../shared/icons.js';
import { addStyle, playerOf, replay, teamColour, teamName } from '../../shared/ui.js';

export const loadStyle = () => addStyle(new URL('./saynomore.css', import.meta.url));

/** The same as in SayNoMore.kt. */
export const NOBODY = -1;
export const TRAP = -2;

export const together = (p) => p.sides.length === 1;

/** Where each seat's colour is round the colour wheel, in degrees. See .seat-0 and so on in tokens.css. */
const HUES = [46, 18, 154, 331, 349, 255, 185, 64];
const between = (a, b) => Math.min(Math.abs(HUES[a] - HUES[b]), 360 - Math.abs(HUES[a] - HUES[b]));

/**
 * The same state with each team's people in an order that puts two colours that look nothing alike first. A team
 * plays in its first person's colour, and here the whole game is telling one from the other.
 */
export function apart(state) {
  const { sides } = state.public || {};
  if (sides?.length !== 2) return state;
  const colour = (id) => playerOf(state, id).colour;
  let best = null;
  for (const a of sides[0].players) for (const b of sides[1].players) {
    const gap = between(colour(a), colour(b));
    if (!best || gap > best.gap) best = { gap, first: [a, b] };
  }
  const order = sides.map((side, i) => ({ ...side, players: [best.first[i], ...side.players.filter((id) => id !== best.first[i])] }));
  return { ...state, public: { ...state.public, sides: order } };
}

export const sideColour = (state, side) => teamColour(state, state.public.sides[side].players);
export const sideName = (state, side) => teamName(state, state.public.sides[side].players);

export const capital = (word) => word[0].toUpperCase() + word.slice(1);

/** About how wide a word is with a capital, in em, on the generous side. */
export const emsWide = (word) =>
  [...word].reduce((sum, letter) => sum + ('mw'.includes(letter) ? 0.9 : 'fijlrt'.includes(letter) ? 0.4 : 0.6), 0.16);

/** What finished it, if it's not that somebody found all of theirs. '' if the host just stopped it. */
export function whatHappened(state) {
  const { trapped, sides, cluesLeft, winners } = state.public;
  if (trapped != null) return sides.length === 1 ? 'That was the trap' : `${sideName(state, trapped)} turned over the trap`;
  return sides.length === 1 && !winners.length && cluesLeft === 0 ? 'That was the last clue' : '';
}

export const guessesLeft = ({ left }) => `${left} ${left === 1 ? 'guess' : 'guesses'} left`;

/** The clue, and how many words it's for. */
export const clueLine = ({ text, count }, attrs) => h('div.sn-clue', attrs, h('span', text), h('b', String(count)));

/**
 * All the words, five to a row. They're made once and changed in place, so a tap is never lost and only what's
 * new moves. `onTap(i)` is for a phone. `update` takes:
 *   key     whose each word is, for whoever gives the clues
 *   meant   the ones they've picked for their clue
 *   mine    the one whoever's reading has suggested
 *   open    which can be tapped: a function of its place, or left out if none can
 *   names   say who suggested a word, if it's only one person
 */
export function createBoard({ onTap } = {}) {
  const el = h('div.sn-board');
  let cards = [];
  let words = '';
  let turned = null;   // how many the last time, so that only a new one flips

  function build(list) {
    cards = list.map((word, i) => {
      const picks = h('span.sn-picks');
      const card = h(onTap ? 'button.sn-card' : 'div.sn-card', onTap && { type: 'button', onclick: () => onTap(i) },
        h('span.sn-word', { style: `--ems: ${emsWide(word).toFixed(2)}` }, capital(word)), picks, icon('x'), icon('check'));
      return { card, picks };
    });
    fill(el, cards.map(({ card }) => card));
  }

  return {
    el,
    update(state, { key, meant = [], mine = null, open, names = false } = {}) {
      const p = state.public;
      if (p.words.join() !== words) {
        words = p.words.join();
        turned = null;
        build(p.words);
      }
      const fresh = turned != null && p.turned.length > turned ? p.turned[p.turned.length - 1] : null;
      turned = p.turned.length;
      const pickers = p.words.map(() => []);
      for (const [id, i] of Object.entries(p.picks || {})) pickers[i].push(id);
      el.classList.toggle('key', Boolean(key));
      cards.forEach(({ card, picks }, i) => {
        const up = p.turned.includes(i);
        const whose = p.owners[i] ?? key?.[i] ?? null;
        const kind = whose == null ? '' : whose === TRAP ? ' trap' : whose === NOBODY ? ' nobody' : ` side seat-${sideColour(state, whose)}`;
        // Whoever gives the clues has their own filled in, so they're what stands out.
        const own = key && p.sides[whose]?.players.includes(state.you) ? ' own' : '';
        const tap = open?.(i) || false;
        card.className = `sn-card${kind}${own}${up ? ' up' : whose != null ? ' known' : ''}${meant.includes(i) ? ' meant' : ''}${mine === i ? ' mine' : ''}${pickers[i].length ? ' picked' : ''}`;
        if (i === fresh) replay(card, 'flip');
        if (onTap) {
          card.disabled = !tap;
          if (tap) card.setAttribute('aria-pressed', String(meant.includes(i) || mine === i)); else card.removeAttribute('aria-pressed');
        }
        const people = pickers[i].map((id) => playerOf(state, id));
        picks.hidden = !people.length;
        fill(picks, people.map(({ colour }) => h(`i.seat-${colour}`)), names && people.length === 1 && h('span', people[0].name));
      });
    },
  };
}
