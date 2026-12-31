// How Bit Sus goes, for anyone who hasn't played. See web/shared/example.js.

import { h } from '../../shared/client.js';
import { beside, row } from '../../shared/example.js';

export const rules = () => ['One of you tells the truth and the rest make it up.', "Guess who's lying, but don't pick the honest one."];

// Not one of the game's own questions, or everybody would know it.
export const example = () => beside(
  h('div.bs-example', h('div.bs-card', h('div.bs-eyes', h('span', h('i')), h('span', h('i'))))),
  h('b', "What's a baby hedgehog called?"),
  row('A pinlet', h('p', 'Made up')),
  row('A hoglet', h('em', 'Real')),
  row('A spikelet', h('p', 'Made up')));
