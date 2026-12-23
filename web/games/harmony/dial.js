// A big knob between two ends, with a mark for where everyone thinks it should be turned to. Anything
// where people place a guess between two ends could use it, so nothing here knows about Harmony. It fills
// whatever it's put in, and the size of the text around it (in dial.css, in em) sets how much room the
// names get.
//
// When it shows where it should have been turned to, the marks around that light up in zones, the brightest
// in the middle, each with what it's worth.

import { h } from '../../shared/client.js';
import { addStyle, reducedMotion } from '../../shared/ui.js';

const NS = 'http://www.w3.org/2000/svg';
/** From one end of the dial to the other. Harmony.kt has the same. */
export const LENGTH = 100;

// It starts at the bottom left and goes most of the way round. In degrees, clockwise from the right.
const FROM = 135;
const SWEEP = 270;
/** A mark every other step along it. Harmony.kt has the same. */
const TICKS = 50;
/** How far below the middle the two ends are, for a dial 1 across from the middle. */
const DROP = Math.SQRT1_2;
/** While it's being turned, for a dial that others can see moving. In ms. */
const SEND_EVERY = 120;
const SEND_AGAIN = 1000;

export const loadDialStyle = (onLoad) => addStyle(new URL('./dial.css', import.meta.url), onLoad);

/**
 * Where to put labels so none overlap, each as near as it can be to where it belongs. `wanted` is in any
 * order, `gap` is the least there can be between two, and they all stay between `from` and `to`.
 */
