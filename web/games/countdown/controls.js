// Buttons and messages that the letters and numbers screens share.

import { fill, h } from '../../shared/client.js';
import { icon } from '../../shared/icons.js';

const SAME_TAP_MS = 700;

let pressing = null;   // finishes the tap that's under way, if a finger is down on one of these buttons

/**
 * Runs act() as a finger lifts, or as the next one lands, rather than waiting for the click. With two
 * thumbs going, the second often lands before the first has lifted, and then the browser sends no
 * click for either. Going by when they land keeps the letters in order, as phone keyboards do.
 * Sliding off still cancels. Mice, keyboards and screen readers use the click as usual.
 */
export function onTap(el, act) {
  let handled = -Infinity;
  const finish = () => {
    pressing = null;
    // The round can end with a finger still down, taking the button with it.
    if (el.isConnected) act();
  };
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    pressing?.();
    pressing = finish;
  });
  el.addEventListener('pointerup', (e) => {
    if (e.pointerType !== 'touch') return;
    handled = performance.now();
    if (pressing !== finish) return;
    const box = el.getBoundingClientRect();
    const over = e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom;
    if (over) finish();
    else pressing = null;
  });
  el.addEventListener('pointercancel', () => { if (pressing === finish) pressing = null; });
  el.addEventListener('click', (e) => {
    // The click that follows a tap we've dealt with. One from a keyboard has no detail.
    if (e.detail !== 0 && performance.now() - handled < SAME_TAP_MS) return;
    act();
  });
}

/** Changes a message only when it's different, so a screen reader isn't told the same thing again and again. */
export function say(el, ...content) {
  const text = content.map((c) => (typeof c === 'string' ? c : c.textContent)).join('');
  if (el.textContent !== text) fill(el, ...content);
}

/**
 * A button that can be switched off without losing the focus of whoever just pressed it, as disabling
 * it would. Keyboards and switches would otherwise have to start again from the top of the page.
 */
export function actionButton(spec, text, act) {
  const el = h(spec, { onclick: () => { if (el.getAttribute('aria-disabled') !== 'true') act(); } }, text);
  return el;
}
export const setEnabled = (el, yes) => el.setAttribute('aria-disabled', String(!yes));

/** A round button with a picture, for the row under the letters. */
export const iconButton = (name, label, onclick) => h('button.cd-icon', { onclick, 'aria-label': label }, icon(name));
