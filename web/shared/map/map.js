// Dropping a pin on the world map on a phone. The map has no names on it, and knows nothing about the game it's in.
//
// The land is drawn on a canvas, sharp however far in it's zoomed (draw.js). Pins are elements on top, so they stay
// the same size. The TV's map is wall.js.

import { h } from '../client.js';
import { icon } from '../icons.js';
import { addStyle, reducedMotion, replay } from '../ui.js';
import { createZoom } from '../zoom.js';
import { answerOn, createPainter, grownAt, LIGHTS_MS } from './draw.js';
import { HEIGHT, onMap, placeAt, WIDTH } from './projection.js';

const MOST = 10;        // how far in it goes
const THRESHOLD = 5;    // px a finger on the pin moves before it's dragging it. It could be half of a pinch
const FIRST = 4;        // where the first tap goes to
const TALL = 58;        // px a pin sticks up from the point it's on
const GAP = '#000';

// The answer: the spot, then a line to it from the pin, then the light spreading out.
const REACH_MS = 420;
const LIGHT_AT = 260;

const NS = 'http://www.w3.org/2000/svg';

export const loadMapStyle = (onLoad) => addStyle(new URL('./map.css', import.meta.url), onLoad);

function shape(name, attrs) {
  const el = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  return el;
}

/** A pin, with its point at the bottom in the middle. It's the colour of whatever `seat-` class it's in, and can have a letter on it. */
export function createPin(letter) {
  const svg = shape('svg', { viewBox: '0 0 48 60', 'aria-hidden': 'true' });
  const stem = 'M24 24V54';
  svg.append(
    shape('path', { class: 'gap', d: stem, 'stroke-width': 11 }), shape('circle', { class: 'gap', cx: 24, cy: 22, r: 16.5, 'stroke-width': 5 }),
    shape('path', { class: 'stem', d: stem, 'stroke-width': 6 }), shape('circle', { class: 'head', cx: 24, cy: 22, r: 16.5 }));
  if (letter) {
    const text = shape('text', { x: 24, y: 22, dy: '0.35em' });
    text.textContent = letter;
    svg.append(text);
  }
  return h('div.map-pin', h('div.under'), h('div.body', svg));
}

/**
 * A map to drop a pin on, filling `frame`. Tap to drop it, which zooms in the first time, and tap somewhere
 * else to move it. Or drag it by its head, which keeps the point it's on out from under the finger.
 *
 * createPinMap(frame, { onPin(place), borders }) -> map
 * map: { pin(), setPin(place | null), lock(on), mark(place | null), show({at | country, far}), clear(), setBorders(on), destroy() }
 * `mark` puts a dot somewhere. `show` is for the answer: it moves to where that and the pin can both be seen, and
 * lights up the land round it. It's a place, which gets a line to it from the pin, or a country by name, and `far`
 * is how far each light goes, in the map's units. `clear` is ready for another. A place is [longitude, latitude].
 */
