// Bits of Sketch It that phones and the TV both draw.

import { h } from '../../shared/client.js';

/** Adds the Sketch It and drawing kit stylesheets to the page, once each. */
export function loadStyle() {
  for (const path of ['../../shared/sketch/sketch.css', './sketchit.css']) {
    const href = new URL(path, import.meta.url).href;
    if ([...document.styleSheets].some((sheet) => sheet.href === href)) continue;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    document.head.append(link);
  }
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

/** Replaces el's children, skipping empty ones. replaceChildren would print null as "null". */
export function fill(el, ...children) {
  el.replaceChildren(...children.flat().filter((c) => c != null && c !== false && c !== ''));
}

export function formatTime(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Players, highest score first. Ties keep the drawing order. */
export function ranked(pub) {
  return pub.players.map((p, i) => ({ ...p, i })).sort((a, b) => b.score - a.score || a.i - b.i);
}
