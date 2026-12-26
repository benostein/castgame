// Bits of Head Start that phones and the TV both use.

import { addStyle } from '../../shared/ui.js';

/** The longest answer there's room for. The same as in HeadStart.kt. */
export const MAX_ANSWER = 30;

/**
 * How a round opens on the TV, in ms: the letter turns over in the middle, goes to its corner, and then the
 * categories come up. HeadStart.kt leaves DEAL_MS for it all.
 */
export const TURN_AT = 500;
export const MOVE_AT = 2500;
export const FIRST_CATEGORY = 3500;
export const EACH_CATEGORY = 900;

/** How it goes, for anyone who hasn't played. */
export const RULES = ['Think of something for each category that begins with the letter.', 'It only scores if nobody else puts it.'];

export const loadStyle = () => addStyle(new URL('./headstart.css', import.meta.url));

const ARTICLES = ['a', 'an', 'the'];

/**
 * Whether an answer begins with the letter, going by the first word that isn't "a", "an" or "the". Answers.kt decides,
 * so change both together: tests/shared/starts.json goes through each.
 */
export function fits(text, letter) {
  const plain = text.normalize('NFD').replace(/\p{Mn}+/gu, '').toLowerCase();
  const words = plain.split(/[^a-z]+/).filter(Boolean);
  const first = words.length > 1 && ARTICLES.includes(words[0]) ? words[1] : words[0];
  return Boolean(first?.startsWith(letter.toLowerCase()));
}

/** Changes with each part of the game, for what's built once and then updated. */
export const partOf = (p) => `${p.phase}:${p.index}:${p.at ?? ''}:${p.challenge?.by ?? ''}`;

export const roundLine = (p) => `Round ${p.index + 1} of ${p.rounds}`;

/** What's being voted on. */
export const challenged = (p) => p.answers.find(({ by }) => by.length === 1 && by[0] === p.challenge.by);

/** Everyone with a say in it. */
export const voters = (p) => p.players.map(({ id }) => id).filter((id) => id !== p.challenge.by);
