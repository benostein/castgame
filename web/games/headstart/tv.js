// Head Start on the TV. How it goes, if anyone's new to it. Then the letter turns over and moves aside for the
// categories, which stay up with it while everyone writes. After that it's one category at a time with what everyone
// had for it, and anything that's challenged on its own.

import { fill, h, hostNow } from '../../shared/client.js';
import { icon } from '../../shared/icons.js';
import { createClockBar, createScoreRows, phaseAge, playerOf, podium, standings } from '../../shared/ui.js';
import { challenged, EACH_CATEGORY, FIRST_CATEGORY, loadStyle, MOVE_AT, roundLine, RULES, TURN_AT, voters } from './common.js';
import tune from './tune.js';

/** More answers than this go in two columns. */
const ONE_COLUMN = 4;

/** Longer than this and an answer has to be smaller. */
const LONG = 18;

const outs = (p) => p.answers.filter(({ verdict }) => verdict === 'out').length;

/** See "Sounds" in CLAUDE.md. */
export function sounds(was, now) {
  if (now.over) return was && !was.over ? [['win']] : [];
  if (!was) return [['start']];
  if (was.phase !== now.phase) {
    if (now.phase === 'deal') return [];   // see cues
    if (now.phase === 'write') return [['start']];
    if (was.phase === 'write') return [['end']];
    if (now.phase === 'vote') return [['good']];
    if (was.phase === 'vote') return [[now.phase === 'check' && outs(now) > outs(was) ? 'wrong' : 'play']];
    return [['play']];
  }
  // Another category, or someone else is done or has voted.
  return was.at !== now.at || (now.ready?.length || 0) > (was.ready?.length || 0) ? [['play']] : [];
}

/** The letter turning over, then each category. */
export function cues(p) {
  if (p.phase !== 'deal' || !p.deadline) return [];
  const from = p.deadline - p.time;
  return [['good', from + TURN_AT], ...p.categories.map((_, i) => ['play', from + FIRST_CATEGORY + i * EACH_CATEGORY])];
}

export const tickTo = (p) => (p.phase === 'write' || p.phase === 'vote' ? p.deadline : null);

export const music = (p) => (p.phase === 'write' && !p.paused ? { tune, on: true, time: p.time, until: p.deadline } : { tune, on: false });

