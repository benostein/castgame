// Dragging tiles or cards with a finger or a mouse. A press only turns into a drag once it has moved a
// few pixels, so taps still work as taps. Once it's a drag the pointer is captured by `root`,
// which outlives every re-render, so the tiles can be redrawn under the finger mid-drag.
//
// On a touch screen the dragged tile floats a little above the finger, so you can see it and
// the square it's over. `point` passed to the callbacks is the finger (x, y) and the middle of
// the floating tile (gx, gy).

import { reducedMotion } from './ui.js';

const THRESHOLD = 8;
const LIFT = 40;
const HOME_MS = 180;

/**
 * createDrag(root, handlers) -> { cancel(), destroy() }
 * handlers:
 *   pick(target)        -> a source to drag, or null if a press there shouldn't drag
 *   start(source)
 *   ghost(source)       -> { el, width, height }: what follows the finger, and its size in px
 *   move(point)         -> how much to scale the ghost by
 *   frame(point)        -> true if it scrolled something, so the target needs working out again
 *   drop(point)
 *   end()               -> after a drop or a cancel
 *   home(source)        -> where it is now if it's staying with whoever dragged it, for it to glide back to
 */
export function createDrag(root, handlers) {
  let press = null;    // {id, x, y, source, touch}
  let gliding = null;  // finishes the last one's way home
  let active = null;   // {id, source, holder, face, width, height, lift, x, y, raf}
  let blockClickUntil = 0;

  const point = () => ({ x: active.x, y: active.y, gx: active.x, gy: active.y - active.lift });

  function onDown(e) {
    if (press || active) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const source = handlers.pick(e.target);
    if (source) press = { id: e.pointerId, x: e.clientX, y: e.clientY, source, touch: e.pointerType !== 'mouse' };
  }

  function onMove(e) {
    if (active) {
      if (e.pointerId !== active.id) return;
      e.preventDefault();
      active.x = e.clientX;
      active.y = e.clientY;
      return place();
    }
    if (!press || e.pointerId !== press.id) return;
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < THRESHOLD) return;
    begin(e);
  }

  function begin(e) {
    const { source, touch } = press;
    press = null;
    gliding?.();
    try { root.setPointerCapture(e.pointerId); } catch (_) { /* the pointer has already gone */ }
    handlers.start(source);
    const { el, width, height } = handlers.ghost(source);
    const holder = document.createElement('div');
    holder.className = 'drag-holder';
    holder.style.width = `${width}px`;
    holder.style.height = `${height}px`;
    holder.append(el);
    document.body.append(holder);
    active = { id: e.pointerId, source, holder, face: el, width, height, lift: touch ? LIFT : 0, x: e.clientX, y: e.clientY, raf: 0 };
    place();
    const loop = () => {
      if (!active) return;
      if (handlers.frame?.(point())) place();
      active.raf = requestAnimationFrame(loop);
    };
    active.raf = requestAnimationFrame(loop);
  }

  function place() {
    const p = point();
    const scale = handlers.move(p) ?? 1;
    if (!active) return;
    active.holder.style.transform = `translate3d(${p.gx - active.width / 2}px, ${p.gy - active.height / 2}px, 0)`;
    active.face.style.transform = `scale(${scale})`;
  }

  function finish(dropped) {
    if (!active) return;
    const p = point();
    const { source, holder, face, width, height } = active;
    cancelAnimationFrame(active.raf);
    try { root.releasePointerCapture(active.id); } catch (_) { /* already released */ }
    active = null;
    // Some browsers still send a click to whatever the drag started on.
    blockClickUntil = Date.now() + 400;
    if (dropped) handlers.drop(p);
    handlers.end();
    const home = !reducedMotion() && handlers.home?.(source);
    // Nowhere to go if its screen has just been hidden, say because the round's over.
    if (home?.getClientRects().length) glide(holder, face, home, width, height); else holder.remove();
  }

  /** The real one is hidden until this lands on it. Without its transition, so it's measured where it'll end up. */
  function glide(holder, face, home, width, height) {
    home.style.transition = 'none';
    home.style.opacity = '0';
    const box = home.getBoundingClientRect();
    holder.style.transition = `transform ${HOME_MS}ms var(--ease-out)`;
    holder.style.transform = `translate3d(${box.left + (box.width - width) / 2}px, ${box.top + (box.height - height) / 2}px, 0)`;
    face.style.transform = 'none';
    const landed = () => {
      clearTimeout(timer);
      gliding = null;
      home.style.transition = home.style.opacity = '';
      holder.remove();
    };
    const timer = setTimeout(landed, HOME_MS);
    gliding = landed;
  }

  function onUp(e) {
    if (press && e.pointerId === press.id) press = null;
    if (active && e.pointerId === active.id) finish(true);
  }

  function onCancel(e) {
    if (press && e.pointerId === press.id) press = null;
    if (active && e.pointerId === active.id) finish(false);
  }

  function onClick(e) {
    if (Date.now() < blockClickUntil) {
      e.stopPropagation();
      e.preventDefault();
    }
  }

  root.addEventListener('pointerdown', onDown);
  root.addEventListener('click', onClick, true);
  window.addEventListener('pointermove', onMove, { passive: false });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);

  return {
    cancel() {
      press = null;
      finish(false);
    },
    destroy() {
      finish(false);
      gliding?.();
      root.removeEventListener('pointerdown', onDown);
      root.removeEventListener('click', onClick, true);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    },
  };
}
