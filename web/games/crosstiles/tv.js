// Crosstiles on the TV: the board, whose turn it is, the scores and the last move.

import { h } from '../../shared/client.js';
import { createClockBar, createScoreRows, playerOf, ranked, replay, resultTitle } from '../../shared/ui.js';
import { createBoard, describeMove, loadStyle, signed, tilesLeft } from './board.js';
import tune from './tune.js';

/** See "Sounds" in CLAUDE.md. */
export function sounds(was, now) {
  if (!was) return [['start']];
  if (was.move === now.move) return [];
  // The host stopped it. The last move has been heard already.
  if (now.over && JSON.stringify(was.lastMove) === JSON.stringify(now.lastMove)) return [['win']];
  const next = now.over ? ['win', 0.9] : ['turn', 0.9];
  // What the ticks were leading up to.
  if (now.lastMove?.type === 'timeout') return [['end'], next];
  // Passing and swapping leave nothing on the board to hear.
  if (now.lastMove?.type !== 'play') return [[next[0]]];
  return [[now.lastMove.bonus ? 'good' : 'play'], next];
}

/** Only heard by someone who takes nearly all of their turn. */
export const tickTo = (p) => (p.over ? null : p.deadline);

/** Only when turns are timed. It carries on from one to the next, as starting again each time would grate. */
export const music = (p) => (p.timer ? { tune, on: Boolean(p.deadline) && !p.paused } : null);

/** Drops words off the end of a meaning until it fits in the lines it has. Some are long, and there may be less room than usual. */
function shorten(el) {
  const text = el?.lastChild;
  while (text?.data.includes(' ', 1) && el.scrollHeight > el.clientHeight) text.data = `${text.data.slice(0, text.data.lastIndexOf(' ')).replace(/[…,;:]+$/, '')}…`;
}

export function mount(root) {
  let state = null;
  let ticker = 0;
  let turnKey = null;   // what the turn line last said, so it only animates when that changes
  let moveKey = null;   // which move the last-move panel shows
  const shownScores = new Map();

  loadStyle();
  const board = createBoard();
  const turn = h('div.tv-heading');
  const clock = createClockBar();
  const scores = createScoreRows();
  const move = h('div.ct-tv-move.tv-latest');
  root.append(h('div.ct.ct-tv.tv-split', board.el, h('div.tv-side', turn, clock.el, scores.el, move)));

  const player = (id) => playerOf(state, id);

  function renderClock() {
    const p = state.public;
    clock.el.hidden = p.over;
    clock.show(state, { timed: p.paused || Boolean(p.deadline), note: tilesLeft(p.bag).join(' ') });
  }

  function renderScores() {
    const p = state.public;
    // In the order they play until the game's over, then highest first.
    scores.update(state, (p.over ? ranked(p.players) : p.players).map(({ id, score, adjustment }) => ({
      ids: [id], score, active: !p.over && p.turn === id, won: p.over && p.winners.includes(id),
      note: p.over && adjustment ? signed(adjustment) : '',
    })));
    for (const { id, score } of p.players) {
      const was = shownScores.get(id);
      if (was != null && score > was) {
        const row = scores.row([id]);
        replay(row.querySelector('.points'), 'pop');
        const gain = h('span.gain', `+${score - was}`);
        row.append(gain);
        setTimeout(() => gain.remove(), 1700);
      }
      shownScores.set(id, score);
    }
  }

  function update(next) {
    state = next;
    const p = state.public;
    if (!p) return;
    const last = p.lastMove;
    board.update(p, { pending: p.pending, seat: last ? player(last.player).colour : null });

    const nextTurn = p.over ? `over:${p.winners}` : `turn:${p.turn}`;
    if (p.over) {
      turn.className = 'tv-heading over';
      turn.textContent = resultTitle(p.winners.map((id) => player(id).name));
    } else {
      const who = player(p.turn);
      turn.className = `tv-heading seat-${who.colour}`;
      turn.replaceChildren(h('span.name', who.name), "'s turn");
    }
    if (turnKey !== null && turnKey !== nextTurn) replay(turn, 'fresh');
    turnKey = nextTurn;

    renderScores();
    renderClock();
    clearInterval(ticker);
    if (p.deadline && !p.over) ticker = setInterval(renderClock, 250);

    // The panel only changes when a move is made, so tiles being laid don't restart its animation.
    const nextMove = p.move;
    if (nextMove === moveKey) return;
    const animate = moveKey !== null;
    moveKey = nextMove;
    const name = last ? player(last.player).name : '';
    // The words are listed underneath with their scores, so a play only needs a total here. One word on
    // its own scored all of it, so that needn't be said twice.
    const several = last?.type === 'play' && (last.words.length > 1 || last.bonus > 0);
    move.replaceChildren(...[
      last && h('div.what', last.type === 'play' ? `${name} scored ${last.score}` : describeMove(last, name)),
      last?.type === 'play' && h('div.words', last.words.map((w) => h('span', w.word, several && h('small', String(w.score)))),
        last.bonus ? h('span', 'All seven', h('small', `+${last.bonus}`)) : null),
      last?.definition && h('div.definition', h('b', last.definedWord.toLowerCase()), ` ${last.definition}`),
    ].filter(Boolean));
    shorten(move.querySelector('.definition'));
    move.classList.remove('fresh');
    if (animate && last) {
      // Each word follows the one before it.
      move.querySelectorAll('.words span').forEach((el, i) => { el.style.animationDelay = `${120 + i * 80}ms`; });
      replay(move, 'fresh');
    }
  }

  return {
    update,
    unmount() {
      clearInterval(ticker);
      root.replaceChildren();
    },
  };
}
