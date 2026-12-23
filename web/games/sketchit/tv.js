// Sketch It on the TV: the drawing big on the left, and beside it who's drawing, the blanks,
// the clock, the guesses and the scores. At the end, the final scores.

import { fill, h } from '../../shared/client.js';
import { createSketchView } from '../../shared/sketch/sketch.js';
import { createClockBar, playerOf, podium, teamColour, teamName } from '../../shared/ui.js';
import { guessers, letterCount, loadStyle, refill, renderBlanks, standings } from './common.js';
import tune from './tune.js';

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
  let lineUp = '';

  loadStyle();
  const frame = h('div.si-tv-canvas');
  const note = h('div.si-tv-note');   // over the paper while there's nothing to draw yet
  const who = h('div.si-tv-who');
  const progress = h('div.si-tv-progress');
  const word = h('div.si-tv-word');
  const blanks = h('div.si-blanks');
  const count = h('div.si-count');
  const clock = createClockBar('si-tv-clock');
  const guesses = h('div.si-tv-guesses');
  const chips = h('div.si-chips');
  const scores = h('div.si-tv-scores');
  const final = h('div.final', { hidden: true });
  const layout = h('div.si-tv-layout',
    h('div.si-tv-left', frame, note),
    h('div.si-tv-side', h('div.si-tv-head', who, progress), word, clock.el, guesses, scores));
  root.append(h('div.si.si-tv', layout, final));
  const view = createSketchView(frame);

  const player = (id) => playerOf(state, id);

  function renderClock() {
    const p = state.public;
    const timed = (p.phase === 'draw' || p.phase === 'choose') && p.deadline;
    clock.el.classList.toggle('off', !timed && !p.paused);
    if (timed || p.paused) clock.show(state, { matters: p.phase === 'draw' });
  }

  /** Score rows are built once per line-up and then updated, so they can slide into rank order. */
  function renderScores() {
    const p = state.public;
    // One row each, or one for each team.
    const rows = (p.sides || p.players).map((e) => ({ ids: e.players || [e.id], score: e.score }));
    const key = rows.map((e) => e.ids.join('+')).join(',');
    if (key !== lineUp) {
      lineUp = key;
      fill(scores, rows.map(() => h('div.si-tv-score', h('span.dot'), h('span.name'), h('span.gain'), h('span.points'))));
    }
    const place = standings(p).map((e) => e.i);
    const gains = new Map((p.correct || []).map((c) => [c.id, c.points]));
    if (p.drawer && p.drawerPoints) gains.set(p.drawer, p.drawerPoints);
    rows.forEach(({ ids, score }, i) => {
      const row = scores.children[i];
      const drawing = !p.over && ids.includes(p.drawer);
      const away = ids.every((id) => player(id).connected === false);
      row.className = `si-tv-score seat-${teamColour(state, ids)}${drawing ? ' drawing' : ''}${away ? ' away' : ''}`;
      row.style.order = String(place.indexOf(i));
      row.children[1].textContent = teamName(state, ids);
      // What they just got, shown while the drawing is on and through the reveal.
      const gain = ids.reduce((sum, id) => sum + (gains.get(id) || 0), 0);
      row.children[2].textContent = gain ? `+${gain}` : '';
      row.children[3].textContent = String(score);
    });
  }

  function renderSide() {
    const p = state.public;
    const drawer = player(p.drawer);
    who.className = `si-tv-who seat-${drawer.colour}`;
    who.replaceChildren(h('span.name', drawer.name),
      p.phase === 'choose' ? ' is choosing a word' : p.phase === 'draw' ? ' is drawing' : ' drew');
    // Only one team can guess, so say which.
    const guessing = p.sides && p.phase !== 'reveal' ? ` \u00b7 ${teamName(state, guessers(p))} guessing` : '';
    progress.textContent = `Drawing ${p.turn + 1} of ${p.turns}${guessing}`;

    if (p.phase === 'reveal') {
      word.className = 'si-tv-word reveal';
      refill(word, h('div.si-label', p.skipped ? 'Skipped' : 'It was'), h('div.si-answer', p.word || '?'));
    } else if (p.phase === 'draw') {
      word.className = 'si-tv-word';
      renderBlanks(blanks, p.blanks);
      count.textContent = `${letterCount(p.blanks)} letters`;
      if (!word.contains(blanks)) word.replaceChildren(blanks, count);
    } else {
      word.className = 'si-tv-word';
      word.replaceChildren();
    }

    // Right guesses as chips, wrong ones underneath, newest last.
    if (p.phase === 'draw' || p.phase === 'reveal') {
      const got = p.correct.map((c) => h(`span.si-chip.seat-${player(c.id).colour}`, { 'data-id': c.id }, h('span.dot'), `${player(c.id).name} got it`));
      const wrong = p.aloud ? [] : p.feed.slice(-6).map((g) =>
        h(`div.si-guess-line.seat-${player(g.id).colour}`, h('b', player(g.id).name), ` ${g.text}`));
      refill(chips, got);
      refill(guesses,
        got.length && chips,
        p.aloud && p.phase === 'draw' && h('div.si-shout', 'Shout out your guesses!'),
        wrong,
        p.phase === 'reveal' && !got.length && h('div.si-hint', p.skipped ? '' : 'Nobody got it'),
      );
    } else {
      guesses.replaceChildren();
    }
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
