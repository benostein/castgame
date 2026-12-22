// Bits of Countdown that phones and the TV both draw.

import { h } from '../../shared/client.js';
import { listNames } from '../../shared/ui.js';

// The reveal on the TV: a beat, then the answers one at a time, then another beat before the points go
// up. Countdown.kt leaves the same time for each, so change both together.
const LEAD_MS = 1500;
const ANSWER_MS = 4000;
const SETTLE_MS = 1000;

export const ROUND_NAMES = { letters: 'Letters', numbers: 'Numbers', conundrum: 'Conundrum' };

/** Adds the stylesheet to the page, once. */
export function loadStyle() {
  const href = new URL('./countdown.css', import.meta.url).href;
  if ([...document.styleSheets].some((sheet) => sheet.href === href)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  document.head.append(link);
}

export const playerOf = (state, id) => state.room.players.find((p) => p.id === id) || { name: 'Someone', colour: 0 };

/** Names to go in a sentence, with "You" first: "You and Ann". */
export const namesFor = (state, ids) =>
  [...ids].sort((a, b) => (b === state.you) - (a === state.you)).map((id) => (id === state.you ? 'You' : playerOf(state, id).name));

export const msLeft = (state) =>
  (state.public.deadline ? Math.max(0, state.public.deadline - (Date.now() + state.clockOffset)) : 0);

/** How long the reveal has been going. A paused one has nothing left to wait for. */
function revealAge(state) {
  const p = state.public;
  return p.deadline ? p.time - msLeft(state) : Infinity;
}

/** True once the TV has shown every answer. Until then nobody's phone or score gives it away. */
export function revealed(state) {
  const p = state.public;
  if (p.phase !== 'reveal') return true;
  // The conundrum is over the moment someone gets it: there's nothing to build up to.
  if (p.round === 'conundrum') return true;
  return revealAge(state) >= LEAD_MS + p.answers.length * ANSWER_MS + SETTLE_MS;
}

/** How many answers the TV has got to. */
export function answersShown(state) {
  const p = state.public;
  if (p.phase !== 'reveal' || p.round === 'conundrum') return 0;
  return Math.max(0, Math.min(p.answers.length, Math.floor((revealAge(state) - LEAD_MS) / ANSWER_MS) + 1));
}

/** Players with the scores it's fair to show right now, best first. Ties keep the picking order. */
export function standings(state) {
  const held = !revealed(state);
  return state.public.players
    // What the last round added is old news once the game is over.
    .map((p, i) => ({ id: p.id, i, gain: held || state.public.over ? 0 : p.gain, score: held ? p.score - p.gain : p.score }))
    .sort((a, b) => b.score - a.score || a.i - b.i);
}

/** "3 away", "Exactly" */
export const describeAway = (away) => (away ? `${away} away` : 'Exactly');

/** A letter or a number to look at. Spaces for ones that haven't been dealt keep the row still. */
export const tile = (text, cls = '') => h(`span.cd-tile${cls}${text === '' ? '.empty' : ''}`, String(text));

/** Who came out on top of a round, or why nobody did. */
export function roundResult(state) {
  const p = state.public;
  const winners = p.answers.filter((a) => a.points);
  if (!winners.length) {
    if (p.round === 'conundrum') return 'Nobody got it';
    // Phones don't send sums that are too far off to score, so nobody may have been anywhere near.
    if (p.round === 'numbers') return 'Nobody was close enough';
    return p.answers.length ? 'No real words' : 'Nobody answered';
  }
  const names = listNames(namesFor(state, winners.map((a) => a.id)));
  return `${names} ${winners.length > 1 || names === 'You' ? 'get' : 'gets'} ${winners[0].points}`;
}

/** Who won the game, as a heading. */
export function resultTitle(state) {
  const names = namesFor(state, state.public.winners);
  if (!names.length) return 'Nobody scored';
  if (names.length > 1) return `${listNames(names)} tie`;
  return `${names[0]} ${names[0] === 'You' ? 'win' : 'wins'}`;
}
