// Crosstiles on the TV: the board, whose turn it is, the scores and the last move.

import { fill, h, secondsLeft } from '../../shared/client.js';
import { winsTag } from '../../shared/ui.js';
import { createBoard, describeMove, loadStyle, points, signed } from './board.js';

/** See "Sounds" in CLAUDE.md. No ticking here: it would come round every turn. */
export function sounds(was, now) {
  if (!was) return [['start']];
  if (was.move === now.move) return [];
  const next = now.over ? ['win', 0.9] : ['turn', 0.9];
  // Passing and swapping leave nothing on the board to hear.
  if (now.lastMove?.type !== 'play') return [[next[0]]];
  return [[now.lastMove.bonus ? 'good' : 'play'], next];
}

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

  const player = (id) => state.room.players.find((p) => p.id === id) || { name: 'Someone', colour: 0 };

  function renderStatus() {
    const p = state.public;
    const left = p.deadline && !p.over ? secondsLeft(p.deadline, state.clockOffset) : null;
    status.replaceChildren(...[
      h('span', p.over ? '' : `${p.bag} in the bag`),
      p.paused ? h('span.timer', 'Paused')
        : left != null && h(`span.timer${left <= 10 ? '.low' : ''}`, `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`),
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
    const rank = [...p.players].sort((a, b) => b.score - a.score).map((entry) => entry.id);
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
      const names = p.winners.map((id) => player(id).name);
      turn.className = 'ct-tv-turn over';
      turn.textContent = names.length > 1 ? `${names.join(' and ')} tie` : `${names[0]} wins`;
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

/** Restarts a one-shot CSS animation on an element that's already on screen. */
function replay(el, cls) {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}
