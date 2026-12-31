// How Loose Threads goes, for anyone who hasn't played. See web/shared/example.js.

import { h } from '../../shared/client.js';
import { beside, person, row } from '../../shared/example.js';
import { createButtons, worth } from './common.js';

export const rules = () => ['Join up letters that touch to make words.', 'A word only scores if nobody else finds it.'];

/** Three rows of three, and the way through them. */
export const EXAMPLE = { size: 3, letters: 'BUTNOTSEA', word: 'BUTTON', path: [0, 1, 2, 5, 4, 3], shared: 'NOTE' };

/** Acted out: the thread goes through a word. Plays once and stops on what it was worth. */
export function example([one, two]) {
  const { size, letters, word, path, shared } = EXAMPLE;
  const board = createButtons();
  board.update({ size, letters });
  board.thread(path, one.colour);
  board.el.querySelectorAll('.lt-cell').forEach((cell, i) => {
    if (path.includes(i)) cell.firstChild.style.animationDelay = `${3000 + path.indexOf(i) * 220}ms`;
  });
  const both = h('div.eg-who.lt-demo-both', [one, two].map(({ colour }) => h(`span.dot.seat-${colour}`)), h('span.name', 'Two people'));
  return h('div.lt-demo', beside(board.el, row(word, person(one, `+${worth(word)}`)), row(shared, both, 'off')));
}
