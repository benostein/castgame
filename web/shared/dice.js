// Dice, for any game that rolls them, on a phone or the TV.
//
// The host's phone decides how they land. This throws them (throw.js has how that goes) and they come to
// rest showing it. One die is 1em across, so set font-size on `el` to size them.
//
// In the air each is drawn afresh for every frame, on a small canvas of its own (cube.js). At rest it's only
// a square with pips on, and there's nothing going on.

import { h } from './client.js';
import { addStyle, reducedMotion } from './ui.js';
import { drawDie, REACH, then, turned } from './cube.js';
import { DROP, flight, landsAfter, PICK_UP_MS } from './throw.js';

/** How much bigger a die looks for each die it's off the table, as it's nearer to you. */
const NEARER = 0.24;
const HOP_MS = 620;
/** The dice come from one hand, but not from the very same spot in it. In dice, either way. */
const HANDFUL = 0.7;
/** Between one die jumping for joy and the next. */
const HOP_GAP_MS = 75;
/** How big the canvas is, in dice. The stylesheet has the same. */
const CANVAS = 1.5;
/** In the shade, against the cream of the rest. */
const DARK = [150, 140, 122];
/** Drawn a little finer than it's shown, as it's bigger in the air. */
const FINER = 1.2;
/** A busy phone can start a throw late, and stopping one before it's done would snap the last die flat. */
const SPARE_MS = 60;

/** A number to show on each side of a die with `n` on the front: front, back, left, right, up and down. Opposite sides add up to seven. */
export function sidesOf(n, random = Math.random) {
  const others = [1, 2, 3].filter((low) => low !== n && low !== 7 - n).map((low) => (random() < 0.5 ? low : 7 - low));
  if (random() < 0.5) others.reverse();
  return [n, 7 - n, others[0], 7 - others[0], others[1], 7 - others[1]];
}

/**
 * A row of `count` dice. `onTap(i)` makes them buttons, and `onLanded()` is called when a throw is over.
 *
 *   show(values, { kept, thrown, canTap })
 *     values   what each shows, 1 to 6, or an empty list for dice that haven't been rolled
 *     kept     the places of any to mark
 *     thrown   the places of the ones to throw, the first time these values are shown. Any that are down
 *              already are picked up first
 *     canTap   whether they're to be tapped right now
 *   pickUp(places)   picks them up ahead of a throw, so a tap is felt before there's an answer
 *   putBack()        there wasn't one, so down they go again
 *   rolling()        true until they've all landed
 *   cheer()          they jump for joy, one after the other
 */
