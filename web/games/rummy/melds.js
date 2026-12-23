// What can go on the table, so the buttons on a phone can answer straight away. The host's phone has the
// last word: this is Melds.kt over again, so change both together. The examples in tests/shared/melds.json
// go through each.
//
// A card is a code like "7H1": its rank, its suit and which pack it's from. A joker is "?1".

export const RANKS = 'A23456789TJQK';
export const SUITS = 'SHDC';
const LEAST = 3;
const ACE_HIGH = 14;

export const isJoker = (card) => card[0] === '?';
/** 1 for an ace up to 13 for a king. 0 for a joker. */
export const rankOf = (card) => RANKS.indexOf(card[0]) + 1;
export const suitOf = (card) => card[1];

const real = (cards) => cards.filter((card) => !isJoker(card));
const isWorth = (card, place) => !isJoker(card) && (rankOf(card) === place || (rankOf(card) === 1 && place === ACE_HIGH));
const isSet = (meld) => rankOf(real(meld)[0]) === rankOf(real(meld)[1]);

/** What the first card of a run counts as, from 1. Worked out from one that isn't an ace, which could be either end. */
function lowest(run) {
  const at = run.findIndex((card) => !isJoker(card) && rankOf(card) !== 1);
  return rankOf(run[at]) - at;
}

/** `cards` laid out as a meld, or null if they don't make one. */
export function meldOf(cards) {
  if (cards.length < LEAST || cards.filter(isJoker).length > 1) return null;
  return setOf(cards) || runOf(cards);
}

function setOf(cards) {
  const own = real(cards);
  const fits = cards.length <= SUITS.length && own.every((card) => rankOf(card) === rankOf(own[0])) && new Set(own.map(suitOf)).size === own.length;
  return fits ? [...own.sort((a, b) => SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b))), ...cards.filter(isJoker)] : null;
}

function runOf(cards) {
  const own = real(cards);
  if (cards.length > RANKS.length || own.some((card) => suitOf(card) !== suitOf(own[0]))) return null;
  return runWith(cards, rankOf) || runWith(cards, (card) => (rankOf(card) === 1 ? ACE_HIGH : rankOf(card)));
}

function runWith(cards, worth) {
  const run = real(cards).sort((a, b) => worth(a) - worth(b));
  const joker = cards.find(isJoker);
  const gaps = run.map((card, i) => (i && worth(card) !== worth(run[i - 1]) + 1 ? i : 0)).filter(Boolean);
  if (!joker) return gaps.length ? null : run;
  if (gaps.length) {
    const [at] = gaps;
    if (gaps.length > 1 || worth(run[at]) !== worth(run[at - 1]) + 2) return null;
    run.splice(at, 0, joker);
  } else if (worth(run[run.length - 1]) < ACE_HIGH) {
    run.push(joker);
  } else {
    run.unshift(joker);
  }
  return run;
}

/** `meld` with `more` added, or null if they don't all fit. A joker already there goes on standing for the same card. */
export function addTo(meld, more) {
  if (!more.length) return null;
  if (isSet(meld) || !meld.some(isJoker)) return meldOf([...meld, ...more]);
  const suit = suitOf(real(meld)[0]);
  if (more.some((card) => isJoker(card) || suitOf(card) !== suit)) return null;
  const run = [...meld];
  const left = [...more];
  let low = lowest(meld);
  while (left.length) {
    const above = left.find((card) => isWorth(card, low + run.length));
    const next = above || left.find((card) => isWorth(card, low - 1));
    if (!next || run.length === RANKS.length) return null;
    if (above) run.push(next);
    else { run.unshift(next); low--; }
    left.splice(left.indexOf(next), 1);
  }
  return run;
}

/** `meld` with `card` where its joker was, or null if that isn't what the joker stands for. */
export function swapInto(meld, card) {
  const at = meld.findIndex(isJoker);
  if (at < 0 || isJoker(card)) return null;
  const own = real(meld);
  const fits = isSet(meld)
    ? rankOf(card) === rankOf(own[0]) && !own.some((other) => suitOf(other) === suitOf(card))
    : suitOf(card) === suitOf(own[0]) && isWorth(card, lowest(meld) + at);
  return fits ? meld.map((other, i) => (i === at ? card : other)) : null;
}
