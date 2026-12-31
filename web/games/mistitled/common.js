// Bits of Mistitled that phones and the TV both use.

import { foundBy as found, loadBluffStyle } from '../../shared/bluff.js';
import { addStyle, playerOf } from '../../shared/ui.js';

export { revealed, standings, stepsShown } from '../../shared/bluff.js';

/** Adds the Mistitled, bluffing and drawing kit stylesheets to the page, once each. */
export function loadStyle() {
  loadBluffStyle();
  addStyle(new URL('../../shared/sketch/sketch.css', import.meta.url));
  addStyle(new URL('./mistitled.css', import.meta.url));
}

/** Everyone who found the real title, whether they picked it or typed it. */
export const foundBy = (p) => found(p, p.titles);

/** "Drawing 2 of 6", or while everyone draws, which lot it is if there's more than one. */
export const progress = (p) =>
  (p.phase !== 'draw' ? `Drawing ${p.at + 1} of ${p.count}` : p.laps > 1 ? `Round ${p.lap + 1} of ${p.laps}` : '');

/** Changes with each part of the game, for what's built once and then updated. */
export const partOf = (p) => `${p.phase}:${p.lap}:${p.at}`;

export const artistOf = (state) => playerOf(state, state.public.artist);
