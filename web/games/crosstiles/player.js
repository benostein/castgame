// Crosstiles on a player's phone: the board, your rack, and the buttons for your turn.
//
// Placing tiles: tap a square to put the cursor there (tap it again to switch between across
// and down), then tap rack tiles to lay them from the cursor. Tap a laid tile to take it back.
// Every change is sent as {type:"place"}, so the TV shows tiles as they go down and the host
// replies with what the move would score.

import { h, secondsLeft } from '../../shared/client.js';
import { createBoard, describeMove, loadStyle } from './board.js';

const TIMER_CHOICES = [[0, 'Off'], [60, '1 min'], [120, '2 min'], [180, '3 min']];
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Lobby settings. Everyone sees them; only the host can change them. */
export function renderOptions(el, { options, canEdit, set }) {
  el.replaceChildren(
    h('div.row',
      h('span', 'Turn timer'),
      h('div.choices', TIMER_CHOICES.map(([seconds, label]) =>
        h(`button${options.timer === seconds ? '.on' : ''}`, { disabled: !canEdit && options.timer !== seconds, onclick: () => set({ timer: seconds }) }, label)))),
  );
}

export function mount(root, api) {
  let state = null;
  let slots = [];        // rack tiles in display order: {id, tile}
  let nextSlot = 1;
  let placed = [];       // tiles laid this turn: {slot, r, c, letter, blank}
  let cursor = null;     // {r, c, down}
  let moveSeen = -1;
  let swapping = null;   // Set of slot ids while choosing tiles to swap
  let zoomed = false;
  let passArmed = 0;
  let ticker = 0;
  let resultsDismissed = false;

  loadStyle();
  const board = createBoard(tapCell);
  const scores = h('div.ct-scores');
  const boardWrap = h('div.ct-board-wrap', board.el);
  const zoom = h('button.ct-zoom', { 'aria-label': 'Zoom', onclick: toggleZoom }, '+');
  const info = h('div.ct-info');
  const rack = h('div.ct-rack');
  const actions = h('div.ct-actions');
  const overlay = h('div.ct-overlay', { hidden: true });
  root.append(h('div.ct.ct-player', scores, h('div.ct-board-area', boardWrap, zoom, overlay), info, rack, actions));

  const pub = () => state.public;
  const myTurn = () => !pub().over && pub().turn === state.you;
  const player = (id) => state.room.players.find((p) => p.id === id) || { name: 'Someone', colour: 0 };

  function update(next) {
    state = next;
    if (!state.public) return;
    reconcileRack(state.private.rack || []);
    if (pub().move !== moveSeen) {
      // A new turn: forget the old layout. If it's ours and tiles are already down (a reload
      // mid-turn), pick them back up from the host's copy.
      moveSeen = pub().move;
      cursor = null;
      swapping = null;
      passArmed = 0;
      placed = myTurn() ? adopt(pub().pending) : [];
    }
    placed = placed.filter((p) => slots.some((s) => s.id === p.slot));
    render();
    clearInterval(ticker);
    if (pub().deadline && !pub().over) ticker = setInterval(renderScores, 500);
  }

  /** Keeps the player's own tile order while the rack's contents change underneath. */
  function reconcileRack(tiles) {
    const need = new Map();
    for (const t of tiles) need.set(t, (need.get(t) || 0) + 1);
    slots = slots.filter((s) => {
      const n = need.get(s.tile) || 0;
      if (n > 0) need.set(s.tile, n - 1);
      return n > 0;
    });
    for (const [tile, n] of need) for (let i = 0; i < n; i++) slots.push({ id: nextSlot++, tile });
  }

  function adopt(pending) {
    const used = new Set();
    const out = [];
    for (const p of pending) {
      const want = p.blank ? '?' : p.letter;
      const slot = slots.find((s) => s.tile === want && !used.has(s.id));
      if (!slot) continue;
      used.add(slot.id);
      out.push({ slot: slot.id, r: p.r, c: p.c, letter: p.letter, blank: p.blank });
    }
    return out;
  }

  function sendPlaced() {
    api.send({ type: 'place', tiles: placed.map(({ r, c, letter, blank }) => ({ r, c, letter, blank })) });
  }

  const occupied = (r, c) => pub().board[r][c] !== '.' || placed.some((p) => p.r === r && p.c === c);
  const inBounds = (r, c) => r >= 0 && c >= 0 && r < pub().size && c < pub().size;

  function tapCell(r, c) {
    if (!myTurn() || swapping) return;
    const mine = placed.findIndex((p) => p.r === r && p.c === c);
    if (mine >= 0) {
      placed.splice(mine, 1);
      cursor = { r, c, down: cursor?.down ?? false };
      sendPlaced();
    } else if (pub().board[r][c] !== '.') {
      return;
    } else if (cursor && cursor.r === r && cursor.c === c) {
      cursor = { r, c, down: !cursor.down };
    } else {
      cursor = { r, c, down: cursor?.down ?? false };
    }
    render();
  }

  function tapRack(slot) {
    if (swapping) {
      if (swapping.has(slot.id)) swapping.delete(slot.id); else swapping.add(slot.id);
      return render();
    }
    if (!myTurn()) return;
    if (!cursor) {
      const empty = pub().board.every((row) => /^\.+$/.test(row));
      const mid = Math.floor(pub().size / 2);
      if (empty && !occupied(mid, mid)) cursor = { r: mid, c: mid, down: false };
      else return api.toast('Tap a square on the board first');
    }
    if (slot.tile === '?') return pickLetter((letter) => lay(slot, letter, true));
    lay(slot, slot.tile, false);
  }

  function lay(slot, letter, blank) {
    placed.push({ slot: slot.id, r: cursor.r, c: cursor.c, letter, blank });
    // Move on to the next free square, hopping over tiles already there.
    let { r, c } = cursor;
    do {
      if (cursor.down) r++; else c++;
    } while (inBounds(r, c) && occupied(r, c));
    cursor = inBounds(r, c) ? { r, c, down: cursor.down } : null;
    sendPlaced();
    render();
  }

  function pickLetter(onPick) {
    const close = () => { overlay.hidden = true; overlay.replaceChildren(); };
    overlay.replaceChildren(h('div.ct-sheet',
      h('p', 'Which letter is the blank?'),
      h('div.ct-letters', [...LETTERS].map((letter) =>
        h('button', { onclick: () => { close(); onPick(letter); } }, letter))),
      h('button.quiet', { onclick: close }, 'Cancel')));
    overlay.hidden = false;
  }

  function recall() {
    placed = [];
    sendPlaced();
    render();
  }

  function shuffle() {
    for (let i = slots.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [slots[i], slots[j]] = [slots[j], slots[i]];
    }
    render();
  }

  function startSwap() {
    if (placed.length) { placed = []; sendPlaced(); }
    cursor = null;
    swapping = new Set();
    render();
  }

  function confirmSwap() {
    const tiles = slots.filter((s) => swapping.has(s.id)).map((s) => s.tile);
    swapping = null;
    api.send({ type: 'swap', tiles });
    render();
  }

  function pass() {
    // Passing by accident is annoying, so it takes two taps.
    if (Date.now() < passArmed) {
      passArmed = 0;
      return api.send({ type: 'pass' });
    }
    passArmed = Date.now() + 3000;
    render();
    setTimeout(() => { if (state) render(); }, 3100);
  }

  function toggleZoom() {
    zoomed = !zoomed;
    render();
    const target = cursor && board.cell(cursor.r, cursor.c);
    if (zoomed && target) target.scrollIntoView({ block: 'center', inline: 'center' });
  }

  function renderScores() {
    const p = pub();
    scores.replaceChildren(
      ...p.players.map((entry) => {
        const who = player(entry.id);
        const active = !p.over && p.turn === entry.id;
        return h(`div.ct-score.seat-${who.colour}${active ? '.active' : ''}${who.connected === false ? '.away' : ''}`,
          h('span.name', entry.id === state.you ? 'You' : who.name),
          h('span.points', String(entry.score)));
      }),
      h('div.ct-meta',
        p.deadline && !p.over ? h('span.timer', formatTime(secondsLeft(p.deadline, state.clockOffset))) : null,
        h('span', `${p.bag} in bag`)),
    );
  }

  function renderInfo() {
    const p = pub();
    const preview = state.private.preview;
    if (p.over) {
      info.replaceChildren(h('span', 'Game over'));
    } else if (swapping) {
      info.replaceChildren(h('span', 'Tap the tiles you want to swap'));
    } else if (myTurn() && placed.length && preview) {
      if (preview.reason) {
        info.replaceChildren(h('span.muted', preview.reason));
      } else {
        const bad = preview.words.filter((w) => !w.valid);
        info.replaceChildren(
          h('span.words', preview.words.map((w) => h(`span${w.valid ? '' : '.bad'}`, w.word))),
          bad.length
            ? h('span.muted', bad.length === 1 ? "isn't in the word list" : "aren't in the word list")
            : h('span.total', `${preview.score} ${preview.score === 1 ? 'point' : 'points'}${preview.bonus ? ` (${preview.bonus} bonus)` : ''}`),
        );
      }
    } else if (myTurn()) {
      const last = p.lastMove ? `${describeMove(p.lastMove, player(p.lastMove.player).name)}. ` : '';
      info.replaceChildren(h('span', `${last}Your turn: tap a square, then your tiles.`));
    } else {
      const last = p.lastMove ? `${describeMove(p.lastMove, p.lastMove.player === state.you ? 'You' : player(p.lastMove.player).name)}. ` : '';
      info.replaceChildren(h('span.muted', `${last}${player(p.turn).name}'s turn.`));
    }
  }

  function renderRack() {
    const down = new Set(placed.map((p) => p.slot));
    rack.replaceChildren(...slots.map((slot) => {
      const gone = down.has(slot.id);
      const picked = swapping?.has(slot.id);
      return h(`button.ct-rack-tile${gone ? '.gone' : ''}${picked ? '.picked' : ''}${slot.tile === '?' ? '.blank' : ''}`,
        { disabled: gone, onclick: () => tapRack(slot) },
        h('span.letter', slot.tile === '?' ? '' : slot.tile),
        slot.tile !== '?' && h('span.value', String(pub().values[slot.tile])));
    }));
  }

  function renderActions() {
    const mine = myTurn();
    if (pub().over) return actions.replaceChildren();
    if (swapping) {
      return actions.replaceChildren(
        h('button', { onclick: () => { swapping = null; render(); } }, 'Cancel'),
        h('button.primary', { disabled: swapping.size === 0, onclick: confirmSwap },
          swapping.size ? `Swap ${swapping.size}` : 'Swap'));
    }
    const playable = mine && placed.length > 0 && state.private.preview?.playable;
    actions.replaceChildren(
      placed.length
        ? h('button', { onclick: recall }, 'Recall')
        : h('button', { onclick: shuffle }, 'Shuffle'),
      h('button', { disabled: !mine || !state.private.canSwap, onclick: startSwap }, 'Swap'),
      h('button', { disabled: !mine, onclick: pass }, Date.now() < passArmed ? 'Sure?' : 'Pass'),
      h('button.primary', { disabled: !playable, onclick: () => api.send({ type: 'play' }) }, 'Play'),
    );
  }

  function renderResults() {
    const p = pub();
    if (!p.over) {
      resultsDismissed = false;
      if (!overlay.querySelector('.ct-letters')) { overlay.hidden = true; overlay.replaceChildren(); }
      return;
    }
    const names = p.winners.map((id) => (id === state.you ? 'You' : player(id).name));
    const title = p.winners.length > 1 ? `${names.join(' and ')} tie` : `${names[0]} ${names[0] === 'You' ? 'win' : 'wins'}`;
    const ranked = [...p.players].sort((a, b) => b.score - a.score);
    overlay.replaceChildren(h('div.ct-sheet',
      h('h2', title),
      h('ul.ct-results', ranked.map((entry) => h(`li.seat-${player(entry.id).colour}`,
        h('span.dot'),
        h('span.name', entry.id === state.you ? 'You' : player(entry.id).name),
        entry.adjustment ? h('span.adjust', `${entry.adjustment > 0 ? '+' : ''}${entry.adjustment} for tiles left`) : null,
        h('span.points', String(entry.score))))),
      h('button.quiet', { onclick: () => { resultsDismissed = true; overlay.hidden = true; } }, 'See the board')));
    overlay.hidden = resultsDismissed;
  }

  function render() {
    const p = pub();
    const mover = p.lastMove ? player(p.lastMove.player).colour : null;
    board.update(p, { pending: myTurn() ? placed : p.pending, cursor: myTurn() && !swapping ? cursor : null, seat: mover });
    boardWrap.classList.toggle('zoomed', zoomed);
    zoom.textContent = zoomed ? '−' : '+';
    renderScores();
    renderInfo();
    renderRack();
    renderActions();
    renderResults();
  }

  return {
    update,
    unmount() {
      clearInterval(ticker);
      state = null;
      root.replaceChildren();
    },
  };
}

function formatTime(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
