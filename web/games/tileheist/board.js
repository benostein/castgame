// The Tile Heist grid, drawn the same way on phones and on the TV, and a few bits both screens share.

import { h } from '../../shared/client.js';
import { addStyle, namesFor, playerOf, ranked, resultTitle } from '../../shared/ui.js';

const NS = 'http://www.w3.org/2000/svg';

export const loadStyle = (onLoad) => addStyle(new URL('./tileheist.css', import.meta.url), onLoad);

/** The person whose colour a side plays in: the first one in it. */
export function sideColour(state, side) {
  return playerOf(state, state.public.sides[side]?.players[0]).colour;
}

/** "Ann", or "Ann, Bob & Cy" for a team, with "You" first for whoever's reading. */
export const sideName = (state, side) => joinNames(namesFor(state, state.public.sides[side].players));

/** "Ann, Bob & Cy". Not "and", so a tie between teams still makes sense: "Ann & Bob and Cy tie". */
export function joinNames(names) {
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}` : names[0];
}

export const sideOf = (pub, id) => pub.sides.findIndex((s) => s.players.includes(id));

/** Sides with the most tiles first. */
export const standings = (pub) => ranked(pub.sides, (s) => s.tiles);

/** "+5 tiles, 2 stolen" */
export function describePlay(play) {
  if (!play.taken) return 'made their tiles harder to steal';
  return `+${play.taken} ${play.taken === 1 ? 'tile' : 'tiles'}${play.stolen ? `, ${play.stolen} stolen` : ''}`;
}

/** Who won, as a heading. */
export function sidesTitle(state) {
  const { sides, winners } = state.public;
  const mine = sideOf(state.public, state.you);
  const names = [...winners].sort((a, b) => (b === mine) - (a === mine)).map((side) => sideName(state, side));
  return resultTitle(names, names[0] === 'You' || sides[winners[0]]?.players.length > 1);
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
