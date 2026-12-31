// The drawing pad on the drawer's phone, and its toolbar.
//
// The pad keeps its own copy of the drawing, so drawing never waits on the network. Each finished
// stroke, undo and clear goes out through onChange for the game to send to the host; load() puts
// back whatever the host has, say after a reconnect.
//
// One finger draws. Two zoom in and move about, for the small details. That only changes what the
// pad shows: the drawing and everyone else's view of it are the same.

import { h } from '../client.js';
import { reducedMotion } from '../ui.js';
import { keepUnder, pinch, settle } from '../zoom.js';
import {
  COLOURS, ERASER, MAX_POINTS, MAX_STROKES, MAX_STROKE_MS, MAX_STROKE_POINTS, PAGE, SIZES,
  drawDecoded, drawStroke, encode, fillPaper, fitPage, pointCount, simplify, sizeCanvas,
} from './sketch.js';

/** How far (page units) a finger has to move before another point is kept. */
const MIN_STEP = 1.5;
/** How far (page units) a simplified line may stray from what was drawn. Too small to see. */
const TOLERANCE = 1.2;
/** How far in it goes. */
const MOST_ZOOM = 4;
const ZOOM_MS = 220;
/** A second finger this soon after the first is a pinch. Any later and it's a palm, which mustn't cost them the line. */
const PINCH_MS = 300;
/** A stroke this long (raw points) is finished and a new one started where it ended, to bound the work. */
const RAW_LIMIT = 4000;

/**
 * createSketchPad(frame, { onChange, onFull }) -> pad
 *   onChange({type: 'stroke', stroke} | {type: 'undo'} | {type: 'clear'})
 *   onFull()   the page can't take any more; undo or clear to carry on
 * pad: { el, setTool({colour, size}), tool(), undo(), clear(), load(strokes), strokes(),
 *        usage(), setEnabled(on), setPaused(on, strokes), listen(fn), destroy() }
 * listen(fn) calls fn() whenever the drawing changes, for things like the undo button.
 */
