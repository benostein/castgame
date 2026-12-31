// Bits of Loosely Defined that phones and the TV both use.

import { loadBluffStyle } from '../../shared/bluff.js';
import { addStyle } from '../../shared/ui.js';

/** Adds the game's stylesheet and the one for bluffing to the page, once each. */
export function loadStyle() {
  loadBluffStyle();
  addStyle(new URL('./looselydefined.css', import.meta.url));
}

/** The same as in LooselyDefined.kt. */
export const MAX_MEANING = 70;

/** What sort of word it is, as a dictionary has it. */
export const KINDS = { things: 'noun', doing: 'verb', describing: 'adjective' };

export const question = (p) => `What does ${p.word} mean?`;

export const progress = (p) => `Word ${p.index + 1} of ${p.rounds}`;

/** Changes with each part of the game, for what's built once and then updated. */
export const partOf = (p) => `${p.phase}:${p.index}`;
