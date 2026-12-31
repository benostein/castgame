// Loosely Defined on the TV. The word is on a page from a dictionary with its meaning missing. Everything people made
// up goes up in a list for the vote, then the TV goes through who fell for what, and writes the real meaning in.

import { answerStep, revealCues, revealed, standings, stepsShown } from '../../shared/bluff.js';
import { fill, h } from '../../shared/client.js';
import { createClockBar, createScoreRows, podium, wordSize } from '../../shared/ui.js';
import { KINDS, loadStyle, partOf, progress, question } from './common.js';
import tune from './tune.js';

const TIMED = ['write', 'vote'];

/** See "Sounds" in CLAUDE.md. */
export function sounds(was, now) {
  if (now.over) return was && !was.over ? [['win']] : [];
  if (!was) return [['start']];
  if (partOf(was) !== partOf(now)) return [[now.phase === 'reveal' ? 'end' : 'start']];
  // Someone else has finished.
  return (now.ready?.length || 0) > (was.ready?.length || 0) ? [['play']] : [];
}

export const cues = revealCues;

export const tickTo = (p) => (TIMED.includes(p.phase) ? p.deadline : null);

export const music = (p) => (TIMED.includes(p.phase) && !p.paused ? { tune, on: true, time: p.time, until: p.deadline } : { tune, on: false });

// In vh: what there is for the list, and the most one row of it needs.
const LIST = 73;
const ROW = 10;
// A bit less than the page has, as "mugwump" is all wide letters.
export const WORD = 53;

export function mount(root) {
  let state = null;
  let ticker = 0;
  let drawn = '';   // what's up, so it's only rebuilt when it changes

  loadStyle();
  const word = h('div.ld-tv-word');
  const kind = h('div.ld-tv-kind');
  const meaning = h('div.ld-tv-meaning');
  const page = h('div.ld-tv-page', word, kind, meaning);
  const clock = createClockBar();
  const beside = h('div');
  const scores = createScoreRows();
  const split = h('div.tv-split', h('div.tv-board', page), h('div.tv-side', clock.el, beside));

  const heading = h('div.tv-heading');
  const voteClock = createClockBar();
  const list = h('div.ld-tv-list');
  const vote = h('div.ld-tv-vote', h('div.ld-tv-top', heading, voteClock.el), list);

  const final = h('div.final', { hidden: true });
  root.append(h('div.ld.ld-tv', split, vote, final));

  function renderPage(told) {
    const p = state.public;
    word.textContent = p.word;
    word.style.fontSize = wordSize(p.word, WORD, 13);
    kind.textContent = KINDS[p.kind];
    // Lines to be filled in, until it is.
    if (told) meaning.textContent = p.answers[p.real].text;
    else fill(meaning, [1, 2, 3, 4, 5].map(() => h('i')));
    meaning.classList.toggle('told', told);
  }

  function renderList() {
    const p = state.public;
    heading.textContent = question(p);
    const row = Math.min(ROW, LIST / p.answers.length);
    fill(list, p.answers.map(({ text }) => {
      const el = h('div', text);
      el.style.height = el.style.lineHeight = `${row * 0.86}vh`;
      el.style.marginBottom = `${row * 0.14}vh`;
      return el;
    }));
  }

  function render() {
    const p = state.public;
    const told = p.phase === 'reveal' && revealed(state);
    const shown = stepsShown(state);
    const key = `${partOf(p)}:${told ? 'told' : shown}`;
    if (key !== drawn) {
      drawn = key;
      if (p.phase === 'vote') renderList();
      else renderPage(told);
      if (p.phase === 'write' || told) fill(beside, scores.el);
      else fill(beside, shown > 0 && answerStep(state, p.answers, p.steps[shown - 1], { realLabel: 'The real meaning', long: 16 }));
    }
    const timed = p.paused || (TIMED.includes(p.phase) && Boolean(p.deadline));
    (p.phase === 'vote' ? voteClock : clock).show(state, { timed, note: progress(p) });
    clock.el.hidden = p.phase === 'reveal' && !p.paused;
    if (p.phase === 'write' || told) {
      scores.update(state, standings(state).map((e) => ({ ids: [e.id], score: e.score, gain: e.gain, got: Boolean(p.ready?.includes(e.id)) })));
    }
  }

  return {
    update(next) {
      state = next;
      const p = state.public;
      if (!p) return;
      clearInterval(ticker);
      split.hidden = p.over || p.phase === 'vote';
      vote.hidden = p.over || p.phase !== 'vote';
      final.hidden = !p.over;
      if (p.over) return fill(final, podium(state, standings(state)));
      render();
      // The reveal goes on as time passes, not as messages arrive.
      if (p.deadline) ticker = setInterval(render, 200);
    },
    unmount() {
      clearInterval(ticker);
      root.replaceChildren();
    },
  };
}
