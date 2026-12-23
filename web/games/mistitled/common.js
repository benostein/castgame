// Bits of Mistitled that phones and the TV both use.

import { addStyle, playerOf, ranked, timedReveal } from '../../shared/ui.js';

// The reveal on the TV: a beat, then the titles one at a time, then another beat before the points go up.
// Mistitled.kt leaves the same time for each, so change both together.
const LEAD_MS = 1500;
const TITLE_MS = 4000;
const SETTLE_MS = 1000;
const timing = timedReveal({ lead: LEAD_MS, each: TITLE_MS, settle: SETTLE_MS });

/** Adds the Mistitled and drawing kit stylesheets to the page, once each. */
export function loadStyle() {
  addStyle(new URL('../../shared/sketch/sketch.css', import.meta.url));
  addStyle(new URL('./mistitled.css', import.meta.url));
}

/** True once the TV has been through every title. Until then nobody's phone or score gives it away. */
export const revealed = (state) => state.public.phase !== 'reveal' || timing.done(state, state.public.steps.length);

/** How many of `steps` the TV has got to. */
export const stepsShown = (state) => (state.public.phase === 'reveal' ? timing.shown(state, state.public.steps.length) : 0);

/** When it gets to each of them and then to the points, by the host's clock. */
export const revealTimes = (p) => timing.times(p, p.steps.length);

/** Everyone with the scores it's fair to show right now, best first. */
export function standings(state) {
  const held = !revealed(state);
  // What the last drawing brought is old news once the game is over.
  return ranked(state.public.players.map((p) => (
    { id: p.id, gain: held || state.public.over ? 0 : p.gain, score: held ? p.score - p.gain : p.score })));
}

/** Everyone who found the real title, whether they picked it or typed it. */
export const foundBy = (p) => [...p.titles[p.real].votes, ...p.knew];

/** "Drawing 2 of 6", or while everyone draws, which lot it is if there's more than one. */
export const progress = (p) =>
  (p.phase !== 'draw' ? `Drawing ${p.at + 1} of ${p.count}` : p.laps > 1 ? `Round ${p.lap + 1} of ${p.laps}` : '');

/** Changes with each part of the game, for what's built once and then updated. */
export const partOf = (p) => `${p.phase}:${p.lap}:${p.at}`;

export const artistOf = (state) => playerOf(state, state.public.artist);
