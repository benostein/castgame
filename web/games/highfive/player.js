// High Five on a phone: the dice, your card, and the buttons to roll and score. On anyone else's turn it's
// their dice over your own card, to plan with.

import { fill, h } from '../../shared/client.js';
import { createDice } from '../../shared/dice.js';
import { createStatusBar, createWarning, playerOf, scoreList, watchingLine, winnersTitle } from '../../shared/ui.js';
import { createCard, isHighFive, loadStyle, ROLLS, standings, thrown } from './common.js';

/** Long enough for an answer from the host's phone. After that the buttons come back, in case there won't be one. */
const ANSWER_MS = 2000;

export function mount(root, api) {
  let state = null;
  let ticker = 0;
  let turn = -1;          // the turn and roll last drawn
  let rolls = 0;
  let kept = [];          // the dice you're keeping, ahead of the host's phone hearing about it
  let picked = null;      // the box you've tapped but not scored
  let asked = 0;          // the timer while a roll or a score is on its way, so a second tap can't do it twice
  let keepsDice = false;  // once they've kept some they know how

  loadStyle();
  const bar = createStatusBar();
  const warn = createWarning();
  const dice = createDice({
    onTap(i) {
      kept = kept.includes(i) ? kept.filter((k) => k !== i) : [...kept, i];
      keepsDice = true;
      api.send({ type: 'keep', keep: kept });
      render();
    },
    onLanded() {
      if (!state?.public || pub().over) return;
      if (isHighFive(pub().dice)) {
        dice.cheer();
        if (myTurn()) navigator.vibrate?.([40, 50, 40, 50, 90]);
      }
      render();
    },
  });
  const hint = h('p.hf-hint', { role: 'status' });
  const card = createCard({ onPick(box) { picked = picked === box ? null : box; render(); } });
  const left = h('small');
  const roll = h('button', { type: 'button', onclick: () => ask({ type: 'roll', keep: pub().rolls ? kept : [] }) }, h('span'), left);
  const score = h('button.primary', { type: 'button', onclick: () => ask({ type: 'score', box: picked }) });
  const buttons = h('div.hf-buttons', roll, score);
  const watching = h('p.hf-watching.hint');
  const play = h('div.hf-play', dice.el, hint, card.el, buttons, watching);
  const over = h('div.hf-over', { hidden: true });
  root.append(h('div.hf.hf-player', bar.el, play, over));

  const pub = () => state.public;
  const myTurn = () => pub().player === state.you;
  const mySide = () => pub().sides.find((side) => side.players.includes(state.you));

  function ask(action) {
    if (asked || !api.send(action)) return;
    asked = setTimeout(answered, ANSWER_MS);
    render();
  }
  function answered() {
    clearTimeout(asked);
    asked = 0;
    if (state?.public && !pub().over) render();
  }

  function renderClock() {
    bar.time(state, { matters: myTurn() });
    if (myTurn()) warn(state, pub().turn);
  }

  function hintText(p) {
    if (!p.rolls || dice.rolling()) return '';
    if (isHighFive(p.dice)) return myTurn() && state.private.spare ? `Another High Five! That's ${state.private.spare} extra` : 'High Five!';
    return myTurn() && p.rolls < ROLLS && !keepsDice ? 'Tap the dice you want to keep' : '';
  }

  function render() {
    const p = pub();
    const mine = myTurn();
    const still = !dice.rolling();
    const more = p.rolls < ROLLS;
    const who = playerOf(state, p.player);
    bar.say(mine ? 'Your turn' : `${who.name}'s turn`, who.colour);
    dice.el.className = `dice seat-${who.colour}`;
    dice.show(p.dice, { kept: more ? (mine ? kept : p.kept) : [], canTap: mine && more && p.rolls > 0 });
    hint.textContent = hintText(p);

    const choosing = mine && p.rolls > 0 && still;
    card.update(mySide() || p.sides[p.side], { choices: choosing ? state.private.choices : {}, picked });

    watching.hidden = Boolean(mySide());
    watching.textContent = watching.hidden ? '' : watchingLine(state);
    buttons.hidden = !watching.hidden;
    buttons.classList.toggle('away', !mine);
    roll.hidden = !more;
    roll.className = p.rolls ? '' : 'primary';
    roll.firstChild.textContent = p.rolls ? 'Roll again' : 'Roll';
    left.textContent = p.rolls ? `${ROLLS - p.rolls} left` : '';
    roll.disabled = !mine || !still || Boolean(asked) || (p.rolls > 0 && kept.length === p.dice.length);
    score.hidden = !p.rolls;
    score.disabled = !choosing || !picked || Boolean(asked);
    score.textContent = choosing && picked ? `Score ${state.private.choices[picked]}` : 'Pick a box';
    renderClock();
  }

  function update(next) {
    state = next;
    const p = pub();
    if (!p) return;
    clearInterval(ticker);
    bar.el.hidden = p.over;
    play.hidden = p.over;
    over.hidden = !p.over;
    if (p.over) {
      dice.destroy();
      const winners = p.sides.map((side) => side.players).filter((ids) => p.winners.includes(ids[0]));
      fill(over, h('h2', winnersTitle(state, winners)), scoreList(state, standings(p)));
      return;
    }
    const first = turn < 0;
    if (p.turn !== turn || p.rolls !== rolls) {
      const newTurn = p.turn !== turn;
      turn = p.turn;
      rolls = p.rolls;
      kept = p.kept;
      picked = null;
      clearTimeout(asked);
      asked = 0;
      if (newTurn && myTurn() && !first) api.nudge();
      // Someone who's just opened the page has missed the throw.
      if (p.rolls && !first) dice.show(p.dice, { thrown: thrown(p) });
    }
    render();
    if (p.deadline) ticker = setInterval(renderClock, 250);
  }

  return {
    update,
    /** It wasn't allowed, so there's no answer to wait for. The room says why. */
    showError() {
      if (asked) answered();
      return false;
    },
    unmount() {
      clearInterval(ticker);
      clearTimeout(asked);
      dice.destroy();
      state = null;
      root.replaceChildren();
    },
  };
}
