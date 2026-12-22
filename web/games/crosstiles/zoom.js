// Zooming and moving round the board with fingers: pinch to zoom, drag to move, both at once with
// two fingers. A mouse drags too, and a trackpad or wheel moves (pinch, or hold Ctrl, to zoom).
//
// The board is laid out once at the size that fits and then moved with a transform. The browser's
// own scrolling can't do this: it only moves one way per finger, and it takes the touches away
// from the page as soon as it starts.

const THRESHOLD = 8;    // px a finger moves before it's a drag and not a tap
const MOST = 3;
const FOOT = 56;        // room below a zoomed board, so its corner can come out from under the button
const GLIDE = 0.996;    // how much speed is left after each ms once you let go

/**
 * Where the board can sit along one side: centred while it fits, and otherwise never leaving a gap
 * at either end. `at` is where its edge would like to be.
 */
export function settle(at, board, space) {
  return board <= space ? (space - board) / 2 : Math.min(0, Math.max(space - board, at));
}

/** Where the board's edge has to go for the spot under `from` to end up under `to`. */
export function keepUnder(edge, from, to, ratio) {
  return to - (from - edge) * ratio;
}

/**
 * createZoom(wrap, el, handlers) -> what moves `el` about inside `wrap`.
 * handlers:
 *   canMove(target)  -> false if a finger there is for something else, like dragging a tile
 *   busy()           -> true while a tile is in someone's hand, when other fingers are ignored
 *   pinching()       -> a second finger has come down, so whatever the first one was doing is off
 *   changed()        -> it's gone from fitting to zoomed in, or back
 */
