// Double Take on the TV: the card everyone's matching, as big as it'll go, and beside it who got the last
// one, how many are left and the scores. At the end, the final scores.

import { fill, h, secondsLeft } from '../../shared/client.js';
import { createClockBar, createScoreRows, playerOf, podium, reducedMotion, replay, standings } from '../../shared/ui.js';
import { cardsLeft, createCard, createDemo, loadStyle, takenBy } from './card.js';
import tune from './tune.js';

/** When to say how long is left. Most cards are gone long before. */
const LATE_SECONDS = 10;
/** The top card's way to a score, and off the bottom. Quick, as the next one's already in play. */
const FLY_MS = 440;
const DROP_MS = 300;
const STEPS = 20;

/** See "Sounds" in CLAUDE.md. */
export function sounds(was, now) {
  if (now.over) return was?.over ? [] : [['win']];
  // It starts when the first card appears. Until then the ticks count down to it.
  if (!was || was.phase === 'ready') return now.phase === 'find' ? [['start']] : [];
  if (now.turned !== was.turned) return [['play']];
  if (now.phase === 'taken' && was.phase === 'find') return [[now.taken ? 'good' : 'end']];
  return [];
}

export const tickTo = (p) => (p.phase === 'ready' || p.phase === 'find' ? p.deadline : null);

/** It carries on from one card to the next, as starting again each time would grate. */
export const music = (p) => ({ tune, on: (p.phase === 'find' || p.phase === 'taken') && !p.paused });

export function mount(root) {
  let state = null;
  let ticker = 0;
  let card = null;      // the one drawn: createCard's, with which one it is as `turned`
  let taker = null;     // whose row it goes to when it leaves
  let colour = null;    // and theirs, which its ring keeps on the way
  let flying = null;    // whose row one's on its way to

  loadStyle();
  const pile = h('div.dt-pile');
  const board = h('div.tv-board.dt-tv-board', pile);
  const countdown = h('div.dt-tv-countdown');
  const ready = h('div.tv-board.dt-tv-ready', createDemo(), h('p', 'One picture is on both.', h('br'), 'Tap it first to take the card.', h('span', 'You get one tap for each card.')), countdown);
  const heading = h('div.tv-heading');
  const count = createClockBar();
  const scores = createScoreRows();
  const layout = h('div.tv-split', ready, board, h('div.tv-side', heading, count.el, scores.el));
  const final = h('div.final', { hidden: true });
  root.append(h('div.dt.dt-tv', layout, final));

  /**
   * The top card goes to whoever won it: up off the pile and over in an arc, getting smaller, into their
   * row. The next one was lying under it all along. One nobody got drops off the bottom.
   */
  function sendOff({ el }) {
    if (!el.animate || reducedMotion()) return el.remove();
    const row = taker && scores.row(taker)?.getBoundingClientRect();
    const from = el.getBoundingClientRect();
    const dx = row ? row.left + row.height * 0.6 - from.left - from.width / 2 : 0;
    const dy = row ? row.top + row.height / 2 - from.top - from.height / 2 : window.innerHeight;
    const small = row ? (row.height * 0.5) / from.width : 1;
    const steps = Array.from({ length: STEPS + 1 }, (_, i) => {
      const t = i / STEPS;
      const gone = t * t * (3 - 2 * t);
      // Up before it goes across, so it's lifted off rather than dragged.
      const lift = row ? Math.sin(Math.PI * t) * from.height * 0.12 : 0;
      const size = row ? small + (1 - small) * (1 - gone) ** 1.4 : 1;
      return { transform: `translate(${dx * gone}px, ${dy * (row ? gone : t * t) - lift}px) rotate(${gone * (row ? 24 : 8)}deg) scale(${size})` };
    });
    const flight = el.animate(steps, { duration: row ? FLY_MS : DROP_MS, easing: 'linear', fill: 'forwards' });
    if (row) flying = taker;
    flight.onfinish = () => {
      el.remove();
      if (!flying || !row) return;
      const landed = flying;
      flying = null;
      if (!state.public || state.public.over) return;
      renderScores();
      const into = scores.row(landed);
      if (into) replay(into.querySelector('.points'), 'dt-landed');
    };
  }

  function renderCard() {
    const p = state.public;
    if (p.up && card?.turned !== p.turned) {
      const last = card;
      card = { ...createCard(p.up), turned: p.turned };
      pile.after(card.el);   // under the one that's leaving
      if (last) {
        if (colour != null) last.el.classList.add(`seat-${colour}`);
        sendOff(last);
      }
      pile.dataset.left = Math.min(p.left, 2);
    }
    // An app from before everyone had the same card only says what it was if somebody got it.
    card?.ring(p.match ?? p.taken?.picture);
    const by = takenBy(state);
    board.className = `tv-board dt-tv-board${by ? ` seat-${by.colour}` : ''}`;
    taker = by?.players;
    colour = by?.colour;
  }

  /** A card counts once it's landed. Until then its winner has a "+1". */
  function renderScores() {
    const p = state.public;
    if (flying) return;
    const got = (side) => Boolean(p.taken && side.players.includes(p.taken.id));
    const shown = p.sides.map((side) => ({ ...side, score: side.score - (got(side) ? 1 : 0), got: got(side) }));
    scores.update(state, standings({ sides: shown }).map((side) => ({ ids: side.players, score: side.score, active: side.got, gain: side.got ? 1 : 0 })));
  }

  function renderHeading() {
    const p = state.public;
    const left = p.deadline ? secondsLeft(p.deadline, state.clockOffset) : 0;
    countdown.textContent = p.paused ? 'Paused' : String(left);
    heading.className = 'tv-heading';
    // While they get ready, the countdown says it's paused.
    if (p.phase === 'ready') heading.textContent = 'Get ready';
    else if (p.paused) heading.textContent = 'Paused';
    else if (p.taken) {
      heading.className = `tv-heading seat-${takenBy(state).colour}`;
      fill(heading, h('span.name', playerOf(state, p.taken.id).name), ' got it');
    } else if (p.phase === 'taken') heading.textContent = 'Nobody got it';
    else heading.textContent = left > LATE_SECONDS ? 'Find the match' : `${left} ${left === 1 ? 'second' : 'seconds'} left`;
  }

  return {
    update(next) {
      state = next;
      const p = state.public;
      if (!p) return;
      clearInterval(ticker);
      layout.hidden = p.over;
      final.hidden = !p.over;
      if (p.over) return fill(final, podium(state, standings(p)));

      ready.hidden = p.phase !== 'ready';
      board.hidden = p.phase === 'ready';
      renderCard();
      count.show(state, { timed: false, note: cardsLeft(p) });
      renderScores();
      renderHeading();
      if (p.deadline) ticker = setInterval(renderHeading, 250);
    },
    unmount() {
      clearInterval(ticker);
      root.replaceChildren();
    },
  };
}
