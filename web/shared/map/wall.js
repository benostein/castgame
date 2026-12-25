// The world map on the TV: everyone's pins landing on it, then the answer from close up with the land round it
// lit. It's for looking at, so nothing on it can be moved. The one on a phone is map.js.
//
// An old Chromecast takes too long to draw the land for it to be drawn on the way in. So there are two of it, the
// whole world and the close one, each drawn once: the first is stretched as the other comes up over it.

import { h } from '../client.js';
import { reducedMotion, replay } from '../ui.js';
import { answerOn, createPainter, grownAt, LIGHTS_MS } from './draw.js';
import { createPin } from './map.js';
import { HEIGHT, onMap, wayTo, WIDTH } from './projection.js';

const MOST = 6;          // how far in it goes
const ROOM = 0.86;       // how much of the screen what it's showing takes up
const NEARBY = 2.5;      // how many times further than the light goes a pin can be and still be worth fitting in
const WORTH_IT = 1.2;    // any closer than this and it moves in
const HEAD = 0.62;       // how wide a pin's head is, compared with how tall the pin is
const UPRIGHT = 24;      // degrees between two that would cover each other, and the most the outside ones lean
const FLATTEST = 70;
const LABEL_ROOM = 1.5;  // how much room there is for what's at the end of a way, in times how tall it is

/** Moving in on the answer. The light waits for it. */
export const ZOOM_MS = 900;
/** Then, if there are ways to go, how long until it's got to the end of the longest. */
export const GOING_MS = 1500;

/** How far along each way it's got, from 0 to 1, `ms` after setting off. It's as fast along them all, so the nearest is there first. */
export function goneAlong(kms, ms) {
  const part = Math.min(1, Math.max(0, ms / GOING_MS));
  const gone = Math.max(...kms) * (part < 0.5 ? 2 * part ** 2 : 1 - 2 * (1 - part) ** 2);
  return kms.map((km) => Math.min(1, gone / km));
}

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
 * createWallMap(frame) -> { show({ borders, pins, answer, spot, ways }), fit(), stop() }
 *   pins    [{id, at, colour, letter, wait}]: each lands after `wait` ms, once. A place is [longitude, latitude]
 *   answer  null until it's time, then {at | country, far} as in map.js, and it moves in
 *   spot    somewhere to mark, without lighting anything up or moving in on it
 *   ways    null until it's time, then [{to, name, km, best}]: lines from the spot to each, with what's at the end
 *           and how far it is once they get there. It moves in to fit them
 */
