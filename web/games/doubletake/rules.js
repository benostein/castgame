// How Double Take goes, for anyone who hasn't played. See web/shared/example.js.

import { h } from '../../shared/client.js';
import { createCard } from './card.js';

export const rules = () => ["Find the picture that's on both cards.", 'First to tap it wins the card. You get one go.'];

// Two cards with a rocket on both.
const ROCKET = 7;
const CARDS = [['On the TV', [7, 24, 0, 40, 33, 20]], ["On everyone's phone", [16, 52, 36, 7, 30, 11]]];

export const example = () => h('div.dt-demo', CARDS.map(([where, pictures]) => {
  const card = createCard(pictures);
  card.ring(ROCKET);
  return h('div', card.el, h('p', where));
}));
