// Drawing the world map on a canvas, on phones (map.js) and the TV (wall.js), with the land round an answer lit up.

import { WIDTH } from './projection.js';
import { COUNTRIES, LINES } from './world.js';

// The map is the board: dark and quiet, on black, with gaps between the countries like the ones between tiles.
// The pins and the answer are the bright parts.
const LAND = '#454953';
const GAP = '#000';
// How near counts: the land lights up round the answer, brightest in the middle, as Harmony's dial does.
const LIGHT = ['#fff', '#8fb1ff', '#2f4c9c'];
// The same on the sea, dim but not so dark that a TV loses it, so it's a whole circle.
const GLOW = ['#31457f', '#202d58', '#131c3a'];

const COAST = 1.6;      // px added all round, so corners are round and the smallest islands still show
const BORDER = 1.8;     // px between countries, once it's zoomed in
const WHOLE = 550;      // how wide the map is, in px, before the gaps start to open. Any narrower and they're only fuss
const DIVIDED = 1400;   // and by when they're all the way
const SHARPEST = 3;     // canvas pixels to a screen one. Past this it's slower and looks no better
const ROUGH = 14;       // how many times finer than a light's reach an outline has to be, for a light going round it

// The lights spread out one after another.
const LIGHT_EACH = 150;
const LIGHT_MS = 620;
/** How long until they're all lit. */
export const LIGHTS_MS = LIGHT_EACH * (LIGHT.length - 1) + LIGHT_MS;

/** How far each light has got, from 0 to 1, `ms` after the first one starts. */
export const grownAt = (ms) => LIGHT.map((_, i) => 1 - (1 - Math.min(1, Math.max(0, (ms - i * LIGHT_EACH) / LIGHT_MS))) ** 4);

const middle = ([x1, y1], [x2, y2]) => [(x1 + x2) / 2, (y1 + y2) / 2];

/** Adds a line to a path, curving past each of its points instead of turning a corner there. The ends stay put. */
function follow(path, points, first) {
  if (first) path.moveTo(...points[0]);
  else path.lineTo(...points[0]);
  for (let i = 1; i < points.length - 2; i++) path.quadraticCurveTo(...points[i], ...middle(points[i], points[i + 1]));
  if (points.length > 2) path.quadraticCurveTo(...points[points.length - 2], ...points[points.length - 1]);
  else path.lineTo(...points[1]);
}

/** The same for an island that's all one line, which has no ends. */
function goRound(path, points) {
  const ring = points.slice(0, -1);
  const next = (i) => ring[(i + 1) % ring.length];
  path.moveTo(...middle(ring[ring.length - 1], ring[0]));
  ring.forEach((point, i) => path.quadraticCurveTo(...point, ...middle(point, next(i))));
}

let unpacked = null;

/** Every line in world.js as its points. */
function lines() {
  unpacked = unpacked || LINES.map(([x, y, ...steps]) => {
    const points = [[x, y]];
    for (let i = 0; i < steps.length; i += 2) points.push([x += steps[i], y += steps[i + 1]]);
    return points;
  });
  return unpacked;
}

/** The points along line `n`, or back along it if it's ~n. */
const along = (n) => (n < 0 ? [...lines()[~n]].reverse() : lines()[n]);

function addShape(path, shape) {
  if (shape.length === 1) goRound(path, along(shape[0] < 0 ? ~shape[0] : shape[0]));
  else shape.forEach((n, i) => follow(path, along(n), !i));
  path.closePath();
}

let paths = null;

/** All the land as one shape and all the borders as one line, worked out the first time they're wanted. */
function worldPaths() {
  if (paths) return paths;
  const land = new Path2D();
  const borders = new Path2D();
  const sides = lines().map(() => 0);
  for (const [, shapes] of COUNTRIES) {
    for (const shape of shapes) {
      for (const n of shape) sides[n < 0 ? ~n : n]++;
      addShape(land, shape);
    }
  }
  // A line with a country on both sides is a border. The rest are coasts.
  sides.forEach((count, i) => { if (count > 1) follow(borders, lines()[i], true); });
  paths = { land, borders };
  return paths;
}

