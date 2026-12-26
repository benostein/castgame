// Bits of Tongue Tied that phones and the TV both use.

import { h } from '../../shared/client.js';
import { icon } from '../../shared/icons.js';
import { addStyle, nameFor } from '../../shared/ui.js';

export const loadStyle = () => addStyle(new URL('./tonguetied.css', import.meta.url));

const count = (cards, how) => cards.filter((c) => c.how === how).length;

/** How a turn's going: "4 right, 1 slip". */
export function tally(cards) {
  const slips = count(cards, 'buzzed');
  const right = `${count(cards, 'got') || 'none'} right`;
  return slips ? `${right}, ${slips} ${slips === 1 ? 'slip' : 'slips'}` : right;
}

/** What each person has made or lost this turn, or in the one that's just ended: id -> points. In teams it's all the describer's. */
export function gains(pub) {
  const out = new Map();
  const { describer, cards } = pub.last || pub;
  const add = (id, n) => out.set(id, (out.get(id) || 0) + n);
  for (const { how, by } of cards) {
    if (how === 'got') {
      add(describer, 1);
      if (by) add(by, 1);
    }
    if (how === 'buzzed') add(describer, -1);
  }
  return out;
}

const MARKS = { got: 'check', buzzed: 'x' };

/** A tick or a cross, and nothing for a card that only went by. */
export const mark = ({ how }) => h(`span.tt-mark.${how}`, MARKS[how] && icon(MARKS[how]));

/** What happened to one of `describer`'s cards, or '' if the mark says it all. */
export function whatHappened(state, describer, { how, by, said }) {
  if (how === 'got') return by ? `${nameFor(state, by)} got it` : '';
  // One that was put in afterwards doesn't say which word it was.
  if (how === 'buzzed') return `${nameFor(state, describer)} ${said ? `said “${said}”` : 'slipped up'}`;
  return how === 'passed' ? 'Passed' : 'Not guessed';
}
