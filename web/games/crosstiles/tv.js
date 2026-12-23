// Crosstiles on the TV: the board, whose turn it is, the scores and the last move.

import { fill, formatTime, h, secondsLeft } from '../../shared/client.js';
import { playerOf, points, ranked, replay, resultTitle, winsTag } from '../../shared/ui.js';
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

export function mount(root) {
  let state = null;
  let ticker = 0;
  let lineUp = '';
  let turnKey = null;   // what the turn line last said, so it only animates when that changes
  let moveKey = null;   // which move the last-move panel shows
  const shownScores = new Map();

  loadStyle();
  const board = createBoard();
  const turn = h('div.ct-tv-turn');
  const players = h('div.ct-tv-players');
  const status = h('div.ct-tv-status');
  const move = h('div.ct-tv-move');
  root.append(h('div.ct.ct-tv', board.el, h('div.ct-side', turn, players, status, move)));

  const player = (id) => playerOf(state, id);

  function renderStatus() {
    const p = state.public;
    const left = p.deadline && !p.over ? secondsLeft(p.deadline, state.clockOffset) : null;
    status.replaceChildren(...[
      h('span', p.over ? '' : tilesLeft(p.bag).join(' ')),
      p.paused ? h('span.timer', 'Paused')
        : left != null && h(`span.timer${left <= 10 ? '.low' : ''}`, formatTime(left)),
    ].filter(Boolean));
  }

  /** Rows are built once per line-up and then updated, so the turn highlight can fade across. */
  function renderPlayers() {
    const p = state.public;
    const key = p.players.map((entry) => entry.id).join(',');
    if (key !== lineUp) {
      lineUp = key;
      players.replaceChildren(...p.players.map((entry) =>
        h('div.ct-tv-player', { 'data-id': entry.id }, h('span.dot'), h('span.name'), h('span.won'), h('span.note'), h('span.points'))));
    }
    // When the game's over the list is a podium: highest score first.
    const rank = ranked(p.players).map((entry) => entry.id);
    for (const entry of p.players) {
      const who = player(entry.id);
      const row = players.querySelector(`[data-id="${entry.id}"]`);
      const active = !p.over && p.turn === entry.id;
      row.className = `ct-tv-player seat-${who.colour}${active ? ' active' : ''}${who.connected === false ? ' away' : ''}`;
      row.style.order = p.over ? String(rank.indexOf(entry.id)) : '';
      row.children[1].textContent = who.name;
      fill(row.children[2], p.over && winsTag(who));
      row.children[3].textContent = p.over && entry.adjustment ? signed(entry.adjustment)
        : who.connected === false ? 'away' : '';
      row.children[4].textContent = points(entry.score);
      const was = shownScores.get(entry.id);
      if (was != null && entry.score > was) {
        replay(row.children[4], 'pop');
        const gain = h('span.gain', `+${entry.score - was}`);
        row.append(gain);
        setTimeout(() => gain.remove(), 1700);
      }
      shownScores.set(entry.id, entry.score);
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
      turn.className = 'ct-tv-turn over';
      turn.textContent = resultTitle(p.winners.map((id) => player(id).name));
    } else {
      const who = player(p.turn);
      turn.className = `ct-tv-turn seat-${who.colour}`;
      turn.replaceChildren(h('span.who', who.name), "'s turn");
    }
    if (turnKey !== null && turnKey !== nextTurn) replay(turn, 'fresh');
    turnKey = nextTurn;

    renderPlayers();
    renderStatus();
    clearInterval(ticker);
    if (p.deadline && !p.over) ticker = setInterval(renderStatus, 500);

    // The panel only changes when a move is made, so tiles being laid don't restart its animation.
    const nextMove = p.move;
    if (nextMove === moveKey) return;
    const animate = moveKey !== null;
    moveKey = nextMove;
    const name = last ? player(last.player).name : '';
    move.replaceChildren(...[
      // The words are listed underneath with their scores, so a play only needs a total here.
      last && h('div.what', last.type === 'play' ? `${name} scored ${last.score}` : describeMove(last, name)),
      last?.type === 'play' && h('div.words', last.words.map((w) => h('span', w.word, h('small', String(w.score)))),
        last.bonus ? h('span', 'All seven', h('small', `+${last.bonus}`)) : null),
      last?.definition && h('div.definition', h('b', last.definedWord.toLowerCase()), ` ${last.definition}`),
    ].filter(Boolean));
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