export function mount(root) {
  let state = null;
  let ticker = 0;
  let drawn = '';   // what's up, so it's only built again when it changes

  loadStyle();
  const rules = h('div.hs-tv-rules');
  // From the letter turning over until everyone's written.
  const letter = h('div.hs-tv-slot');
  const writeClock = createClockBar();
  const categories = h('div.hs-tv-categories');
  const scores = createScoreRows();
  const write = h('div.hs-tv-write', h('div.hs-tv-left', h('div.hs-tv-top', letter, writeClock.el), scores.el), categories);
  // A category at a time.
  const small = h('div.hs-tv-letter');
  const heading = h('div.hs-tv-category');
  const clock = createClockBar();
  const body = h('div.hs-tv-body');
  const check = h('div.hs-tv-check', h('div.hs-tv-head', small, heading), clock.el, body);
  // Between rounds.
  const roundHeading = h('div.tv-heading');
  const rows = createScoreRows();
  const result = h('div.hs-tv-result', h('div', roundHeading, rows.el));
  const final = h('div.final', { hidden: true });
  root.append(h('div.hs.hs-tv', rules, write, check, result, final));

  const player = (id) => playerOf(state, id);
  const names = (ids, more) => h('div.hs-tv-names', ids.map((id) => h(`span.seat-${player(id).colour}${more?.(id) ? '.got' : ''}`, h('span.dot'), icon('check'), h('span.name', player(id).name))));
  const said = (text, cls) => h(`div.${cls}${text.length > LONG ? '.long' : ''}`, text);

  /** What it is you do, and one that scores beside one that doesn't, looking the way they will later. */
  function renderRules() {
    const example = (text, verdict, seats, who) => h(`div.hs-tv-answer.${verdict}`,
      h('div', said(text, 'hs-tv-text'), h('div.hs-tv-names', h('span', seats.map((seat) => h(`span.dot.seat-${seat}`)), h('span.name', who)))),
      verdict === 'counts' && h('span.hs-tv-gain', '+1'));
    return [
      h('p', RULES[0]), h('p', RULES[1]),
      h('div.hs-tv-example',
        h('div.hs-tv-head', h('div.hs-tv-letter', 'B'), h('div.hs-tv-category', 'A fruit, for example')),
        example('Banana', 'shared', [0, 1], 'Two people'), example('Blackberry', 'counts', [2], 'One person')),
    ];
  }

  /** The letter in the middle, then in its corner with the categories coming up beside it, then the clock starts. */
  function renderWrite() {
    const p = state.public;
    const dealing = p.phase === 'deal';
    const age = dealing ? phaseAge(state) : Infinity;
    if (write.dataset.round !== String(p.index)) {
      write.dataset.round = p.index;
      // Made afresh, so that it's back in the middle without going there.
      fill(letter, h('div.hs-tv-glide', h('div.hs-tv-letter', p.letter)));
      fill(categories, p.categories.map((category) => h('div', category)));
    }
    write.classList.toggle('turned', age >= TURN_AT);
    write.classList.toggle('moved', age >= MOVE_AT);
    [...categories.children].forEach((el, i) => el.classList.toggle('up', age >= FIRST_CATEGORY + i * EACH_CATEGORY));
    // Full and waiting, so people can see it's about to start.
    const waiting = () => ({ ...state, public: { ...p, time: p.write, deadline: hostNow(state) + p.write } });
    writeClock.show(dealing ? waiting() : state, { note: roundLine(p) });
    scores.update(state, standings(p).map(({ id, score }) => ({ ids: [id], score, got: Boolean(p.ready?.includes(id)) })));
  }

  function renderAnswers() {
    const { answers } = state.public;
    return h(`div.hs-tv-answers${answers.length > ONE_COLUMN ? '.two' : ''}`, answers.map(({ text, by, verdict }) => (
      h(`div.hs-tv-answer.${verdict}`, h('div', said(text, 'hs-tv-text'), names(by)), verdict === 'counts' && h('span.hs-tv-gain', '+1')))));
  }

  function renderVote() {
    const p = state.public;
    const { from, by } = p.challenge;
    return h('div.hs-tv-vote',
      said(challenged(p).text, 'hs-tv-up'), names([by]),
      h('p', h(`b.seat-${player(from).colour}`, player(from).name), " doesn't think it counts"),
      names(voters(p), (id) => p.ready.includes(id)));
  }

  function renderCheck() {
    const p = state.public;
    small.textContent = p.letter;
    heading.textContent = p.category;
    // There's no hurry over looking at them.
    clock.el.hidden = p.phase === 'check';
    clock.show(state);
    const key = JSON.stringify([p.at, p.phase, p.answers, p.challenge, p.ready, state.room.players]);
    if (key === drawn) return;
    // Only things that have just come up slide in, not the same ones with one of them struck out.
    body.classList.toggle('still', drawn.startsWith(JSON.stringify([p.at, p.phase]).slice(0, -1)));
    drawn = key;
    fill(body, p.phase === 'vote' ? renderVote() : renderAnswers());
  }

  function render() {
    const p = state.public;
    if (p.phase === 'deal' || p.phase === 'write') {
      renderWrite();
    } else if (p.phase === 'check' || p.phase === 'vote') {
      renderCheck();
    }
  }

  return {
    update(next) {
      state = next;
      const p = state.public;
      if (!p) return;
      clearInterval(ticker);
      rules.hidden = p.phase !== 'rules';
      write.hidden = p.phase !== 'deal' && p.phase !== 'write';
      check.hidden = p.phase !== 'check' && p.phase !== 'vote';
      result.hidden = p.phase !== 'result';
      final.hidden = !p.over;
      if (p.over) return fill(final, podium(state, standings(p)));
      if (p.phase !== 'rules') rules.replaceChildren();
      else if (!rules.firstChild) fill(rules, renderRules());
      if (p.phase === 'result') {
        roundHeading.textContent = roundLine(p);
        rows.update(state, standings(p).map(({ id, score, gain }) => ({ ids: [id], score, gain })));
      }
      render();
      if (p.deadline) ticker = setInterval(render, p.phase === 'deal' ? 50 : 200);
    },
    unmount() {
      clearInterval(ticker);
      root.replaceChildren();
    },
  };
}
