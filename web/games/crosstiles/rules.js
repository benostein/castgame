// How Crosstiles goes, for anyone who hasn't played. See web/shared/example.js.

import { h } from '../../shared/client.js';
import { PREMIUM_CLASS, PREMIUM_LABEL } from './board.js';

export const rules = () => ['Take turns to lay a word that joins on to the others.', 'Rarer letters and coloured squares score more.'];

/** The same as in Tiles.kt. */
export const VALUES = { A: 2, D: 3, E: 1, G: 3, N: 2, O: 2, R: 2, S: 1, W: 7 };
// Capitals are tiles that were there already, and small letters are ones that have just gone down.
const BOARD = ['.D....ds..t..', '..GARDEN.....', '....d..o.d...', '.t....Tw...D.'];
const LAID = new Set(['0,7', '2,7', '3,7']);
const TILES = new Set(['0,7', '2,7', '3,7', ...Array.from({ length: 6 }, (_, i) => `1,${i + 2}`)]);

/** A strip of the board, with a word going down through one that's there. */
export function example([, them]) {
  const cells = BOARD.flatMap((line, r) => [...line].map((code, c) => {
    const at = `${r},${c}`;
    if (TILES.has(at)) {
      const letter = code.toUpperCase();
      return h('div.cell', h(`div.tile.${LAID.has(at) ? 'last' : 'set'}`, h('span.letter', letter), h('span.value', String(VALUES[letter]))));
    }
    const cell = h(`div.cell${PREMIUM_CLASS[code] ? `.${PREMIUM_CLASS[code]}` : ''}`);
    cell.dataset.label = PREMIUM_LABEL[code] || '';
    return cell;
  }));
  return h('div.ct.ct-strip', h(`div.board.seat-${them.colour}`, { 'data-printed': '' }, cells));
}