const size = (ring) => Math.abs(ring.reduce((sum, [x1, y1], i) => {
  const [x2, y2] = ring[(i + 1) % ring.length];
  return sum + x1 * y2 - x2 * y1;
}, 0)) / 2;

/** Where a country's main part is on the map: {left, right, top, bottom}. */
export function countryBox(name) {
  const [, shapes] = COUNTRIES.find(([called]) => called === name);
  const rings = shapes.map((shape) => shape.flatMap(along));
  const main = rings.reduce((a, b) => (size(b) > size(a) ? b : a));
  return boxOf(main);
}

// A country by itself: how far apart two parts of it can be, compared with how big its main part is, before the
// further one's left out. So Japan keeps all its islands, and France doesn't have South America on it.
const APART = 0.4;
// The two that doesn't suit: one in two halves, and one that everybody knows without Alaska.
const APART_IN = { Malaysia: 0.8, 'United States': 0.1 };
const COUNTS = 0.02;   // how big a part has to be, next to the main one, for the picture to make room for it

const boxOf = (points) => {
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
};
const gap = (a, b) => Math.hypot(Math.max(0, a.left - b.right, b.left - a.right), Math.max(0, a.top - b.bottom, b.top - a.bottom));

/** The outline of a country by itself, as an SVG. `index` is its place in world.js, so its name needn't be known. */
export function countryOutline(index) {
  const parts = COUNTRIES[index][1].map((shape) => {
    const points = shape.flatMap(along);
    return { shape, box: boxOf(points), size: size(points) };
  });
  const main = parts.reduce((a, b) => (b.size > a.size ? b : a));
  const near = (APART_IN[COUNTRIES[index][0]] || APART) * Math.max(main.box.right - main.box.left, main.box.bottom - main.box.top);
  const big = parts.filter((part) => part.size >= main.size * COUNTS);
  const kept = [main];
  // From one island to the next.
  for (const part of kept) kept.push(...big.filter((other) => !kept.includes(other) && gap(part.box, other.box) <= near));
  const all = boxOf(kept.flatMap(({ box }) => [[box.left, box.top], [box.right, box.bottom]]));

  // The same curves as on the map, written down instead of drawn.
  const steps = [];
  const at = (letter) => (...numbers) => steps.push(letter + numbers.map((n) => n.toFixed(1)).join(' '));
  const path = { moveTo: at('M'), lineTo: at('L'), quadraticCurveTo: at('Q'), closePath: at('Z') };
  for (const part of parts) if (gap(part.box, all) === 0) addShape(path, part.shape);

  const el = (name, attrs) => {
    const made = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attrs)) made.setAttribute(key, value);
    return made;
  };
  const svg = el('svg', { class: 'country-outline', viewBox: `${all.left} ${all.top} ${all.right - all.left} ${all.bottom - all.top}`, 'aria-hidden': 'true' });
  svg.append(el('path', { d: steps.join('') }));
  return svg;
}

/** A country to light up, and an outline that's only as fine as light that reaches `far` needs, as that's a very thick line. */
function countryPaths(name, far) {
  const [, shapes] = COUNTRIES.find(([called]) => called === name);
  const land = new Path2D();
  for (const shape of shapes) addShape(land, shape);
  const rough = far.map((reach) => {
    const path = new Path2D();
    for (const shape of shapes) {
      let last = null;
      for (const point of shape.flatMap(along)) {
        if (last && Math.hypot(point[0] - last[0], point[1] - last[1]) < reach / ROUGH) continue;
        if (last) path.lineTo(...point); else path.moveTo(...point);
        last = point;
      }
      path.closePath();
    }
    return path;
  });
  return { land, rough };
}

/**
 * What draws the map on `canvas`. Call what it gives back with where the map is, {x, y, width} in screen pixels, and
 * {borders, answer, grown}. `answer` is what to light up, as `answerOn` makes it, and `grown` how far each light has got.
 *
 * While only the lights are changing the land isn't drawn again, just copied: it's by far the slowest part, and
 * too slow for an old Chromecast to do on every frame.
 */
