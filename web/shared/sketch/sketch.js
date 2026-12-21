// Drawings for the drawing games: the stroke format, and drawing strokes to a canvas the same way
// on phones and on the TV.
//
// A drawing is a list of strokes on a square page PAGE units across. Each stroke is a flat list
// of whole numbers:
//
//   [colour, size, ms, x0, y0, dx1, dy1, dx2, dy2, ...]
//
// colour and size index COLOURS and SIZES. ms is how long the stroke took to draw, so the TV can
// replay it at the pace it was drawn. Then comes the first point, and each later point as a step
// from the one before, which keeps the numbers (and the messages) short.
//
// The engine checks the same format and limits in engine/.../sketch/Sketch.kt. Change both together.

export const PAGE = 1000;

export const PAPER = '#f6f3ec';

/** Ink colours, then the eraser, which is just paper-coloured ink. */
export const COLOURS = ['#1d1d1f', '#e5484d', '#f76b15', '#ffc53d', '#30a46c', '#0090ff', '#8e4ec6', '#8d5b3e', PAPER];
export const ERASER = COLOURS.length - 1;

/** Line widths in page units. */
export const SIZES = [6, 16, 44];

export const MAX_STROKES = 300;
export const MAX_POINTS = 2000;
export const MAX_STROKE_POINTS = 1000;
export const MAX_STROKE_MS = 60000;

/** Points from the pad, in page units, to the stroke format. */
export function encode(points, colour, size, ms) {
  const out = [colour, size, Math.max(0, Math.min(MAX_STROKE_MS, Math.round(ms)))];
  let px = 0;
  let py = 0;
  for (let i = 0; i < points.length; i++) {
    const x = clamp(Math.round(points[i][0]));
    const y = clamp(Math.round(points[i][1]));
    // Rounding can land two points on the same spot. Keep the first point regardless, so a tap
    // still makes a dot.
    if (i > 0 && x === px && y === py) continue;
    if (i === 0) out.push(x, y);
    else out.push(x - px, y - py);
    px = x;
    py = y;
  }
  return out;
}

/** The stroke format back to {colour, size, ms, points: [[x, y], ...]}. */
export function decode(stroke) {
  const points = [];
  let x = 0;
  let y = 0;
  for (let i = 3; i + 1 < stroke.length; i += 2) {
    x += stroke[i];
    y += stroke[i + 1];
    points.push([x, y]);
  }
  return { colour: stroke[0], size: stroke[1], ms: stroke[2], points };
}

export function pointCount(stroke) {
  return (stroke.length - 3) >> 1;
}

/**
 * Drops points that don't change the shape by more than `tolerance` page units
 * (Ramer-Douglas-Peucker). Done before sending, so a slow careful line costs no more than a fast one.
 */
export function simplify(points, tolerance) {
  if (points.length < 3) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    let worst = -1;
    let worstDist = tolerance;
    for (let i = first + 1; i < last; i++) {
      const d = distanceToSegment(points[i], points[first], points[last]);
      if (d > worstDist) {
        worst = i;
        worstDist = d;
      }
    }
    if (worst !== -1) {
      keep[worst] = 1;
      stack.push([first, worst], [worst, last]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/**
 * Traces a stroke's points as straight lines. Curves would cut corners once a stroke has been
 * simplified, and the simplified points already follow a curve to within about a pixel.
 */
export function tracePath(ctx, points, scale) {
  ctx.beginPath();
  ctx.moveTo(points[0][0] * scale, points[0][1] * scale);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0] * scale, points[i][1] * scale);
}

/** Draws one decoded stroke. `dash`, if given, draws only the first that many pixels of it. */
export function drawDecoded(ctx, s, scale, dash) {
  if (!s.points.length) return;
  const colour = COLOURS[s.colour] || COLOURS[0];
  const width = (SIZES[s.size] || SIZES[0]) * scale;
  if (s.points.length === 1) {
    // A tap. Safari doesn't draw round caps on a zero-length line, so fill a circle instead.
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.arc(s.points[0][0] * scale, s.points[0][1] * scale, width / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash(dash == null ? [] : [dash, 1e6]);
  tracePath(ctx, s.points, scale);
  ctx.stroke();
  ctx.setLineDash([]);
}

export function drawStroke(ctx, stroke, scale) {
  drawDecoded(ctx, decode(stroke), scale);
}

export function fillPaper(ctx, px) {
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, px, px);
}

/** Length of the straight lines between points, in pixels. Close enough to the curve for pacing a replay. */
export function pathLength(points, scale) {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    len += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }
  return len * scale;
}

/**
 * Keeps a square page fitted inside `frame`: as big as fits, centred. Sized from JS rather than
 * with aspect-ratio, which older Chromecasts and iPhones don't have.
 * Returns { page, side(), destroy() }; onResize(sidePx) runs whenever the size changes.
 */
export function fitPage(frame, page, onResize) {
  let side = 0;
  const measure = () => {
    const next = Math.floor(Math.min(frame.clientWidth, frame.clientHeight));
    if (next === side || next <= 0) return;
    side = next;
    page.style.width = `${side}px`;
    page.style.height = `${side}px`;
    onResize(side);
  };
  let observer = null;
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(measure);
    observer.observe(frame);
  }
  window.addEventListener('resize', measure);
  requestAnimationFrame(measure);
  measure();
  return {
    side: () => side,
    destroy() {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    },
  };
}