export function createPinMap(frame, { onPin = () => {}, borders = true } = {}) {
  const canvas = h('canvas');
  const paint = createPainter(canvas);
  const pin = createPin();
  const spot = h('div.map-spot', h('div'));
  const out = h('button.map-out.away', { 'aria-label': 'Zoom out', onclick: () => zoom.out() }, icon('zoomOut'));
  const el = h('div.map', canvas, spot, pin, out);
  frame.append(el);

  let view = null;      // {x, y, width}: where the map is, in screen pixels
  let at = null;        // where the pin is, as {x, y} on the map
  let marked = null;    // the same for the real place
  let answer = null;    // what's lit up, from answerOn
  let shown = 0;        // when it was shown, for the line and the lights to come up
  let revealing = 0;
  let held = null;      // {id, x, y, dx, dy, dragging} while a finger's on the pin: where it went down, and from there to the point
  let locked = false;

  const onScreen = (p) => ({ x: view.x + (p.x / WIDTH) * view.width, y: view.y + (p.y / WIDTH) * view.width });
  const under = (p) => ({
    x: Math.max(0, Math.min(WIDTH - 1, ((p.x - view.x) / view.width) * WIDTH)),
    y: Math.max(0, Math.min(HEIGHT, ((p.y - view.y) / view.width) * WIDTH)),
  });
  const local = (e) => {
    const box = el.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };

  function put(what, p) {
    what.hidden = !p;
    if (!p) return;
    const { x, y } = onScreen(p);
    what.style.transform = `translate(${x}px, ${y}px)`;
  }

  function redraw() {
    if (!view) return;
    const since = reducedMotion() ? Infinity : performance.now() - shown;
    paint(view, { borders, answer, grown: grownAt(since - LIGHT_AT) });
    if (answer && marked && at) drawLine(1 - (1 - Math.min(1, since / REACH_MS)) ** 4);
    put(pin, at);
    put(spot, marked);
  }

  /** From the pin to the answer. Black underneath, so it shows up on anything. */
  function drawLine(part) {
    const [from, there] = [onScreen(at), onScreen(marked)];
    const ctx = canvas.getContext('2d');
    const sharp = canvas.width / canvas.clientWidth;
    const to = { x: from.x + (there.x - from.x) * part, y: from.y + (there.y - from.y) * part };
    ctx.setTransform(sharp, 0, 0, sharp, 0, 0);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    for (const [colour, wide] of [[GAP, 9], [getComputedStyle(pin).getPropertyValue('--seat') || '#fff', 4]]) {
      ctx.strokeStyle = colour;
      ctx.lineWidth = wide;
      ctx.stroke();
    }
  }

  /** Keeps drawing until the answer's all there. */
  function reveal() {
    cancelAnimationFrame(revealing);
    redraw();
    if (performance.now() - shown < LIGHT_AT + LIGHTS_MS) revealing = requestAnimationFrame(reveal);
  }

  const zoom = createZoom(el, null, {
    canMove: (target) => !out.contains(target) && (locked || !pin.contains(target)),
    busy: () => Boolean(held?.dragging),
    pinching: () => { held = null; },
    changed: () => out.classList.toggle('away', !zoom.zoomed),
    place(next) { view = next; redraw(); },
  }, { shape: WIDTH / HEIGHT, most: MOST });

  function drop(p) {
    at = under(p);
    put(pin, at);
  }

  el.addEventListener('click', (e) => {
    // Letting go of the pin is a click on it too.
    if (locked || !view || pin.contains(e.target) || out.contains(e.target)) return;
    const p = local(e);
    drop(p);
    replay(pin, 'dropped');
    if (!zoom.zoomed) zoom.intoSpot(p, FIRST);
    onPin(placeAt(at));
  });

  pin.addEventListener('pointerdown', (e) => {
    if (locked || held || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const [finger, point] = [local(e), onScreen(at)];
    held = { id: e.pointerId, ...finger, dx: point.x - finger.x, dy: point.y - finger.y, dragging: false };
    pin.setPointerCapture(e.pointerId);
  });
  pin.addEventListener('pointermove', (e) => {
    if (held?.id !== e.pointerId) return;
    const finger = local(e);
    if (!held.dragging) {
      if (Math.hypot(finger.x - held.x, finger.y - held.y) < THRESHOLD) return;
      held.dragging = true;
      pin.classList.add('held');
    }
    drop({ x: finger.x + held.dx, y: finger.y + held.dy });
  });
  const letGo = (e) => {
    if (held?.id !== e.pointerId) return;
    const { dragging } = held;
    held = null;
    pin.classList.remove('held');
    if (dragging) onPin(placeAt(at));
  };
  pin.addEventListener('pointerup', letGo);
  pin.addEventListener('pointercancel', letGo);

  const resizer = new ResizeObserver(zoom.fit);
  resizer.observe(el);
  put(pin, null);
  put(spot, null);

  /** Moves to where all of this can be seen, filling as much of the `room` as it can. The pin has to fit too, not just its point. */
  function showAll({ left, right, top, bottom }, room, most) {
    const over = at ? TALL : 0;
    const across = Math.min((el.clientWidth * room) / (right - left || 1), (el.clientHeight * room - over) / (bottom - top || 1));
    const whole = Math.min(el.clientWidth, (el.clientHeight * WIDTH) / HEIGHT) / WIDTH;
    const to = Math.max(1, Math.min(most, across / whole));
    zoom.centreOnSpot(onScreen({ x: (left + right) / 2, y: (top + bottom) / 2 - over / 2 / (whole * to) }), to);
  }

  function mark(place) {
    marked = place && onMap(place);
    answer = null;
    cancelAnimationFrame(revealing);
    redraw();
  }

  return {
    pin: () => at && placeAt(at),
    setPin(place) {
      at = place && onMap(place);
      if (view) put(pin, at);
    },
    /** Stops the pin being moved. The map still can be. */
    lock(on) {
      locked = on;
      el.classList.toggle('locked', on);
      // Time can run out with it in somebody's hand.
      if (!on) return;
      held = null;
      pin.classList.remove('held');
    },
    mark,
    show({ at: place = null, country = null, far = [] }) {
      // It may have been given less room for this only just now.
      zoom.fit();
      mark(place);
      answer = answerOn({ at: marked, country, far });
      shown = performance.now();
      replay(spot, 'landed');
      const { left, right, top, bottom } = answer.box;
      const seen = at ? { left: Math.min(left, at.x), right: Math.max(right, at.x), top: Math.min(top, at.y), bottom: Math.max(bottom, at.y) } : answer.box;
      showAll(seen, far.length ? 0.88 : 0.6, far.length ? MOST : FIRST);
      reveal();
    },
    clear() {
      at = null;
      mark(null);
      zoom.out();
    },
    setBorders(on) {
      if (borders === on) return;
      borders = on;
      redraw();
    },
    destroy() {
      resizer.disconnect();
      zoom.destroy();
      cancelAnimationFrame(revealing);
    },
  };
}
