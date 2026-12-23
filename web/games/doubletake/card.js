// A Double Take card, drawn the same way on phones and on the TV: a round card with pictures scattered
// over it, each at its own size and turned its own way. A card always looks the same wherever it is,
// so the one you win is one you've seen.

import { h } from '../../shared/client.js';
import { addStyle, ranked, teamColour, winnersTitle } from '../../shared/ui.js';
import { PICTURES } from './pictures.js';

const NS = 'http://www.w3.org/2000/svg';

export const loadStyle = () => addStyle(new URL('./doubletake.css', import.meta.url));

/** What the pictures are printed in, on --tile. Not too dark, as the ink lines on top have to show. */
export const COLOURS = {
  red: '#ef5148', orange: '#f58a2c', yellow: '#f7c52b', green: '#36b56b',
  teal: '#25b2be', blue: '#4c8bff', purple: '#a57af2', pink: '#f07bb8',
};
export const INK = '#17181c';

export const nameOf = (picture) => PICTURES[picture][0];

/** Sides with the most cards first. */
export const standings = (pub) => ranked(pub.sides);

/** Who won, as a heading. */
export const title = (state) =>
  winnersTitle(state, standings(state.public).filter((s) => s.players.some((id) => state.public.winners.includes(id))).map((s) => s.players));

/** The side that took the card that's up: { players, score, colour }. Null if it hasn't been taken. */
export function takenBy(state) {
  const { sides, taken } = state.public;
  const side = taken && sides.find((s) => s.players.includes(taken.id));
  return side ? { ...side, colour: teamColour(state, side.players) } : null;
}

/** One picture, filling whatever it's in. */
export function drawPicture(picture) {
  const [, colour, areas, blank, lines] = PICTURES[picture];
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 256 256');
  svg.setAttribute('aria-hidden', 'true');
  // The blank parts are painted too, or whatever's behind the picture would show through them.
  for (const [d, fill] of [[areas, COLOURS[colour]], [blank, 'var(--tile)'], [lines, INK]]) {
    if (!d) continue;
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d);
    path.style.fill = fill;
    // Tucked under the lines, so no hair of card shows along the join.
    if (d !== lines) Object.assign(path.style, { stroke: fill, strokeWidth: 6, strokeLinejoin: 'round' });
    svg.append(path);
  }
  return svg;
}

// How big the pictures on a card are, as the radius of the circle each has to itself. The card's is 1.
const SIZES = {
  6: [0.37, 0.34, 0.31, 0.29, 0.27, 0.26],
  8: [0.33, 0.3, 0.28, 0.27, 0.26, 0.25, 0.24, 0.23],
};
/** From the edge of the card. */
const EDGE = 0.045;
/** How wide a picture is for the circle it's in. Its corners are empty, so it can go a little over. */
const FILLS = 1.86;

/** Numbers from 0 to 1 that are the same every time for the same card. */
function seeded(pictures) {
  let seed = pictures.reduce((sum, picture) => (sum * 61 + picture + 1) % 2147483647, 7);
  return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
}

/** Throws circles onto the card, then has them push each other apart until none overlap. Null if they get stuck. */
function scatter(sizes, random) {
  const spots = sizes.map((r) => {
    const far = Math.sqrt(random()) * (1 - r);
    const angle = random() * Math.PI * 2;
    return { r, x: Math.cos(angle) * far, y: Math.sin(angle) * far };
  });
  for (let round = 0; round < 300; round++) {
    let worst = 0;
    spots.forEach((a, i) => spots.slice(i + 1).forEach((b) => {
      const [dx, dy] = [b.x - a.x, b.y - a.y];
      const apart = Math.hypot(dx, dy) || 0.001;
      const over = a.r + b.r - apart;
      if (over <= 0) return;
      worst = Math.max(worst, over);
      const push = over / 2 / apart;
      a.x -= dx * push; a.y -= dy * push;
      b.x += dx * push; b.y += dy * push;
    }));
    for (const spot of spots) {
      const far = Math.hypot(spot.x, spot.y);
      const most = 1 - EDGE - spot.r;
      if (far <= most) continue;
      worst = Math.max(worst, far - most);
      spot.x *= most / far; spot.y *= most / far;
    }
    if (worst < 0.004) return spots;
  }
  return null;
}

const layouts = new Map();

/** Where each picture goes: {x, y, r, turn}, from the middle of a card with a radius of 1. */
export function layout(pictures) {
  const key = pictures.join();
  if (!layouts.has(key)) {
    const random = seeded(pictures);
    const sizes = SIZES[pictures.length];
    let spots = null;
    while (!spots) {
      const order = sizes.map((r) => [random(), r]).sort((a, b) => a[0] - b[0]).map(([, r]) => r);
      spots = scatter(order, random);
    }
    layouts.set(key, spots.map((spot) => ({ ...spot, turn: Math.round(random() * 360) })));
  }
  return layouts.get(key);
}

/**
 * createCard(pictures, {onTap}) -> { el, ring(picture) }
 * Fills the width it's given. With `onTap(picture)` the pictures can be tapped.
 */
export function createCard(pictures, { onTap } = {}) {
  const spots = layout(pictures);
  const items = new Map(pictures.map((picture, i) => {
    const { x, y, r, turn } = spots[i];
    const size = r * FILLS * 50;
    const el = h(onTap ? 'button.dt-picture' : 'div.dt-picture', onTap && {
      type: 'button',
      'aria-label': nameOf(picture),
      // As soon as a finger lands: this is a race. A click is only for a keyboard, which has no pointer.
      onpointerdown: (e) => { if (e.button === 0) onTap(picture); },
      onclick: (e) => { if (!e.detail) onTap(picture); },
    }, h('span.dt-turn', drawPicture(picture)));
    Object.assign(el.style, { width: `${size}%`, height: `${size}%`, left: `${50 + x * 50 - size / 2}%`, top: `${50 + y * 50 - size / 2}%` });
    el.firstChild.style.transform = `rotate(${turn}deg)`;
    return [picture, el];
  }));
  const el = h('div.dt-card', [...items.values()]);
  return {
    el,
    items,
    /** Points one out and lets the rest fade back. Null puts them all back. */
    ring(picture) {
      el.classList.toggle('ringed', picture != null);
      for (const [id, item] of items) item.classList.toggle('match', id === picture);
    },
  };
}

// Two cards with a rocket on both.
const DEMO = [[7, 24, 0, 40, 33, 20], [16, 52, 36, 7, 30, 11]];

/** How it's played: a card on the TV, one on a phone, and the picture on both. */
export function createDemo() {
  const [tv, phone] = DEMO.map((pictures) => createCard(pictures));
  for (const card of [tv, phone]) card.ring(7);
  return h('div.dt-demo',
    h('div', tv.el, h('p', 'On the TV')),
    h('div', phone.el, h('p', 'On your phone')));
}
