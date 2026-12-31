// Nod Along on the TV. The words are on the left, and on the right what everyone should be doing now, over whose go it
// is. Who the bluffer was gets the space the words have, and then they're back for the last guess.

import { fill, h } from '../../shared/client.js';
import { icon } from '../../shared/icons.js';
import { createClockBar, createScoreRows, playerOf, podium, standings, wordSize } from '../../shared/ui.js';
import { isCaught, loadStyle, outcome, RULES, roundLine, speakers, TRUTH_AT, unmasked, VERDICT_AT, VOTES_AT } from './common.js';
import tune from './tune.js';

/** A word on the board has to be smaller if the longest part of it that can't be split over two lines is over this. */
const WIDE = 10;
export const sizeOf = (word) => (Math.max(...word.split(/[ -]/).map((part) => part.length)) > WIDE ? '.long' : '');

/** See "Sounds" in CLAUDE.md. */
export function sounds(was, now) {
  if (now.over) return was && !was.over ? [['win']] : [];
  if (!was) return [['start']];
  if (was.phase !== now.phase) {
    if (now.phase === 'look') return [['start']];
    if (now.phase === 'clue' || now.phase === 'guess') return [['turn']];
    if (now.phase === 'vote') return [['good']];
    if (was.phase === 'guess') return [[now.guess === now.secret ? 'good' : 'wrong']];
    return [];   // see cues
  }
  if (now.phase === 'clue') return now.said > was.said ? [['turn']] : [];
  return (now.ready?.length || 0) > (was.ready?.length || 0) ? [['play']] : [];
}

/** Who got the votes, then who it was. */
export function cues(p) {
  if (p.phase !== 'unmask' || !p.deadline) return [];
  const from = p.deadline - p.time;
  return [['play', from + VOTES_AT], ...(isCaught(p) ? [['wrong', from + VERDICT_AT]] : [['play', from + VERDICT_AT], ['good', from + TRUTH_AT]])];
}

export const tickTo = (p) => (p.phase === 'guess' ? p.deadline : null);

/** While people think and take their turns, and quiet for the argument. */
export const music = (p) => ({ tune, on: (p.phase === 'look' || p.phase === 'clue') && !p.paused });

