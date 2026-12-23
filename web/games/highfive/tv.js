// High Five on the TV: the dice, big, over the card of whoever's rolling, with everyone's scores beside them.
// When a box is filled it stays up for a moment before the next person's card, so people see what it was.

import { fill, h, hostNow } from '../../shared/client.js';
import { createDice } from '../../shared/dice.js';
import { createClockBar, createScoreRows, playerOf, podium, replay, standings } from '../../shared/ui.js';
import { BOXES, boxName, createCard, earned, heldUntil, isHighFive, loadStyle, ROLLS, thrown, throwTime } from './common.js';
import tune from './tune.js';

/** See "Sounds" in CLAUDE.md. */
export function sounds(was, now) {
  if (!was) return [['start']];
  // The host stopped it, so there's no last box to hear first.
  if (was.turn === now.turn && now.over) return was.over ? [] : [['win']];
  if (was.turn === now.turn) {
    if (now.rolls > was.rolls) {
      const { leaves, lands } = throwTime(now);
      const roll = [`roll${thrown(now).length}`, leaves / 1000];
      return isHighFive(now.dice) ? [roll, ['good', lands / 1000]] : [roll];
    }
    return String(was.kept) === String(now.kept) ? [] : [['keep']];
  }
  const { last } = now;
  // What the ticks were leading up to.
  if (last.type === 'timeout') return [['end']];
  if (!last.box) return [];
  const special = last.extra || last.bonus || (last.box === 'five' && last.points);
  return [[special ? 'good' : 'play']];
}

/** What comes once the last turn has been up for long enough, unless whoever's next rolls first. */
export function cues(p) {
  const at = heldUntil(p);
  return at ? [[p.over ? 'win' : 'turn', at]] : [];
}

/** Only heard by someone who takes nearly all of their turn. */
export const tickTo = (p) => (p.over ? null : p.deadline);

/** All the way through, timed or not. It carries on from one turn to the next, as starting again each time would grate. */
export const music = (p) => ({ tune, on: !p.paused && (!p.timer || Boolean(p.deadline)) });

export function mount(root) {
  let state = null;
  let ticker = 0;
  let turn = -1;       // the turn and roll last drawn
  let rolls = 0;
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
    // It's the next person's already, which would be odd beside what the last one scored.
    clock.el.style.visibility = held && p.timer ? 'hidden' : '';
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

  return {
    update(next) {
      state = next;
      const p = state.public;
      if (!p) return;
      const first = turn < 0;
      const newTurn = p.turn !== turn;
      clearTimeout(holding);
      const left = heldUntil(p) - hostNow(state);
      held = left > 0 ? p.last : null;
      if (held) holding = setTimeout(() => { held = null; render(); }, left);
      if (p.rolls && !first && (newTurn || p.rolls !== rolls)) {
        // The last person's might still be up.
        if (p.rolls === 1) dice.show([]);
        dice.show(p.dice, { thrown: thrown(p) });
      }
      turn = p.turn;
      rolls = p.rolls;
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
