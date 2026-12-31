// Loose Threads on the TV: the buttons on the left, and beside them the clock and how many words everyone has. Then
// the best word each side had to itself, threaded one at a time, and one that nobody found.

import { fill, h, secondsLeft } from '../../shared/client.js';
import { createClockBar, createScoreRows, playerOf, podium, standings, standingsWhen, wordSize } from '../../shared/ui.js';
import {
  createButtons, loadStyle, revealed, revealTimes, roundLine, RULES, sideColour, stepShown, wordCount, worth,
} from './common.js';
import tune from './tune.js';

const found = (p) => p.sides.reduce((sum, side) => sum + side.count, 0);

/** See "Sounds" in CLAUDE.md. */
export function sounds(was, now) {
  if (now.over) return was && !was.over ? [['win']] : [];
  // It starts when the letters appear. Until then the ticks count down to them.
  if (!was) return [];
  if (was.phase !== now.phase) return now.phase === 'play' ? [['start']] : now.phase === 'reveal' ? [['end']] : [];
  return now.phase === 'play' && found(now) > found(was) ? [['play']] : [];
}

/** Each word as it's threaded, then the points. */
export function cues(p) {
  if (p.phase !== 'reveal' || !p.deadline) return [];
  const { each, result } = revealTimes(p);
  return [...each.map((at) => ['play', at]), ...(p.sides.some((side) => side.gain) ? [['good', result]] : [])];
}

export const tickTo = (p) => (p.phase === 'ready' || p.phase === 'play' ? p.deadline : null);

export const music = (p) => (p.phase === 'play' && !p.paused ? { tune, on: true, time: p.time, until: p.deadline } : { tune, on: false });

export function mount(root) {
  let state = null;
  let ticker = 0;
  let drawn = null;   // the word that's up in a reveal

  loadStyle(() => fit());
  const board = createButtons();
  const count = h('div.lt-tv-count');
  const heading = h('div.tv-heading');
  const clock = createClockBar();
  const scores = createScoreRows();
  const said = h('div.lt-tv-said');
  const split = h('div.tv-split', h('div.tv-board', board.el, count), h('div.tv-side', heading, clock.el, scores.el, said));
  const final = h('div.final', { hidden: true });
  root.append(h('div.lt.lt-tv', split, final));

  const fit = () => board.resize(board.el.clientWidth);
  window.addEventListener('resize', fit);

  function renderStep() {
    const step = stepShown(state);
    // By the word, as every update is a new copy, and sewing it again would undo it first.
    if (drawn && step?.word === drawn.word && state.public.index === drawn.index) return;
    drawn = { word: step?.word, index: state.public.index };
    if (!step) {
      board.thread([]);
      return fill(said);
    }
    const when = board.sew(step.path, step.side == null ? null : sideColour(state, step.side));
    const after = { style: `animation-delay: ${when[when.length - 1]}ms` };
    const nobody = step.side == null;
    fill(said, h(`div.lt-tv-word${nobody ? '' : `.seat-${sideColour(state, step.side)}`}`,
      h('p', nobody ? 'Nobody found' : playerOf(state, step.id).name),
      h('b', { style: `font-size: ${wordSize(step.word, 62, 9)}` }, [...step.word].map((letter, i) => h('span', { style: `animation-delay: ${when[i]}ms` }, letter))),
      nobody ? step.meaning && h('p.lt-tv-meaning', after, step.meaning) : h('p.lt-tv-worth', after, `+${worth(step.word)}`)));
  }

  function render() {
    const p = state.public;
    const ready = p.phase === 'ready';
    const shown = revealed(state);
    count.textContent = !ready ? '' : p.paused ? 'Paused' : p.deadline ? String(secondsLeft(p.deadline, state.clockOffset)) : '';
    clock.el.hidden = p.phase !== 'play';
    clock.show(state, { note: roundLine(p) });
    const rows = p.phase === 'reveal' ? standingsWhen(shown, p) : standings(p);
    scores.update(state, rows.map(({ players, score, gain, count: n }) => ({
      ids: players, score, gain: p.phase === 'reveal' ? gain : 0, note: p.phase === 'play' && n ? wordCount(n) : '',
    })));
    if (p.phase === 'reveal') renderStep();
  }

  return {
    update(next) {
      state = next;
      const p = state.public;
      if (!p) return;
      clearInterval(ticker);
      split.hidden = p.over;
      final.hidden = !p.over;
      if (p.over) return fill(final, podium(state, standings(p)));
      heading.hidden = p.phase === 'play';
      heading.textContent = roundLine(p) || (p.phase === 'ready' ? 'Get ready' : "Time's up");
      board.update(p);
      if (p.phase !== 'reveal') {
        // Built again only for the next reveal.
        drawn = null;
        board.thread([]);
        const rules = p.phase === 'ready' && p.index === 0;
        if (!rules) fill(said);
        else if (!said.firstChild) fill(said, h('div.lt-tv-rules', RULES.map((rule) => h('p', rule))));
      } else if (!drawn) {
        fill(said);
      }
      fit();
      render();
      if (p.deadline) ticker = setInterval(render, 200);
    },
    unmount() {
      clearInterval(ticker);
      window.removeEventListener('resize', fit);
      root.replaceChildren();
    },
  };
}
