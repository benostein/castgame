// Harmony on the TV: the clue over the dial on the left, and beside it whose clue it is, the clock and
// the scores. A shared dial moves as people turn it. Then a light runs along to the real spot, the zones come
// up around it, and the points go on.

import { fill, h } from '../../shared/client.js';
import { createClockBar, createScoreRows, playerOf, podium } from '../../shared/ui.js';
import { dialColour, dialView, guessers, loadStyle, overTitle, PINS_MS, pointsOut, SPOT_MS, standings, together, ZONES } from './common.js';
import { createDial } from './dial.js';
import tune from './tune.js';

// The clue goes over two lines at most, so it's smaller when it's long. In vh.
const CLUE_WIDTH = 96;
const CLUE_MOST = 11;
/** About how wide a letter is, in em, on the generous side. */
const LETTER = 0.6;

/** The clock's running, and people are at it. */
const busy = (p) => p.phase === 'write' || p.phase === 'guess';

/** See "Sounds" in CLAUDE.md. */
export function sounds(was, now) {
  if (now.over) return was && !was.over ? [[now.target && !now.winners.length ? 'end' : 'win']] : [];
  if (!was) return [['start']];
  if (now.phase !== was.phase || now.turn !== was.turn) return [[now.phase === 'reveal' ? 'end' : 'start']];
  return (now.ready?.length || 0) > (was.ready?.length || 0) ? [['play']] : [];
}

/** People's own guesses turning up, then the light getting to the spot: worth looking up for if somebody was close. */
export function cues(p) {
  if (p.phase !== 'reveal' || !p.deadline) return [];
  const from = p.deadline - p.time;
  return [...(p.pins?.length ? [['play', from + PINS_MS]] : []), [p.points >= 3 ? 'good' : 'play', from + SPOT_MS]];
}

export const tickTo = (p) => (busy(p) ? p.deadline : null);

/** Everyone's usually done before the clock is, so it goes round and round instead of building to an end. */
export const music = (p) => ({ tune, on: busy(p) && !p.paused });

export function mount(root) {
  let state = null;
  let ticker = 0;
  let settled = true;   // nothing more to show until the next update

  loadStyle(() => dial.fit());
  const clue = h('div.hm-tv-clue');
  const dial = createDial({ zones: ZONES });
  const how = h('div.hm-tv-how',
    h('p', "There's a secret spot on the dial on your phone."),
    h('p', 'Write a clue that belongs right there.'));
  const board = h('div.tv-board', clue, how, dial.el);
  const heading = h('div');
  const clock = createClockBar();
  const scores = createScoreRows();
  const total = h('div.hm-tv-total');
  const layout = h('div.tv-split', board, h('div.tv-side', h('div.hm-tv-top', heading, clock.el), total, scores.el));
  const final = h('div.final', { hidden: true });
  root.append(h('div.hm.hm-tv', layout, final));

  function renderClock() {
    const p = state.public;
    clock.show(state, { timed: busy(p) || p.paused, note: p.phase === 'write' ? '' : `Clue ${p.turn + 1} of ${p.turns}` });
  }

  function renderBoard() {
    const p = state.public;
    const writing = p.phase === 'write';
    board.classList.toggle('writing', writing);
    // Once they've done it, they know.
    how.hidden = !writing || p.turn > 0;
    clue.textContent = p.clue || '';
    if (p.clue) {
      const longest = Math.max(...p.clue.split(' ').map((word) => word.length));
      const size = Math.min(CLUE_MOST, CLUE_WIDTH / (longest * LETTER), (CLUE_WIDTH * 1.6) / (p.clue.length * LETTER));
      clue.style.fontSize = `${size}vh`;
    }
    dial.el.className = dial.el.className.replace(/ ?seat-\d+/, '');
    const colour = !writing && dialColour(state);
    if (colour) dial.el.classList.add(colour);
    dial.show(writing ? { rest: p.sides ? 50 : null } : dialView(state));

    if (writing) {
      heading.className = 'tv-heading';
      heading.textContent = 'Write your clues';
    } else {
      const giver = playerOf(state, p.giver);
      heading.className = `tv-heading seat-${giver.colour}`;
      fill(heading, h('span.name', giver.name), "'s clue");
    }
  }

  function renderScores() {
    const p = state.public;
    const at = p.phase === 'guess' ? guessers(p) : p.players.map((e) => e.id);
    const all = standings(state);
    // Together there's one score, over a list of who's done what they have to.
    total.hidden = !together(p);
    if (together(p)) {
      fill(total, h('b', String(all[0].score)), h('span.note', all[0].gain ? `+${all[0].gain}` : ''), h('span', `${p.target} to win`));
      return scores.update(state, p.players.map(({ id }) => ({ ids: [id], got: busy(p) && at.includes(id) && p.ready.includes(id), active: p.phase !== 'write' && id === p.giver })));
    }
    scores.update(state, all.map((e) => {
      const ids = e.players || [e.id];
      const doing = ids.filter((id) => at.includes(id));
      const done = doing.filter((id) => p.ready?.includes(id)).length;
      const got = busy(p) && done > 0 && done === doing.length;
      // A team is one row, so it says how many of them there are to come.
      const note = p.phase === 'reveal' ? (e.gain ? `+${e.gain}` : '') : p.sides && done && !got ? `${done} of ${doing.length}` : '';
      return { ids, score: e.score, note, got, active: p.phase !== 'write' && ids.includes(p.giver) };
    }));
  }

  function render() {
    renderBoard();
    renderScores();
    renderClock();
    settled = pointsOut(state);
  }

  return {
    update(next) {
      state = next;
      const p = state.public;
      if (!p) return;
      clearInterval(ticker);
      layout.hidden = p.over;
      final.hidden = !p.over;
      if (p.over) {
        return fill(final, together(p)
          ? [h('div.title', overTitle(state)), h('div.hm-tv-total', h('b', String(p.sides[0].score)), h('span', `${p.target} to win`))]
          : podium(state, standings(state)));
      }
      render();
      if (!p.deadline) return;
      // The reveal goes on as time passes, not as messages arrive.
      ticker = setInterval(() => (settled ? renderClock() : render()), 200);
    },
    unmount() {
      clearInterval(ticker);
      root.replaceChildren();
    },
  };
}
