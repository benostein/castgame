// The Tile Heist grid, drawn the same way on phones and on the TV, and a few bits both screens share.

import { h } from '../../shared/client.js';

const NS = 'http://www.w3.org/2000/svg';

/** Adds the stylesheet, once. onLoad is for measuring again: sizes taken before it arrives are wrong. */
export function loadStyle(onLoad) {
  const href = new URL('./tileheist.css', import.meta.url).href;
  if ([...document.styleSheets].some((sheet) => sheet.href === href)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  if (onLoad) link.addEventListener('load', onLoad);
  document.head.append(link);
}

/** The person whose colour a side plays in: the first one in it. */
export function sideColour(state, side) {
  const captain = state.public.sides[side]?.players[0];
  return state.room.players.find((p) => p.id === captain)?.colour ?? 0;
}

/** "Ann", or "Ann, Bob & Cy" for a team. `you` is who's reading, and comes first. */
export function sideName(state, side, you) {
  const names = [...state.public.sides[side].players]
    .sort((a, b) => (b === you) - (a === you))
    .map((id) => (id === you ? 'You' : playerName(state, id)));
  return joinNames(names);
}

/** "Ann, Bob & Cy" */
export function joinNames(names) {
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}` : names[0];
}

export function playerName(state, id) {
  return state.room.players.find((p) => p.id === id)?.name || 'Someone';
}

export const sideOf = (pub, id) => pub.sides.findIndex((s) => s.players.includes(id));

/** Sides with the most tiles first. Ties keep their order. */
export function ranked(pub) {
  return pub.sides.map((s, i) => ({ ...s, i })).sort((a, b) => b.tiles - a.tiles || a.i - b.i);
}

/** "+5 tiles, 2 stolen" */
export function describePlay(play) {
  if (!play.taken) return 'made their tiles harder to steal';
  return `+${play.taken} ${play.taken === 1 ? 'tile' : 'tiles'}${play.stolen ? `, ${play.stolen} stolen` : ''}`;
}

/** Who won, as a heading. */
export function resultTitle(state, you) {
  const names = state.public.winners.map((side) => sideName(state, side, you));
  if (!names.length) return 'Nobody scored';
  if (names.length > 1) return `${names.sort((a, b) => (b === 'You') - (a === 'You')).join(' and ')} tie`;
  const several = names[0].startsWith('You') || state.public.sides[state.public.winners[0]].players.length > 1;
  return `${names[0]} ${several ? 'win' : 'wins'}`;
}

/**
 * createBoard() -> { el, update(state), trace(path, side), cellAt(x, y, slack), resize(px) }
 * The board is a square of whatever size it's told to be.
 */
export function createBoard() {
  const el = h('div.th-board');
  const line = document.createElementNS(NS, 'svg');
  const stroke = document.createElementNS(NS, 'polyline');
  line.setAttribute('class', 'th-line');
  line.append(stroke);
  let cells = [];
  let size = 0;
  let count = -1;    // words played when last drawn, so only new ones animate
  let pub = null;
  let traced = { path: [], side: -1 };

  function build() {
    size = pub.size;
    const step = 100 / size;
    line.setAttribute('viewBox', `0 0 ${size} ${size}`);
    cells = Array.from({ length: size * size }, (_, i) => {
      const cell = h('div.th-cell', h('div.th-tile', h('span.th-letter'), h('span.th-strength')));
      cell.style.width = `${step}%`;
      cell.style.height = `${step}%`;
      cell.style.left = `${(i % size) * step}%`;
      cell.style.top = `${Math.floor(i / size) * step}%`;
      return cell;
    });
    el.replaceChildren(...cells, line);
    resize(el.clientWidth);
  }

  /** Sizes the lettering to go with a board this many pixels wide. */
  function resize(px) {
    if (size) el.style.fontSize = `${px / size}px`;
  }

  function update(state) {
    pub = state.public;
    if (size !== pub.size) build();
    const newest = pub.feed[pub.feed.length - 1];
    const animate = count >= 0 && pub.count > count && newest;
    count = pub.count;
    cells.forEach((cell, i) => {
      const owner = pub.owner[i];
      const look = `th-cell${owner >= 0 ? ` held seat-${sideColour(state, owner)}` : ''}${owner >= 0 && owner === sideOf(pub, state.you) ? ' mine' : ''}`;
      if (cell.dataset.look !== look) {
        cell.dataset.look = look;
        cell.className = look;
      }
      const tile = cell.firstChild;
      tile.children[0].textContent = pub.letters ? pub.letters[i] : '';
      tile.children[1].textContent = owner >= 0 ? pub.strength[i] : '';
      const step = animate ? newest.path.indexOf(i) : -1;
      if (step >= 0) {
        // Off and on again, so it plays even if the last one hasn't finished.
        tile.classList.remove('pop');
        void tile.offsetWidth;
        tile.style.animationDelay = `${step * 50}ms`;
        tile.classList.add('pop');
      }
    });
    trace(traced.path, traced.side);
  }

  /** Shows a word being traced, and which of its tiles it's still too short to take. */
  function trace(path, side) {
    traced = { path, side };
    cells.forEach((cell, i) => {
      const on = path.includes(i);
      cell.classList.toggle('on', on);
      cell.classList.toggle('stuck', on && pub.owner[i] !== side && pub.strength[i] >= path.length);
    });
    stroke.setAttribute('points', path.map((i) => `${(i % size) + 0.5},${Math.floor(i / size) + 0.5}`).join(' '));
  }

  /**
   * The tile at a point on the page, or -1. `slack` is how far from the middle still counts, in
   * tiles: under half leaves gaps at the corners, so a finger can cut between two tiles.
   */
  function cellAt(x, y, slack) {
    const box = el.getBoundingClientRect();
    const col = ((x - box.left) / box.width) * size;
    const row = ((y - box.top) / box.height) * size;
    if (col < 0 || row < 0 || col >= size || row >= size) return -1;
    const c = Math.floor(col);
    const r = Math.floor(row);
    return Math.hypot(col - c - 0.5, row - r - 0.5) <= slack ? r * size + c : -1;
  }

  return { el, update, trace, cellAt, resize, touching: (a, b) => a !== b
    && Math.abs(Math.floor(a / size) - Math.floor(b / size)) <= 1 && Math.abs((a % size) - (b % size)) <= 1 };
}

/**
 * The rules, acted out: a word claims its tiles, then a longer one steals someone else's.
 * `mine` and `rival` are colour indexes. Plays once and stops on the result.
 */
export function createDemo(mine, rival) {
  const row = (word, held, start) => {
    const tiles = [...word].map((letter, i) => {
      const tile = h(`div.th-demo-tile.seat-${mine}${i < held ? '.was-held' : ''}`,
        h('span.th-letter', letter),
        i < held && h('span.th-strength.old', String(held)),
        h('span.th-strength.new', String(word.length)));
      for (const el of [tile, ...tile.querySelectorAll('.th-strength')]) el.style.animationDelay = `${start + i * 160}ms`;
      return tile;
    });
    const finger = h('div.th-demo-finger');
    finger.style.animationDelay = `${start - 200}ms`;
    return h(`div.th-demo-row.seat-${rival}.letters-${word.length}`, tiles, finger);
  };
  return h('div.th-demo',
    row('STAR', 0, 600), h('p', 'Drag to claim tiles'),
    row('START', 4, 2400), h('p', 'Longer words steal them'));
}
