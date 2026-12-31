// A line of years: one to put a pin on for a phone, and one for the TV, where everyone's pins land and then the
// year itself. Neither knows anything about the question.

import { h } from '../../shared/client.js';
import { feelDrag } from '../../shared/feel.js';
import { icon } from '../../shared/icons.js';
import { createPin } from '../../shared/map/map.js';

const MARK = 10;       // years from one mark to the next
const NAMED = 50;      // and from one with its year on to the next
/** On the TV, in vh: how long the line is, how wide a pin's head is, and how much further up one goes to clear another. */
const LONG = 92;
const HEAD = 6;
const LANE = 5.4;

/** How far along a line a year is, from 0 to 1. */
const along = (year, { from, to }) => (year - from) / (to - from);
const percent = (year, line) => `${along(year, line) * 100}%`;

function marks(line) {
  const all = [];
  for (let year = line.from; year <= line.to; year += MARK) {
    const named = year % NAMED === 0;
    all.push(h(`i.mark${named ? '.named' : ''}`, { style: `left: ${percent(year, line)}` }, named && h('span', String(year))));
  }
  return all;
}

/**
 * createYearPicker(onPick) -> { el, start(line, year), show({ open, was }), year() }
 *   onPick  called with a year once they've let go of it
 *   line    {from, to}, the years it goes between
 *   open    whether they can still move it
 *   was     when it really was, or null until that's out
 */
export function createYearPicker(onPick) {
  const readout = h('b.year');
  const nudge = (by, name, label) => h('button', { 'aria-label': label, onclick: () => { move(year + by); settle(); } }, icon(name));
  const buttons = [nudge(-1, 'minus', 'A year earlier'), nudge(1, 'plus', 'A year later')];
  const pin = createPin();
  const spot = h('div.map-spot', h('div'));
  const scale = h('div.scale');
  const bar = h('div.line', { role: 'slider', tabindex: '0', 'aria-label': 'Year' }, scale);
  const el = h('div.years', h('div.readout', buttons[0], readout, buttons[1]), bar);
  const notch = feelDrag(bar);
  let line = { from: 0, to: 1 };
  let year = null;
  let open = false;
  let finger = null;
  let sent = null;
  let waiting = 0;

  function draw(was = null) {
    readout.textContent = was ?? year ?? '';
    readout.classList.toggle('right', was != null);
    for (const button of buttons) button.classList.toggle('away', !open || year == null);
    pin.hidden = year == null;
    if (year != null) pin.style.left = percent(year, line);
    spot.hidden = was == null;
    if (was != null) spot.style.left = percent(was, line);
    bar.setAttribute('aria-valuenow', String(year ?? (line.from + line.to) / 2));
    bar.setAttribute('aria-valuetext', year == null ? 'Nothing yet' : String(year));
    bar.setAttribute('aria-disabled', String(!open));
  }

  function move(to) {
    if (!open) return;
    year = Math.max(line.from, Math.min(line.to, Math.round(to)));
    draw();
  }

  /** Once they've stopped, so a run of taps is only sent the once. */
  function settle() {
    clearTimeout(waiting);
    waiting = setTimeout(() => {
      if (!open || year === sent) return;
      sent = year;
      onPick(year);
    }, 150);
  }

  function follow(e) {
    const { left, width } = scale.getBoundingClientRect();
    const mark = () => (year == null ? null : Math.floor(year / MARK));
    const was = mark();
    move(line.from + ((e.clientX - left) / width) * (line.to - line.from));
    if (mark() !== was) notch();
  }
  bar.addEventListener('pointerdown', (e) => {
    if (!open || finger != null) return;
    finger = e.pointerId;
    try { bar.setPointerCapture(finger); } catch { /* the pointer has already gone */ }
    pin.classList.add('held');
    follow(e);
  });
  bar.addEventListener('pointermove', (e) => { if (e.pointerId === finger) follow(e); });
  for (const end of ['pointerup', 'pointercancel']) bar.addEventListener(end, (e) => {
    if (e.pointerId !== finger) return;
    finger = null;
    pin.classList.remove('held');
    settle();
  });
  bar.addEventListener('keydown', (e) => {
    const by = { ArrowDown: -1, ArrowLeft: -1, ArrowUp: 1, ArrowRight: 1, PageDown: -10, PageUp: 10 }[e.key];
    if (!by || !open) return;
    e.preventDefault();
    move((year ?? (line.from + line.to) / 2) + by);
    settle();
  });

  return {
    el,
    start(next, at = null) {
      clearTimeout(waiting);
      finger = null;
      pin.classList.remove('held');
      line = next;
      year = sent = at;
      scale.replaceChildren(...marks(line), spot, pin);
      bar.setAttribute('aria-valuemin', String(line.from));
      bar.setAttribute('aria-valuemax', String(line.to));
      draw();
    },
    show(next) {
      open = next.open;
      draw(next.was);
    },
    /** Whatever got to the host is what counted. */
    put(at) { year = at; },
    year: () => year,
  };
}

