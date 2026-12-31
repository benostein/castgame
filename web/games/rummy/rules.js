// How Rummy goes, for anyone who hasn't played. See web/shared/example.js.

import { h } from '../../shared/client.js';
import { cardFace } from './cards.js';

export const rules = () => ['Collect sets and runs, and lay them down.', 'Run out first to score what the others hold.'];

const MELDS = [['A set', ['8S1', '8H1', '8C1']], ['A run', ['4H1', '5H1', '6H1', '7H1']]];

export const example = () => h('div.rm-example',
  MELDS.map(([name, cards]) => h('div', h('div.rm-meld', { 'data-printed': '' }, cards.map((card) => cardFace(card))), h('p', name))));
