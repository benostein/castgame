// Bits of Countdown that phones and the TV both draw.

import { h } from '../../shared/client.js';
import { addStyle, listNames, msLeft, namesFor, ranked } from '../../shared/ui.js';

// The reveal on the TV: a beat, then the answers one at a time, then another beat before the points go
// up. Countdown.kt leaves the same time for each, so change both together.
const LEAD_MS = 1500;
const ANSWER_MS = 4000;
const SETTLE_MS = 1000;

export const ROUND_NAMES = { letters: 'Letters', numbers: 'Numbers', conundrum: 'Conundrum' };

export const loadStyle = () => addStyle(new URL('./countdown.css', import.meta.url));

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

/** When the TV gets to each answer and then to who won, by the host's clock. */
export function revealTimes(p) {
  const first = p.deadline - p.time + LEAD_MS;
  return { answers: p.answers.map((_, i) => first + i * ANSWER_MS), result: first + p.answers.length * ANSWER_MS + SETTLE_MS };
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
  // What the last round added is old news once the game is over.
  return ranked(state.public.players.map((p) => (
    { id: p.id, gain: held || state.public.over ? 0 : p.gain, score: held ? p.score - p.gain : p.score })));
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