/**
 * Sizes a canvas for crisp lines at `side` CSS pixels. Returns the scale from page units to
 * canvas pixels.
 */
export function sizeCanvas(canvas, side) {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const px = Math.round(side * dpr);
  canvas.width = px;
  canvas.height = px;
  canvas.style.width = `${side}px`;
  canvas.style.height = `${side}px`;
  return px / PAGE;
}

/**
 * A drawing that's only shown, like on the TV. New strokes are replayed at the pace they were
 * drawn (faster if they're piling up); anything else, like an undo or a clear, is redrawn at once.
 *
 * createSketchView(frame) -> { el, show(strokes, {animate}), destroy() }
 * `frame` is the box the page should fit in; the view adds its own elements to it.
 */
export function createSketchView(frame) {
  frame.classList.add('sk-frame');
  const page = document.createElement('div');
  page.className = 'sk-page';
  const canvas = document.createElement('canvas');
  page.append(canvas);
  frame.append(page);
  const ctx = canvas.getContext('2d');

  // Strokes already drawn onto `base`, which holds the finished drawing so far. The visible
  // canvas is `base` plus whichever stroke is being replayed, so a replay never draws a line
  // over itself (that would thicken its soft edges).
  const base = document.createElement('canvas');
  const baseCtx = base.getContext('2d');
  let drawn = [];     // strokes on base
  let queue = [];     // strokes waiting to be replayed, in order
  let current = null; // { stroke, s, length, duration, start }
  let scale = 0;
  let raf = 0;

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
    for (const stroke of drawn) drawStroke(baseCtx, stroke, scale);
  }

  function paint(dash) {
    if (!scale) return;
    ctx.drawImage(base, 0, 0);
    if (current && dash != null) drawDecoded(ctx, current.s, scale, dash);
  }

  function settle(stroke) {
    drawn.push(stroke);
    if (scale) drawStroke(baseCtx, stroke, scale);
  }

  function startNext(now) {
    // Coming back to a page that was in the background, or opening it mid-drawing, leaves a
    // backlog. Replaying all of it would keep this screen behind everyone else's, so draw all
    // but the last couple at once.
    while (queue.length > 2) settle(queue.shift());
    const stroke = queue.shift();
    if (!stroke) {
      current = null;
      return;
    }
    const s = decode(stroke);
    // Catch up when strokes arrive faster than they replay, rather than falling further behind.
    const hurry = 1 + queue.length;
    const duration = Math.min(Math.max(s.ms, 120), 1500) / hurry;
    current = { stroke, s, length: pathLength(s.points, 1), duration, start: now };
  }

  function frameLoop(now) {
    raf = 0;
    if (!current) startNext(now);
    while (current) {
      const t = (now - current.start) / current.duration;
      if (t < 1) {
        // Dash lengths are in canvas pixels; page units times scale.
        paint(current.s.points.length === 1 ? null : t * current.length * scale);
        raf = requestAnimationFrame(frameLoop);
        return;
      }
      settle(current.stroke);
      const finishedAt = current.start + current.duration;
      startNext(Math.max(finishedAt, now - 50));
    }
    paint();
  }

  function show(strokes, { animate = true } = {}) {
    // Every update carries the whole drawing. If it's what we have plus more, replay the rest.
    const known = drawn.concat(current ? [current.stroke] : [], queue);
    const grows = animate && known.length <= strokes.length && known.every((s, i) => sameStroke(s, strokes[i]));
    if (grows) {
      const extra = strokes.slice(known.length);
      if (extra.length) {
        queue.push(...extra);
        if (!raf) raf = requestAnimationFrame(frameLoop);
      }
      return;
    }
    // Undo, clear, a different drawing, or no animation wanted: draw it as it is now.
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    queue = [];
    current = null;
    drawn = strokes.slice();
    redrawBase();
    paint();
  }

  return {
    el: page,
    show,
    destroy() {
      if (raf) cancelAnimationFrame(raf);
      fit.destroy();
      page.remove();
    },
  };
}

export function sameStroke(a, b) {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function clamp(v) {
  return v < 0 ? 0 : v > PAGE ? PAGE : v;
}

function distanceToSegment(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}
