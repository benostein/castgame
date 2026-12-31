// How Tile Heist goes, for anyone who hasn't played. See web/shared/example.js.

import { h } from '../../shared/client.js';
import { person } from '../../shared/example.js';

export const rules = () => ['Drag across letters to make words.', "A longer word steals somebody else's tiles."];

/** Acted out: a word claims its tiles, then a longer one steals them. Plays once and stops on the result. */
export function example([rival, mine]) {
  const word = (letters, by, held, from, start) => {
    const tiles = [...letters].map((letter, i) => {
      const tile = h(`div.th-demo-tile.seat-${by.colour}${i < held ? '.was-held' : ''}`,
        h('span.th-letter', letter),
        i < held && h('span.th-strength.old', String(held)),
        h('span.th-strength.new', String(letters.length)));
      for (const el of [tile, ...tile.querySelectorAll('.th-strength')]) el.style.animationDelay = `${start + i * 160}ms`;
      return tile;
    });
    const finger = h('div.th-demo-finger');
    finger.style.animationDelay = `${start - 200}ms`;
    return h(`div.th-demo-row.seat-${from.colour}.letters-${letters.length}`, { 'data-printed': '' }, tiles, finger);
  };
  return h('div.th-demo',
    h('div', person(rival), word('STAR', rival, 0, mine, 3200)),
    h('div', person(mine), word('START', mine, 4, rival, 5000)));
}
