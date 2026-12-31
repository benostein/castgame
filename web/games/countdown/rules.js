// How Crunch Time goes, for anyone who hasn't played. See web/shared/example.js.

import { h } from '../../shared/client.js';
import { person, row } from '../../shared/example.js';
import { tile } from './common.js';

export const rules = ({ options }) => [
  options.numbers === 'off' ? 'Make the longest word you can.' : 'Make the longest word, or the closest sum.',
  'Only the best answer scores.',
];

export const example = (people) => h('div.cd-example',
  h('div', [...'TLAENPSOR'].map((letter) => tile(letter))),
  row('PLATE', person(people[0]), 'off'),
  row('PLANET', person(people[1], '+6')));
