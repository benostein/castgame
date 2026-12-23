// Countdown on the TV: the clock at the top, the letters or numbers across the middle and a card for each
// player along the bottom. When time's up, answers come up one at a time, worst first, then who won and
// what could have been done. The phones only have the scores and who said what, so the rest is just here.

import { fill, h, secondsLeft } from '../../shared/client.js';
import { icon } from '../../shared/icons.js';
import { msLeft, playerOf, podium, reducedMotion } from '../../shared/ui.js';
import { answersShown, describeAway, loadStyle, revealed, revealTimes, roundResult, ROUND_NAMES, standings, tile } from './common.js';
import tune from './tune.js';

const NS = 'http://www.w3.org/2000/svg';
const RING = 2 * Math.PI * 45;
const SLIDE_MS = 1000;

// Turning over the numbers, in ms from when they're picked. Countdown.kt leaves DEAL_MS for it all, the
// last second with everything showing, so change both together.
const DEAL_FIRST = 500;
const DEAL_EACH = 700;
const SPIN_FROM = 4700;
const SPIN_TO = 5900;
const SPIN_STEP = 80;

// The row of cards, in vh. It fits a 16:9 screen, less the margins.
const CARDS_WIDTH = 165;
const CARD_MOST = 32;
const CARD_GAP = 1.6;

/** A ring that empties as the time goes, with the seconds inside. */
function createClock() {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  const [track, hand] = ['track', 'hand'].map((cls) => {
    const circle = document.createElementNS(NS, 'circle');
    circle.setAttribute('class', cls);
    circle.setAttribute('cx', '50');
    circle.setAttribute('cy', '50');
    circle.setAttribute('r', '45');
    svg.append(circle);
    return circle;
  });
  hand.setAttribute('stroke-dasharray', String(RING));
  const number = h('span');
  return {
    el: h('div.cd-tv-clock', svg, number),
    /** Without a share, the ring stays where it is. */
    set(share, text) {
      if (share != null) hand.setAttribute('stroke-dashoffset', String(RING * (1 - share)));
      number.textContent = text;
    },
  };
}

/**
 * What the round could have been: a word and its meaning, or how to make the target. It comes straight
 * after who won, so it only needs a heading when it isn't theirs.
 */
function lesson(p) {
  if (p.round === 'numbers') {
    const { by, steps } = p.working;
    return h('div.cd-tv-lesson', !by && h('h3', 'Solution'), h('div.steps', steps.map((s) => h('span', s))));
  }
  if (!p.best) return null;
  // The conundrum is up there in full already.
  const spell = p.round !== 'conundrum';
  return h('div.cd-tv-lesson', spell && !p.best.found && h('h3', 'Longest word'), spell && h('b', p.best.word), p.best.meaning && h('p', p.best.meaning));
}

/** See "Sounds" in CLAUDE.md. */
export function sounds(was, now) {
  if (now.over) return was && !was.over ? [['win']] : [];
  if (!was) return [['start']];
  if (now.index !== was.index) return [[now.phase === 'think' ? 'start' : 'turn']];
  if (now.phase !== was.phase) {
    if (now.phase === 'deal') return [];   // see cues
    if (now.phase === 'think') return [['start']];
    // The clock stopping was the end of the round. Choosing a word comes after it.
    if (was.phase === 'choose') return [];
    // Someone cracking the conundrum ends the round in the same moment, so let theirs finish first.
    const solved = now.round === 'conundrum' && now.answers.some((a) => a.points);
    return solved ? [['good'], ['end', 0.6]] : [['end']];
  }
  // Another letter, or someone else with an answer in.
  const more = (key) => (now[key]?.length || 0) > (was[key]?.length || 0);
  return more('letters') || more('kept') ? [['play']] : [];
}

/** What the TV shows by itself as time passes: the numbers and the target, then the answers and who won. */
export function cues(p) {
  if (!p.deadline) return [];
  if (p.phase === 'deal') {
    const from = p.deadline - p.time;
    return [...p.numbers.map((_, i) => ['play', from + DEAL_FIRST + i * DEAL_EACH]), ['good', from + SPIN_TO]];
  }
  // The conundrum has nothing to build up to.
  if (p.phase !== 'reveal' || p.round === 'conundrum') return [];
  const { answers, result } = revealTimes(p);
  return [...answers.map((at) => ['play', at]), ...(p.answers.some((a) => a.points) ? [['good', result]] : [])];
}

