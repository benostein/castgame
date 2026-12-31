// How Sketch It goes, for anyone who hasn't played. See web/shared/example.js.

import { h } from '../../shared/client.js';
import { icon } from '../../shared/icons.js';
import { beside, drawing, person, row } from '../../shared/example.js';

export const rules = ({ teams }) => (teams
  ? ['Take turns to draw. Only your own team can guess.', 'The quicker you get it, the more you score.']
  : ['One person draws and everyone else guesses.', 'The quicker you get it, the more you both score.']);

const HOUSE = 'M24 47 25 83 73 82 72 46M16 53 48 22 82 51M42 82 42 63 55 63 55 82M31 54h9v8h-9zM60 54h8v8h-8zM62 32V21h7v18';

export const example = (people) => beside(drawing([HOUSE]),
  h('div.eg-blanks', [...'house'].map(() => h('i'))),
  row('Barn', person(people[0]), 'off'),
  row('House', h('div.eg-right', person(people[1]), icon('check'))));
