// How Loosely Defined goes, for anyone who hasn't played. See web/shared/example.js.

import { h } from '../../shared/client.js';
import { beside, row } from '../../shared/example.js';

export const rules = () => ['Make up a meaning for a word nobody knows.', 'Fool people, and spot the real one.'];

/** The word mustn't be one in words.txt, or this would give it away. */
export const example = () => beside(h('div.ld-tv-page', h('div.ld-tv-word', 'smellfungus'), h('div.ld-tv-kind', 'noun'), h('div.ld-tv-meaning', [1, 2, 3].map(() => h('i')))),
  row('Mushroom only pigs can find'), row('Someone who always grumbles', h('em', 'Real')), row('Bath for a wet dog'));
