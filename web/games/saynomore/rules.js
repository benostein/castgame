// How Say No More goes, for anyone who hasn't played. See web/shared/example.js.

import { h } from '../../shared/client.js';
import { beside } from '../../shared/example.js';
import { capital, clueLine, emsWide } from './common.js';

// The same as in SayNoMore.kt.
export const TOGETHER = 9;
export const CLUES = 5;

export const rules = ({ teams }) => [
  `One of you gives a word that goes with as many of ${teams ? "your team's words" : 'your words'} as it can.`,
  teams ? 'Find all of yours first, and keep off the trap.' : `Find all ${TOGETHER} in ${CLUES} clues, and keep off the trap.`,
];

const WORDS = [['bank'], ['orange', 1], ['tiger'], ['lemon', 1], ['moon'], ['pirate']];

export const example = ([{ colour }]) => h('div.sn-example', beside(
  h('div.sn-board', WORDS.map(([word, up]) =>
    h(`div.sn-card${up ? `.side.seat-${colour}.up` : ''}`, h('span.sn-word', { style: `--ems: ${emsWide(word).toFixed(2)}` }, capital(word))))),
  h('p', 'The clue'), clueLine({ text: 'juice', count: 2 })));
