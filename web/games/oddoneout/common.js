// Bits of Nod Along that phones and the TV both use.

import { addStyle, phaseAge } from '../../shared/ui.js';

/**
 * How the TV says who it was, in ms: who got the votes, then whether they're the bluffer, then who is if they're not.
 * OddOneOut.kt leaves UNMASK_MS for it all, whichever way it goes.
 */
export const VOTES_AT = 500;
export const VERDICT_AT = 3000;
export const TRUTH_AT = 5500;

/** How it goes, for anyone who hasn't played. The rest is said when it comes up. */
export const RULES = [
  'Your phone tells you the secret word, unless you\'re the bluffer.',
  'Take turns to say one word about it.',
  'Work out who\'s bluffing, and vote.',
];

export const loadStyle = () => addStyle(new URL('./oddoneout.css', import.meta.url));

/** Everyone, in the order they have their go this round. */
export const speakers = ({ players, index }) => players.map((_, i) => players[(index + i) % players.length].id);

export const isCaught = (p) => p.accused === p.bluffer;

/** How far the TV's got with who it was: 0, then 1 with the votes up, 2 with what became of the accused and 3 once everyone knows. */
export function unmasked(state) {
  const age = phaseAge(state);
  if (age < VOTES_AT) return 0;
  if (age < VERDICT_AT) return 1;
  return age < TRUTH_AT && !isCaught(state.public) ? 2 : 3;
}

/** How it went for the bluffer. `name` is theirs, or "You". */
export function outcome(p, name) {
  if (!isCaught(p)) return `${name} got away with it`;
  return p.guess === p.secret ? `Caught, but ${name === 'You' ? 'you' : name} knew the word` : `Caught, and ${name === 'You' ? 'you' : name} didn't know the word`;
}

export const roundLine = (p) => `Round ${p.index + 1} of ${p.rounds}`;
