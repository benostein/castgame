// Crosstiles on a phone: the board, your rack, and the buttons for your turn. People who
// aren't in this game (they joined late, or the host sat them out) get the board and scores.
//
// Placing tiles, two ways that mix freely:
// - Drag a rack tile onto a square. Drag a laid tile to move it, or off the board to take it
//   back. Dragging along the rack reorders it, on anyone's turn.
// - Tap a square to put the cursor there (tap it again to switch between across and down),
//   then tap rack tiles to lay them from the cursor. Tap a laid tile, or its empty slot in the
//   rack, to take it back.
// Pinch to zoom and drag the board to move round it, or use the button (zoom.js).
// Each change is sent as {type:"place"}, and the host replies with what the move would score.
// Nobody else sees it until it's played, but the host needs it in case time runs out. Play sends
// the tiles again, so what's played is always what this screen shows.

import { fill, formatTime, h, secondsLeft } from '../../shared/client.js';
import { createDrag } from '../../shared/drag.js';
import { feel } from '../../shared/feel.js';
import { icon } from '../../shared/icons.js';
import { createWarning, finalScores, isPlaying, LOW_SECONDS, nameFor, playerOf, points, ranked, reducedMotion, replay, signed, slide, twoTap, watchingLine } from '../../shared/ui.js';
import { createBoard, describeMove, loadStyle, tilesLeft } from './board.js';
import { createZoom } from '../../shared/zoom.js';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const ZOOM = 2;   // from a tap or the button; pinching goes further

