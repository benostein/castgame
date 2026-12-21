// The Crosstiles board, drawn the same way on phones and on the TV.

import { h } from '../../shared/client.js';

const PREMIUM_LABEL = { d: '2L', t: '3L', D: '2W', T: '3W', '*': '' };
const PREMIUM_CLASS = { d: 'dl', t: 'tl', D: 'dw', T: 'tw', '*': 'start' };

/**
 * createBoard(onCell) -> { el, update(pub, extras) }
 * onCell(r, c) is called when a square is tapped (leave it out on the TV).
 * extras: { pending: [{r, c, letter, blank}], cursor: {r, c, down} | null, seat: colour index of the last mover }
 */
export function createBoard(onCell) {
  const el = h('div.board');
  let cells = null;
  let shown = [];
  let size = 0;

  function build(pub) {
    size = pub.size;
    el.style.setProperty('--n', size);
    cells = [];
    shown = [];
    const nodes = [];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const code = pub.layout[r][c];
        const cell = h(`div.cell${PREMIUM_CLASS[code] ? '.' + PREMIUM_CLASS[code] : ''}`);
        cell.dataset.label = PREMIUM_LABEL[code] || '';
        if (onCell) cell.addEventListener('click', () => onCell(r, c));
        cells.push(cell);
        nodes.push(cell);
      }
    }
    el.replaceChildren(...nodes);
  }

  function tile(letter, blank, kind, values) {
    return h(`div.tile.${kind}${blank ? '.blank' : ''}`,
      h('span.letter', letter),
      !blank && h('span.value', String(values[letter])));
  }

  function update(pub, extras = {}) {
    if (!cells || size !== pub.size) build(pub);
    const pending = new Map((extras.pending || []).map((p) => [p.r * size + p.c, p]));
    const last = new Set(pub.lastMove?.cells || []);
    const cursor = extras.cursor ? extras.cursor.r * size + extras.cursor.c : -1;
    el.className = `board${extras.seat != null ? ` seat-${extras.seat}` : ''}`;

    for (let i = 0; i < cells.length; i++) {
      const ch = pub.board[Math.floor(i / size)][i % size];
      const p = pending.get(i);
      let key = '';
      if (ch !== '.') key = `${ch}|${last.has(i) ? 'last' : 'set'}`;
      else if (p) key = `${p.blank ? p.letter.toLowerCase() : p.letter}|pending`;
      if (i === cursor) key += extras.cursor.down ? '|down' : '|across';
      if (shown[i] === key) continue;
      shown[i] = key;

      const cell = cells[i];
      cell.classList.toggle('cursor', i === cursor);
      cell.classList.toggle('down', i === cursor && extras.cursor.down);
      const letter = key && key[0] !== '|' ? key[0] : null;
      if (!letter) {
        cell.replaceChildren();
      } else {
        const blank = letter !== letter.toUpperCase();
        cell.replaceChildren(tile(letter.toUpperCase(), blank, key.split('|')[1], pub.values));
      }
    }
  }

  return { el, update, cell: (r, c) => cells?.[r * size + c] };
}

/** "Ann played CAT for 14", for the line under the board and the TV's side panel. */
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
    default: return '';
  }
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
