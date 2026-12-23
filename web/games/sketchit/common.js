// Bits of Sketch It that phones and the TV both draw.

import { h } from '../../shared/client.js';
import { addStyle, ranked } from '../../shared/ui.js';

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

/**
 * Like `fill`, except that whatever's there already and hasn't changed stays where it is. Every line
 * drawn is an update, and an element put back in the page plays its entrance again.
 */
export function refill(el, ...children) {
  let at = el.firstChild;
  const dropUntil = (end) => { while (at !== end) { const gone = at; at = at.nextSibling; gone.remove(); } };
  for (const child of children.flat().filter(Boolean)) {
    let same = at;
    while (same && !same.isEqualNode(child)) same = same.nextSibling;
    if (same) {
      dropUntil(same);
      at = same.nextSibling;
    } else {
      el.insertBefore(child, at);
    }
  }
  dropUntil(null);
}

/** Hidden letters in the blanks, for "6 letters". */
export function letterCount(blanks) {
  return [...blanks].filter((ch) => ch !== ' ' && ch !== '-' && ch !== "'").length;
}

/** How wide the blanks are, in em: the sizes are in sketchit.css, with the TV's margins. */
export const blanksWidth = (blanks) => [...blanks].reduce((sum, ch) => sum + (ch === '_' || /\p{L}/u.test(ch) ? 1.02 : 0.6), 0);

/** Who can guess: everyone but the drawer or, in teams, the rest of the drawer's team. */
export function guessers(pub) {
  const team = pub.sides?.find((side) => side.players.includes(pub.drawer));
  return (team ? team.players : pub.players.map((p) => p.id)).filter((id) => id !== pub.drawer);
}

/** Everyone's scores, or the two teams', best first. */
export const standings = (pub) => ranked(pub.sides || pub.players);
