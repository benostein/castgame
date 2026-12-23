// Mistitled on the TV. While everyone draws there's a blank page for each of them, and then one drawing
// goes up at a time with an empty label under it. The titles go up beside it for the vote, and
// after that the TV goes through who fell for what, before the real one goes on the label with the points.

import { fill, h } from '../../shared/client.js';
import { icon } from '../../shared/icons.js';
import { createSketchView } from '../../shared/sketch/sketch.js';
import { createClockBar, createScoreRows, playerOf, podium } from '../../shared/ui.js';
import { artistOf, foundBy, loadStyle, partOf, progress, revealed, revealTimes, standings, stepsShown } from './common.js';
import tune from './tune.js';

const TIMED = ['draw', 'title', 'vote'];

/** See "Sounds" in CLAUDE.md. */
export function sounds(was, now) {
  if (now.over) return was && !was.over ? [['win']] : [];
  if (!was) return [['start']];
  if (partOf(was) !== partOf(now)) return [[now.phase === 'reveal' ? 'end' : 'start']];
  // Someone else has finished.
  return (now.ready?.length || 0) > (was.ready?.length || 0) ? [['play']] : [];
}

/** What the TV shows by itself as time passes: each title that fooled someone, then the real one. */
export function cues(p) {
  if (p.phase !== 'reveal' || !p.deadline) return [];
  const { each } = revealTimes(p);
  return each.map((at, i) => [i === each.length - 1 ? 'good' : 'play', at]);
}

export const tickTo = (p) => (TIMED.includes(p.phase) ? p.deadline : null);

export const music = (p) => (TIMED.includes(p.phase) && !p.paused ? { tune, on: true, time: p.time, until: p.deadline } : { tune, on: false });

export function mount(root) {
  let state = null;
  let ticker = 0;
  let drawn = '';   // what's beside the drawing, so it's only rebuilt when it changes

  loadStyle();
  // While everyone draws.
  const wallClock = createClockBar();
  const pages = h('div.mt-tv-pages');
  const wall = h('div.mt-tv-wall', h('div.tv-heading', 'Draw what\u2019s on your phone'), wallClock.el, pages);
  // One drawing at a time.
  const canvas = h('div.mt-tv-canvas');
  const label = h('div.mt-tv-label');
  const heading = h('div.tv-heading');
  const clock = createClockBar();
  const beside = h('div.mt-tv-beside');
  const scores = createScoreRows();
  const hung = h('div.tv-split', h('div.tv-board', canvas, label), h('div.tv-side', heading, clock.el, beside));
  const final = h('div.final', { hidden: true });
  root.append(h('div.mt.mt-tv', wall, hung, final));
  const view = createSketchView(canvas);

  const player = (id) => playerOf(state, id);
  const names = (ids) => h(`div.mt-tv-names${ids.length > 3 ? '.many' : ''}`, ids.map((id) => h(`span.seat-${player(id).colour}`, h('span.dot'), h('span.name', player(id).name))));

  /** A page each, with a tick once they've finished. Built once, so ticks can come in by themselves. */
  function renderWall() {
    const p = state.public;
    if (pages.children.length !== p.players.length) {
      fill(pages, p.players.map(() => h('div', h('div.mt-tv-page', icon('check')), h('div.name'))));
      pages.className = `mt-tv-pages of-${p.players.length > 4 ? 'many' : 'few'}`;
    }
    p.players.forEach(({ id }, i) => {
      const el = pages.children[i];
      const who = player(id);
      el.className = `seat-${who.colour}${p.ready.includes(id) ? ' ready' : ''}${who.connected === false ? ' away' : ''}`;
      el.lastChild.textContent = who.name;
    });
  }

  function renderHeading() {
    const p = state.public;
    const { name, colour } = artistOf(state);
    heading.className = `tv-heading seat-${colour}`;
    if (p.phase === 'vote') fill(heading, 'Which is the real title?');
    else fill(heading, h('span.name', name), p.phase === 'title' ? ' drew this' : '\u2019s drawing');
  }

  const said = (text) => h(`div.mt-tv-said${text.length > 24 ? '.long' : ''}`, text);

  /** One title being gone through: who made it up and who fell for it, or that it's the real one. */
  function step(i) {
    const p = state.public;
    const { text, by, votes } = p.titles[i];
    if (i !== p.real) {
      return h('div.mt-tv-step',
        said(text),
        h('p', 'Fooled'), names(votes),
        by.length ? [h('p', 'Made up by'), names(by)] : h('p', 'Nobody made this one up. We did.'));
    }
    const found = foundBy(p);
    return h('div.mt-tv-step.real',
      h('p', 'The real title'), said(text),
      found.length ? [h('p', 'Found by'), names(found)] : h('p', 'Nobody found it'));
  }

  /** What goes under the clock: who's still writing, the titles, each one's story, then the scores. */
  function renderBeside() {
    const p = state.public;
    const shown = stepsShown(state);
    const told = revealed(state);
    const part = p.phase === 'reveal' ? (told ? 'told' : `step ${shown}`) : p.phase;
    const key = `${partOf(p)}:${part}`;
    if (key !== drawn) {
      drawn = key;
      if (p.phase === 'vote') {
        const titles = p.titles.map(({ text }) => h('div', text));
        fill(beside, h('div.mt-tv-titles', titles));
        // Forty wide letters need to be a bit smaller. People can always read it on their phone.
        for (const el of titles) if (el.scrollWidth > el.clientWidth) el.classList.add('long');
      }
      else if (part === 'told') fill(beside, scores.el, liked());
      else if (p.phase === 'reveal') fill(beside, shown > 0 && step(p.steps[shown - 1]));
      else fill(beside, scores.el);
      // Until then it's big beside the drawing, and it only needs saying once.
      const on = part === 'told';
      label.className = `mt-tv-label${on ? ' on' : ''}`;
      label.textContent = on ? p.titles[p.real].text : '';
    }
    if (p.phase !== 'title' && part !== 'told') return;
    scores.update(state, standings(state).map((e) => (
      { ids: [e.id], score: e.score, note: e.gain ? `+${e.gain}` : '', got: Boolean(p.ready?.includes(e.id)) })));
  }

  function liked() {
    const p = state.public;
    if (p.favourite == null) return null;
    return h('div.mt-tv-liked', h('p', `${artistOf(state).name}\u2019s favourite`), h('div.mt-tv-said', p.titles[p.favourite].text));
  }

  function render() {
    const p = state.public;
    const timed = p.paused || (TIMED.includes(p.phase) && Boolean(p.deadline));
    if (p.phase === 'draw') {
      wallClock.show(state, { timed, note: progress(p) });
      return renderWall();
    }
    clock.show(state, { timed, note: progress(p) });
    clock.el.hidden = p.phase === 'reveal' && !p.paused;
    renderHeading();
    renderBeside();
  }

  return {
    update(next) {
      state = next;
      const p = state.public;
      if (!p) return;
      clearInterval(ticker);
      wall.hidden = p.phase !== 'draw';
      hung.hidden = p.over || p.phase === 'draw';
      final.hidden = !p.over;
      if (p.over) return fill(final, podium(state, standings(state)));
      if (p.strokes) view.show(p.strokes, { animate: false });
      render();
      // The reveal goes on as time passes, not as messages arrive.
      if (p.deadline) ticker = setInterval(render, 200);
    },
    unmount() {
      clearInterval(ticker);
      view.destroy();
      root.replaceChildren();
    },
  };
}