/** How far up each pin goes, so ones that are close together stack instead of hiding each other. `at` is how far along they are, in vh. */
export function lanes(at) {
  const lane = at.map(() => 0);
  const put = [];
  for (const i of at.map((_, i) => i).sort((a, b) => at[a] - at[b] || a - b)) {
    while (put.some((j) => lane[j] === lane[i] && Math.abs(at[j] - at[i]) < HEAD)) lane[i] += 1;
    put.push(i);
  }
  return lane;
}

/**
 * createTimeline() -> { el, show({ line, pins, was, lights }) }
 *   pins    [{id, year, colour, letter, wait}]: each lands after `wait` ms, once
 *   was     when it really was, or null until that's out
 *   lights  how many years each light goes either side of that, nearest first
 */
export function createTimeline() {
  const scale = h('div.scale');
  const el = h('div.qz-tv-years.tv-pins', scale);
  let up = '';        // which line's drawn
  let landed = '';    // and whose pins are on it
  let out = null;

  return {
    el,
    show({ line, pins, was, lights = [] }) {
      const key = `${line.from}`;
      if (up !== key || (landed && !pins.length) || (out != null && was == null)) {
        up = key;
        [landed, out] = ['', null];
        scale.replaceChildren(...marks(line));
      }
      const whose = pins.map((pin) => pin.id).join();
      if (whose !== landed) {
        landed = whose;
        const rows = lanes(pins.map((pin) => along(pin.year, line) * LONG));
        pins.forEach(({ year, colour, letter, wait }, i) => {
          const pin = createPin(letter);
          pin.classList.add(`seat-${colour}`);
          pin.style.left = percent(year, line);
          pin.style.zIndex = 10 - rows[i];
          const body = pin.querySelector('.body');
          body.setAttribute('data-printed', '');
          body.style.bottom = `${rows[i] * LANE - 0.8}vh`;
          const drop = h('div.drop', { style: `animation-delay: ${wait}ms` }, ...body.childNodes);
          // The rest of its stem.
          if (rows[i]) drop.prepend(h('i.stalk', { style: `height: ${rows[i] * LANE + 1}vh` }));
          body.append(drop);
          scale.append(pin);
        });
      }
      if (was == null || out === was) return;
      out = was;
      const at = percent(was, line);
      // The widest first, as they're on top of each other.
      const lit = [...lights].reverse().map((years) => {
        const [start, end] = [Math.max(line.from, was - years), Math.min(line.to, was + years)];
        return h('i.light', { style: `left: ${percent(start, line)}; width: ${((end - start) / (line.to - line.from)) * 100}%; transform-origin: ${((was - start) / (end - start)) * 100}% 50%` });
      });
      scale.prepend(...lit);
      scale.append(h('div.was', { style: `left: ${at}` }, h('i'), h('b', String(was))));
    },
  };
}
