// Bits of Loose Threads that phones and the TV both use: the buttons, the thread through them, and what a round came to.

import { h } from '../../shared/client.js';
import { squares } from '../../shared/trace.js';
import { addStyle, playerOf, reducedMotion, teamColour, timedReveal } from '../../shared/ui.js';

// How the TV goes through a round, in ms. The same as in LooseThreads.kt, which leaves time for it.
export const LEAD_MS = 1500;
export const EACH_MS = 2600;
export const SETTLE_MS = 800;

/** How long the TV takes to thread a word: so much a letter, and never so long that there's no time to read it. */
const SEW_EACH_MS = 170;
const SEW_MOST_MS = 1300;

const NS = 'http://www.w3.org/2000/svg';

export const loadStyle = (onLoad) => addStyle(new URL('./threads.css', import.meta.url), onLoad);

/** A point for three letters and one more for each after that. The same as in LooseThreads.kt. */
export const worth = (word) => word.length - 2;

export const roundLine = (p) => (p.rounds > 1 ? `Round ${p.index + 1} of ${p.rounds}` : '');

export const wordCount = (n) => `${n} ${n === 1 ? 'word' : 'words'}`;

export const sideOf = (p, id) => p.sides.findIndex((side) => side.players.includes(id));

export const sideColour = (state, side) => teamColour(state, state.public.sides[side]?.players || []);

const reveal = timedReveal({ lead: LEAD_MS, each: EACH_MS, settle: SETTLE_MS });

/** What the TV goes through: the best word each side has to itself, then one that nobody found. */
export const steps = (p) => [...(p.best || []), ...(p.missed ? [p.missed] : [])];

/** The one that's up on the TV, or undefined before the first. */
export const stepShown = (state) => steps(state.public)[reveal.shown(state, steps(state.public).length) - 1];

/** Whether the TV has been through them all. Until then no phone or score gives away how it went. */
export const revealed = (state) => state.public.phase !== 'reveal' || reveal.done(state, steps(state.public).length);

export const revealTimes = (p) => reveal.times(p, steps(p).length);

/** A side's words for a round that's over, best first, with the shared ones after them. */
export function wordsOf(p, side) {
  return p.finds.filter(({ by }) => by.includes(side)).map(({ word, by }) => ({ word, others: by.filter((other) => other !== side) }))
    .sort((a, b) => Boolean(a.others.length) - Boolean(b.others.length) || b.word.length - a.word.length || (a.word < b.word ? -1 : 1));
}

/**
 * What a round came to, for whoever's reading: how much of theirs held. Somebody who isn't playing gets the best word
 * anyone had to themselves.
 */
export function outcome(state) {
  const p = state.public;
  const side = sideOf(p, state.you);
  if (side < 0) {
    const best = p.best[p.best.length - 1];
    return best ? `${playerOf(state, best.id).name} found ${best.word}` : 'Nobody scored';
  }
  const words = wordsOf(p, side);
  const kept = words.filter(({ others }) => !others.length).length;
  if (kept) return `${wordCount(kept)} nobody else found`;
  return words.length ? 'Somebody else found all of yours' : 'No words this time';
}

/**
 * createButtons() -> { el, update(pub), thread(path, colour), sew(path, colour), reach(x, y), letGo(), resize(px), cellAt, touching }
 * The square of buttons, as big as it's told to be. `colour` is a seat's, or null for a thread that's nobody's.
 */
