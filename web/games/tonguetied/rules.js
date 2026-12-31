// How Tongue Tied goes, for anyone who hasn't played. See web/shared/example.js.

import { h } from '../../shared/client.js';
import { icon } from '../../shared/icons.js';
import { beside } from '../../shared/example.js';

export const rules = ({ teams, players }) => [
  teams ? 'Describe the word for your team to guess.'
    : players.filter((p) => p.playing).length > 2 ? 'Describe the word for the others to guess.' : 'Take turns to describe a word for each other.',
  "Don't say it, or any of the words under it.",
];

export const example = () => h('div.tt-example', beside(
  h('div.tt-tv-card', h('div.tt-tv-word', 'Umbrella'), h('div.tt-example-off', ['Rain', 'Wet', 'Hold', 'Open'].map((word) => h('span', word)))),
  h('p.fine', icon('check'), '\u201cMary Poppins flies with one\u201d'),
  h('p.slip', icon('x'), h('span', '\u201cIt keeps the ', h('u', 'rain'), ' off\u201d'))));
