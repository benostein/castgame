// Crosstiles on a phone: the board, your rack, and the buttons for your turn. People who
// aren't in this game (they joined late, or the host sat them out) get the board and scores.
//
// Placing tiles, two ways that mix freely:
// - Drag a rack tile onto a square. Drag a laid tile to move it, or off the board to take it
//   back. Dragging along the rack reorders it, on anyone's turn.
// - Tap a square to put the cursor there (tap it again to switch between across and down),
//   then tap rack tiles to lay them from the cursor. Tap a laid tile, or its empty slot in the
//   rack, to take it back.
// Each change is sent as {type:"place"} so the TV shows tiles as they go down and the host
// replies with what the move would score. Play sends the tiles again, so what's played is
// always what this screen shows.

import { h, secondsLeft } from '../../shared/client.js';
import { icon } from '../../shared/icons.js';
import { createBoard, describeMove, loadStyle, points, signed } from './board.js';
import { createDrag } from './drag.js';

const TIMER_CHOICES = [[0, 'Off'], [60, '1 min'], [120, '2 min'], [180, '3 min']];
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const ZOOM = 2;

/** Game setup. Everyone sees the settings; only the host can change them. */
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
  let warned = -1;       // the move we've already buzzed the ten-second warning for
  let scoreKey = '';
  let drag = null;       // {slot, over: {r, c} | 'rack' | null, onBoard} while a tile is being dragged
  const shownScores = new Map(); // player id -> score on screen, so a change can pop
  const rackTiles = new Map();   // slot id -> its button, kept so tiles can move and deal in
  let dealt = 0;                 // highest slot id already drawn: anything newer was just dealt

  loadStyle();
  const board = createBoard(tapCell);
  const scores = h('div.ct-scores');
  const boardWrap = h('div.ct-board-wrap', board.el);
  const zoom = h('button.ct-zoom', { onclick: () => setZoom(!zoomed) });
  const info = h('div.ct-info', { role: 'status' });
  const rack = h('div.ct-rack');
  const actions = h('div.ct-actions');
  const overlay = h('div.ct-overlay', { hidden: true });
  const shell = h('div.ct.ct-player', scores, h('div.ct-board-area', boardWrap, zoom, overlay), info, rack, actions);
  root.append(shell);

  // The board is the biggest square that fits, or twice that when zoomed in.
  const fitBoard = () => {
    const base = Math.min(boardWrap.clientWidth, boardWrap.clientHeight);
    if (base <= 0) return;
    const side = `${Math.floor(base * (zoomed ? ZOOM : 1))}px`;
    board.el.style.width = side;
    board.el.style.height = side;
  };
  const resizer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fitBoard) : null;
  resizer?.observe(boardWrap);

  const pub = () => state.public;
  const player = (id) => state.room.players.find((p) => p.id === id) || { name: 'Someone', colour: 0 };
  const self = () => player(state.you);
  const inGame = () => pub().players.some((p) => p.id === state.you);
  const myTurn = () => !pub().over && pub().turn === state.you;
  const nameOf = (id) => (id === state.you ? 'You' : player(id).name);

  function update(next) {
    state = next;
    if (!state.public) return;
    reconcileRack(state.private?.rack || []);
    if (pub().move !== moveSeen) {
      // A new turn: forget the old layout. If it's ours and tiles are already down (a reload
      // mid-turn), pick them back up from the host's copy.
      const first = moveSeen === -1;
      moveSeen = pub().move;
      cursor = null;
      swapping = null;
      passArmed = 0;
      zoomed = false;
      placed = myTurn() ? adopt(pub().pending) : [];
      closePicker();
      // People watch the TV and chat; a buzz says "look down, it's you".
      if (!first && myTurn()) navigator.vibrate?.(60);
    }
    placed = placed.filter((p) => slots.some((s) => s.id === p.slot));
    render();
    clearInterval(ticker);
    if (pub().deadline && !pub().over) ticker = setInterval(tick, 500);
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

  const tiles = () => placed.map(({ r, c, letter, blank }) => ({ r, c, letter, blank }));
  const sendPlaced = () => api.send({ type: 'place', tiles: tiles() });

  const occupied = (r, c) => pub().board[r][c] !== '.' || placed.some((p) => p.r === r && p.c === c);
  const inBounds = (r, c) => r >= 0 && c >= 0 && r < pub().size && c < pub().size;

  function setZoom(on, focus = cursor) {
    zoomed = on;
    render();
    const target = on && focus && board.cell(focus.r, focus.c);
    if (target) target.scrollIntoView({ block: 'center', inline: 'center' });
  }

  function followCursor() {
    if (!zoomed || !cursor) return;
    board.cell(cursor.r, cursor.c)?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }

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
    // Squares are too small to hit reliably zoomed out, so the first tap also zooms in on
    // where you tapped. From there every square is finger-sized.
    if (!zoomed) return setZoom(true);
    render();
  }

  function tapRack(slot) {
    if (swapping) {
      if (swapping.has(slot.id)) swapping.delete(slot.id); else swapping.add(slot.id);
      return render();
    }
    if (!myTurn()) return;
    // Tapping the gap a laid tile left behind takes it back.
    const down = placed.findIndex((p) => p.slot === slot.id);
    if (down >= 0) {
      placed.splice(down, 1);
      sendPlaced();
      if (!placed.length) zoomed = false;
      return render();
    }
    if (!cursor) {
      const empty = pub().board.every((row) => /^\.+$/.test(row));
      const mid = Math.floor(pub().size / 2);
      if (empty && !occupied(mid, mid)) cursor = { r: mid, c: mid, down: false };
      else return api.toast('Drag it onto the board, or tap a square first');
    }
    if (slot.tile === '?') return pickLetter((letter) => lay(slot, letter, true));
    lay(slot, slot.tile, false);
  }

  function lay(slot, letter, blank) {
    // The turn can end (timer, skip) while the letter picker is open.
    if (!cursor || !myTurn()) return;
    placed.push({ slot: slot.id, r: cursor.r, c: cursor.c, letter, blank });
    // Move on to the next free square, hopping over tiles already there.
    let { r, c } = cursor;
    do {
      if (cursor.down) r++; else c++;
    } while (inBounds(r, c) && occupied(r, c));
    cursor = inBounds(r, c) ? { r, c, down: cursor.down } : null;
    sendPlaced();
    render();
    followCursor();
  }

  // ---------- Dragging ----------

  /** Whether `slot`'s tile could go on this square: empty, or where that same tile already is. */
  const canDrop = (slot, { r, c }) =>
    myTurn() && pub().board[r][c] === '.' && !placed.some((p) => p.r === r && p.c === c && p.slot !== slot);

  const dragger = createDrag(shell, {
    pick(target) {
      if (!state?.public || !inGame() || pub().over || swapping || !overlay.hidden) return null;
      const rackTile = target.closest('.ct-rack-tile');
      if (rackTile) {
        const slot = Number(rackTile.dataset.slot);
        // A gap left by a laid tile is for tapping (takes it back), not dragging.
        return placed.some((p) => p.slot === slot) ? null : { slot };
      }
      const at = target.closest('.tile.pending') && board.find(target);
      const laid = at && myTurn() && placed.find((p) => p.r === at.r && p.c === at.c);
      return laid ? { slot: laid.slot } : null;
    },

    start({ slot }) {
      drag = { slot, over: null, onBoard: false };
      navigator.vibrate?.(8);
      render();
    },

    ghost({ slot }) {
      const tile = slots.find((s) => s.id === slot)?.tile || '';
      const laid = placed.find((p) => p.slot === slot);
      const letter = laid ? laid.letter : tile === '?' ? '' : tile;
      const blank = laid ? laid.blank : tile === '?';
      const size = rack.firstElementChild?.getBoundingClientRect().width || 44;
      return {
        el: h(`div.ct.ct-drag-tile${blank ? '.blank' : ''}`,
          h('span.letter', letter),
          !blank && letter && h('span.value', String(pub().values[letter]))),
        size,
      };
    },

    move({ x, y, gx, gy }) {
      if (!drag) return 1;
      const rackBox = rack.getBoundingClientRect();
      const wrapBox = boardWrap.getBoundingClientRect();
      // The rack goes by the finger, since the floating tile sits above it.
      const overRack = x >= rackBox.left && x <= rackBox.right && y >= rackBox.top - 8 && y <= rackBox.bottom + 8;
      drag.onBoard = !overRack && inside(wrapBox, gx, gy);
      let over = null;
      if (overRack) {
        over = 'rack';
        reorder(x);
      } else if (drag.onBoard) {
        const at = board.find(document.elementFromPoint(gx, gy));
        if (at && canDrop(drag.slot, at)) over = at;
      }
      highlight(over);
      drag.over = over;
      if (!drag.onBoard) return 1.08;
      // Over the board the tile shrinks to about the size of a square, so you can aim it.
      const square = board.cell(0, 0)?.getBoundingClientRect().width || 24;
      return Math.min(1.08, Math.max(square * 1.12, 28) / (rack.firstElementChild?.getBoundingClientRect().width || 44));
    },

    frame({ gx, gy }) {
      // Zoomed in, holding a tile near the edge of the board scrolls it that way.
      if (!zoomed) return false;
      const box = boardWrap.getBoundingClientRect();
      if (!inside(box, gx, gy)) return false;
      const edge = 44;
      const push = (near, far) => (near < edge ? -(edge - near) : far < edge ? edge - far : 0) / edge * 12;
      const left = boardWrap.scrollLeft;
      const top = boardWrap.scrollTop;
      boardWrap.scrollLeft += push(gx - box.left, box.right - gx);
      boardWrap.scrollTop += push(gy - box.top, box.bottom - gy);
      return boardWrap.scrollLeft !== left || boardWrap.scrollTop !== top;
    },

    drop() {
      const { slot, over, onBoard } = drag;
      const tile = slots.find((s) => s.id === slot);
      if (!tile) return;
      const laid = placed.find((p) => p.slot === slot);
      if (over && over !== 'rack') {
        if (laid) {
          laid.r = over.r;
          laid.c = over.c;
          cursor = null;
          sendPlaced();
        } else if (tile.tile === '?') {
          pickLetter((letter) => placeAt(slot, over, letter, true));
        } else {
          placeAt(slot, over, tile.tile, false);
        }
      } else if (laid && !onBoard) {
        // Dropped on the rack, or anywhere off the board: back it goes.
        placed = placed.filter((p) => p !== laid);
        if (!placed.length) zoomed = false;
        sendPlaced();
      }
      // Anything else (a taken square, the gaps round the board) leaves the tile where it was.
    },

    end() {
      highlight(null);
      drag = null;
      if (state) render();
    },
  });

  const inside = (box, x, y) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;

  let lit = null;
  function highlight(at) {
    const cell = at && at !== 'rack' ? board.cell(at.r, at.c) : null;
    if (cell === lit) return;
    lit?.classList.remove('drop');
    cell?.classList.add('drop');
    lit = cell;
  }

  /** Moves the dragged tile's slot to wherever the finger is along the rack. */
  function reorder(x) {
    const first = rack.firstElementChild?.getBoundingClientRect();
    const second = rack.children[1]?.getBoundingClientRect();
    if (!first) return;
    const step = second ? second.left - first.left : first.width;
    const to = Math.max(0, Math.min(slots.length - 1, Math.round((x - first.left - first.width / 2) / step)));
    const from = slots.findIndex((s) => s.id === drag.slot);
    if (from < 0 || from === to) return;
    const [moved] = slots.splice(from, 1);
    slots.splice(to, 0, moved);
    renderRack();
  }

  function placeAt(slot, at, letter, blank) {
    // The turn can end (timer, skip) while the letter picker is open.
    if (!slots.some((s) => s.id === slot) || placed.some((p) => p.slot === slot) || !canDrop(slot, at)) return;
    placed.push({ slot, r: at.r, c: at.c, letter, blank });
    cursor = null;
    sendPlaced();
    // Like a first tap, the first tile down zooms in on where it went.
    if (!zoomed) return setZoom(true, at);
    render();
  }

  function closePicker() {
    if (overlay.querySelector('.ct-letters')) {
      overlay.hidden = true;
      overlay.replaceChildren();
    }
  }

  function pickLetter(onPick) {
    overlay.replaceChildren(h('div.ct-sheet',
      h('p', 'Which letter is the blank?'),
      h('div.ct-letters', [...LETTERS].map((letter) =>
        h('button', { onclick: () => { closePicker(); onPick(letter); } }, letter))),
      h('button.quiet', { onclick: closePicker }, 'Cancel')));
    overlay.hidden = false;
  }

  function recall() {
    placed = [];
    zoomed = false;
    sendPlaced();
    render();
  }

  function shuffle() {
    const before = new Map([...rackTiles].map(([id, el]) => [id, el.getBoundingClientRect().left]));
    for (let i = slots.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [slots[i], slots[j]] = [slots[j], slots[i]];
    }
    render();
    // Slide each tile from where it was to where it is now, so you can see the rack mix.
    if (reducedMotion()) return;
    for (const [id, el] of rackTiles) {
      const dx = (before.get(id) ?? 0) - el.getBoundingClientRect().left;
      if (dx && el.animate) {
        el.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }],
          { duration: 320, easing: 'cubic-bezier(0.65, 0, 0.35, 1)' });
      }
    }
  }

  function startSwap() {
    if (placed.length) { placed = []; sendPlaced(); }
    cursor = null;
    zoomed = false;
    swapping = new Set();
    render();
  }

  function confirmSwap() {
    const picked = slots.filter((s) => swapping.has(s.id)).map((s) => s.tile);
    swapping = null;
    api.send({ type: 'swap', tiles: picked });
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

  function tick() {
    renderScores();
    const p = pub();
    if (!p.deadline || !myTurn() || warned === p.move) return;
    if (secondsLeft(p.deadline, state.clockOffset) <= 10) {
      warned = p.move;
      navigator.vibrate?.(30);
    }
  }

  /** Score cards are built once per line-up and then only updated, so their transitions run. */
  function renderScores() {
    const p = pub();
    const key = p.players.map((entry) => entry.id).join(',');
    if (key !== scoreKey) {
      scoreKey = key;
      scores.replaceChildren(
        ...p.players.map((entry) => h('div.ct-score', { 'data-id': entry.id }, h('span.name'), h('span.points'))),
        h('div.ct-meta', h('span.timer'), h('span.bag')));
    }
    for (const entry of p.players) {
      const who = player(entry.id);
      const card = scores.querySelector(`[data-id="${entry.id}"]`);
      const active = !p.over && p.turn === entry.id;
      card.className = `ct-score seat-${who.colour}${active ? ' active' : ''}${who.connected === false ? ' away' : ''}`;
      card.firstChild.textContent = nameOf(entry.id);
      card.lastChild.textContent = points(entry.score);
      const was = shownScores.get(entry.id);
      if (was != null && was !== entry.score) replay(card.lastChild, 'pop');
      shownScores.set(entry.id, entry.score);
    }
    const timer = scores.querySelector('.timer');
    const left = p.deadline && !p.over ? secondsLeft(p.deadline, state.clockOffset) : null;
    timer.textContent = p.paused ? 'Paused' : left == null ? '' : formatTime(left);
    timer.classList.toggle('low', left != null && left <= 10);
    scores.querySelector('.bag').textContent = `${p.bag} in the bag`;
  }

  function renderInfo() {
    const p = pub();
    const preview = state.private?.preview;
    const last = p.lastMove ? describeMove(p.lastMove, nameOf(p.lastMove.player)) : '';
    if (p.over) {
      return info.replaceChildren(h('span', 'Game over'));
    }
    if (swapping) {
      return info.replaceChildren(h('span', 'Tap the tiles you want to swap'));
    }
    if (myTurn() && placed.length && preview) {
      if (preview.reason) return info.replaceChildren(h('span.muted', preview.reason));
      const bad = preview.words.filter((w) => !w.valid);
      return info.replaceChildren(
        h('span.words', preview.words.map((w) => h(`span${w.valid ? '' : '.bad'}`, w.word))),
        bad.length
          ? h('span.muted', bad.length === 1 ? "isn't in the word list" : "aren't in the word list")
          : h('span.total', `${preview.score} ${preview.score === 1 ? 'point' : 'points'}${preview.bonus ? `, with ${preview.bonus} for all seven` : ''}`));
    }
    if (myTurn()) {
      if (cursor && !placed.length) {
        return info.replaceChildren(h('span', cursor.down
          ? 'Going down. Tap the square again for across.'
          : 'Going across. Tap the square again for down.'));
      }
      return info.replaceChildren(h('span', last ? `${last}. Your turn` : 'Your turn. Drag your tiles onto the board.'));
    }
    const turn = player(p.turn);
    const line = h('span.muted', `${last ? `${last}. ` : ''}${turn.name}'s turn`);
    // Someone's phone has dropped and the game is stuck on them: the host can move it on.
    if (self().host && turn.connected === false) {
      return info.replaceChildren(line, h('button.ct-skip', { onclick: () => api.room({ t: 'skip' }) }, `Skip ${turn.name}`));
    }
    info.replaceChildren(line);
  }

  /** Tiles keep their buttons between updates, so only newly drawn ones deal in. */
  function renderRack() {
    const down = new Set(placed.map((p) => p.slot));
    let fresh = 0;
    const els = slots.map((slot) => {
      let el = rackTiles.get(slot.id);
      if (!el) {
        const blank = slot.tile === '?';
        el = h(`button.ct-rack-tile${blank ? '.blank' : ''}`, { 'data-slot': slot.id, onclick: () => tapRack(slot) },
          h('span.letter', blank ? '' : slot.tile),
          !blank && h('span.value', String(pub().values[slot.tile])));
        rackTiles.set(slot.id, el);
        if (slot.id > dealt) {
          // One after another, left to right, like being dealt.
          el.classList.add('dealt');
          el.style.animationDelay = `${fresh++ * 45}ms`;
          // The deal holds the transform while it runs; let go after so a pick can lift it.
          el.addEventListener('animationend', () => { el.classList.remove('dealt'); el.style.animationDelay = ''; }, { once: true });
        }
      }
      const gone = down.has(slot.id);
      // The tile in your hand leaves an empty space behind, whether or not it's on the board.
      const lifted = drag?.slot === slot.id;
      const label = slot.tile === '?' ? 'Blank' : slot.tile;
      el.classList.toggle('lifted', lifted);
      el.classList.toggle('gone', gone && !lifted);
      el.classList.toggle('picked', Boolean(swapping?.has(slot.id)));
      el.setAttribute('aria-label', gone ? `Take back ${label}` : label);
      return el;
    });
    for (const id of rackTiles.keys()) if (!slots.some((s) => s.id === id)) rackTiles.delete(id);
    dealt = Math.max(dealt, nextSlot - 1);
    els.forEach((el, i) => { if (rack.children[i] !== el) rack.insertBefore(el, rack.children[i] || null); });
    while (rack.children.length > els.length) rack.lastChild.remove();
  }

  function renderActions() {
    const mine = myTurn();
    actions.className = 'ct-actions';
    if (pub().over) return actions.replaceChildren();
    if (swapping) {
      actions.classList.add('two');
      return actions.replaceChildren(
        h('button', { onclick: () => { swapping = null; render(); } }, 'Cancel'),
        h('button.primary', { disabled: swapping.size === 0, onclick: confirmSwap },
          swapping.size ? `Swap ${swapping.size}` : 'Swap'));
    }
    const playable = mine && placed.length > 0 && state.private?.preview?.playable;
    // Pass sits furthest from Play, so the turn-losing button isn't next to the main one.
    // The others are icon-and-word, so Play is the only big word on the row.
    const passArmedNow = Date.now() < passArmed;
    actions.replaceChildren(
      h(`button.tool${passArmedNow ? '.armed' : ''}`, { disabled: !mine, onclick: pass }, icon('pass'), h('span', passArmedNow ? 'Tap again' : 'Pass')),
      h('button.tool', { disabled: !mine || !state.private?.canSwap, onclick: startSwap }, icon('swap'), h('span', 'Swap')),
      placed.length
        ? h('button.tool', { onclick: recall }, icon('undo'), h('span', 'Recall'))
        : h('button.tool', { onclick: shuffle }, icon('shuffle'), h('span', 'Shuffle')),
      h('button.primary', { disabled: !playable, onclick: () => api.send({ type: 'play', tiles: tiles() }) }, 'Play'),
    );
  }

  function renderResults() {
    const p = pub();
    if (!p.over) {
      resultsDismissed = false;
      if (!overlay.querySelector('.ct-letters')) { overlay.hidden = true; overlay.replaceChildren(); }
      return;
    }
    const names = p.winners.map(nameOf);
    const title = p.winners.length > 1 ? `${names.join(' and ')} tie` : `${names[0]} ${names[0] === 'You' ? 'win' : 'wins'}`;
    const ranked = [...p.players].sort((a, b) => b.score - a.score);
    const host = state.room.players.find((q) => q.host);
    overlay.replaceChildren(h('div.ct-sheet',
      h('h2', title),
      h('ul.ct-results', ranked.map((entry) => h(`li.seat-${player(entry.id).colour}`,
        h('span.dot'),
        h('span.name', nameOf(entry.id)),
        entry.adjustment ? h('span.adjust', `${signed(entry.adjustment)} for tiles left`) : null,
        h('span.points', points(entry.score))))),
      self().host
        ? h('button.primary', { onclick: () => api.room({ t: 'end' }) }, 'Play again')
        : h('p.wait', `Waiting for ${host ? host.name : 'the host'}`),
      h('button.quiet', { onclick: () => { resultsDismissed = true; overlay.hidden = true; } }, 'See the board')));
    overlay.hidden = resultsDismissed;
  }

  function render() {
    const p = pub();
    const playing = inGame();
    const mover = p.lastMove ? player(p.lastMove.player).colour : null;
    // A tile being dragged is in your hand, not on the board.
    const mine = drag ? placed.filter((t) => t.slot !== drag.slot) : placed;
    board.update(p, { pending: myTurn() ? mine : p.pending, cursor: myTurn() && !swapping ? cursor : null, seat: mover });
    boardWrap.classList.toggle('zoomed', zoomed);
    fitBoard();
    zoom.replaceChildren(icon(zoomed ? 'zoomOut' : 'zoomIn'));
    zoom.setAttribute('aria-label', zoomed ? 'Zoom out' : 'Zoom in');
    renderScores();
    rack.hidden = !playing;
    actions.hidden = !playing;
    if (playing) {
      renderInfo();
      renderRack();
      renderActions();
    } else {
      const last = p.lastMove ? `${describeMove(p.lastMove, player(p.lastMove.player).name)}. ` : '';
      info.replaceChildren(h('span.muted', p.over ? 'Game over' : `${last}You're watching this one. You can play in the next.`));
    }
    renderResults();
  }

  return {
    update,
    unmount() {
      clearInterval(ticker);
      resizer?.disconnect();
      rackTiles.clear();
      state = null;
      dragger.destroy();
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

const reducedMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

function formatTime(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
