// How High Five goes, for anyone who hasn't played. See web/shared/example.js.

import { h } from '../../shared/client.js';
import { createDice } from '../../shared/dice.js';
import { row } from '../../shared/example.js';
import { boxName } from './common.js';

export const rules = () => ['Roll up to three times, keeping what you like.', 'Then fill a box. You can only fill each once.'];

const DICE = [5, 5, 2, 5, 5];

export function example([one]) {
  const dice = createDice({ count: DICE.length });
  dice.show(DICE, { kept: [0, 1, 3, 4] });
  return h(`div.hf-example.seat-${one.colour}`, dice.el,
    h('div', row(boxName('fives'), h('em', '20')), row(boxName('four'), h('em', '22'))));
}
