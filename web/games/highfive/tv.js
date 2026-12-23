// High Five on the TV: the dice, big, over the card of whoever's rolling, with everyone's scores beside them.
// When a box is filled it stays up for a moment before the next person's card, so people see what it was.

import { fill, h } from '../../shared/client.js';
import { createDice, LAND_MS } from '../../shared/dice.js';
import { createClockBar, createScoreRows, playerOf, podium, replay } from '../../shared/ui.js';
import { BOXES, boxName, createCard, earned, isHighFive, loadStyle, ROLLS, standings, thrown } from './common.js';
import tune from './tune.js';

/** How long what somebody scored stays up. */
const HOLD_MS = 2200;

/** See "Sounds" in CLAUDE.md. */
export function sounds(was, now) {
  if (!was) return [['start']];
  // The host stopped it, so there's no last box to hear first.
  if (was.turn === now.turn && now.over) return was.over ? [] : [['win']];
  if (was.turn === now.turn) return now.rolls > was.rolls ? [[isHighFive(now.dice) ? 'good' : 'play', LAND_MS / 1000]] : [];
  const { last } = now;
  const next = [now.over ? 'win' : 'turn', HOLD_MS / 1000];
  // What the ticks were leading up to.
  if (last.type === 'timeout') return [['end'], next];
  if (!last.box) return [next];
  const special = last.extra || last.bonus || (last.box === 'five' && last.points);
  return [[special ? 'good' : 'play'], next];
}

/** Only heard by someone who takes nearly all of their turn. */
export const tickTo = (p) => (p.over ? null : p.deadline);

/** Only when turns are timed. It carries on from one to the next, as starting again each time would grate. */
export const music = (p) => (p.timer ? { tune, on: Boolean(p.deadline) && !p.paused } : null);

export function mount(root) {
  let state = null;
  let ticker = 0;
  let turn = -1;       // the turn and roll last drawn
  let rolls = 0;
  let ended = false;
  let held = null;     // the turn that's just gone, while it's still up
  let holding = 0;

  loadStyle();
  const dice = createDice({
    onLanded() {
      if (!state?.public || held) return;
      render();
      if (isHighFive(state.public.dice)) {
        dice.cheer();
        replay(call, 'fresh');
      }
    },
  });
  const call = h('div.hf-call');
  const card = createCard();
  const heading = h('div.tv-heading');
  const clock = createClockBar();
  const scores = createScoreRows({ gains: true });
  const latest = h('div.tv-latest');
  const layout = h('div.tv-split',
    h('div.tv-board', dice.el, call, card.el),
    h('div.tv-side', heading, clock.el, scores.el, latest));
  const final = h('div.final', { hidden: true });
  root.append(h('div.hf.hf-tv', layout, final));

  function renderClock() {
    const p = state.public;
    // Everyone's gone 13 times by the end, so the round is how full the cards are.
    clock.show(state, { timed: p.paused || Boolean(p.deadline), note: `Round ${p.round} of ${BOXES.length}` });
  }

  function headingText(who) {
    if (!held) return [h('span.name', who.name), "'s turn"];
    if (held.box) return [h('span.name', who.name), ` scored ${earned(held)}`];
    return [h('span.name', who.name), held.type === 'timeout' ? ' ran out of time' : ' was skipped'];
  }

  /** What's between the dice and the card. */
  function callText(p) {
    if (held || !p.rolls || dice.rolling()) return '';
    if (isHighFive(p.dice)) return 'High Five!';
    const left = ROLLS - p.rolls;
    return left ? `${left} ${left === 1 ? 'roll' : 'rolls'} left` : '';
  }

  /** The last box filled, for anyone who looked away. While it's being held it's on the card. */
  function renderLatest({ last }) {
    if (held || !last?.box) return fill(latest);
    // On one line, or it wouldn't fit under eight people's scores.
    const more = [last.bonus && `${last.bonus} bonus`, last.extra && `${last.extra} extra`].filter(Boolean).join(' and ');
    fill(latest, h('div.hf-last', h('div', playerOf(state, last.id).name), h('b', `${boxName(last.box)} ${last.points}`),
      more && h('div', `plus ${more}`)));
  }

  function render() {
    const p = state.public;
    const over = p.over && !held;
    layout.hidden = over;
    final.hidden = !over;
    if (over) return fill(final, podium(state, standings(p)));

    const side = held ? held.side : p.side;
    const who = playerOf(state, held ? held.id : p.player);
    heading.className = `tv-heading seat-${who.colour}`;
    fill(heading, headingText(who));
    dice.el.className = `dice seat-${who.colour}`;
    dice.show(held ? held.dice : p.dice, { kept: held || p.rolls === ROLLS ? [] : p.kept });
    call.textContent = callText(p);
    call.className = `hf-call${isHighFive(p.dice) && !held ? ` cheer seat-${who.colour}` : ''}`;
    card.el.className = `hf-card seat-${who.colour}`;
    card.update(p.sides[side], { just: held });
    scores.update(state, p.sides.map(({ players, score }, i) => ({ ids: players, score, active: i === side })));
    renderLatest(p);
    renderClock();
  }

  function letGo() {
    clearTimeout(holding);
    held = null;
  }

  return {
    update(next) {
      state = next;
      const p = state.public;
      if (!p) return;
      const first = turn < 0;
      const newTurn = p.turn !== turn;
      if (newTurn && !first) {
        letGo();
        held = p.last;
        holding = setTimeout(() => { letGo(); render(); }, HOLD_MS);
      }
      // Whoever's next hasn't waited, or the host has stopped the game.
      if (p.rolls || (p.over && !ended && !newTurn)) letGo();
      if (p.rolls && !first && (newTurn || p.rolls !== rolls)) dice.show(p.dice, { thrown: thrown(p) });
      turn = p.turn;
      rolls = p.rolls;
      ended = p.over;
      render();
      clearInterval(ticker);
      if (p.deadline) ticker = setInterval(renderClock, 250);
    },
    unmount() {
      clearInterval(ticker);
      clearTimeout(holding);
      dice.destroy();
      root.replaceChildren();
    },
  };
}
