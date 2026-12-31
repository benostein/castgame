// Say No More on the TV: the board on the left, and beside it whose turn it is, the clue, how many each team has
// found and the clues so far. It never knows whose a word is until it's been turned over.

import { fill, h } from '../../shared/client.js';
import { createClockBar, listNames, playerOf, refill, whoWon } from '../../shared/ui.js';
import { apart, clueLine, createBoard, emsWide, guessesLeft, loadStyle, sideColour, sideName, together, whatHappened } from './common.js';
import tune from './tune.js';

/** See "Sounds" in CLAUDE.md. Suggestions come and go without one, like lines being drawn. */
export function sounds(was, now) {
  if (!was) return [['start']];
  if (now.over) {
    if (was.over) return [];
    const lost = now.target && !now.winners.length;
    if (now.trapped != null && was.trapped == null) return lost ? [['wrong']] : [['wrong'], ['win', 1.2]];
    return [[lost ? 'end' : 'win']];
  }
  if (now.turned.length > was.turned.length) return [[now.owners[now.turned[now.turned.length - 1]] === was.side ? 'good' : 'wrong']];
  if (now.turn !== was.turn) return now.ranOut ? [['end'], ['turn', 0.9]] : [['turn']];
  if (now.phase !== was.phase) return [['turn']];
  return now.givers.filter(Boolean).length > was.givers.filter(Boolean).length ? [['play']] : [];
}

export const tickTo = (p) => (p.over ? null : p.deadline);

/** All through the turns, timed or not. It carries on from one to the next, as starting again each time would grate. */
export const music = (p) => ({ tune, on: (p.phase === 'clue' || p.phase === 'guess') && !p.paused && (!p.timer || Boolean(p.deadline)) });

// A clue's on one line, so it's smaller when it's long. In vh. Its number's beside it if that leaves it a good size.
const CLUE_WIDTH = 34;
const CLUE_ALONE = 45;
const CLUE_MOST = 9;
const CLUE_LEAST = 5;

export function mount(root) {
  let state = null;
  let ticker = 0;

  loadStyle();
  const board = createBoard();
  const who = h('div.sn-tv-who');
  const clue = h('div.sn-tv-clue');
  const clock = createClockBar();
  const sides = h('div.sn-tv-sides');
  const before = h('div.tv-latest.sn-tv-before');
  root.append(h('div.tv-split', h('div.sn-tv-board', board.el), h('div.tv-side', who, clue, clock.el, sides, before)));

  /** Who it's up to, over what they're doing. */
  function renderWho() {
    const p = state.public;
    who.className = `sn-tv-who${p.over ? ' over' : p.phase === 'givers' ? ' first' : ''}`;
    if (p.over) {
      const why = whatHappened(state);
      return fill(who, h('b', whoWon(state, p.sides)), why && h('span', why));
    }
    if (p.phase === 'givers') return fill(who, h('b', "Who's giving"), h('b', 'the clues?'));
    const giver = playerOf(state, p.givers[p.side]).name;
    const guessers = p.guessers.map((id) => playerOf(state, id).name);
    fill(who,
      h(`b.seat-${sideColour(state, p.side)}`, p.phase === 'clue' ? giver : listNames(guessers)),
      h('span', p.phase === 'clue' ? 'is thinking of a clue' : guessers.length > 1 ? 'are guessing' : 'is guessing'));
  }

  function renderClue() {
    const p = state.public;
    clue.hidden = p.over || p.phase === 'givers';
    // The last one's put away at once, or it could be taken for the next team's.
    if (p.phase !== 'guess') return clue.replaceChildren();
    const now = p.clues[p.clues.length - 1];
    const ems = emsWide(now.text.toLowerCase());
    const long = CLUE_WIDTH / ems < CLUE_LEAST;
    refill(clue,
      clueLine(now, { 'data-n': p.clues.length, 'data-under': String(long), style: `font-size: ${Math.min(CLUE_MOST, (long ? CLUE_ALONE : CLUE_WIDTH) / ems)}vh` }),
      h('small', guessesLeft(p)));
  }

  /** A dot for each word there is to find, filled in as they're found. */
  function renderSides() {
    const p = state.public;
    fill(sides, p.sides.map((side, i) => {
      const on = !p.over && p.phase !== 'givers' && !together(p) && p.side === i;
      return h(`div.sn-tv-side.seat-${sideColour(state, i)}${on ? '.active' : ''}`,
        h('span.name', sideName(state, i)),
        p.phase === 'givers' ? h('span.sn-tv-giver', p.givers[i] && `${playerOf(state, p.givers[i]).name} gives the clues`)
          : h('div.sn-tv-dots', { role: 'img', 'aria-label': `${side.score} of ${side.of}` }, Array.from({ length: side.of }, (_, n) => h(`i${n < side.score ? '.on' : ''}`))));
    }), together(p) && !p.over && h('div.sn-tv-left', cluesLeft(p)));
  }

  /** For when they're all playing together. One that's up has been used. */
  function cluesLeft({ cluesLeft: left }) {
    return left ? `${left} ${left === 1 ? 'clue' : 'clues'} left` : 'This is the last clue';
  }

  /** The clues so far, newest first, as there might be one with a word still to find. */
  function renderBefore() {
    const p = state.public;
    const past = p.phase === 'guess' ? p.clues.slice(0, -1) : p.clues;
    fill(before, [...past].reverse().map(({ side, text, count }) => h(`div.seat-${sideColour(state, side)}`, h('b', text), ` ${count}`)));
  }

  function renderClock() {
    const p = state.public;
    const timed = Boolean(p.deadline || p.paused);
    clock.el.hidden = !p.timer || p.over || !timed;
    clock.show(state, { timed });
  }

  return {
    update(next) {
      state = apart(next);
      if (!state.public) return;
      board.update(state, { names: true });
      renderWho();
      renderClue();
      renderSides();
      renderBefore();
      renderClock();
      clearInterval(ticker);
      if (state.public.deadline) ticker = setInterval(renderClock, 250);
    },
    unmount() {
      clearInterval(ticker);
      root.replaceChildren();
    },
  };
}