export function createWallMap(frame) {
  const canvases = [h('canvas'), h('canvas')];
  const [paintWorld, paintClose] = canvases.map(createPainter);
  const spot = h('div.map-spot', { hidden: true }, h('div'));
  const lines = h('canvas');
  const el = h('div.map-wall.tv-pins', canvases, lines, spot);
  el.style.setProperty('--zoom', `${ZOOM_MS}ms`);
  frame.append(el);

  let now = { borders: true, pins: [], answer: null };
  let whole = null;        // where the map is with all of it showing
  let close = null;        // and once it's moved in, or null if it hasn't
  let lit = null;          // from answerOn
  let spotAt = null;
  let began = 0;           // when the answer came up
  let going = null;        // the ways, once they're wanted: [{points, name, km, best, end}]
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

  /** Where the map goes to fit all the ways in, with room over and under them for what's at the ends. */
  function allTheWay() {
    const points = going.flatMap((way) => way.points);
    const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
    const box = { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
    const room = going[0].end.offsetHeight * LABEL_ROOM;
    const view = closeUp(box, whole, el.clientWidth, el.clientHeight - 2 * room);
    return { ...view, y: view.y + room };
  }

  function moveIn() {
    const view = going ? allTheWay() : closeUp(worthSeeing(), whole, el.clientWidth, el.clientHeight, pinHeight());
    close = view.width > whole.width * WORTH_IT ? view : null;
    if (!close) return;
    // It starts out as small as the other one is, right behind it.
    paintClose(close, { borders: now.borders });
    const by = whole.width / close.width;
    el.classList.remove('moving');
    canvases[1].style.transform = `translate(${whole.x - close.x * by}px, ${whole.y - close.y * by}px) scale(${by})`;
    void el.offsetWidth;
  }

  /** Puts the spot down where it goes on the map as it is now. */
  function land(at) {
    spotAt = onMap(at);
    const { x, y } = on(close || whole, spotAt);
    spot.style.transition = 'none';
    spot.style.transform = `translate(${x}px, ${y}px)`;
    spot.hidden = false;
    replay(spot, 'landed');
    spot.style.transition = '';
  }

  /** What's at the end of each way: past it, so it isn't on top of the line, unless they'd be on top of each other. Never off the edge. */
  function placeEnds() {
    const view = close || whole;
    const ends = going.map((way) => on(view, way.points[way.points.length - 1]));
    const highest = Math.min(...ends.map((p) => p.y));
    const boxes = (isOver) => going.map((way, i) => {
      const [wide, tall] = [way.end.offsetWidth, way.end.offsetHeight];
      return {
        x: Math.max(0, Math.min(el.clientWidth - wide, ends[i].x - wide / 2)),
        y: Math.max(0, Math.min(el.clientHeight - tall, ends[i].y + (isOver(way, i) ? -tall * 1.5 : tall * 0.5))),
        wide, tall,
      };
    });
    const comesUp = ({ points }) => points[points.length - 1].y < points[Math.floor(points.length * 0.85)].y;
    let at = boxes(comesUp);
    const [a, b] = at;
    if (b && Math.abs(a.y - b.y) < a.tall && a.x < b.x + b.wide && b.x < a.x + a.wide) at = boxes((_, i) => ends[i].y === highest);
    at.forEach(({ x, y }, i) => { going[i].end.style.transform = `translate(${x}px, ${y}px)`; });
  }

  function drawWays() {
    cancelAnimationFrame(frameId);
    const since = reducedMotion() ? Infinity : performance.now() - began - ZOOM_MS;
    const sharp = window.devicePixelRatio || 1;
    [lines.width, lines.height] = [el.clientWidth * sharp, el.clientHeight * sharp];
    const ctx = lines.getContext('2d');
    ctx.scale(sharp, sharp);
    [ctx.lineCap, ctx.lineJoin] = ['round', 'round'];
    const view = close || whole;
    const wide = el.clientHeight / 110;
    const done = since >= GOING_MS;
    const parts = goneAlong(going.map((way) => way.km), since);
    // The nearest last, so it's on top if they go the same way.
    for (const way of [...going].sort((a, b) => b.km - a.km)) {
      const { points, best, end } = way;
      const part = parts[going.indexOf(way)];
      // The last bit goes only as far as it's got, or it moves in jerks.
      const to = part * (points.length - 1);
      const [last, next] = [points[Math.floor(to)], points[Math.ceil(to)]];
      const tip = { x: last.x + (next.x - last.x) * (to % 1), y: last.y + (next.y - last.y) * (to % 1) };
      ctx.beginPath();
      for (const p of [...points.slice(0, Math.floor(to) + 1), tip]) {
        const { x, y } = on(view, p);
        ctx.lineTo(x, y);
      }
      for (const [colour, width] of [['#000', wide * 2.2], [done && !best ? '#8b909c' : '#fff', wide]]) {
        ctx.strokeStyle = colour;
        ctx.lineWidth = width;
        if (since > 0) ctx.stroke();
      }
      if (part === 1) {
        const { x, y } = on(view, points[points.length - 1]);
        for (const [colour, size] of [['#000', wide * 2.4], [done && !best ? '#8b909c' : '#fff', wide * 1.6]]) {
          ctx.fillStyle = colour;
          ctx.beginPath();
          ctx.arc(x, y, size, 0, 2 * Math.PI);
          ctx.fill();
        }
      }
      end.classList.toggle('there', part === 1);
      end.classList.toggle('best', done && best);
    }
    if (!done) frameId = requestAnimationFrame(drawWays);
  }

  function setOff(ways) {
    going = ways.map(({ to, name, km, best }) => {
      const end = h('div.map-end', h('b', name), h('span', `${km.toLocaleString('en-GB')} km`));
      el.append(end);
      return { points: wayTo(now.spot, to), km, best, end };
    });
    moveIn();
    el.classList.add('moving');
    began = performance.now();
    place();
    placeEnds();
    drawWays();
  }

  function reveal(answer) {
    if (answer.at) land(answer.at);
    lit = answerOn({ at: answer.at ? spotAt : null, country: answer.country, far: answer.far });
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
    going?.forEach(({ end }) => end.remove());
    lines.width = 0;
    [close, lit, spotAt, going] = [null, null, null, null];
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
    if (lit || going) moveIn();
    draw();
    if (lit) light();
    if (going) {
      placeEnds();
      drawWays();
    }
  }

  const resizer = new ResizeObserver(fit);
  resizer.observe(el);

  return {
    show(next) {
      const was = now;
      now = next;
      if ((was.answer && !next.answer) || (was.spot && !next.spot)) clear();
      syncPins(next.pins);
      if (!whole) fit();
      if (!whole) return;
      draw();
      if (next.answer && !lit) reveal(next.answer);
      if (next.spot && !spotAt) land(next.spot);
      if (next.ways && !going) setOff(next.ways);
    },
    fit,
    stop() {
      resizer.disconnect();
      cancelAnimationFrame(frameId);
    },
  };
}
