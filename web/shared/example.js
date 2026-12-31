// What the TV shows before a game that's new to somebody: two lines on how it goes, and an example of it. The lines
// are on phones too. Each game has its own in games/<id>/rules.js:
//   rules(room)      the two lines. They can depend on the options and whether it's in teams
//   example(people)  something to put under them, made of the game's own pieces. `people` are the ones playing, for
//                    names and colours, and there are always at least two

import { h } from './client.js';

/** One that can't be had, from an app that's newer than the TV page, is null. */
export const fetchRules = (id) => import(`../games/${id}/rules.js`).catch(() => null);

export const rulesPage = (lines, example) => h('div.tv-rules', lines.map((line) => h('p', line)), h('div.tv-example', example));

/** Somebody, with what they made in green if they made anything. */
export const person = ({ name, colour }, made) => h(`div.eg-who.seat-${colour}`, h('span.dot'), h('span.name', name), made && h('em', made));

/** An answer somebody gave. `cls` can be `off` for one that isn't the best. */
export const row = (text, by, cls = '') => h(`div.eg-row${cls && `.${cls}`}`, h('span', text), by);

/** Something on the left, and what goes with it beside it. */
export const beside = (left, ...right) => h('div.eg-beside', left, h('div', right));

/** A drawing, out of the lines in an SVG path 100 by 100. */
export function drawing(...lines) {
  const page = h('div.eg-paper');
  page.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true">${lines.map(([d, colour = '#1d1d1f']) => `<path d="${d}" stroke="${colour}"/>`).join('')}</svg>`;
  return page;
}