export function mount(root, api) {
  let state = null;
  let slots = [];        // rack tiles in display order: {id, tile}
  let nextSlot = 1;
  let placed = [];       // tiles laid this turn: {slot, r, c, letter, blank}
  let cursor = null;     // {r, c, down}
  let moveSeen = -1;
  let swapping = null;   // Set of slot ids while choosing tiles to swap
  let ticker = 0;
  let scoreKey = '';
  let drag = null;       // {slot, over: {r, c} | 'rack' | null, onBoard, inside} while a tile is being dragged
  const shownScores = new Map(); // player id -> score on screen, so a change can pop
  const rackTiles = new Map();   // slot id -> its button, kept so tiles can move and deal in
  let dealt = 0;                 // highest slot id already drawn: anything newer was just dealt

  loadStyle();
  const warn = createWarning();
  const board = createBoard(tapCell);
  const scores = h('div.ct-scores');
  const boardWrap = h('div.ct-board-wrap', board.el);
  const zoom = h('button.ct-zoom', { onclick: toggleZoom });
  const hurry = h('div.ct-hurry', { hidden: true });
  const info = h('div.ct-info', { role: 'status' });
  const rack = h('div.ct-rack');
  const actions = h('div.ct-actions');
  const result = h('div.ct-result', { hidden: true });
  const shell = h('div.ct.ct-player', scores, result, h('div.ct-board-area', boardWrap, zoom, hurry), info, rack, actions);
  root.append(shell);

  const view = createZoom(boardWrap, board.el, {
    canMove: (target) => !(myTurn() && target.closest('.tile.pending')),
    busy: () => Boolean(drag),
    pinching: () => dragger.cancel(),
    changed: drawZoom,
  });
  drawZoom();
  const resizer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(view.fit) : null;
  resizer?.observe(boardWrap);

  const pub = () => state.public;
  const player = (id) => playerOf(state, id);
  const nameOf = (id) => nameFor(state, id);
  const inGame = () => isPlaying(state);
  const myTurn = () => !pub().over && pub().turn === state.you;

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
      view.out();
      placed = myTurn() ? adopt(state.private?.pending || []) : [];
      api.closeSheet();   // the letter picker
      if (!first && myTurn()) api.nudge();
      // All seven at once.
      else if (!first && pub().lastMove?.player === state.you && pub().lastMove.bonus) feel('good');
    }
    placed = placed.filter((p) => slots.some((s) => s.id === p.slot));
    render();
    clearInterval(ticker);
    if (pub().deadline && !pub().over) ticker = setInterval(tick, 250);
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

  function drawZoom() {
    boardWrap.classList.toggle('zoomed', view.zoomed);
    zoom.replaceChildren(icon(view.zoomed ? 'zoomOut' : 'zoomIn'));
    zoom.setAttribute('aria-label', view.zoomed ? 'Zoom out' : 'Zoom in');
  }

  /** The button has no square to zoom in on, so it goes to where things are happening. */
  function toggleZoom() {
    if (view.zoomed) return view.out();
    const { size, lastMove } = pub();
    const at = cursor ? [cursor]
      : placed.length ? placed
        : (lastMove?.cells || []).map((i) => ({ r: Math.floor(i / size), c: i % size }));
    view.centreOn(at.map(({ r, c }) => board.cell(r, c)), ZOOM);
  }

  function followCursor() {
    if (view.zoomed && cursor) view.show(board.cell(cursor.r, cursor.c));
  }

  /** Someone's tried to play while it isn't their turn: say whose it is, and point at them. */
  function notYet() {
    if (!inGame() || pub().over) return;
    const { turn } = pub();
    api.toast(`It's ${player(turn).name}'s turn`);
    if (reducedMotion()) return;
    scores.querySelector(`[data-id="${turn}"]`)?.animate?.(
      [{ transform: 'none' }, { transform: 'scale(1.08)' }, { transform: 'none' }],
      { duration: 420, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
  }

  function tapCell(r, c) {
    if (swapping) return;
    if (!myTurn()) return pub().board[r][c] === '.' ? notYet() : undefined;
    const mine = placed.findIndex((p) => p.r === r && p.c === c);
    if (mine >= 0 || pub().board[r][c] === '.') feel('tap');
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
    if (!view.zoomed) view.into(board.cell(r, c), ZOOM);
    render();
  }

  function tapRack(slot) {
    if (swapping) {
      if (swapping.has(slot.id)) swapping.delete(slot.id); else swapping.add(slot.id);
      return render();
    }
    if (!myTurn()) return notYet();
    // Tapping the gap a laid tile left behind takes it back.
    const down = placed.findIndex((p) => p.slot === slot.id);
    if (down >= 0) {
      placed.splice(down, 1);
      sendPlaced();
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
      if (view.moving || !state?.public || !inGame() || pub().over || swapping) return null;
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
      drag = { slot, over: null, onBoard: false, inside: false };
      feel('tap');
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
        width: size,
        height: size,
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
      // Zoomed in, holding a tile near the edge of the board moves it along that way.
      if (!view.zoomed) return false;
      const box = boardWrap.getBoundingClientRect();
      if (!inside(box, gx, gy)) return false;
      const edge = 44;
      // Only once it's been clear of the edges, or every tile from the rack would move the board
      // on its way in.
      if (Math.min(gx - box.left, box.right - gx, gy - box.top, box.bottom - gy) > edge) drag.inside = true;
      if (!drag.inside) return false;
      const push = (near, far) => (near < edge ? -(edge - near) : far < edge ? edge - far : 0) / edge * 12;
      const dx = push(gx - box.left, box.right - gx);
      const dy = push(gy - box.top, box.bottom - gy);
      return Boolean(dx || dy) && view.moveBy(-dx, -dy);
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
          feel('tap');
          sendPlaced();
        } else if (tile.tile === '?') {
          pickLetter((letter) => placeAt(slot, over, letter, true));
        } else {
          placeAt(slot, over, tile.tile, false);
        }
      } else if (laid && !onBoard) {
        // Dropped on the rack, or anywhere off the board: back it goes.
        placed = placed.filter((p) => p !== laid);
        sendPlaced();
      } else if (onBoard && !myTurn()) {
        notYet();
      }
      // Anything else (a taken square, the gaps round the board) leaves the tile where it was.
    },

    end() {
      highlight(null);
      drag = null;
      if (state) render();
    },

    home: ({ slot }) => (placed.some((p) => p.slot === slot) ? null : rackTiles.get(slot)),
  });

  const inside = (box, x, y) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;

  let lit = null;
  function highlight(at) {
    const cell = at && at !== 'rack' ? board.cell(at.r, at.c) : null;
    if (cell === lit) return;
    lit?.classList.remove('drop');
    cell?.classList.add('drop');
    if (cell) feel('tick');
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
    feel('tick');
    renderRack();
  }

  function placeAt(slot, at, letter, blank) {
    // The turn can end (timer, skip) while the letter picker is open.
    if (!slots.some((s) => s.id === slot) || placed.some((p) => p.slot === slot) || !canDrop(slot, at)) return;
    placed.push({ slot, r: at.r, c: at.c, letter, blank });
    cursor = null;
    feel('tap');
    sendPlaced();
    // Like a first tap, the first tile down zooms in on where it went.
    if (!view.zoomed) view.into(board.cell(at.r, at.c), ZOOM);
    render();
  }

  function pickLetter(onPick) {
    api.sheet('Which letter is the blank?',
      h('h2', 'Which letter is the blank?'),
      h('div.ct-letters', [...LETTERS].map((letter) =>
        h('button', { onclick: () => { api.closeSheet(); onPick(letter); } }, letter))),
      h('button.quiet', { onclick: api.closeSheet }, 'Cancel'));
  }

  function recall() {
    placed = [];
    view.out();
    sendPlaced();
    render();
  }

  function shuffle() {
    for (let i = slots.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [slots[i], slots[j]] = [slots[j], slots[i]];
    }
    // So you can see the rack mix.
    slide(rackTiles.values(), render);
  }

  function startSwap() {
    if (placed.length) { placed = []; sendPlaced(); }
    cursor = null;
    view.out();
    swapping = new Set();
    render();
  }

  function confirmSwap() {
    const picked = slots.filter((s) => swapping.has(s.id)).map((s) => s.tile);
    swapping = null;
    api.send({ type: 'swap', tiles: picked });
    render();
  }

  function tick() {
    renderScores();
    if (myTurn()) warn(state, pub().move);
  }

  /** Score cards are built once per line-up and then only updated, so their transitions run. */
  function renderScores() {
    const p = pub();
    const key = p.players.map((entry) => entry.id).join(',');
    if (key !== scoreKey) {
      scoreKey = key;
      scores.replaceChildren(
        ...p.players.map((entry) => h('div.ct-score', { 'data-id': entry.id }, h('span.name'), h('span.points'))),
        h('div.ct-meta', h('span.timer'), h('span.left')));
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
    const low = left != null && left <= LOW_SECONDS;
    timer.classList.toggle('low', low);
    // On your own turn you're looking at your tiles, not the corner, so that's where the last few seconds go.
    timer.classList.toggle('moved', low && myTurn());
    renderHurry(low && myTurn() ? left : null);
    const [count, label] = tilesLeft(p.bag);
    scores.querySelector('.left').replaceChildren(h('b', String(count)), ` ${label}`);
  }

  function renderHurry(left) {
    hurry.hidden = left == null;
    const text = left == null ? '' : left ? `${left} ${left === 1 ? 'second' : 'seconds'} left` : "Time's up";
    if (hurry.textContent === text) return;
    hurry.textContent = text;
    if (text) replay(hurry, 'beat');
  }

  function renderInfo() {
    const p = pub();
    const preview = state.private?.preview;
    const last = p.lastMove ? describeMove(p.lastMove, nameOf(p.lastMove.player)) : '';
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
    info.replaceChildren(h('span.muted', `${last ? `${last}. ` : ''}${player(p.turn).name}'s turn`));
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
    if (swapping) {
      actions.classList.add('two');
      return actions.replaceChildren(
        h('button', { onclick: () => { swapping = null; render(); } }, 'Cancel'),
        h('button.primary', { disabled: swapping.size === 0, onclick: confirmSwap },
          swapping.size ? `Swap ${swapping.size}` : 'Swap'));
    }
    // On someone else's turn these look disabled, but say why when they're tapped.
    const notMine = (spec, ...label) => h(spec, { 'aria-disabled': 'true', onclick: notYet }, ...label);
    const playable = mine && placed.length > 0 && state.private?.preview?.playable;
    // Pass sits furthest from Play, so the turn-losing button isn't next to the main one.
    // The others are icon-and-word, so Play is the only big word on the row.
    actions.replaceChildren(
      !mine ? notMine('button.tool', icon('pass'), h('span', 'Pass')) : twoTap(`pass:${pub().move}`, {
        label: [icon('pass'), h('span', 'Pass')], armed: [icon('pass'), h('span', 'Tap again')],
        spec: 'button.tool', act: () => api.send({ type: 'pass' }),
      }),
      !mine ? notMine('button.tool', icon('swap'), h('span', 'Swap'))
        : h('button.tool', { disabled: !state.private?.canSwap, onclick: startSwap }, icon('swap'), h('span', 'Swap')),
      placed.length
        ? h('button.tool', { onclick: recall }, icon('undo'), h('span', 'Recall'))
        : h('button.tool', { onclick: shuffle }, icon('shuffle'), h('span', 'Shuffle')),
      !mine ? notMine('button.primary', 'Play') : h('button.primary', { disabled: !playable, onclick: () => api.send({ type: 'play', tiles: tiles() }) }, 'Play'),
    );
  }

  /** Who won, where every game has it, with the board still there underneath to look back over. */
  function renderResult() {
    const p = pub();
    shell.classList.toggle('over', p.over);
    result.hidden = !p.over;
    // It has everyone's score on it.
    scores.hidden = p.over;
    if (!p.over) return;
    fill(result, finalScores(state, ranked(p.players), {
      extra: ({ adjustment }) => (adjustment ? h('span.adjust', `${signed(adjustment)} for tiles left`) : null),
    }));
  }

  function render() {
    const p = pub();
    const playing = inGame();
    const mover = p.lastMove ? player(p.lastMove.player).colour : null;
    // A tile being dragged is in your hand, not on the board.
    const mine = drag ? placed.filter((t) => t.slot !== drag.slot) : placed;
    board.update(p, { pending: mine, cursor: myTurn() && !swapping ? cursor : null, seat: mover });
    renderScores();
    // Once it's over the room says what's next down here instead.
    info.hidden = p.over;
    rack.hidden = !playing || p.over;
    actions.hidden = !playing || p.over;
    if (p.over) {
      // Nothing left to say or do under the board.
    } else if (playing) {
      renderInfo();
      renderRack();
      renderActions();
    } else {
      const last = p.lastMove ? `${describeMove(p.lastMove, player(p.lastMove.player).name)}. ` : '';
      info.replaceChildren(h('span.muted', `${last}${watchingLine(state)}`));
    }
    renderResult();
    // Last, as what's round the board decides how big it can be.
    view.fit();
  }

  return {
    update,
    unmount() {
      clearInterval(ticker);
      resizer?.disconnect();
      rackTiles.clear();
      state = null;
      dragger.destroy();
      view.destroy();
      root.replaceChildren();
    },
  };
}
