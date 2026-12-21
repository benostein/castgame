// The Crosstiles board, drawn the same way on phones and on the TV.

import { h } from '../../shared/client.js';

const PREMIUM_LABEL = { d: '2L', t: '3L', D: '2W', T: '3W', '*': '' };
const PREMIUM_CLASS = { d: 'dl', t: 'tl', D: 'dw', T: 'tw', '*': 'start' };

/**
 * createBoard(onCell) -> { el, update(pub, extras), find(node), cell(r, c) }
 * onCell(r, c) is called when a square is tapped (leave it out on the TV).
 * extras: { pending: [{r, c, letter, blank}], cursor: {r, c, down} | null, seat: colour index of the last mover }
 */
export function createBoard(onCell) {
  const el = h('div.board');
  let cells = null;
  let shown = [];   // per square: { tile: 'A' | 'a' (blank) | '', kind: 'set' | 'last' | 'pending' }
  let size = 0;

  // Everything on the board is sized in --u, 1% of its width. (Container query units would do
  // this in CSS, but older Chromecasts and iPhones don't have them.)
  const measure = () => el.style.setProperty('--u', `${el.clientWidth / 100}px`);
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(measure).observe(el);

  function build(pub) {
    size = pub.size;
    el.style.setProperty('--n', size);
    cells = [];
    shown = [];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const code = pub.layout[r][c];
        const cell = h(`div.cell${PREMIUM_CLASS[code] ? '.' + PREMIUM_CLASS[code] : ''}`);
        cell.dataset.label = PREMIUM_LABEL[code] || '';
        if (onCell) cell.addEventListener('click', () => onCell(r, c));
        cells.push(cell);
        shown.push({ tile: '', kind: '' });
      }
    }
    el.replaceChildren(...cells);
    measure();
  }

  function update(pub, extras = {}) {
    if (!cells || size !== pub.size) build(pub);
    const pending = new Map((extras.pending || []).map((p) => [p.r * size + p.c, p]));
    const last = new Set(pub.lastMove?.cells || []);
    const cursor = extras.cursor ? extras.cursor.r * size + extras.cursor.c : -1;
    el.className = `board${extras.seat != null ? ` seat-${extras.seat}` : ''}`;

    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      const ch = pub.board[Math.floor(i / size)][i % size];
      const p = pending.get(i);
      let tile = '';
      let kind = '';
      if (ch !== '.') {
        tile = ch;
        kind = last.has(i) ? 'last' : 'set';
      } else if (p) {
        tile = p.blank ? p.letter.toLowerCase() : p.letter;
        kind = 'pending';
      }

      const was = shown[i];
      if (was.tile !== tile) {
        // A different tile, or none: this is the only time the pop-in animation should run.
        if (!tile) {
          cell.replaceChildren();
        } else {
          const letter = tile.toUpperCase();
          const blank = tile !== letter;
          cell.replaceChildren(h(`div.tile.${kind}${blank ? '.blank' : ''}`,
            h('span.letter', letter),
            !blank && h('span.value', String(pub.values[letter]))));
        }
      } else if (tile && was.kind !== kind) {
        // Same tile changing state (laid -> played -> older): restyle it in place.
        const node = cell.firstElementChild;
        node.classList.remove('set', 'last', 'pending');
        node.classList.add(kind);
      }
      shown[i] = { tile, kind };

      cell.classList.toggle('cursor', i === cursor);
      cell.classList.toggle('down', i === cursor && extras.cursor.down);
    }
  }

  /** The square a node is in, as {r, c}, or null if it isn't on this board. */
  function find(node) {
    const cell = node && node.closest ? node.closest('.cell') : null;
    const i = cell && cells ? cells.indexOf(cell) : -1;
    return i < 0 ? null : { r: Math.floor(i / size), c: i % size };
  }

  return { el, update, find, cell: (r, c) => cells?.[r * size + c] };
}

/** "Ann played CAT for 14", for the line under the board. `name` is "You" or a player's name. */
export function describeMove(move, name) {
  if (!move) return '';
  switch (move.type) {
    case 'play': {
      const words = move.words.map((w) => w.word).join(', ');
      return `${name} played ${words} for ${move.score}`;
    }
    case 'swap': return `${name} swapped ${move.swapped} ${move.swapped === 1 ? 'tile' : 'tiles'}`;
    case 'pass': return `${name} passed`;
    case 'timeout': return `${name} ran out of time`;
    case 'skipped': return name === 'You' ? 'Your turn was skipped' : `${name}'s turn was skipped`;
    default: return '';
  }
}

/** A score change with a proper minus sign: "+12", "−8". */
export function signed(n) {
  return n < 0 ? `−${-n}` : `+${n}`;
}

/** A score for display. Scores can go below zero at the end, so this gets a proper minus sign too. */
export function points(n) {
  return n < 0 ? `−${-n}` : String(n);
}

/** Adds the Crosstiles stylesheet to the page, once. */
export function loadStyle() {
  const href = new URL('./crosstiles.css', import.meta.url).href;
  if ([...document.styleSheets].some((sheet) => sheet.href === href)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  document.head.append(link);
}