export function mount(root) {
  let state = null;
  let ticker = 0;
  let round = '';    // the board that's up

  loadStyle();
  const rules = h('ol.na-tv-rules');
  const board = h('div.na-tv-board');
  const verdict = h('div.na-tv-verdict');
  const topic = h('span.topic');
  const count = h('span');
  const what = h('div.na-tv-what');
  const clock = createClockBar();
  const people = h('div.na-tv-people');
  const scores = createScoreRows();
  const split = h('div.tv-split', h('div.tv-board', board, verdict),
    h('div.tv-side.na-tv-side', h('div.na-tv-aside', topic, count), what, clock.el, people, scores.el));
  const final = h('div.final', { hidden: true });
  root.append(h('div.na.na-tv', rules, split, final));

  const name = (id) => playerOf(state, id).name;
  const coloured = (id) => h(`b.seat-${playerOf(state, id).colour}`, name(id));

  /** What everyone should be doing, and a bit more about it. */
  function doing() {
    const p = state.public;
    switch (p.phase) {
      case 'look': return [['Look at your phone'], 'Think of one word about the secret'];
      case 'clue': return [[coloured(p.speaker), "'s go"], 'Say one word about it, out loud'];
      case 'vote': return [["Who's the bluffer?"], 'Talk it over, then vote on your phone'];
      case 'guess': return [[coloured(p.bluffer), "'s last chance"], 'Pick the word on your phone'];
      case 'result': return [[outcome(p, name(p.bluffer))]];
      default: return [['The votes are in']];
    }
  }

  function renderBoard() {
    const p = state.public;
    if (round !== p.words.join()) {
      round = p.words.join();
      fill(board, p.words.map((word) => h(`div${sizeOf(word)}`, word)));
    }
    [...board.children].forEach((el, i) => {
      el.classList.toggle('secret', i === p.secret);
      el.classList.toggle('missed', i === p.guess && i !== p.secret);
    });
  }

  function renderPeople() {
    const p = state.public;
    const order = speakers(p);
    const done = p.phase === 'clue' ? order.slice(0, p.said) : p.ready || [];
    const votes = p.phase === 'unmask' && unmasked(state) ? p.votes : {};
    const rows = order.map((id) => {
      const cls = `${p.speaker === id || (p.phase === 'guess' && p.bluffer === id) ? '.active' : ''}${done.includes(id) ? '.got' : ''}`;
      return h(`div.na-tv-person.seat-${playerOf(state, id).colour}${cls}`, h('span.dot'), icon('check'), h('span.name', name(id)),
        votes[id] && h('span.na-tv-for', 'for ', coloured(votes[id])));
    });
    if (people.children.length !== rows.length) return fill(people, rows);
    rows.forEach((row, i) => { if (!people.children[i].isEqualNode(row)) people.children[i].replaceWith(row); });
  }

  /** One line at a time, each in its place from the start so nothing jumps. */
  function renderVerdict() {
    const p = state.public;
    const at = unmasked(state);
    const caught = isCaught(p);
    const big = (id) => h(`div.na-tv-name.seat-${playerOf(state, id).colour}`, { style: `font-size: ${wordSize(name(id), 86, 14)}` }, name(id));
    const votes = Object.keys(p.votes).length;
    const lines = [
      ...(p.accused ? [h('p', 'The most votes went to'), big(p.accused)] : [h('div.na-tv-name', votes ? "It's a tie" : 'Nobody voted')]),
      h(`p.na-tv-is${caught ? '.caught' : ''}`, caught ? 'The bluffer!' : p.accused ? 'Not the bluffer' : 'So the bluffer gets away'),
      ...(caught ? [] : [h('p', 'It was'), big(p.bluffer)]),
    ];
    const steps = [...(p.accused ? [1, 1] : [1]), caught ? 3 : 2, 3, 3];
    lines.forEach((el, i) => el.classList.toggle('up', at >= steps[i]));
    if (verdict.children.length !== lines.length || verdict.dataset.round !== round) fill(verdict, lines);
    else lines.forEach((el, i) => { verdict.children[i].className = el.className; });
    verdict.dataset.round = round;
  }

  function render() {
    const p = state.public;
    if (p.phase === 'unmask') renderVerdict();
    if (p.phase === 'guess') clock.show(state);
    if (p.phase !== 'result') renderPeople();
  }

  return {
    update(next) {
      state = next;
      const p = state.public;
      if (!p) return;
      clearInterval(ticker);
      rules.hidden = p.phase !== 'rules';
      split.hidden = p.over || p.phase === 'rules';
      final.hidden = !p.over;
      if (p.over) return fill(final, podium(state, standings(p)));
      if (p.phase === 'rules') {
        if (!rules.firstChild) fill(rules, RULES.map((rule, i) => h('li', h('span', String(i + 1)), rule)));
        return;
      }
      renderBoard();
      board.hidden = p.phase === 'unmask';
      verdict.hidden = p.phase !== 'unmask';
      if (verdict.hidden) fill(verdict);
      topic.textContent = p.topic;
      count.textContent = roundLine(p);
      const [line, more] = doing();
      const now = h('div', h('div.na-tv-line', line), more && h('p', more));
      if (!what.firstChild?.isEqualNode(now)) fill(what, now);
      clock.el.hidden = p.phase !== 'guess';
      const done = p.phase === 'result';
      people.hidden = done;
      scores.el.hidden = !done;
      if (done) scores.update(state, standings(p).map(({ id, score, gain }) => ({ ids: [id], score, gain })));
      render();
      if (p.deadline) ticker = setInterval(render, p.phase === 'unmask' ? 100 : 200);
    },
    unmount() {
      clearInterval(ticker);
      root.replaceChildren();
    },
  };
}