export function createDice({ count = 5, onTap, onLanded } = {}) {
  addStyle(new URL('./dice.css', import.meta.url));
  const dice = Array.from({ length: count }, (_, i) => {
    const face = h('span.face');
    const canvas = h('canvas');
    const hold = h('span.hold', face, canvas);
    const el = h(onTap ? 'button.die.blank' : 'div.die.blank', onTap && { type: 'button', onclick: () => onTap(i) }, h('span.place'), hold);
    return { el, hold, face, canvas, moving: [], flying: null };
  });
  const el = h('div.dice', dice.map((die) => die.el));
  let values = [];
  let options = {};
  let inHand = new Map();   // the place of each die picked up -> when it's out of sight
  let inAir = false;
  let timers = [];
  let frame = 0;

  const later = (ms, act) => timers.push(setTimeout(act, ms));

  /** Fades or moves one as a whole, in place of anything it was doing. */
  function move(die, frames, timing) {
    die.moving.forEach((animation) => animation.cancel());
    die.moving = frames ? [die.hold.animate(frames, timing)] : [];
  }

  /** Back to a flat die at rest, or an empty place. */
  function rest(die, n) {
    move(die);
    die.flying = null;
    die.el.classList.remove('flying');
    die.el.classList.toggle('blank', !n);
    die.face.className = `face f${n || 0}`;
  }

  /**
   * Draws one for as long as it's in the air. `at(ms)` is where it is by then: { x, y, near, turn }, with
   * how far it is from its place in dice, how big it looks, and which way it's turned.
   */
  function launch(die, n, from, at) {
    const { fontSize } = getComputedStyle(die.el);
    const size = parseFloat(fontSize) * Math.min(window.devicePixelRatio || 1, 2) * FINER;
    die.canvas.width = die.canvas.height = Math.ceil(size * CANVAS);
    const style = getComputedStyle(die.face);
    die.flying = {
      at, size,
      began: performance.now() + from,
      values: sidesOf(n),
      ctx: die.canvas.getContext('2d'),
      colours: { lit: style.backgroundColor.match(/\d+/g).slice(0, 3).map(Number), dark: DARK, pip: style.getPropertyValue('--tile-ink').trim() },
    };
    die.el.classList.add('flying');
    draw(die, performance.now());
    if (!frame) frame = requestAnimationFrame(drawAll);
  }

  function draw(die, now) {
    const { at, began, size, values: sides, ctx, colours } = die.flying;
    const { x, y, near, turn } = at(Math.max(0, now - began));
    die.canvas.style.transform = `translate3d(${x.toFixed(3)}em, ${y.toFixed(3)}em, 0) scale(${near.toFixed(3)})`;
    drawDie(ctx, size, sides, turn, colours);
  }

  function drawAll() {
    const now = performance.now();
    const flying = dice.filter((die) => die.flying);
    flying.forEach((die) => draw(die, now));
    frame = flying.length ? requestAnimationFrame(drawAll) : 0;
  }

  function label(i) {
    const { el: button } = dice[i];
    const kept = Boolean(options.kept?.includes(i));
    const still = !inAir && !inHand.size;
    button.classList.toggle('kept', kept);
    if (onTap) {
      button.disabled = !options.canTap || !still;
      button.setAttribute('aria-pressed', String(kept));
    } else {
      button.setAttribute('role', 'img');
    }
    // Nothing to say about a die until it has landed.
    if (values[i] && still) {
      button.setAttribute('aria-label', `Die showing ${values[i]}`);
      button.removeAttribute('aria-hidden');
    } else {
      button.setAttribute('aria-hidden', 'true');
    }
  }

  function stop() {
    timers.forEach(clearTimeout);
    timers = [];
    inAir = false;
    inHand = new Map();
  }

  /**
   * Where the hand is from each die, in dice: { x, y }. It's just off the bottom of the screen, below the
   * middle of the row, which on a phone is about where your thumb is.
   */
  function hand() {
    const row = el.getBoundingClientRect();
    return dice.map((die) => {
      const { left, top, width } = die.el.getBoundingClientRect();
      if (!width) return { x: 0, y: 5 };
      const below = (window.innerHeight - top) / width - 0.5 + REACH * (1 + DROP * NEARER);
      return { x: (row.left + row.width / 2 - left) / width - 0.5, y: Math.max(5, below) };
    });
  }

  function pickUp(places) {
    const to = hand();
    const now = performance.now();
    for (const i of places) {
      if (inHand.has(i) || !values[i]) continue;
      inHand.set(i, now + PICK_UP_MS);
      if (reducedMotion()) continue;
      // Rolling towards you, and quicker as it goes.
      const { x, y } = to[i];
      const long = Math.hypot(x, y);
      const rolls = 200 + Math.random() * 120;
      launch(dice[i], values[i], 0, (ms) => {
        const u = Math.min(1, ms / PICK_UP_MS);
        const gone = u * (0.4 + 0.6 * u);
        return { x: x * gone, y: y * gone, near: 1 + DROP * NEARER * gone, turn: turned([-y / long, x / long, 0], rolls * gone) };
      });
    }
    dice.forEach((_, i) => label(i));
  }

  /** The nth of those being thrown, from the hand to its place. */
  function fling(i, n, away) {
    const die = dice[i];
    die.el.classList.remove('blank');
    if (reducedMotion()) {
      rest(die, values[i]);
      return move(die, [{ opacity: 0 }, { opacity: 1 }], { duration: 250, easing: 'ease' });
    }
    move(die);
    const far = { x: away.x + (Math.random() - 0.5) * 2 * HANDFUL, y: away.y };
    // It turns over the way it's going.
    const long = Math.hypot(far.x, far.y);
    const [x, y] = [far.x / long, far.y / long];
    const twist = (Math.random() < 0.5 ? -1 : 1) * (0.1 + Math.random() * 0.12);
    const { from, points } = flight(n);
    launch(die, values[i], from, (ms) => {
      const next = points.findIndex(({ at }) => at > ms);
      const b = points[next < 0 ? points.length - 1 : next];
      const a = points[next < 0 ? points.length - 1 : Math.max(0, next - 1)];
      const u = b.at > a.at ? (ms - a.at) / (b.at - a.at) : 0;
      const part = (what) => a[what] + (b[what] - a[what]) * u;
      const [go, turn] = [part('go'), part('turn')];
      return { x: far.x * go, y: far.y * go, near: 1 + part('height') * NEARER, turn: then(turned([y, -x, 0], -turn), turned([0, 0, 1], turn * twist)) };
    });
  }

  function land() {
    stop();
    dice.forEach((die, i) => {
      // One that's fading in, for people who'd rather nothing moved, is left to it.
      if (!reducedMotion()) rest(die, values[i]);
      label(i);
    });
    onLanded?.();
  }

  function fly(places) {
    // They were never picked up if there was nothing down to pick up.
    const from = hand();
    places.forEach((i, n) => fling(i, n, from[i]));
    later(reducedMotion() ? 250 : landsAfter(places.length) + SPARE_MS, land);
  }

  return {
    el,
    rolling: () => inAir,
    pickUp,
    putBack() {
      if (inAir || !inHand.size) return;
      for (const i of inHand.keys()) rest(dice[i], values[i]);
      inHand = new Map();
      dice.forEach((_, i) => label(i));
    },
    show(next, { kept = [], thrown = [], canTap = false } = {}) {
      options = { kept, canTap };
      // The same dice, with something else about the game changed. Leave them to land.
      if (next.join() !== values.join() || thrown.length) {
        if (thrown.length) pickUp(thrown);
        const ready = Math.max(0, ...inHand.values()) - performance.now();
        const wasInHand = [...inHand.keys()];
        stop();
        values = [...next];
        dice.forEach((die, i) => { if (!thrown.includes(i)) rest(die, values[i]); });
        if (thrown.length) {
          inAir = true;
          // Whatever's in the hand stays there until it's thrown.
          thrown.forEach((i) => { if (!wasInHand.includes(i)) rest(dice[i], 0); });
          if (ready > 0) later(ready, () => fly(thrown));
          else fly(thrown);
        }
      }
      dice.forEach((_, i) => label(i));
    },
    cheer() {
      if (reducedMotion()) return;
      dice.forEach((die, i) => {
        if (!values[i]) return;
        launch(die, values[i], i * HOP_GAP_MS, (ms) => {
          const u = Math.min(1, ms / HOP_MS);
          const height = 4 * u * (1 - u);
          return { x: 0, y: -0.3 * height, near: 1 + height * 0.2, turn: turned([1, 0, 0], 360 * u) };
        });
        const { flying } = die;
        setTimeout(() => { if (die.flying === flying) rest(die, values[i]); }, i * HOP_GAP_MS + HOP_MS);
      });
    },
    destroy() {
      stop();
      dice.forEach((die) => { move(die); die.flying = null; });
      cancelAnimationFrame(frame);
      frame = 0;
    },
  };
}
