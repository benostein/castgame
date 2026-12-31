// What a phone does in your hand. Like the sounds, the same kind of moment feels the same in every game, and the
// more often something comes, the lighter it is.
//
// Android has vibration. iPhones don't, and since iOS 26.5 nothing a page does by itself can be felt on one. What
// can is a finger on one of Safari's own switches: tapping its label, or dragging it past the middle. So on an
// iPhone every button has a see-through label over it for a switch nobody sees, and what's dragged has a switch
// under the finger that's moved to and fro (ios-haptics does that). News, like it being your turn, can't be felt.

import { h } from './client.js';
import { hapticDrag } from './vendor/ios-haptics.js';

/** In ms: how long it buzzes, or buzz, gap, buzz. */
export const TOUCHES = {
  // Texture, for what a finger's doing
  tick: 8,                      // one notch of a dial, the next letter of a word, one tile making way for another
  tap: 12,                      // a button, or something picked up or put down
  // News
  ok: 30,                       // what you did went in
  low: 30,                      // ten seconds left
  start: 60,                    // look down: it's your turn, or the clock's started
  good: [30, 40, 30],           // you scored, stole something or got it right
  wrong: 120,                   // you're out, or it didn't count
  end: 200,                     // time's up while you were looking at your phone
  win: [40, 50, 40, 50, 90],
};
const TEXTURE = ['tick', 'tap'];

/** Any closer together than this and they run into one long buzz. */
const APART_MS = 50;

let clearAt = 0;   // when the last one's over, with a gap after it

/** One of the touches above, or a pattern of its own. Texture never cuts short what's there already, as any new one would. */
export function feel(touch) {
  const pattern = TOUCHES[touch] ?? touch;
  const now = performance.now();
  if (TEXTURE.includes(touch) && now < clearAt) return;
  // It says no until the page has been tapped, and while it's out of sight.
  if (!globalThis.navigator?.vibrate?.(pattern)) return;
  clearAt = now + [pattern].flat().reduce((sum, ms) => sum + ms, 0) + APART_MS;
}

const hasSwitches = () => !navigator.vibrate && 'switch' in HTMLInputElement.prototype;
const isOff = (button) => button.disabled || button.getAttribute('aria-disabled') === 'true';

/** Has every button on the page tick when it's tapped, whenever it's added. One that's off doesn't. */
export function feelButtons() {
  if (hasSwitches()) return coverButtons();
  if (!navigator.vibrate) return;
  let live = null;
  // Before the tap does anything, as that can turn the button off. Felt after, so a drag that ends on one isn't a tap.
  document.addEventListener('click', (e) => {
    const button = e.target.closest?.('button');
    live = button && !isOff(button) ? e : null;
  }, true);
  document.addEventListener('click', (e) => { if (e === live) feel('tap'); });
}

/**
 * Puts a label over each button, and back if what's in the button is changed. It's always the same one: Safari drops
 * a tap if what was under the finger when it landed has been replaced by the time it lifts. ios-haptics has a
 * version of this that doesn't put them back.
 */
function coverButtons() {
  const labels = new WeakMap();
  const cover = (button) => {
    // The label would take the tap that sends the form.
    if (button.getAttribute('type') === 'submit') return;
    if (!labels.has(button)) {
      const input = h('input', { type: 'checkbox', switch: '', tabindex: '-1' });
      // Or the button would hear one tap twice.
      input.addEventListener('click', (e) => e.stopPropagation());
      labels.set(button, h('label.feel', { 'aria-hidden': 'true' }, input));
    }
    const label = labels.get(button);
    if (label.parentNode !== button) button.append(label);
  };
  const coverAll = (el) => {
    if (el.matches('button')) cover(el);
    el.querySelectorAll('button').forEach(cover);
  };
  document.documentElement.classList.add('feels');
  new MutationObserver((changes) => {
    for (const { target, addedNodes } of changes) {
      const button = target.closest('button');
      if (button) cover(button);
      for (const node of addedNodes) if (node.nodeType === Node.ELEMENT_NODE) coverAll(node);
    }
  }).observe(document.body, { childList: true, subtree: true });
  coverAll(document.body);
}

/**
 * For something with a finger dragged along it, like a dial. Gives back what to call at each notch. `surface` can't
 * have buttons in it or scroll, and has to be positioned. Do it once its contents are there.
 */
export function feelDrag(surface) {
  if (!hasSwitches()) return () => feel('tick');
  const drag = hapticDrag(surface);
  let last = 0;
  return () => {
    const now = performance.now();
    if (now - last < APART_MS) return;
    last = now;
    drag.trigger();
  };
}