export function createButtons() {
  const el = h('div.lt-board', { 'data-printed': '' });
  const svg = document.createElementNS(NS, 'svg');
  const line = document.createElementNS(NS, 'path');
  // From the last button to the finger.
  const end = document.createElementNS(NS, 'path');
  svg.setAttribute('class', 'lt-thread');
  svg.append(line, end);
  let size = 0;
  let cells = [];
  let threaded = [];

  const middle = (i) => [(i % size) + 0.5, Math.floor(i / size) + 0.5];
  const through = (points) => (points.length ? `M${points.map((point) => point.join(' ')).join('L')}` : '');

  function build(next) {
    size = next;
    svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
    cells = Array.from({ length: size * size }, (_, i) => {
      const cell = h('div.lt-cell', h('div.lt-button', h('span')));
      cell.style.width = cell.style.height = `${100 / size}%`;
      cell.style.left = `${(i % size) * (100 / size)}%`;
      cell.style.top = `${Math.floor(i / size) * (100 / size)}%`;
      return cell;
    });
    // Under the letters, so they can still be read.
    el.replaceChildren(svg, ...cells);
  }

  return {
    el,
    update(p) {
      if (size !== p.size) build(p.size);
      cells.forEach((cell, i) => { cell.firstChild.firstChild.textContent = p.letters ? p.letters[i] : ''; });
      el.classList.toggle('blank', !p.letters);
    },
    thread(path, colour = null) {
      threaded = path;
      line.style.transition = line.style.strokeDasharray = line.style.strokeDashoffset = '';
      end.setAttribute('d', '');
      el.className = `lt-board${colour == null ? '' : ` seat-${colour}`}${el.classList.contains('blank') ? ' blank' : ''}`;
      cells.forEach((cell, i) => {
        cell.classList.toggle('on', path.includes(i));
        cell.firstChild.style.transitionDelay = '';
      });
      line.setAttribute('d', through(path.map(middle)));
    },
    /** The same, but the thread goes through them one at a time. Gives back when it gets to each, in ms. */
    sew(path, colour) {
      this.thread([], colour);
      // Laid out with nothing on it first, and at once: a button the last word had too would keep its colour until
      // the thread got there.
      for (const i of path) cells[i].firstChild.style.transition = 'none';
      void el.offsetWidth;
      for (const i of path) cells[i].firstChild.style.transition = '';
      this.thread(path, colour);
      if (path.length < 2 || reducedMotion()) return path.map(() => 0);
      const spots = path.map(middle);
      let gone = 0;
      const far = spots.map(([x, y], i) => (i ? gone += Math.hypot(x - spots[i - 1][0], y - spots[i - 1][1]) : 0));
      const ms = Math.min(SEW_MOST_MS, path.length * SEW_EACH_MS);
      const when = far.map((at) => Math.round((at / gone) * ms));
      path.forEach((cell, i) => { cells[cell].firstChild.style.transitionDelay = `${when[i]}ms`; });
      line.style.strokeDasharray = `${gone} ${gone + 1}`;
      line.style.strokeDashoffset = gone;
      void line.getBoundingClientRect();
      line.style.transition = `stroke-dashoffset ${ms}ms linear`;
      line.style.strokeDashoffset = 0;
      return when;
    },
    /** Stretches the end of the thread to a point on the page, or back in if there isn't one. */
    reach(x, y) {
      if (x == null || !threaded.length) return end.setAttribute('d', '');
      const box = el.getBoundingClientRect();
      const inside = (n) => Math.max(0, Math.min(size, n * size));
      end.setAttribute('d', through([middle(threaded[threaded.length - 1]), [inside((x - box.left) / box.width), inside((y - box.top) / box.height)]]));
    },
    /** Pulls the thread out of the buttons it's in, from the start. Another can be going in already. */
    letGo() {
      const colour = getComputedStyle(line).stroke;
      const old = threaded.length > 1 && !reducedMotion() && line.cloneNode();
      this.thread([]);
      if (!old) return;
      const long = old.getTotalLength();
      old.setAttribute('class', 'gone');
      old.style.stroke = colour;
      old.style.strokeDasharray = `${long} ${long + 1}`;
      old.style.setProperty('--long', -long);
      old.addEventListener('animationend', () => old.remove());
      svg.append(old);
    },
    /** Sizes the lettering to go with a board this many pixels wide. */
    resize(px) { if (size) el.style.fontSize = `${px / size}px`; },
    ...squares(el, () => size),
  };
}