export function createSketchPad(frame, { onChange = () => {}, onFull = () => {} } = {}) {
  frame.classList.add('sk-frame');
  const page = h('div.sk-page.sk-pad');
  const canvas = h('canvas');
  page.append(canvas);
  frame.append(page);
  const ctx = canvas.getContext('2d');
  // The finished strokes, drawn once. What's on screen is this plus the stroke under the finger.
  const base = document.createElement('canvas');
  const baseCtx = base.getContext('2d');

  let strokes = [];
  let points = 0;
  let tool = { colour: 0, size: 1 };
  let live = null;    // { id, rect, points, start, colour, size }
  let enabled = true;
  let paused = false;
  let side = 0;       // the pad's size, in CSS pixels
  let scale = 0;      // page units to canvas pixels, when it's not zoomed in
  let view = { zoom: 1, x: 0, y: 0 };   // and where the page's corner is from the pad's, in CSS pixels
  const fingers = new Map();            // pointer id -> {x, y}, from the pad's corner
  let moving = false; // from when a second finger lands until they've all gone
  let easing = 0;
  let stale = false;  // base needs drawing again
  let raf = 0;
  const listeners = new Set();

  const fit = fitPage(frame, page, (next) => {
    const grown = side ? next / side : 1;
    side = next;
    view = { zoom: view.zoom, x: view.x * grown, y: view.y * grown };
    scale = sizeCanvas(canvas, side);
    base.width = canvas.width;
    base.height = canvas.height;
    redrawBase();
    paint();
  });

  /** Runs draw(scale) with the canvas set to whatever part of the page is in view. */
  function inView(to, draw) {
    const px = (scale * PAGE) / side;
    to.save();
    to.translate(view.x * px, view.y * px);
    draw(scale * view.zoom);
    to.restore();
  }

  function redrawBase() {
    stale = false;
    if (!scale) return;
    fillPaper(baseCtx, base.width);
    inView(baseCtx, (zoomed) => strokes.forEach((stroke) => drawStroke(baseCtx, stroke, zoomed)));
  }

  function paint() {
    raf = 0;
    if (!scale) return;
    // The lines are drawn again at each size, not stretched, so they stay sharp.
    if (stale) redrawBase();
    ctx.drawImage(base, 0, 0);
    if (live) inView(ctx, (zoomed) => drawDecoded(ctx, live, zoomed));
  }

  function schedule() {
    if (!raf) raf = requestAnimationFrame(paint);
  }

  function changed() {
    for (const fn of listeners) fn();
  }

  /** Goes to this zoom, with the page as near to there as leaves no gap at its edges. */
  function look(zoom, x, y) {
    view = { zoom, x: settle(x, side * zoom, side), y: settle(y, side * zoom, side) };
    stale = true;
    schedule();
  }

  /** Zooms so that what's under `from` ends up under `to`. */
  function zoomAbout(zoom, from, to = from) {
    const next = Math.max(1, Math.min(MOST_ZOOM, zoom));
    look(next, keepUnder(view.x, from.x, to.x, next / view.zoom), keepUnder(view.y, from.y, to.y, next / view.zoom));
  }

  function stopEasing() {
    cancelAnimationFrame(easing);
    easing = 0;
  }

  /** Back to the whole page. */
  function easeOut() {
    stopEasing();
    if (reducedMotion()) return look(1, 0, 0);
    const from = view;
    let start = 0;
    const step = (now) => {
      start = start || now;
      const t = Math.min(1, (now - start) / ZOOM_MS);
      const left = (1 - t) ** 3;
      easing = t < 1 ? requestAnimationFrame(step) : 0;
      look(1 + (from.zoom - 1) * left, from.x * left, from.y * left);
    };
    easing = requestAnimationFrame(step);
  }

  function local(e) {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function pagePoint(e, rect) {
    const x = ((e.clientX - rect.left - view.x) / (rect.width * view.zoom)) * PAGE;
    const y = ((e.clientY - rect.top - view.y) / (rect.height * view.zoom)) * PAGE;
    return [Math.max(0, Math.min(PAGE, x)), Math.max(0, Math.min(PAGE, y))];
  }

  const isFull = () => strokes.length >= MAX_STROKES || points >= MAX_POINTS;

  function onDown(e) {
    if (!enabled || fingers.size === 2) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    if (live && performance.now() - live.start > PINCH_MS) return;
    try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* the pointer has already gone */ }
    stopEasing();
    fingers.set(e.pointerId, local(e));
    if (fingers.size === 2) {
      // Whatever the first one had started wasn't a line.
      drop();
      moving = true;
    }
    if (moving) return;
    if (isFull()) return onFull();
    const rect = canvas.getBoundingClientRect();
    live = { id: e.pointerId, rect, points: [pagePoint(e, rect)], start: performance.now(), colour: tool.colour, size: tool.size };
    schedule();
  }

  function onMove(e) {
    const was = fingers.get(e.pointerId);
    if (!was) return;
    e.preventDefault();
    if (moving) {
      const now = local(e);
      const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
      fingers.set(e.pointerId, now);
      // One left of the two carries on moving the page.
      if (!other) return look(view.zoom, view.x + now.x - was.x, view.y + now.y - was.y);
      const { ratio, from, to } = pinch(was, now, other);
      return zoomAbout(view.zoom * ratio, from, to);
    }
    if (!live) return;
    // Coalesced events are the in-between positions the browser merged into this one; using them
    // keeps fast curves round.
    const list = (e.getCoalescedEvents && e.getCoalescedEvents()) || [];
    for (const ev of list.length ? list : [e]) {
      const p = pagePoint(ev, live.rect);
      const last = live.points[live.points.length - 1];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= MIN_STEP / view.zoom) live.points.push(p);
    }
    if (live.points.length > RAW_LIMIT) {
      const carry = live;
      commit(carry);
      if (isFull()) {
        drop();
        return onFull();
      }
      live = { ...carry, points: [carry.points[carry.points.length - 1]], start: performance.now() };
    }
    schedule();
  }

  function onUp(e) {
    if (!fingers.delete(e.pointerId)) return;
    if (moving) return letGo();
    const done = live;
    drop();
    if (done) commit(done);
  }

  function onCancel(e) {
    if (!fingers.delete(e.pointerId)) return;
    if (moving) return letGo();
    // The system took the touch (a notification pulled down, say): the stroke wasn't meant.
    drop();
  }

  function letGo() {
    if (fingers.size) return;
    moving = false;
    // Nearly all the way out is all the way out.
    if (view.zoom > 1 && view.zoom < 1.08) easeOut();
  }

  /** The line under the finger, gone. */
  function drop() {
    if (!live) return;
    live = null;
    schedule();
  }

  /** Lets go of everything, wherever the fingers are. */
  function finish() {
    for (const id of fingers.keys()) {
      try { canvas.releasePointerCapture(id); } catch (_) { /* already released */ }
    }
    fingers.clear();
    moving = false;
    drop();
  }

  /** A trackpad's pinch comes as a wheel with Ctrl held. */
  function onWheel(e) {
    if (!enabled || live || moving || (!e.ctrlKey && view.zoom === 1)) return;
    e.preventDefault();
    stopEasing();
    if (e.ctrlKey) zoomAbout(view.zoom * Math.exp(-e.deltaY * 0.01), local(e));
    else look(view.zoom, view.x - e.deltaX, view.y - e.deltaY);
  }

  /** Simplifies what was drawn and adds it as one or more strokes, as much as the page has room for. */
  function commit(drawn) {
    const ms = performance.now() - drawn.start;
    // Finer when it's zoomed in, as that's what it's for. The points are whole numbers, so there's a limit to it.
    const simple = simplify(drawn.points, Math.max(0.5, TOLERANCE / view.zoom));
    // A very long stroke is split so each part stays under the per-stroke limit; each part
    // starts where the last one ended so the line is unbroken.
    const parts = [];
    for (let i = 0; i < simple.length; i += MAX_STROKE_POINTS - 1) {
      parts.push(simple.slice(i, i + MAX_STROKE_POINTS));
      if (i + MAX_STROKE_POINTS >= simple.length) break;
    }
    let full = false;
    for (const part of parts) {
      const room = MAX_POINTS - points;
      if (strokes.length >= MAX_STROKES || room <= 0) {
        full = true;
        break;
      }
      const fitted = part.length > room ? part.slice(0, room) : part;
      if (fitted.length < part.length) full = true;
      const share = Math.min(MAX_STROKE_MS, (ms * fitted.length) / simple.length);
      const stroke = encode(fitted, drawn.colour, drawn.size, share);
      strokes.push(stroke);
      points += pointCount(stroke);
      if (scale) inView(baseCtx, (zoomed) => drawStroke(baseCtx, stroke, zoomed));
      onChange({ type: 'stroke', stroke });
    }
    schedule();
    changed();
    if (full) onFull();
  }

  function recount() {
    points = strokes.reduce((n, s) => n + pointCount(s), 0);
  }

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove, { passive: false });
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onCancel);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  // iOS can still start a long-press or a scroll from a touch, despite touch-action.
  const stopTouch = (e) => e.preventDefault();
  canvas.addEventListener('touchstart', stopTouch, { passive: false });
  canvas.addEventListener('touchmove', stopTouch, { passive: false });

  return {
    el: page,
    setTool(next) {
      tool = { ...tool, ...next };
    },
    tool: () => ({ ...tool }),
    undo() {
      if (live || !strokes.length) return;
      strokes.pop();
      recount();
      redrawBase();
      schedule();
      changed();
      onChange({ type: 'undo' });
    },
    clear() {
      if (!strokes.length) return;
      finish();
      strokes = [];
      points = 0;
      redrawBase();
      schedule();
      changed();
      onChange({ type: 'clear' });
    },
    load(list) {
      finish();
      strokes = list.slice();
      recount();
      redrawBase();
      schedule();
      changed();
    },
    strokes: () => strokes.slice(),
    /** How much of the page's ink has been used, 0 to 1. */
    usage: () => Math.max(points / MAX_POINTS, strokes.length / MAX_STROKES),
    setEnabled(on) {
      if (enabled && !on) {
        finish();
        stopEasing();
        // To look at all of what they've done.
        look(1, 0, 0);
      }
      enabled = on;
      page.classList.toggle('off', !on);
    },
    /** The host turns down whatever reaches it once the game's paused, so go back to what it has. */
    setPaused(on, list) {
      if (on === paused) return;
      paused = on;
      this.load(list);
    },
    listen(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    destroy() {
      finish();
      stopEasing();
      if (raf) cancelAnimationFrame(raf);
      fit.destroy();
      listeners.clear();
      page.remove();
    },
  };
}

