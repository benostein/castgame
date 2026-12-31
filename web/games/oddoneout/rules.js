// How Nod Along goes, for anyone who hasn't played. See web/shared/example.js.

import { h } from '../../shared/client.js';
import { beside, person, row } from '../../shared/example.js';

export const rules = () => ['Everyone but the bluffer gets the secret word. Take turns to say one word about it.', 'Then vote for who was bluffing.'];

/** The bluffer isn't anybody in particular, or they'd be taken for this game's. */
export const example = ([one, two]) => beside(h('div.na-tv-word', h('span', 'The secret word is'), 'Toast'),
  row('Butter', person(one)), row('Crumbs', person(two)), row('Tasty', h('div.eg-who', h('span.name', 'The bluffer')), 'off'));
