// How Head Start goes, for anyone who hasn't played. See web/shared/example.js.

import { h } from '../../shared/client.js';

export const rules = () => ['Think of something for each category that begins with the letter.', 'It only scores if nobody else puts it.'];

/** One that scores beside one that doesn't, looking the way they will later. */
export function example([one, two]) {
  const answer = (text, verdict, seats, who) => h(`div.hs-tv-answer.${verdict}`,
    h('div', h('div.hs-tv-text', text), h('div.hs-tv-names', h('span', seats.map((seat) => h(`span.dot.seat-${seat}`)), h('span.name', who)))),
    verdict === 'counts' && h('span.hs-tv-gain', '+1'));
  return [
    h('div.hs-tv-head', h('div.hs-tv-letter', 'B'), h('div.hs-tv-category', 'A fruit, for example')),
    answer('Banana', 'shared', [one.colour, two.colour], 'Two people'),
    answer('Blackberry', 'counts', [two.colour], 'One person'),
  ];
}
