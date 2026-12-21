// Crosstiles on the TV: the board, the scores, whose turn it is and the last move.

import { h, secondsLeft } from '../../shared/client.js';
import { createBoard, describeMove, loadStyle } from './board.js';

export function mount(root) {
  let state = null;
  let ticker = 0;

  loadStyle();
  const board = createBoard();
  const players = h('div.ct-tv-players');
  const status = h('div.ct-tv-status');
  const winner = h('div.ct-tv-winner');
  const move = h('div.ct-tv-move');
  root.append(h('div.ct.ct-tv', board.el, h('div.ct-side', h('h1', 'Crosstiles'), players, status, winner, move)));

  const player = (id) => state.room.players.find((p) => p.id === id) || { name: 'Someone', colour: 0 };

  function renderStatus() {
    const p = state.public;
    const left = p.deadline && !p.over ? secondsLeft(p.deadline, state.clockOffset) : null;
    status.replaceChildren(...[
      h('span', p.over ? 'Game over' : `${p.bag} ${p.bag === 1 ? 'tile' : 'tiles'} in the bag`),
      left != null && h(`span.timer${left <= 10 ? '.low' : ''}`, `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`),
    ].filter(Boolean));
  }

  function update(next) {
    state = next;
    const p = state.public;
    if (!p) return;
    const last = p.lastMove;
    board.update(p, { pending: p.pending, seat: last ? player(last.player).colour : null });

    players.replaceChildren(...p.players.map((entry) => {
      const who = player(entry.id);
      const active = !p.over && p.turn === entry.id;
      return h(`div.ct-tv-player.seat-${who.colour}${active ? '.active' : ''}${who.connected ? '' : '.away'}`,
        h('span.dot'),
        h('span.name', who.name),
        !who.connected && h('span.note', 'away'),
        p.over && entry.adjustment ? h('span.note', `${entry.adjustment > 0 ? '+' : ''}${entry.adjustment}`) : null,
        h('span.points', String(entry.score)));
    }));

    renderStatus();
    clearInterval(ticker);
    if (p.deadline && !p.over) ticker = setInterval(renderStatus, 500);

    if (p.over) {
      const names = p.winners.map((id) => player(id).name);
      winner.textContent = names.length > 1 ? `${names.join(' and ')} tie` : `${names[0]} wins`;
    } else {
      winner.textContent = '';
    }

    move.replaceChildren(...[
      last && h('div.what', describeMove(last, player(last.player).name)),
      last?.type === 'play' && h('div.words', last.words.map((w) => h('span', w.word, h('small', String(w.score)))),
        last.bonus ? h('span', 'All seven', h('small', `+${last.bonus}`)) : null),
      last?.definition && h('div.definition', h('b', last.definedWord.toLowerCase()), ` ${last.definition}`),
    ].filter(Boolean));
  }

  return {
    update,
    unmount() {
      clearInterval(ticker);
      root.replaceChildren();
    },
  };
}
