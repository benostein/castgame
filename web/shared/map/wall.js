// The world map on the TV: everyone's pins landing on it, then the answer from close up with the land round it
// lit. It's for looking at, so nothing on it can be moved. The one on a phone is map.js.
//
// An old Chromecast takes too long to draw the land for it to be drawn on the way in. So there are two of it, the
// whole world and the close one, each drawn once: the first is stretched as the other comes up over it.

import { h } from '../client.js';
import { reducedMotion, replay } from '../ui.js';
import { answerOn, createPainter, grownAt, LIGHTS_MS } from './draw.js';
import { createPin } from './map.js';
import { HEIGHT, onMap, WIDTH } from './projection.js';

const MOST = 6;          // how far in it goes
const ROOM = 0.86;       // how much of the screen what it's showing takes up
const NEARBY = 2.5;      // how many times further than the light goes a pin can be and still be worth fitting in
const WORTH_IT = 1.2;    // any closer than this and it moves in
const HEAD = 0.62;       // how wide a pin's head is, compared with how tall the pin is
const UPRIGHT = 24;      // degrees between two that would cover each other, and the most the outside ones lean
const FLATTEST = 70;

/** Moving in on the answer. The light waits for it. */
export const ZOOM_MS = 900;

/**
 * How far over each pin leans, in degrees, so ones that are close together fan out instead of hiding each other.
 * `points` are where they are on screen, and `wide` how close is too close. It's the head that leans: the point stays put.
 */
export function leanings(points, wide) {
  const left = points.map((_, i) => i);
  const lean = points.map(() => 0);
  while (left.length) {
    // One, then everyone who's too near any of those already in.
    const group = [left.shift()];
    for (const i of group) {
      for (const j of left.filter((k) => Math.hypot(points[i].x - points[k].x, points[i].y - points[k].y) < wide)) {
        group.push(j);
        left.splice(left.indexOf(j), 1);
      }
    }
    group.sort((a, b) => points[a].x - points[b].x || a - b);
    const step = Math.min(UPRIGHT * 2, (FLATTEST * 2) / Math.max(1, group.length - 1));
    group.forEach((i, place) => { lean[i] = (place - (group.length - 1) / 2) * step; });
  }
  return lean;
}

/**
 * Where the map has to be for all of `box` to be seen, going in from having all of it showing at `whole`. `over` is
 * room to leave above it, for pins sticking up.
 */
export function closeUp(box, whole, width, tall, over = 0) {
  const by = whole.width / WIDTH;
  const scale = Math.max(1, Math.min(MOST, (width * ROOM) / ((box.right - box.left) * by), (tall * ROOM - over) / ((box.bottom - box.top) * by)));
  const across = by * scale;
  // Never past the edge of the map.
  const from = (space, middle, all, down = 0) => Math.min(0, Math.max(space - all * across, space / 2 + down - middle * across));
  return { x: from(width, (box.left + box.right) / 2, WIDTH), y: from(tall, (box.top + box.bottom) / 2, HEIGHT, over / 2), width: WIDTH * across };
}

/**
 * createWallMap(frame) -> { show({ borders, pins, answer }), fit(), stop() }
 *   pins    [{id, at, colour, letter, wait}]: each lands after `wait` ms, once. A place is [longitude, latitude]
 *   answer  null until it's time, then {at | country, far} as in map.js, and it moves in
 */