export function createPainter(canvas) {
  const ctx = canvas.getContext('2d');
  let under = null;   // the land and the borders by themselves, once there's light to go between them
  let over = null;
  let kept = '';

  function place(to, view, sharp) {
    const by = view.width / WIDTH;
    to.setTransform(by * sharp, 0, 0, by * sharp, view.x * sharp, view.y * sharp);
    to.lineJoin = 'round';
    to.lineCap = 'round';
    return by;
  }

  function wipe(to) {
    to.setTransform(1, 0, 0, 1, 0, 0);
    to.clearRect(0, 0, canvas.width, canvas.height);
  }

  function drawLand(to, view, sharp) {
    const by = place(to, view, sharp);
    to.fillStyle = LAND;
    to.strokeStyle = LAND;
    to.lineWidth = COAST / by;
    to.fill(worldPaths().land);
    to.stroke(worldPaths().land);
  }

  function drawBorders(to, view, sharp) {
    const open = Math.min(1, (view.width - WHOLE) / (DIVIDED - WHOLE));
    if (open <= 0) return;
    const by = place(to, view, sharp);
    to.strokeStyle = GAP;
    to.lineWidth = (BORDER * open) / by;
    to.stroke(worldPaths().borders);
  }

  function layer(was) {
    const made = was || document.createElement('canvas').getContext('2d');
    if (made.canvas.width !== canvas.width || made.canvas.height !== canvas.height) {
      [made.canvas.width, made.canvas.height] = [canvas.width, canvas.height];
    }
    wipe(made);
    return made;
  }

  function shine(colours, i, { at, country, far }, grown, by) {
    if (!grown[i]) return;
    ctx.fillStyle = colours[i];
    ctx.strokeStyle = colours[i];
    if (at) {
      ctx.beginPath();
      ctx.arc(at.x, at.y, far[i] * grown[i], 0, 2 * Math.PI);
      return ctx.fill();
    }
    // A line that thick round the country goes as far out from its edge as the light does. The first is only the country.
    ctx.globalAlpha = i ? 1 : grown[i];
    ctx.lineWidth = i ? 2 * far[i] * grown[i] : COAST / by;
    if (!i) ctx.fill(country.land);
    ctx.stroke(i ? country.rough[i] : country.land);
    ctx.globalAlpha = 1;
  }

  return (view, { borders = true, answer = null, grown = [0] } = {}) => {
    const sharp = Math.min(SHARPEST, window.devicePixelRatio || 1);
    const [w, tall] = [Math.round(canvas.clientWidth * sharp), Math.round(canvas.clientHeight * sharp)];
    if (canvas.width !== w || canvas.height !== tall) [canvas.width, canvas.height] = [w, tall];
    wipe(ctx);
    if (!answer?.far.length || !grown.some(Boolean)) {
      drawLand(ctx, view, sharp);
      if (borders) drawBorders(ctx, view, sharp);
      return;
    }
    const key = [w, tall, sharp, borders, view.x, view.y, view.width].join();
    if (key !== kept) {
      kept = key;
      under = layer(under);
      over = layer(over);
      drawLand(under, view, sharp);
      if (borders) drawBorders(over, view, sharp);
    }
    ctx.drawImage(under.canvas, 0, 0);
    const by = place(ctx, view, sharp);
    // Only where there's something already, which is the land.
    ctx.globalCompositeOperation = 'source-atop';
    for (let i = answer.far.length - 1; i >= 0; i--) shine(LIGHT, i, answer, grown, by);
    ctx.globalCompositeOperation = 'source-over';
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(over.canvas, 0, 0);
    // Behind it all, so each one only goes where there's nothing yet.
    place(ctx, view, sharp);
    ctx.globalCompositeOperation = 'destination-over';
    for (let i = 0; i < answer.far.length; i++) shine(GLOW, i, answer, grown, by);
    ctx.globalCompositeOperation = 'source-over';
  };
}

/**
 * What there is to light up: a spot on the map, or a whole country by the name world.js has for it. `far` is how
 * far each light goes from it, in the map's units.
 */
export function answerOn({ at = null, country = null, far = [] }) {
  const reach = far[far.length - 1] || 0;
  const box = country ? countryBox(country) : { left: at.x, right: at.x, top: at.y, bottom: at.y };
  return {
    at, far,
    country: country && countryPaths(country, far),
    /** All of it that's lit. */
    box: { left: box.left - reach, right: box.right + reach, top: box.top - reach, bottom: box.bottom + reach },
  };
}
