// Dice, for any game that rolls them, on a phone or the TV.
//
// The host's phone decides how they land. This throws them (throw.js has how that goes) and they come to
// rest showing it. One die is 1em across, so set font-size on `el` to size them.
//
// Each is a real cube, thrown up the screen from whoever's holding the phone. That's less work for an old
// Chromecast than it sounds: the faces are drawn once, and after that it's only moving pictures about.
// At rest only the front of each is there at all.

import { h } from './client.js';
import { addStyle, reducedMotion } from './ui.js';
import { flight, landsAfter, PICK_UP_MS } from './throw.js';

const SIDES = ['front', 'back', 'left', 'right', 'up', 'down'];
/** How much bigger a die looks for each die it's off the table, as it's nearer to you. */
const NEARER = 0.24;
const HOP_MS = 620;
/** A busy phone can start a throw late, and stopping one before it's done would snap the last die flat. */
const SPARE_MS = 60;

/** A number to show on each side of a die with `n` on the front. Opposite sides add up to seven. */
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
    const sides = SIDES.map((side) => h(`span.side.${side}`));
    const cube = h('span.cube', sides);
    // Fading has to be done from outside the cube: on the cube itself it would squash it flat.
    const hold = h('span.hold', cube);
    const el = h(onTap ? 'button.die.blank' : 'div.die.blank', onTap && { type: 'button', onclick: () => onTap(i) }, h('span.place'), hold);
    return { el, hold, cube, sides, moving: [] };
  });
  const el = h('div.dice', dice.map((die) => die.el));
  let values = [];
  let options = {};
  let inHand = new Map();   // the place of each die picked up -> when it's out of sight
  let inAir = false;
  let timers = [];

  const later = (ms, act) => timers.push(setTimeout(act, ms));

  /** Starts some movement in place of any there was. `parts` are [element, keyframes, timing]. */
  function move(die, ...parts) {
    die.moving.forEach((animation) => animation.cancel());
    die.moving = parts.map(([part, frames, timing]) => part.animate(frames, timing));
  }

  /** Back to a flat die at rest, or an empty place. */
  function rest(die, n) {
    move(die);
    die.el.classList.remove('flying');
    die.el.classList.toggle('blank', !n);
    die.sides[0].className = `side front f${n || 0}`;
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

  function pickUp(places) {
    const now = performance.now();
    for (const i of places) {
      if (inHand.has(i) || !values[i]) continue;
      inHand.set(i, now + PICK_UP_MS);
      if (reducedMotion()) continue;
      move(dice[i], [dice[i].hold, [
        { transform: 'translateY(0) scale(1)', opacity: 1 },
        { transform: 'translateY(0.7em) scale(0.86)', opacity: 0 },
      ], { duration: PICK_UP_MS, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }]);
    }
    dice.forEach((_, i) => label(i));
  }

  /** The nth of those being thrown. */
  function fling(i, n) {
    const die = dice[i];
    die.el.classList.remove('blank');
    if (reducedMotion()) {
      rest(die, values[i]);
      return move(die, [die.hold, [{ opacity: 0 }, { opacity: 1 }], { duration: 250, easing: 'ease' }]);
    }
    sidesOf(values[i]).forEach((face, s) => { die.sides[s].className = `side ${SIDES[s]} f${face}`; });
    die.el.classList.add('flying');
    // Up the screen, a little to one side, turning over the way it's going.
    const lean = (Math.random() - 0.5) * 0.5;
    const twist = (Math.random() < 0.5 ? -1 : 1) * (0.1 + Math.random() * 0.12);
    const [x, y] = [Math.sin(lean), Math.cos(lean)];
    const { from, points } = flight(n);
    const long = points[points.length - 1].at;
    const frames = points.map(({ at, height, turn, go }) => {
      const near = 1 + height * NEARER;
      return {
        offset: at / long,
        transform: `perspective(5em) translate3d(${(x * go).toFixed(3)}em, ${(y * go).toFixed(3)}em, 0em) scale3d(${near.toFixed(3)}, ${near.toFixed(3)}, ${near.toFixed(3)}) translateZ(-0.5em) rotateZ(${(turn * twist).toFixed(1)}deg) rotate3d(${y.toFixed(3)}, ${(-x).toFixed(3)}, 0, ${(-turn).toFixed(1)}deg)`,
      };
    });
    move(die,
      [die.cube, frames, { duration: long, delay: from, fill: 'backwards' }],
      [die.hold, [{ opacity: 0 }, { opacity: 1 }], { duration: 80, delay: from, fill: 'backwards' }]);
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
    places.forEach(fling);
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
        sidesOf(values[i]).forEach((face, s) => { die.sides[s].className = `side ${SIDES[s]} f${face}`; });
        die.el.classList.add('flying');
        const steps = 12;
        move(die, [die.cube, Array.from({ length: steps + 1 }, (_, step) => {
          const u = step / steps;
          const height = 4 * u * (1 - u);
          const near = 1 + height * 0.2;
          return { transform: `perspective(5em) translate3d(0em, ${(-0.3 * height).toFixed(3)}em, 0em) scale3d(${near}, ${near}, ${near}) translateZ(-0.5em) rotateZ(0deg) rotate3d(1, 0, 0, ${360 * u}deg)` };
        }), { duration: HOP_MS, delay: i * 75 }]);
        const [jump] = die.moving;
        jump.onfinish = () => { if (die.moving[0] === jump) rest(die, values[i]); };
      });
    },
    destroy() {
      stop();
      dice.forEach((die) => move(die));
    },
  };
}