export function createWallMap(frame) {
  const canvases = [h('canvas'), h('canvas')];
  const [paintWorld, paintClose] = canvases.map(createPainter);
  const spot = h('div.map-spot', { hidden: true }, h('div'));
  const el = h('div.map-wall', canvases, spot);
  el.style.setProperty('--zoom', `${ZOOM_MS}ms`);
  frame.append(el);

  let now = { borders: true, pins: [], answer: null };
  let whole = null;        // where the map is with all of it showing
  let close = null;        // and once it's moved in, or null if it hasn't
  let lit = null;          // from answerOn
  let spotAt = null;
  let began = 0;           // when the answer came up
  let frameId = 0;
  let drawnBorders = null;
  const pins = new Map();  // id -> {el, at}

  const on = (view, p) => ({ x: view.x + (p.x / WIDTH) * view.width, y: view.y + (p.y / WIDTH) * view.width });

  const pinHeight = () => el.querySelector('.map-pin .body')?.offsetHeight || 0;

  /** Puts everything where it goes from here. If it's `moving`, the CSS gets it there. */
  function place() {
    const to = close || whole;
    const list = [...pins.values()];
    const points = list.map((pin) => on(to, pin.at));
    const lean = leanings(points, pinHeight() * HEAD);
    list.forEach((pin, i) => {
      pin.el.style.transform = `translate(${points[i].x}px, ${points[i].y}px)`;
      // The ones nearer the bottom are in front.
      pin.el.style.zIndex = 1 + Math.round(Math.max(0, points[i].y));
      pin.el.querySelector('.lean').style.transform = `rotate(${lean[i]}deg)`;
      // Off the side of the close one, it goes altogether, rather than leaving half of itself behind.
      const { x, y } = points[i];
      pin.el.classList.toggle('away', x < 0 || x > el.clientWidth || y < pinHeight() || y > el.clientHeight);
      const text = pin.el.querySelector('text');
      // Its letter stays the right way up.
      if (text) text.setAttribute('transform', `rotate(${-lean[i]} 24 22)`);
    });
    if (spotAt) {
      const { x, y } = on(to, spotAt);
      spot.style.transform = `translate(${x}px, ${y}px)`;
    }
    const stretch = (canvas, from) => {
      const by = to.width / from.width;
      canvas.style.transform = `translate(${to.x - from.x * by}px, ${to.y - from.y * by}px) scale(${by})`;
    };
    stretch(canvases[0], whole);
    if (close) stretch(canvases[1], close);
    el.classList.toggle('close', Boolean(close));
  }

  function light() {
    cancelAnimationFrame(frameId);
    const since = reducedMotion() ? Infinity : performance.now() - began - (close ? ZOOM_MS : 0);
    (close ? paintClose : paintWorld)(close || whole, { borders: now.borders, answer: lit, grown: grownAt(since) });
    if (since < LIGHTS_MS) frameId = requestAnimationFrame(light);
  }

  /** All that's lit, and everyone's pins that aren't miles away. They've had their moment on the whole map. */
  function worthSeeing() {
    const { box } = lit;
    const middle = { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
    const reach = Math.max(box.right - box.left, box.bottom - box.top) / 2 * NEARBY;
    const seen = { ...box };
    for (const { at } of pins.values()) {
      if (Math.hypot(at.x - middle.x, at.y - middle.y) > reach) continue;
      seen.left = Math.min(seen.left, at.x);
      seen.right = Math.max(seen.right, at.x);
      seen.top = Math.min(seen.top, at.y);
      seen.bottom = Math.max(seen.bottom, at.y);
    }
    return seen;
  }

  function moveIn() {
    const view = closeUp(worthSeeing(), whole, el.clientWidth, el.clientHeight, pinHeight());
    close = view.width > whole.width * WORTH_IT ? view : null;
    if (!close) return;
    // It starts out as small as the other one is, right behind it.
    paintClose(close, { borders: now.borders });
    const by = whole.width / close.width;
    el.classList.remove('moving');
    canvases[1].style.transform = `translate(${whole.x - close.x * by}px, ${whole.y - close.y * by}px) scale(${by})`;
    void el.offsetWidth;
  }

  function reveal(answer) {
    spotAt = answer.at ? onMap(answer.at) : null;
    lit = answerOn({ at: spotAt, country: answer.country, far: answer.far });
    if (spotAt) {
      const { x, y } = on(whole, spotAt);
      el.classList.remove('moving');
      spot.style.transform = `translate(${x}px, ${y}px)`;
      spot.hidden = false;
      replay(spot, 'landed');
    }
    moveIn();
    el.classList.add('moving');
    began = performance.now();
    place();
    light();
  }

  function clear() {
    cancelAnimationFrame(frameId);
    // Moved in, it goes back out the way it came, with the light still on. Otherwise the light has to go.
    if (!close) drawnBorders = null;
    [close, lit, spotAt] = [null, null, null];
    spot.hidden = true;
    el.classList.add('moving');
  }

  function syncPins(list) {
    for (const [id, pin] of pins) {
      if (list.some((p) => p.id === id)) continue;
      pin.el.remove();
      pins.delete(id);
    }
    for (const { id, at, colour, letter, wait = 0 } of list) {
      if (pins.has(id)) continue;
      const pin = createPin(letter);
      pin.classList.add(`seat-${colour}`);
      const body = pin.querySelector('.body');
      const drop = h('div.drop', body.firstChild);
      drop.style.animationDelay = `${wait}ms`;
      // Small, but it's only a hint at whose it is. The colour says so too.
      body.append(h('div.lean', { 'data-printed': '' }, drop));
      el.append(pin);
      pins.set(id, { el: pin, at: onMap(at) });
    }
  }

  function draw() {
    if (!whole) return;
    if (drawnBorders !== now.borders) {
      paintWorld(whole, { borders: now.borders });
      drawnBorders = now.borders;
    }
    place();
  }

  /** Works out the size again, once its frame has one. */
  function fit() {
    const width = Math.min(el.clientWidth, (el.clientHeight * WIDTH) / HEIGHT);
    if (!width || (whole && whole.width === width)) return;
    whole = { x: (el.clientWidth - width) / 2, y: (el.clientHeight - (width * HEIGHT) / WIDTH) / 2, width };
    drawnBorders = null;
    el.classList.remove('moving');
    if (lit) moveIn();
    draw();
    if (lit) light();
  }

  const resizer = new ResizeObserver(fit);
  resizer.observe(el);

  return {
    show(next) {
      const was = now;
      now = next;
      if (was.answer && !next.answer) clear();
      syncPins(next.pins);
      if (!whole) fit();
      if (!whole) return;
      draw();
      if (next.answer && !lit) reveal(next.answer);
    },
    fit,
    stop() {
      resizer.disconnect();
      cancelAnimationFrame(frameId);
    },
  };
}
