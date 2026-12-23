// Tongue Tied on the TV: who's describing, the clock and the card that's just gone, with the scores beside
// them. Never the card in play, as the people guessing are looking at this. Between turns, who's next and
// how the last one went, and at the end the final scores.

import { fill, h, secondsLeft } from '../../shared/client.js';
import { createClockBar, createScoreRows, playerOf, podium, refill, scoreEntries, standings, teamName, wordSize } from '../../shared/ui.js';
import { gains, loadStyle, mark, tally, whatHappened } from './common.js';
import tune from './tune.js';

const HEARD = { got: 'good', buzzed: 'wrong', passed: 'play' };

/** See "Sounds" in CLAUDE.md. */
export function sounds(was, now) {
  if (!was) return [['start']];
  if (now.over) return was.over ? [] : [['win']];
  if (was.phase === 'ready' && now.phase === 'describe') return [['start']];
  if (was.phase !== 'describe') return was.turn !== now.turn ? [['turn']] : [];
  const ended = now.phase !== 'describe';
  const { cards } = ended ? now.last : now;
  const heard = cards.length > was.cards.length && HEARD[cards[cards.length - 1].how];
  // A guess on the buzzer is the end of the turn too, so let it finish first.
  return [heard && [heard], ended && ['end', heard ? 0.6 : 0]].filter(Boolean);
}

export const tickTo = (p) => (p.phase === 'describe' ? p.deadline : null);

export const music = (p) => (p.phase === 'describe' && !p.paused ? { tune, on: true, time: p.time, until: p.deadline } : { tune, on: false });

// A word's on one line, so it's smaller when it's long. In vh.
const WORD_WIDTH = 76;
const WORD_MOST = 11;
// More than this many cards go in two columns.
const ONE_COLUMN = 8;

export function mount(root) {
  let state = null;
  let ticker = 0;

  loadStyle();
  const who = h('div');
  const others = h('div.tt-tv-others');
  const clock = createClockBar();
  // The card stays put and what's on it changes: there's a new one every few seconds.
  const card = h('div.tt-tv-card');
  const middle = h('div.tt-tv-middle');
  const last = h('div.tt-tv-last');
  const scores = createScoreRows();
  const final = h('div.final', { hidden: true });
  const layout = h('div.tv-split', h('div.tv-board.tt-tv-board', who, others, clock.el, middle, last), h('div.tv-side', scores.el));
  root.append(layout, final);

  const player = (id) => playerOf(state, id);

  function renderClock() {
    const p = state.public;
    if (p.phase === 'recap') others.textContent = p.deadline ? `Final scores in ${secondsLeft(p.deadline, state.clockOffset)}` : 'Paused';
    // There's nothing to time until they start.
    const timed = p.paused || p.phase === 'describe';
    clock.el.hidden = Boolean(p.last) || !timed;
    clock.show(state, { timed, note: `Turn ${p.turn + 1} of ${p.turns}` });
  }

  /** Who's up, and what everyone should be doing about it. */
  function renderHeading() {
    const p = state.public;
    const describer = player(p.describer);
    who.className = `tv-heading seat-${describer.colour}`;
    if (p.phase === 'recap') who.textContent = 'That was the last turn';
    else who.replaceChildren(h('span.name', describer.name), p.phase === 'ready' ? ' is up next' : ' is describing');
    if (p.phase === 'ready') others.textContent = p.turn ? '' : "The clock starts when they're ready";
    // In teams most people have a part, so say whose guesses count. Otherwise it's only one who can't guess.
    if (p.phase === 'describe') {
      const [ids, what] = p.sides ? [p.guessers, 'guessing'] : [p.listeners, 'listening for slips'];
      others.textContent = `${teamName(state, ids)} ${ids.length > 1 ? 'are' : 'is'} ${what}`;
    }
  }

  /** What's just happened, or what to do if nothing has. */
  function renderMiddle() {
    const p = state.public;
    middle.hidden = Boolean(p.last);
    const now = p.cards[p.cards.length - 1];
    if (now) {
      // `data-n` makes each one new, even if two in a row went the same way.
      refill(card, h('div', { 'data-n': p.cards.length },
        h('div.tt-tv-word', { style: `font-size: ${wordSize(now.word, WORD_WIDTH, WORD_MOST)}` }, now.word),
        h('div.tt-tv-what', mark(now), whatHappened(state, p.describer, now) || 'Got it')));
      if (!middle.contains(card)) middle.replaceChildren(card);
      return;
    }
    // The people guessing have nothing else to tell them how it goes, until they've seen a turn.
    refill(middle, p.phase === 'describe' ? h('div.tt-tv-shout', 'Shout out your guesses!')
      : !p.turn && h('div.tt-tv-shout', 'Describe each card without saying any of the words on it'));
  }

  /** The turn that's just ended. It stays until the next one starts. */
  function renderLast() {
    const turn = state.public.last;
    last.hidden = !turn?.cards.length;
    if (last.hidden) return;
    refill(last,
      h('div.tt-tv-tally', `${player(turn.describer).name}: ${tally(turn.cards)}`),
      h(`div.tt-tv-cards${turn.cards.length > ONE_COLUMN ? '.many' : ''}`,
        turn.cards.map((it) => h('div', mark(it), h('b', it.word), h('span', it.how === 'buzzed' ? `“${it.said}”` : '')))));
  }

  function update(next) {
    state = next;
    const p = state.public;
    if (!p) return;
    layout.hidden = p.over;
    final.hidden = !p.over;
    clearInterval(ticker);
    if (p.over) return fill(final, podium(state, standings(p)));
    renderHeading();
    renderMiddle();
    renderLast();
    scores.update(state, scoreEntries(p, gains(p), (ids) => ({ active: p.phase !== 'recap' && p.sides?.length !== 1 && ids.includes(p.describer) })));
    renderClock();
    if (p.deadline) ticker = setInterval(renderClock, 250);
  }

  return {
    update,
    unmount() {
      clearInterval(ticker);
      root.replaceChildren();
    },
  };
}
