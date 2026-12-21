// The drawing pad on the drawer's phone, and its toolbar.
//
// The pad keeps its own copy of the drawing, so drawing never waits on the network. Each finished
// stroke, undo and clear goes out through onChange for the game to send to the host; load() puts
// back whatever the host has, say after a reconnect.

import { h } from '../client.js';
import {
  COLOURS, ERASER, MAX_POINTS, MAX_STROKES, MAX_STROKE_MS, MAX_STROKE_POINTS, PAGE, SIZES,
  drawDecoded, drawStroke, encode, fillPaper, fitPage, pointCount, simplify, sizeCanvas,
} from './sketch.js';

/** How far (page units) a finger has to move before another point is kept. */
const MIN_STEP = 1.5;
/** How far (page units) a simplified line may stray from what was drawn. Too small to see. */
const TOLERANCE = 1.2;
/** A stroke this long (raw points) is finished and a new one started where it ended, to bound the work. */
const RAW_LIMIT = 4000;

/**
 * createSketchPad(frame, { onChange, onFull }) -> pad
 *   onChange({type: 'stroke', stroke} | {type: 'undo'} | {type: 'clear'})
 *   onFull()   the page can't take any more; undo or clear to carry on
 * pad: { el, setTool({colour, size}), tool(), undo(), clear(), load(strokes), strokes(),
 *        usage(), setEnabled(on), listen(fn), destroy() }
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
  let scale = 0;
  let raf = 0;
  const listeners = new Set();

  const fit = fitPage(frame, page, (side) => {
    scale = sizeCanvas(canvas, side);
    base.width = canvas.width;
    base.height = canvas.height;
    redrawBase();
    paint();
  });

  function redrawBase() {
    if (!scale) return;
    fillPaper(baseCtx, base.width);
    for (const stroke of strokes) drawStroke(baseCtx, stroke, scale);
  }

  function paint() {
    raf = 0;
    if (!scale) return;
    ctx.drawImage(base, 0, 0);
    if (live) drawDecoded(ctx, live, scale);
  }

  function schedule() {
    if (!raf) raf = requestAnimationFrame(paint);
  }

  function changed() {
    for (const fn of listeners) fn();
  }

  function pagePoint(e, rect) {
    const x = ((e.clientX - rect.left) / rect.width) * PAGE;
    const y = ((e.clientY - rect.top) / rect.height) * PAGE;
    return [Math.max(0, Math.min(PAGE, x)), Math.max(0, Math.min(PAGE, y))];
  }

  const isFull = () => strokes.length >= MAX_STROKES || points >= MAX_POINTS;

  function onDown(e) {
    if (!enabled || live) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    if (isFull()) return onFull();
    try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* the pointer has already gone */ }
    const rect = canvas.getBoundingClientRect();
    live = { id: e.pointerId, rect, points: [pagePoint(e, rect)], start: performance.now(), colour: tool.colour, size: tool.size };
    schedule();
  }

  function onMove(e) {
    if (!live || e.pointerId !== live.id) return;
    e.preventDefault();
    // Coalesced events are the in-between positions the browser merged into this one; using them
    // keeps fast curves round.
    const list = (e.getCoalescedEvents && e.getCoalescedEvents()) || [];
    for (const ev of list.length ? list : [e]) {
      const p = pagePoint(ev, live.rect);
      const last = live.points[live.points.length - 1];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= MIN_STEP) live.points.push(p);
    }
    if (live.points.length > RAW_LIMIT) {
      const carry = live;
      commit(carry);
      if (isFull()) {
        finish();
        return onFull();
      }
      live = { ...carry, points: [carry.points[carry.points.length - 1]], start: performance.now() };
    }
    schedule();
  }

  function onUp(e) {
    if (!live || e.pointerId !== live.id) return;
    const done = live;
    finish();
    commit(done);
  }

  function onCancel(e) {
    // The system took the touch (a notification pulled down, say): the stroke wasn't meant.
    if (live && e.pointerId === live.id) finish();
  }

  function finish() {
    if (!live) return;
    try { canvas.releasePointerCapture(live.id); } catch (_) { /* already released */ }
    live = null;
    schedule();
  }

  /** Simplifies what was drawn and adds it as one or more strokes, as much as the page has room for. */
  function commit(drawn) {
    const ms = performance.now() - drawn.start;
    const simple = simplify(drawn.points, TOLERANCE);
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
      if (scale) drawStroke(baseCtx, stroke, scale);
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
      enabled = on;
      if (!on) finish();
      page.classList.toggle('off', !on);
    },
    listen(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    destroy() {
      finish();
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