export const tickTo = (p) => (p.phase === 'think' ? p.deadline : null);

/** Only while people think, so it means the clock's running. Older apps only say how long that is once it's begun. */
export const music = (p) => ({ tune, on: p.phase === 'think' && !p.paused, time: p.think ?? p.time, until: p.deadline });

export function mount(root) {
  let state = null;
  let ticker = 0;
  let lineUp = '';
  let drawn = '';     // what's on the stage, so it's only rebuilt when it changes
  let movedAt = 0;    // when the tiles last set off for the top
  let said = '';      // and the same for what's under it

  loadStyle();
  const status = h('div.cd-tv-status');
  const stage = h('div.cd-tv-stage');
  const target = h('div.cd-tv-target');
  const below = h('div.cd-tv-below');
  const clock = createClock();
  const scores = h('div.cd-tv-scores');
  const layout = h('div.cd-tv-layout',
    status, clock.el,
    h('div.cd-tv-middle', stage, below),
    scores);
  const final = h('div.final', { hidden: true });
  root.append(h('div.cd.cd-tv', layout, final));

  function renderClock() {
    const p = state.public;
    clock.el.hidden = p.phase === 'reveal';
    if (clock.el.hidden) return;
    clock.el.classList.toggle('paused', p.paused);
    clock.el.classList.remove('low');
    if (p.paused) return clock.set(null, 'Paused');
    // Full and waiting, so people can see it's about to start.
    if (p.phase === 'deal') return clock.set(1, String(p.think / 1000));
    const left = secondsLeft(p.deadline, state.clockOffset);
    clock.set(Math.min(1, msLeft(state) / p.time), String(left));
    if (p.phase === 'think' && left <= 10) clock.el.classList.add('low');
  }

  /** The letters or numbers. Tiles that were already there stay put, so only new ones drop in. */
  function renderStage() {
    const p = state.public;
    const solved = p.phase === 'reveal' && p.round === 'conundrum';
    const age = p.phase === 'deal' && p.deadline ? p.time - msLeft(state) : Infinity;
    if (p.round === 'numbers') renderTarget(age);
    const turned = Math.max(0, Math.floor((age - DEAL_FIRST) / DEAL_EACH) + 1);
    const pieces = p.round === 'numbers' ? p.numbers.slice(0, turned).map(String) : [...(solved ? p.best.word : p.letters)];
    const count = p.round === 'numbers' ? 6 : 9;
    const key = `${p.index}:${solved}:${pieces.join()}`;
    if (key === drawn) return;
    const same = drawn.startsWith(`${p.index}:${solved}:`);
    const before = same ? stage.querySelectorAll('.cd-tile:not(.empty)').length : 0;
    drawn = key;
    const row = h(`div.cd-tv-tiles${p.round === 'numbers' ? '.few' : ''}`, Array.from({ length: count }, (_, i) => {
      const el = tile(pieces[i] ?? '', i >= before && pieces[i] ? '.fresh' : '');
      el.style.animationDelay = `${(i - before) * 70}ms`;
      return el;
    }));
    fill(stage, p.round === 'numbers' && target, row);
  }

  /** The target spins like a fruit machine before it lands. Its place is kept while it's empty. */
  function renderTarget(age) {
    const p = state.public;
    const spinning = age >= SPIN_FROM && age < SPIN_TO;
    let text = '';
    if (p.target != null && age >= SPIN_TO) text = String(p.target);
    else if (spinning && !reducedMotion()) text = String(100 + Math.floor(Math.random() * 900));
    target.classList.toggle('spinning', spinning);
    if (target.textContent !== text) target.textContent = text;
  }

  /** One answer, big, while it's being read out. */
  function answer(a) {
    const p = state.public;
    const who = playerOf(state, a.id);
    const [text, how] = p.round === 'numbers'
      ? [a.value, describeAway(a.away)]
      : [a.word, a.valid ? `${a.word.length} letters` : 'Not a word'];
    return h(`div.cd-tv-answer.seat-${who.colour}`,
      h('span.name', who.name), h(`b${a.valid === false ? '.wrong' : ''}`, String(text)), h('span.how', how));
  }

  function renderBelow() {
    const p = state.public;
    let key;
    let draw;
    if (p.phase !== 'reveal') {
      const text = p.phase === 'choose' ? 'Choose your word'
        : p.phase !== 'pick' ? ''
        : p.round === 'conundrum' ? 'First to get it wins 10' : `${playerOf(state, p.picker).name} is picking`;
      key = text;
      draw = () => h('p.cd-tv-note', text);
    } else if (revealed(state)) {
      key = 'outcome';
      draw = () => h('div.cd-tv-outcome', h('div.cd-tv-result', roundResult(state)), lesson(p) || '');
    } else {
      const shown = answersShown(state);
      key = `answer ${shown}`;
      draw = () => (shown ? answer(p.answers[shown - 1]) : '');
    }
    key = `${p.index}:${key}`;
    if (key === said) return;
    said = key;
    const content = draw();
    // Wait for the tiles to get out of the way.
    if (content.style && Date.now() - movedAt < SLIDE_MS) content.style.animationDelay = `${SLIDE_MS}ms`;
    fill(below, content);
  }

  /** Cards are built once and then moved, so they slide when someone overtakes. */
  function renderScores() {
    const p = state.public;
    const n = p.players.length;
    const width = Math.min(CARD_MOST, (CARDS_WIDTH - CARD_GAP * (n - 1)) / n);
    const key = p.players.map((e) => e.id).join(',');
    if (key !== lineUp) {
      lineUp = key;
      fill(scores, p.players.map(() => h('div', h('div.who', h('span.dot'), icon('check'), h('span.name')), h('div.points'))));
      scores.style.width = `${n * width + (n - 1) * CARD_GAP}vh`;
      for (const card of scores.children) card.style.width = `${width}vh`;
    }
    standings(state).forEach((e, place) => {
      const who = playerOf(state, e.id);
      const card = scores.children[e.i];
      const [name, points] = card.children;
      card.className = `cd-tv-score seat-${who.colour}${who.connected === false ? ' away' : ''}${p.kept?.includes(e.id) ? ' kept' : ''}`;
      card.style.transform = `translateX(${place * (width + CARD_GAP)}vh)`;
      name.lastChild.textContent = who.name;
      points.textContent = String(e.score);
    });
  }

  /** The clock goes when time's up, and the letters or numbers slide up into its place. */
  function makeRoom(yes) {
    if (layout.classList.contains('reveal') === yes) return;
    const before = stage.getBoundingClientRect().top;
    layout.classList.toggle('reveal', yes);
    clock.el.hidden = yes;
    // Only on the way in: the next round brings new tiles.
    if (!yes || !stage.animate || reducedMotion()) return;
    movedAt = Date.now();
    const by = before - stage.getBoundingClientRect().top;
    stage.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], { duration: SLIDE_MS, easing: 'cubic-bezier(0.65, 0, 0.35, 1)' });
  }

  function render() {
    const p = state.public;
    makeRoom(p.phase === 'reveal');
    status.textContent = `${ROUND_NAMES[p.round]} \u00b7 ${p.index + 1} of ${p.rounds}`;
    renderStage();
    renderBelow();
    renderScores();
    renderClock();
  }

  return {
    update(next) {
      state = next;
      const p = state.public;
      if (!p) return;
      clearInterval(ticker);
      layout.hidden = p.over;
      final.hidden = !p.over;
      if (p.over) return fill(final, podium(state, standings(state)));
      render();
      // Answers and numbers come up as time passes, not as messages arrive.
      if (p.deadline) {
        ticker = p.phase === 'deal' ? setInterval(renderStage, SPIN_STEP)
          : setInterval(p.phase === 'reveal' ? render : renderClock, 200);
      }
    },
    unmount() {
      clearInterval(ticker);
      root.replaceChildren();
    },
  };
}
