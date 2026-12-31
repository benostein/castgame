// Bits of Sketch It that phones and the TV both draw.

import { h } from '../../shared/client.js';
import { addStyle, playingWith } from '../../shared/ui.js';

/** Adds the Sketch It and drawing kit stylesheets to the page, once each. */
export function loadStyle() {
  addStyle(new URL('../../shared/sketch/sketch.css', import.meta.url));
  addStyle(new URL('./sketchit.css', import.meta.url));
}

/**
 * The word as letter slots: an empty slot per hidden letter, the letter once it's shown,
 * and gaps and hyphens as they are. Rebuilt only when it changes, so a newly shown letter
 * is the only thing that animates.
 */
export function renderBlanks(el, blanks) {
  if (el.dataset.blanks === blanks) return;
  const before = el.dataset.blanks || '';
  el.dataset.blanks = blanks;
  el.replaceChildren(...[...blanks].map((ch, i) => {
    if (ch === ' ') return h('span.si-gap');
    if (ch === '_') return h('span.si-slot');
    const isLetter = ch.toLowerCase() !== ch.toUpperCase();
    // A letter that was a blank a moment ago is a hint arriving.
    const fresh = isLetter && before.length === blanks.length && before[i] === '_';
    return h(`span.${isLetter ? 'si-slot.filled' : 'si-mark'}${fresh ? '.fresh' : ''}`, ch);
  }));
}

/** Hidden letters in the blanks, for "6 letters". */
export function letterCount(blanks) {
  return [...blanks].filter((ch) => ch !== ' ' && ch !== '-' && ch !== "'").length;
}

/** How wide the blanks are, in em: the sizes are in sketchit.css, with the TV's margins. */
export const blanksWidth = (blanks) => [...blanks].reduce((sum, ch) => sum + (ch === '_' || /\p{L}/u.test(ch) ? 1.02 : 0.6), 0);

/** What this drawing has made for each person: id -> points. In teams it's all with whoever got it. */
export function gains(pub) {
  const made = new Map((pub.correct || []).map((c) => [c.id, c.points]));
  if (pub.drawer && pub.drawerPoints) made.set(pub.drawer, pub.drawerPoints);
  return made;
}

/** Who can guess: everyone but the drawer or, in teams, the rest of the drawer's team. */
export const guessers = (pub) => playingWith(pub, pub.drawer);
