// How Harmony goes, for anyone who hasn't played. See web/shared/example.js.

import { h } from '../../shared/client.js';
import { beside } from '../../shared/example.js';
import { ZONES } from './common.js';
import { createDial, loadDialStyle } from './dial.js';

export const rules = () => ['Write a clue for a secret spot on the dial.', 'The closer people get, the more you score.'];

const SPOT = 64;

export function example() {
  const dial = createDial({ zones: ZONES });
  // It works out where everything goes from how big it is, so not until it's on the page.
  const place = () => { dial.show({ top: 'Breakfast', bottom: 'Punishment', at: SPOT, spot: SPOT }); dial.fit(); };
  loadDialStyle(place);
  requestAnimationFrame(place);
  return h('div.hm-example', beside(dial.el, h('p', 'The clue'), h('b', 'Cold porridge')));
}