const ICONS = {
  eraser: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.5 4.5l4 4-9 9H6.5l-3-3 12-10zM10 18h10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>',
  undo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7L4.5 11.5 9 16M5 11.5h9a5 5 0 010 10h-2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>',
  clear: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>',
};

const COLOUR_NAMES = ['Black', 'Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Brown'];
const SIZE_NAMES = ['Thin', 'Medium', 'Thick'];

/**
 * The pad's controls: colours on one row; eraser, line widths, undo and clear on the next.
 * Clear asks for a second tap, since there's no getting a drawing back.
 * createToolbar(pad) -> { el, destroy() }
 */
export function createToolbar(pad) {
  const icon = (name) => {
    const span = h('span.sk-icon');
    span.innerHTML = ICONS[name];
    return span;
  };

  const swatches = COLOURS.slice(0, ERASER).map((colour, i) =>
    h('button.sk-swatch', { type: 'button', 'aria-label': COLOUR_NAMES[i], style: `--ink: ${colour}`, onclick: () => pick({ colour: i }) }));
  const eraser = h('button.sk-tool', { type: 'button', 'aria-label': 'Eraser', onclick: () => pick({ colour: ERASER }) }, icon('eraser'));
  const sizes = SIZES.map((size, i) =>
    h('button.sk-tool.sk-size', { type: 'button', 'aria-label': SIZE_NAMES[i], onclick: () => pick({ size: i }) },
      h('span.sk-dot', { style: `--d: ${[5, 10, 18][i]}px` })));
  const undo = h('button.sk-tool', { type: 'button', 'aria-label': 'Undo', onclick: () => pad.undo() }, icon('undo'));
  const clear = h('button.sk-tool.sk-clear', { type: 'button', 'aria-label': 'Clear the page', onclick: onClear }, icon('clear'));

  let armed = 0;
  function onClear() {
    if (armed) {
      disarm();
      pad.clear();
      return;
    }
    clear.classList.add('armed');
    clear.setAttribute('aria-label', 'Tap again to clear');
    armed = setTimeout(disarm, 2500);
  }
  function disarm() {
    clearTimeout(armed);
    armed = 0;
    clear.classList.remove('armed');
    clear.setAttribute('aria-label', 'Clear the page');
  }

  function pick(next) {
    pad.setTool(next);
    render();
  }

  function render() {
    const { colour, size } = pad.tool();
    swatches.forEach((b, i) => b.classList.toggle('on', i === colour));
    eraser.classList.toggle('on', colour === ERASER);
    sizes.forEach((b, i) => b.classList.toggle('on', i === size));
    // The size dots take the ink colour, so you can see what you'll get. Black ink would vanish
    // against the dark toolbar, so it and the eraser show in the text colour.
    const ink = colour === ERASER || colour === 0 ? 'var(--text)' : COLOURS[colour];
    sizes.forEach((b) => b.style.setProperty('--ink', ink));
    const empty = !pad.strokes().length;
    undo.disabled = empty;
    clear.disabled = empty;
    if (empty) disarm();
  }

  const el = h('div.sk-tools',
    h('div.sk-row.sk-colours', swatches),
    h('div.sk-row', eraser, h('div.sk-gap'), sizes, h('div.sk-gap'), undo, clear));
  const stop = pad.listen(render);
  render();

  return {
    el,
    destroy() {
      stop();
      disarm();
      el.remove();
    },
  };
}
