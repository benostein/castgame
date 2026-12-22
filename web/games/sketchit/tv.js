// Sketch It on the TV: the drawing big on the left, and beside it who's drawing, the blanks,
// the clock, the guesses and the scores. At the end, the final scores.

import { fill, formatTime, h, secondsLeft } from '../../shared/client.js';
import { createSketchView } from '../../shared/sketch/sketch.js';
import { winsTag } from '../../shared/ui.js';
import { letterCount, loadStyle, ranked, renderBlanks } from './common.js';

/** See "Sounds" in CLAUDE.md. */
export function sounds(was, now) {
  if (!was) return [['start']];
  if (now.over) return was.over ? [] : [['win']];
  const out = [];
  const before = was.turn === now.turn ? was.correct?.length || 0 : 0;
  if ((now.correct?.length || 0) > before) out.push(['good']);
  // The last person getting it shows the word in the same moment, so let theirs finish first.
  if (now.phase === 'reveal' && was.phase !== 'reveal' && !now.skipped) out.push(['end', out.length ? 0.6 : 0]);
  return out;
}

export const tickTo = (p) => (p.phase === 'draw' ? p.deadline : null);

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
  const clock = h('div.si-tv-clock', h('span.time'), h('div.bar', h('div.fill')));
  const guesses = h('div.si-tv-guesses');
  const scores = h('div.si-tv-scores');
  const final = h('div.si-tv-final', { hidden: true });
  const layout = h('div.si-tv-layout',
    h('div.si-tv-left', frame, note),
    h('div.si-tv-side', h('div.si-tv-head', who, progress), word, clock, guesses, scores));
  root.append(h('div.si.si-tv', layout, final));
  const view = createSketchView(frame);

  const player = (id) => state.room.players.find((p) => p.id === id) || { name: 'Someone', colour: 0 };

  function renderClock() {
    const p = state.public;
    const timed = (p.phase === 'draw' || p.phase === 'choose') && p.deadline;
    clock.classList.toggle('off', !timed && !p.paused);
    if (p.paused) {
      clock.firstChild.textContent = 'Paused';
      return;
    }
    if (!timed) return;
    const msLeft = Math.max(0, p.deadline - (Date.now() + state.clockOffset));
    const left = secondsLeft(p.deadline, state.clockOffset);
    clock.firstChild.textContent = formatTime(left);
    clock.classList.toggle('low', p.phase === 'draw' && left <= 10);
    clock.querySelector('.fill').style.transform = `scaleX(${Math.min(1, msLeft / p.time)})`;
  }

  /** Score rows are built once per line-up and then updated, so they can slide into rank order. */
  function renderScores() {
    const p = state.public;
    const key = p.players.map((e) => e.id).join(',');
    if (key !== lineUp) {
      lineUp = key;
      scores.replaceChildren(...p.players.map((e) =>
        h('div.si-tv-score', { 'data-id': e.id }, h('span.dot'), h('span.name'), h('span.gain'), h('span.points'))));
    }
    const order = ranked(p).map((e) => e.id);
    const gains = new Map((p.correct || []).map((c) => [c.id, c.points]));
    if (p.drawer && p.drawerPoints) gains.set(p.drawer, p.drawerPoints);
    for (const e of p.players) {
      const pl = player(e.id);
      const row = scores.querySelector(`[data-id="${e.id}"]`);
      const drawing = !p.over && p.drawer === e.id;
      row.className = `si-tv-score seat-${pl.colour}${drawing ? ' drawing' : ''}${pl.connected === false ? ' away' : ''}`;
      row.style.order = String(order.indexOf(e.id));
      row.children[1].textContent = pl.name;
      // What each person just got, shown while the drawing is on and through the reveal.
      const gain = gains.get(e.id);
      row.children[2].textContent = gain ? `+${gain}` : '';
      row.children[3].textContent = String(e.score);
    }
  }

  function renderSide() {
    const p = state.public;
    const drawer = player(p.drawer);
    who.className = `si-tv-who seat-${drawer.colour}`;
    who.replaceChildren(h('span.name', drawer.name),
      p.phase === 'choose' ? ' is choosing a word' : p.phase === 'draw' ? ' is drawing' : ' drew');
    progress.textContent = `Drawing ${p.turn + 1} of ${p.turns}`;

    if (p.phase === 'reveal') {
      word.className = 'si-tv-word reveal';
      word.replaceChildren(h('div.si-label', p.skipped ? 'Skipped' : 'It was'), h('div.si-answer', p.word || '?'));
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
      fill(guesses,
        got.length ? h('div.si-chips', got) : null,
        p.aloud && p.phase === 'draw' ? h('div.si-shout', 'Shout out your guesses!') : null,
        ...wrong,
      );
      if (p.phase === 'reveal' && !p.correct.length) guesses.append(h('div.si-hint', p.skipped ? '' : 'Nobody got it'));
    } else {
      guesses.replaceChildren();
    }
  }

  function renderFinal() {
    const p = state.public;
    const names = p.winners.map((id) => player(id).name);
    final.replaceChildren(
      h('div.si-tv-title', !names.length ? 'Nobody scored' : names.length > 1 ? `${names.join(' and ')} tie` : `${names[0]} wins`),
      h('div.si-tv-podium', ranked(p).map((e, i) => h(`div.si-tv-place.seat-${player(e.id).colour}`,
        { style: `animation-delay: ${i * 120}ms` },
        h('span.dot'), h('span.name', player(e.id).name), winsTag(player(e.id)), h('span.points', String(e.score))))));
  }

  function update(next) {
    state = next;
    const p = state.public;
    if (!p) return;
    layout.hidden = p.over;
    final.hidden = !p.over;
    clearInterval(ticker);
    if (p.over) return renderFinal();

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
