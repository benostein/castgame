// Dice, for any game that rolls them, on a phone or the TV.
//
// The host's phone decides how they land. This only throws them about for a moment first, then shows
// that. One die is 1em across, so set font-size on `el` to size them. They're flat, turning and changing
// face as they go, because an old Chromecast can't keep up with cubes.

import { h } from './client.js';
import { addStyle, reducedMotion, replay } from './ui.js';

/** From the throw until the last die is still. Hold back anything that gives away how they landed until then. */
export const LAND_MS = 900;

const APART_MS = 80;    // between one die landing and the next
const FLICK_MS = 85;    // each face, on the way
const PIPS = 7;         // as many as the six needs, and one for the middle

/**
 * A row of `count` dice. `onTap(i)` makes them buttons, and `onLanded()` is called when a throw is over.
 *
 *   show(values, { kept, thrown, canTap })
 *     values   what each shows, 1 to 6, or an empty list for dice that haven't been rolled
 *     kept     the places of any to mark
 *     thrown   the places of the ones to throw, the first time these values are shown
 *     canTap   whether they're to be tapped right now
 *   rolling()  true until they've all landed
 *   cheer()    a hop along the row
 */
export function createDice({ count = 5, onTap, onLanded } = {}) {
  addStyle(new URL('./dice.css', import.meta.url));
  const dice = Array.from({ length: count }, (_, i) =>
    h(onTap ? 'button.die' : 'div.die', onTap && { type: 'button', onclick: () => onTap(i) },
      h('span.face', Array.from({ length: PIPS }, () => h('span.pip')))));
  const el = h('div.dice', dice);
  let values = [];
  let options = {};
  let inAir = new Map();    // the place of each die still moving -> when it lands
  let timer = 0;

  const face = (i, n) => { dice[i].firstChild.className = `face f${n || 0}`; };

  function label(i) {
    const kept = Boolean(options.kept?.includes(i));
    dice[i].classList.toggle('kept', kept);
    dice[i].classList.toggle('blank', !values[i]);
    if (onTap) {
      dice[i].disabled = !options.canTap || inAir.size > 0;
      dice[i].setAttribute('aria-pressed', String(kept));
    } else {
      dice[i].setAttribute('role', 'img');
    }
    // Nothing to say about a die until it has landed.
    if (values[i] && !inAir.has(i)) {
      dice[i].setAttribute('aria-label', `Die showing ${values[i]}`);
      dice[i].removeAttribute('aria-hidden');
    } else {
      dice[i].setAttribute('aria-hidden', 'true');
    }
  }

  function settle() {
    clearInterval(timer);
    for (const i of inAir.keys()) dice[i].classList.remove('thrown');
    inAir = new Map();
  }

  function fly() {
    const now = performance.now();
    for (const [i, lands] of inAir) {
      if (now >= lands) {
        inAir.delete(i);
        face(i, values[i]);
        continue;
      }
      // Never the same face twice running, or it looks stuck.
      const was = Number(dice[i].firstChild.className.slice(-1));
      face(i, ((was + 1 + Math.floor(Math.random() * 4)) % 6) + 1);
    }
    if (inAir.size) return;
    clearInterval(timer);
    dice.forEach((_, i) => label(i));
    onLanded?.();
  }

  return {
    el,
    rolling: () => inAir.size > 0,
    show(next, { kept = [], thrown = [], canTap = false } = {}) {
      options = { kept, canTap };
      // The same throw again, with something else about the game changed. Let it land.
      const same = next.join() === values.join() && !thrown.length;
      if (!same) {
        settle();
        values = [...next];
        if (thrown.length && !reducedMotion()) {
          const now = performance.now();
          thrown.forEach((i, n) => {
            const takes = LAND_MS - (thrown.length - 1 - n) * APART_MS;
            inAir.set(i, now + takes);
            dice[i].style.animationDuration = `${takes}ms`;
            replay(dice[i], 'thrown');
          });
          timer = setInterval(fly, FLICK_MS);
        }
      }
      dice.forEach((_, i) => {
        if (!inAir.has(i)) face(i, values[i]);
        label(i);
      });
      if (!same && inAir.size) fly();
      else if (!same && thrown.length) onLanded?.();
    },
    cheer() {
      dice.forEach((die, i) => {
        const inner = die.firstChild;
        inner.style.animationDelay = `${i * 70}ms`;
        replay(inner, 'hop');
      });
    },
    destroy: settle,
  };
}
