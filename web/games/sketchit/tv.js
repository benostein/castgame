// Sketch It on the TV: the drawing big on the left, and beside it who's drawing, the clock, the blanks,
// the scores and the latest guesses. At the end, the final scores.

import { fill, h } from '../../shared/client.js';
import { createSketchView } from '../../shared/sketch/sketch.js';
import { createClockBar, createScoreRows, playerOf, podium, teamName } from '../../shared/ui.js';
import { blanksWidth, guessers, loadStyle, refill, renderBlanks, standings } from './common.js';
import tune from './tune.js';

// The word is on one line, so it's smaller when it's long. In vh.
const WORD_WIDTH = 64;
const BLANKS_MOST = 6.4;
const ANSWER_MOST = 7.5;
/** About how wide a capital is, in em, on the generous side. */
const CAPITAL = 0.68;

/** See "Sounds" in CLAUDE.md. */
export function sounds(was, now) {
  if (!was) return [['start']];
  if (now.over) return was.over ? [] : [['win']];
  // Someone else's go, then they've picked a word and the clock's running.
  if (was.turn !== now.turn) return [[now.phase === 'draw' ? 'start' : 'turn']];
  if (now.phase === 'draw' && was.phase !== 'draw') return [['start']];
  const out = [];
  if ((now.correct?.length || 0) > (was.correct?.length || 0)) out.push(['good']);
  // The last person getting it shows the word in the same moment, so let theirs finish first. Nothing
  // had begun if the drawer was skipped before picking a word.
  if (now.phase === 'reveal' && was.phase === 'draw') out.push(['end', out.length ? 0.6 : 0]);
  // A wrong guess, or another letter of the word.
  const changed = (key) => JSON.stringify(now[key]) !== JSON.stringify(was[key]);
  if (now.phase === 'draw' && !out.length && (changed('feed') || changed('blanks'))) out.push(['play']);
  return out;
}

export const tickTo = (p) => (p.phase === 'draw' ? p.deadline : null);

export const music = (p) => (p.phase === 'draw' && !p.paused ? { tune, on: true, time: p.time, until: p.deadline } : { tune, on: false });

export function mount(root) {
  let state = null;
  let ticker = 0;

  loadStyle();
  const frame = h('div.si-tv-canvas');
  const note = h('div.si-tv-note');   // over the paper while there's nothing to draw yet
  const who = h('div');
  const guessing = h('div.si-tv-guessing');
  const clock = createClockBar();
  const word = h('div.si-tv-word');
  const blanks = h('div.si-blanks');
  const scores = createScoreRows();
  const guesses = h('div.tv-latest');
  const final = h('div.final', { hidden: true });
  const layout = h('div.tv-split',
    h('div.tv-board', frame, note),
    h('div.tv-side', h('div.si-tv-top', who, guessing, clock.el, word), scores.el, guesses));
  root.append(h('div.si.si-tv', layout, final));
  const view = createSketchView(frame);

  const player = (id) => playerOf(state, id);

  function renderClock() {
    const p = state.public;
    const timed = p.paused || Boolean((p.phase === 'draw' || p.phase === 'choose') && p.deadline);
    // The word goes in its place once it's out.
    clock.el.hidden = p.phase === 'reveal' && !p.paused;
    clock.show(state, { timed, matters: p.phase === 'draw', note: `Drawing ${p.turn + 1} of ${p.turns}` });
  }

  function renderScores() {
    const p = state.public;
    const gains = new Map((p.correct || []).map((c) => [c.id, c.points]));
    if (p.drawer && p.drawerPoints) gains.set(p.drawer, p.drawerPoints);
    scores.update(state, standings(p).map((e) => {
      const ids = e.players || [e.id];
      // What they just got, shown while the drawing is on and through the reveal.
      const gain = ids.reduce((sum, id) => sum + (gains.get(id) || 0), 0);
      return { ids, score: e.score, note: gain ? `+${gain}` : '', got: p.correct?.some((c) => ids.includes(c.id)) };
    }));
  }

  /** Who got it, once the word's out. The ticks say who if it was a few of them. */
  function whoGotIt() {
    const { correct, skipped } = state.public;
    if (skipped) return '';
    if (!correct.length) return 'Nobody got it';
    if (correct.length === 1) return `${player(correct[0].id).name} got it`;
    return correct.length === guessers(state.public).length ? 'Everyone got it' : `${correct.length} people got it`;
  }

  function renderSide() {
    const p = state.public;
    const drawer = player(p.drawer);
    who.className = `tv-heading seat-${drawer.colour}`;
    who.replaceChildren(h('span.name', drawer.name),
      p.phase === 'choose' ? ' is choosing' : p.phase === 'draw' ? ' is drawing' : ' drew');
    // Only one team can guess, so say which.
    guessing.textContent = p.sides && p.phase !== 'reveal' ? `${teamName(state, guessers(p))} guessing` : '';

    word.className = `si-tv-word${p.phase === 'reveal' ? ' reveal' : ''}`;
    if (p.phase === 'reveal') {
      const text = p.word || '?';
      const size = Math.min(ANSWER_MOST, WORD_WIDTH / (text.length * CAPITAL));
      refill(word, h('div.si-label', p.skipped ? 'Skipped' : 'It was'),
        h('div.si-answer', { style: `font-size: ${size}vh` }, text), h('div.si-tv-got', whoGotIt()));
    } else if (p.phase === 'draw') {
      renderBlanks(blanks, p.blanks);
      blanks.style.fontSize = `${Math.min(BLANKS_MOST, WORD_WIDTH / blanksWidth(p.blanks))}vh`;
      if (!word.contains(blanks)) word.replaceChildren(blanks);
    } else {
      word.replaceChildren();
    }

    // Wrong guesses. Whoever's right has a tick by their score.
    if (p.phase === 'draw' && p.aloud) refill(guesses, h('div.si-shout', 'Shout out your guesses!'));
    else if ((p.phase === 'draw' || p.phase === 'reveal') && !p.aloud) {
      refill(guesses, [...p.feed].reverse().map((g) =>
        h(`div.si-guess-line.seat-${player(g.id).colour}`, h('b', player(g.id).name), ` ${g.text}`)));
    } else guesses.replaceChildren();
  }

  function update(next) {
    state = next;
    const p = state.public;
    if (!p) return;
    layout.hidden = p.over;
    final.hidden = !p.over;
    clearInterval(ticker);
    if (p.over) return fill(final, podium(state, standings(p)));

    view.show(p.strokes || [], { animate: p.phase === 'draw' });
    note.hidden = p.phase !== 'choose';
    note.textContent = p.phase === 'choose' ? `${player(p.drawer).name} is picking a word…` : '';
    renderSide();
    renderScores();
    renderClock();
    if (p.deadline) ticker = setInterval(renderClock, 250);
  }

  return {
    update,
    unmount() {
      clearInterval(ticker);
      view.destroy();
      root.replaceChildren();
    },
  };
}