export function createZoom(wrap, el, handlers) {
  let base = 0;              // the board's size when it all fits
  let scale = 1;
  let x = 0;
  let y = 0;
  const fingers = new Map(); // pointer id -> {x, y}, inside wrap
  let from = null;           // where a single finger went down, until it has moved far enough
  let moving = false;        // under someone's fingers, or gliding on after them
  let moved = false;         // this touch moved the board, so it isn't also a tap
  let speed = null;          // {x, y, t} in px per ms
  let gliding = 0;
  let zoomed = false;

  // On the wrapper, as the board's own classes are written afresh with every update.
  const ease = (on) => wrap.classList.toggle('easing', on);

  el.style.transformOrigin = '0 0';

  const local = (e) => {
    const box = wrap.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  const middle = () => ({ x: wrap.clientWidth / 2, y: wrap.clientHeight / 2 });

  function draw() {
    x = settle(x, base * scale, wrap.clientWidth);
    y = settle(y, base * scale + Math.min(FOOT, base * (scale - 1)), wrap.clientHeight);
    el.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    if (zoomed === scale > 1) return;
    zoomed = !zoomed;
    handlers.changed();
  }

  /** Works out the size again. Called whenever the space for the board might have changed. */
  function fit() {
    const size = Math.floor(Math.min(wrap.clientWidth, wrap.clientHeight));
    if (size <= 0) return;
    if (size !== base) {
      ease(false);
      // Keep looking at the same part of the board, say when the phone's turned round.
      if (base) { x *= size / base; y *= size / base; }
      base = size;
      el.style.width = `${size}px`;
      el.style.height = `${size}px`;
    }
    draw();
  }

  /** Zooms so that what's under `a` ends up under `b`. */
  function zoomFrom(to, a, b = a) {
    const next = Math.min(MOST, Math.max(1, to));
    x = keepUnder(x, a.x, b.x, next / scale);
    y = keepUnder(y, a.y, b.y, next / scale);
    scale = next;
    draw();
  }

  function easeTo(to, a, b) {
    ease(true);
    zoomFrom(to, a, b);
  }

  /** The middle of these squares, as things stand. */
  function spot(cells) {
    const at = cells.map((cell) => ({ x: cell.offsetLeft + cell.offsetWidth / 2, y: cell.offsetTop + cell.offsetHeight / 2 }));
    const mid = (k) => (Math.min(...at.map((p) => p[k])) + Math.max(...at.map((p) => p[k]))) / 2;
    return { x: x + mid('x') * scale, y: y + mid('y') * scale };
  }

  /** Takes over from whatever's still moving, from where it's got to on screen. */
  function grab() {
    stopGliding();
    if (moving) return;
    if (base && wrap.classList.contains('easing')) {
      const box = el.getBoundingClientRect();
      const outer = wrap.getBoundingClientRect();
      scale = Math.min(MOST, Math.max(1, box.width / base));
      x = box.left - outer.left;
      y = box.top - outer.top;
    }
    ease(false);
    moving = true;
    moved = true;
    wrap.classList.add('moving');
    draw();
  }

  function letGo() {
    moving = false;
    wrap.classList.remove('moving');
    // Nearly all the way out is all the way out.
    if (scale > 1 && scale < 1.08) easeTo(1, middle());
  }

  function stopGliding() {
    if (!gliding) return;
    cancelAnimationFrame(gliding);
    gliding = 0;
    letGo();
  }

  function glide() {
    let last = performance.now();
    const step = (now) => {
      const ms = Math.min(32, now - last);
      last = now;
      x += speed.x * ms;
      y += speed.y * ms;
      draw();
      speed.x *= GLIDE ** ms;
      speed.y *= GLIDE ** ms;
      if (Math.hypot(speed.x, speed.y) > 0.03) gliding = requestAnimationFrame(step);
      else stopGliding();
    };
    gliding = requestAnimationFrame(step);
  }

  function onDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (handlers.busy()) return;
    stopGliding();
    if (!fingers.size) moved = false;
    if (fingers.size === 2) return;
    const at = local(e);
    fingers.set(e.pointerId, at);
    if (fingers.size === 2) {
      from = null;
      handlers.pinching();
      grab();
    } else {
      from = scale > 1 && handlers.canMove(e.target) ? at : null;
    }
  }

  function onMove(e) {
    const was = fingers.get(e.pointerId);
    if (!was) return;
    const now = local(e);
    if (fingers.size === 2) {
      const other = [...fingers.entries()].find(([id]) => id !== e.pointerId)[1];
      const apart = (p) => Math.max(20, Math.hypot(p.x - other.x, p.y - other.y));
      const between = (p) => ({ x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 });
      zoomFrom(scale * apart(now) / apart(was), between(was), between(now));
      fingers.set(e.pointerId, now);
      return;
    }
    fingers.set(e.pointerId, now);
    if (!moving) {
      if (!from || Math.hypot(now.x - from.x, now.y - from.y) < THRESHOLD) return;
      grab();
      speed = { x: 0, y: 0, t: e.timeStamp };
      return;
    }
    x += now.x - was.x;
    y += now.y - was.y;
    draw();
    const ms = e.timeStamp - speed.t;
    if (ms > 0) {
      // Smoothed, as single moves are too jumpy to go by.
      speed = { x: speed.x * 0.6 + (now.x - was.x) / ms * 0.4, y: speed.y * 0.6 + (now.y - was.y) / ms * 0.4, t: e.timeStamp };
    }
  }

  function onUp(e) {
    if (!fingers.delete(e.pointerId) || !moving) return;
    if (fingers.size) {
      // One finger left of two: it carries on moving the board.
      speed = { x: 0, y: 0, t: e.timeStamp };
      return;
    }
    // A finger that stopped before lifting isn't a flick.
    if (e.type === 'pointerup' && scale > 1 && e.timeStamp - speed.t < 60 && Math.hypot(speed.x, speed.y) > 0.1) glide();
    else letGo();
  }

  function onClick(e) {
    if (!moved) return;
    e.stopPropagation();
    e.preventDefault();
  }

  function onWheel(e) {
    if (!e.ctrlKey && scale === 1) return;
    e.preventDefault();
    if (handlers.busy() || moving) return;
    ease(false);
    if (e.ctrlKey) {
      zoomFrom(scale * Math.exp(-e.deltaY * 0.01), local(e));
    } else {
      x -= e.deltaX;
      y -= e.deltaY;
      draw();
    }
  }

  wrap.addEventListener('pointerdown', onDown);
  wrap.addEventListener('click', onClick, true);
  wrap.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);

  return {
    fit,
    get zoomed() { return zoomed; },
    get moving() { return moving; },
    /** Zooms in on a square without it moving from under your finger, as far as the edges allow. */
    into(cell, to) {
      stopGliding();
      easeTo(to, spot([cell]));
    },
    /** Zooms in with these squares in the middle. */
    centreOn(cells, to) {
      stopGliding();
      easeTo(to, cells.length ? spot(cells) : middle(), middle());
    },
    out() {
      stopGliding();
      if (zoomed) easeTo(1, middle());
    },
    /** Moves just far enough to have all of a square in view. */
    show(cell) {
      stopGliding();
      ease(true);
      const [w, h] = [cell.offsetWidth * scale, cell.offsetHeight * scale];
      const at = spot([cell]);
      x += Math.max(0, w - at.x) - Math.max(0, at.x + w - wrap.clientWidth);
      y += Math.max(0, h - at.y) - Math.max(0, at.y + h - wrap.clientHeight);
      draw();
    },
    /** Moves by this much, and says whether there was anywhere to go. */
    moveBy(dx, dy) {
      ease(false);
      const [wasX, wasY] = [x, y];
      x += dx;
      y += dy;
      draw();
      return x !== wasX || y !== wasY;
    },
    destroy() {
      stopGliding();
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    },
  };
}