export function spread(wanted, gap, from, to) {
  const order = wanted.map((at, i) => [at, i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  // Take the gaps out, and what's left is only that no label may be above the one before it. Any that
  // are share the middle of where they wanted to be.
  const groups = [];
  order.forEach(([at], n) => {
    let group = { sum: at - n * gap, count: 1 };
    for (let last; (last = groups[groups.length - 1]) && last.sum / last.count > group.sum / group.count;) {
      groups.pop();
      group = { sum: group.sum + last.sum, count: group.count + last.count };
    }
    groups.push(group);
  });
  const most = Math.max(from, to - (wanted.length - 1) * gap);
  const out = [];
  let n = 0;
  for (const { sum, count } of groups) {
    const at = Math.min(most, Math.max(from, sum / count));
    for (let i = 0; i < count; i++, n++) out[order[n][1]] = at + n * gap;
  }
  return out;
}

/** Where on the dial a finger is, from how far it is from the middle. Past an end counts as that end. */
export function turnedTo(dx, dy) {
  const degrees = ((Math.atan2(dy, dx) * 180) / Math.PI - FROM + 720) % 360;
  if (degrees <= SWEEP) return Math.round((degrees / SWEEP) * LENGTH);
  return degrees < (SWEEP + 360) / 2 ? LENGTH : 0;
}

function draw(tag, attrs, ...children) {
  const el = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  el.append(...children);
  return el;
}

/** A knob you could get a grip on, 100 across from the middle to the ticks. */
function knobShape() {
  const points = Array.from({ length: 96 }, (_, i) => {
    const a = (i / 96) * 2 * Math.PI;
    const r = 68 + 2.5 * Math.cos(a * 16);
    return `${(Math.cos(a) * r).toFixed(2)} ${(Math.sin(a) * r).toFixed(2)}`;
  });
  return draw('g', { class: 'dial-knob' },
    draw('path', { class: 'grip', d: `M${points.join('L')}Z` }),
    draw('circle', { class: 'face', r: 50 }),
    draw('path', { class: 'pointer', d: 'M30 0H57' }));
}

const line = (at, from, to) => {
  const a = angleOf(at);
  return `M${Math.cos(a) * from} ${Math.sin(a) * from}L${Math.cos(a) * to} ${Math.sin(a) * to}`;
};

const angleOf = (at) => ((FROM + (at / LENGTH) * SWEEP) * Math.PI) / 180;

/** Which zone somewhere is in, from 0 in the middle, or -1. `zones` are [how far it goes, points] from the middle out. */
export const zoneAt = (zones, at, spot) => zones.findIndex(([reach]) => Math.abs(at - spot) <= reach);

/**
 * With `onPlace(at, held)`, it can be turned. That's told where to once the finger lifts and, if it's
 * `live`, several times a second until then, with `held`. `label` is for a screen reader. `zones` are as
 * in zoneAt. `show` takes everything there is to see:
 *   top, bottom   what's at the start and the end
 *   at            where the knob is, if someone's turned it
 *   rest          where it is if nobody has. Without either, it goes to the spot.
 *   spot          where it should be, or null to keep that back
 *   wind          ms for the light to get there, if it should be seen coming
 *   pins          [{at, name, colour}]
 *   names         leaves room for those
 */
export function createDial({ onPlace, live = false, label, zones = [] } = {}) {
  const ends = [h('div.dial-end'), h('div.dial-end')];
  const ticks = Array.from({ length: TICKS + 1 }, (_, i) => draw('path', { d: line((i / TICKS) * LENGTH, 84, 100) }));
  const knob = knobShape();
  const stems = draw('g', { class: 'dial-stems' });
  const wheel = draw('g', {}, draw('g', { class: 'dial-ticks' }, ...ticks), knob);
  const svg = draw('svg', { 'aria-hidden': 'true' }, wheel, stems);
  const worth = h('div.dial-zones');
  const tags = h('div.dial-tags');
  const el = h(`div.dial${onPlace ? '.placing.free' : ''}`, svg, worth, tags, ...ends);

  let view = { pins: [] };
  let size = { cx: 0, cy: 0, r: 0, em: 0 };
  let knobAt = 0;       // where the knob is drawn
  let turned = false;   // somebody has turned it, so it's not just waiting
  let light = null;     // how far along the light has got, on its way to the spot
  let marked = null;    // the spot it's at or on its way to
  let landed = false;
  let frame = 0;        // the light
  let glide = 0;        // the knob, following someone else's hand
  let goal = 0;
  let drawn = '';
  let finger = null;
  let mine = null;      // where it was last put here, until word comes back

  function paint() {
    knob.setAttribute('transform', `rotate(${FROM + (knobAt / LENGTH) * SWEEP})`);
    const upTo = light ?? (turned ? knobAt : -1);
    ticks.forEach((tick, i) => {
      const at = (i / TICKS) * LENGTH;
      const zone = landed ? zoneAt(zones, at, marked) : -1;
      tick.setAttribute('class', landed ? (zone >= 0 ? `zone-${zone}` : '') : at <= upTo + 0.5 ? 'lit' : '');
    });
    el.classList.toggle('idle', !turned && !(follows() && (landed || light != null)));
  }

  function turnTo(at) {
    cancelAnimationFrame(glide);
    glide = 0;
    knobAt = at;
    paint();
  }

  /** What's sent is a few places a second, so the knob makes its own way from one to the next. */
  function glideTo(at) {
    goal = at;
    if (glide || Math.abs(goal - knobAt) < 0.1) return;
    if (reducedMotion()) return turnTo(at);
    let last = performance.now();
    const step = () => {
      const now = performance.now();
      const near = Math.abs(goal - knobAt) < 0.1;
      knobAt = near ? goal : knobAt + (goal - knobAt) * (1 - Math.exp((last - now) / 60));
      last = now;
      glide = near ? 0 : requestAnimationFrame(step);
      paint();
    };
    glide = requestAnimationFrame(step);
  }

  /** The knob goes along with the light if it isn't showing where somebody put it. */
  const follows = () => view.at == null && view.rest == null;

  function land() {
    light = null;
    landed = true;
    el.classList.add('landed');
    if (follows()) knobAt = marked;
    paint();
    drawZones();
  }

  /** Slows down as it gets there. */
  function wind(ms) {
    const began = performance.now();
    const step = () => {
      const t = Math.min(1, (performance.now() - began) / ms);
      light = marked * (1 - (1 - t) ** 3);
      if (follows()) knobAt = light;
      if (t < 1) { paint(); frame = requestAnimationFrame(step); } else land();
    };
    step();
  }

  function show(next) {
    view = { at: null, rest: null, spot: null, wind: 0, pins: [], names: false, ...next };
    [view.top, view.bottom].forEach((text, i) => { if (ends[i].textContent !== (text ?? '')) ends[i].textContent = text ?? ''; });
    // Word of where it was a moment ago mustn't pull it back out of the hand that's moved it since.
    if (mine && (view.at === mine.at || Date.now() > mine.until)) mine = null;
    if (!finger && !mine) {
      if (view.at != null) {
        const first = !turned;
        turned = true;
        if (first) turnTo(view.at); else glideTo(view.at);
      } else if (marked == null) {
        turned = false;
        turnTo(view.rest ?? 0);
      }
    }
    if (view.spot !== marked) {
      cancelAnimationFrame(frame);
      el.classList.remove('landed');
      light = null;
      landed = false;
      marked = view.spot;
      worth.replaceChildren();
      if (marked == null) paint();
      else if (view.wind > 0 && !reducedMotion()) wind(view.wind);
      else land();
    }
    fit();
  }

  /** Lays it out for the room there is. Only when something has changed, so names don't come in twice. */
  function fit() {
    const [width, height] = [el.clientWidth, el.clientHeight];
    if (!width || !height) return;
    const em = parseFloat(getComputedStyle(el).fontSize);
    const endLine = parseFloat(getComputedStyle(ends[0]).fontSize) * 1.15;
    // The last one is there because the styles can turn up after the first go at this.
    const key = JSON.stringify([width, height, em, endLine, view.top, view.bottom, view.pins, view.names, getComputedStyle(ends[0]).position]);
    if (key === drawn) return;
    drawn = key;
    // Always enough for two lines at each end, so the dial is the same size for every clue.
    // Round the outside there's what each zone is worth and then, if there are any, the names.
    const over = em * (view.names ? 2 : 1.2);
    const under = endLine * 2 + em * 0.5;
    const r = Math.max(20, Math.min(width / 2 - em * (view.names ? 6.3 : 1.2), (height - over - under) / (1 + DROP)));
    const cx = width / 2;
    const cy = (height - over - under - r * (1 + DROP)) / 2 + over + r;
    size = { cx, cy, r, em };
    wheel.setAttribute('transform', `translate(${cx} ${cy}) scale(${r / 100})`);

    // Each right under its own end, over two lines if need be. Only one too long for that goes outwards.
    const down = r * DROP;
    const most = width / 2 - em * 0.4;
    const near = 2 * Math.min(down - em * 0.3, most - down);
    ends.forEach((end, i) => {
      const words = document.createRange();
      words.selectNodeContents(end);
      end.style.maxWidth = `${near}px`;
      let wide = words.getBoundingClientRect().width;
      if (end.offsetHeight > endLine * 2.5 || wide > near + 1) {
        end.style.maxWidth = `${most}px`;
        wide = words.getBoundingClientRect().width;
      }
      const out = Math.min(most - wide / 2, Math.max(em * 0.3 + wide / 2, down));
      end.style.left = `${cx + (i ? 1 : -1) * out}px`;
      end.style.top = `${cy + r * DROP + em * 0.35}px`;
    });
    drawZones();
    drawPins();
  }

  /** What each zone is worth, just outside the middle of it. Not at the very ends, where the words are. */
  function drawZones() {
    if (!landed || !size.r) return;
    const { cx, cy, r, em } = size;
    const labels = zones.flatMap(([reach, points], i) => {
      const off = i ? (zones[i - 1][0] + reach) / 2 : 0;
      return [...new Set([marked - off, marked + off])].filter((at) => at > 3 && at < LENGTH - 3).map((at) => {
        const [x, y] = [Math.cos(angleOf(at)), Math.sin(angleOf(at))].map((n) => n * (r + em * 0.65));
        return h(`span.zone-${i}`, { style: `left: ${cx + x}px; top: ${cy + y}px` }, String(points));
      });
    });
    worth.replaceChildren(...labels);
  }

  /** Names go down the side their mark is on, close against the dial. */
  function drawPins() {
    const { cx, cy, r, em } = size;
    const out = r + em * 1.45;
    const chips = view.pins.map((pin) => h(`div.seat-${pin.colour}`, pin.name));
    tags.replaceChildren(...chips);
    stems.replaceChildren();
    if (!chips.length) return;
    const tall = chips[0].offsetHeight;
    for (const side of [-1, 1]) {
      const here = view.pins.map((pin, i) => i).filter((i) => (view.pins[i].at < LENGTH / 2 ? -1 : 1) === side);
      const angle = (i) => angleOf(view.pins[i].at);
      const places = spread(here.map((i) => cy + Math.sin(angle(i)) * out), tall * 1.06, tall / 2, cy + r * DROP - tall * 0.2);
      here.forEach((i, n) => {
        const y = places[n];
        // The corner nearest the dial is what has to clear it.
        const near = Math.max(0, Math.abs(y - cy) - tall / 2);
        const gap = Math.max(em * 0.25, Math.sqrt(Math.max(0, out * out - near * near)));
        chips[i].style.maxWidth = `${cx - gap}px`;
        chips[i].style.top = `${y}px`;
        chips[i].style[side < 0 ? 'right' : 'left'] = `${cx + gap}px`;
        const a = angle(i);
        stems.append(draw('path', {
          class: `seat-${view.pins[i].colour}`,
          // It goes on under the name, so there's never a gap between them.
          d: `M${cx + Math.cos(a) * r * 0.86} ${cy + Math.sin(a) * r * 0.86}L${cx + Math.cos(a) * (r + em * 0.3)} ${cy + Math.sin(a) * (r + em * 0.3)}L${cx + side * (gap + em * 0.6)} ${y}`,
        }), draw('circle', { class: `seat-${view.pins[i].colour}`, cx: cx + Math.cos(a) * r * 0.86, cy: cy + Math.sin(a) * r * 0.86, r: em * 0.2 }));
      });
    }
  }

  // The keyboard opening or the phone being turned round changes the room there is, and isn't news from the host.
  const resizer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
  resizer?.observe(el);
  function stop() {
    resizer?.disconnect();
    cancelAnimationFrame(frame);
    cancelAnimationFrame(glide);
  }

  if (!onPlace) return { el, show, fit, stop };

  let sending = 0;
  let sent = { at: null, when: 0 };
  function send(held) {
    const now = Date.now();
    // Said again now and then while it's held still, so everyone knows it's still held.
    if (held && knobAt === sent.at && now - sent.when < SEND_AGAIN) return;
    sent = { at: knobAt, when: now };
    onPlace(knobAt, held);
  }
  function place(to) {
    turned = true;
    turnTo(Math.max(0, Math.min(LENGTH, to)));
    el.setAttribute('aria-valuenow', String(knobAt));
    el.setAttribute('aria-valuetext', `${LENGTH - knobAt}% ${view.top}, ${knobAt}% ${view.bottom}`);
  }
  function letGo() {
    clearInterval(sending);
    finger = null;
    el.classList.remove('held');
  }
  /** It's where it was left. Until everyone's heard, what they say about it is out of date. */
  function done() {
    mine = { at: knobAt, until: Date.now() + 1000 };
    send(false);
  }
  const follow = (e) => {
    const box = el.getBoundingClientRect();
    const [dx, dy] = [e.clientX - box.left - size.cx, e.clientY - box.top - size.cy];
    // Too near the middle, the smallest slip would send it spinning.
    if (Math.hypot(dx, dy) < size.r * 0.2) return;
    const to = turnedTo(dx, dy);
    // It stops at each end, like a real one, rather than jumping across the gap to the other.
    place(finger.moved && Math.abs(to - knobAt) > LENGTH / 2 ? (knobAt > LENGTH / 2 ? LENGTH : 0) : to);
    if (live && !finger.moved) {
      sending = setInterval(() => send(true), SEND_EVERY);
      send(true);
    }
    finger.moved = true;
  };
  for (const [name, value] of Object.entries({ role: 'slider', tabindex: '0', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': String(LENGTH), 'aria-valuenow': String(LENGTH / 2) })) el.setAttribute(name, value);
  const free = () => el.classList.contains('free');
  el.addEventListener('pointerdown', (e) => {
    if (!free() || finger) return;
    finger = { id: e.pointerId, moved: false };
    try { el.setPointerCapture(e.pointerId); } catch { /* the pointer has already gone */ }
    el.classList.add('held');
    follow(e);
  });
  el.addEventListener('pointermove', (e) => { if (e.pointerId === finger?.id) follow(e); });
  // Losing the finger to a call or a gesture still leaves it where it had got to.
  for (const end of ['pointerup', 'pointercancel']) el.addEventListener(end, (e) => {
    if (e.pointerId !== finger?.id) return;
    const { moved } = finger;
    letGo();
    if (moved) done();
  });
  el.addEventListener('keydown', (e) => {
    const by = { ArrowDown: -1, ArrowLeft: -1, ArrowUp: 1, ArrowRight: 1, PageDown: -10, PageUp: 10 }[e.key];
    if (!by || !free()) return;
    e.preventDefault();
    place(Math.round(knobAt) + by);
  });
  el.addEventListener('keyup', (e) => { if (free() && turned && /^(Arrow|Page)/.test(e.key)) done(); });
  return {
    el, show, fit,
    /** Where it is, or is on its way to. */
    at: () => (turned ? Math.round(glide ? goal : knobAt) : null),
    /** Whether it can be turned. Taking that away takes it out of their hand. */
    setFree(on) {
      if (on === free()) return;
      if (!on && finger) letGo();
      el.classList.toggle('free', on);
      el.setAttribute('aria-disabled', String(!on));
    },
    stop() { letGo(); stop(); },
  };
}
