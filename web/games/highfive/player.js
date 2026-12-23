// High Five on a phone. On your turn it's the dice, then your card with what they'd score. On anyone
// else's it's how long until yours, over your card to plan with: their dice are on the TV.

import { fill, h, hostNow } from '../../shared/client.js';
import { createDice } from '../../shared/dice.js';
import { knocks, PICK_UP_MS } from '../../shared/throw.js';
import { createStatusBar, createWarning, playerOf, reducedMotion, replay, say, scoreList, watchingLine, winnersTitle } from '../../shared/ui.js';
import { createCard, heldUntil, isHighFive, loadStyle, ROLLS, standings, thrown, turnsUntil } from './common.js';

/** Phones wait for the TV to show the last box before anyone's told who won. */
export const resultAt = heldUntil;

/** Long enough for an answer from the host's phone. After that the buttons come back, in case there won't be one. */
const ANSWER_MS = 2000;

export function mount(root, api) {
  let state = null;
  let ticker = 0;
  let waiting = 0;        // the timer until the result can be shown
  let turn = -1;          // the turn and roll last drawn
  let rolls = 0;
  let kept = [];          // the dice you're keeping, ahead of the host's phone hearing about it
  let picked = null;      // the box you've tapped but not scored
  let asked = 0;          // the timer while a roll or a score is on its way, so a second tap can't do it twice

  loadStyle();
  const bar = createStatusBar();
  const warn = createWarning();
  const dice = createDice({
    onTap(i) {
      kept = kept.includes(i) ? kept.filter((k) => k !== i) : [...kept, i];
      // What they'd pick is about to change, so they're not scoring this.
      picked = null;
      navigator.vibrate?.(10);
      api.send({ type: 'keep', keep: kept });
      render();
    },
    onLanded() {
      if (!state?.public || pub().over || !myTurn()) return;
      if (isHighFive(pub().dice)) {
        dice.cheer();
        navigator.vibrate?.([40, 50, 40, 50, 90]);
      }
      render();
    },
  });

  // Your turn
  const mine = h('div.hf-mine', bar.el, dice.el);
  // Somebody else's
  const whose = h('h2');
  const wait = h('p');
  const theirs = h('div.hf-theirs', whose, wait);
  // Under either
  const note = h('div.hf-note');
  const card = createCard({ onPick(box) { picked = picked === box ? null : box; render(); } });
  const left = h('small');
  const roll = h('button', { type: 'button', onclick: throwDice }, h('span'), left);
  const score = h('button.primary', { type: 'button', onclick: () => ask({ type: 'score', box: picked }) });
  const prompt = h('p', 'Pick a box to score');
  const buttons = h('div.hf-buttons', roll, score, prompt);
  const play = h('div.hf-play', h('div.hf-top', mine, theirs), note, card.el, buttons);
  // For people who can't see the dice, or that it's their turn.
  const spoken = h('p.unseen', { role: 'status' });
  const over = h('div.hf-over', { hidden: true });
  root.append(h('div.hf.hf-player', play, over, spoken));

  const pub = () => state.public;
  const myTurn = () => pub().player === state.you;
  const mySide = () => pub().sides.find((side) => side.players.includes(state.you));

  function ask(action) {
    if (asked || !api.send(action)) return false;
    asked = setTimeout(answered, ANSWER_MS);
    render();
    return true;
  }

  function throwDice() {
    const keep = pub().rolls ? kept : [];
    // Off the table straight away, as the answer has to come from the host's phone.
    if (ask({ type: 'roll', keep, rolls: pub().rolls })) dice.pickUp(pub().dice.map((_, i) => i).filter((i) => !keep.includes(i)));
  }

  function answered() {
    clearTimeout(asked);
    asked = 0;
    dice.putBack();
    if (state?.public && !pub().over) render();
  }

  function renderClock() {
    if (!myTurn()) return;
    bar.time(state);
    warn(state, pub().turn);
  }

  /** The line over the card: whose it is, or what to do with it. */
  function renderNote(side, choosing) {
    const p = pub();
    const rolled = myTurn() && p.rolls > 0;
    note.classList.toggle('said', rolled);
    if (!rolled) {
      return fill(note, h('span', side.players.length > 1 ? "Your team's card" : 'Your card'), h('b', String(side.score)));
    }
    if (!choosing) return fill(note);
    if (isHighFive(p.dice)) return fill(note, state.private.spare ? `Another High Five! That's ${state.private.spare} extra` : 'High Five!');
    // Everyone who rolls for this card has had a go by then.
    const knows = Math.floor(p.turn / p.sides.length) >= side.players.length;
    return fill(note, p.rolls < ROLLS && !knows && 'Tap dice to keep, or a box to score');
  }

  function renderWait() {
    const p = pub();
    const who = playerOf(state, p.player);
    whose.className = `seat-${who.colour}`;
    fill(whose, h('span.name', who.name), "'s turn");
    const turns = mySide() ? turnsUntil(p, state.you) : null;
    wait.textContent = !mySide() ? watchingLine(state) : turns === 1 ? "You're next" : turns ? `${turns} turns until yours` : '';
  }

  function speak() {
    const p = pub();
    if (!myTurn()) return say(spoken, mySide() && turnsUntil(p, state.you) === 1 ? "You're next" : '');
    if (!p.rolls) return say(spoken, 'Your turn');
    if (!dice.rolling()) say(spoken, `You rolled ${p.dice.join(', ')}${isHighFive(p.dice) ? '. High Five!' : ''}`);
  }

  function render() {
    const p = pub();
    const my = myTurn();
    const side = mySide();
    speak();
    // The last box has just been filled, and there's nobody left to wait for.
    if (p.over && !side) return;
    const more = p.rolls < ROLLS;
    const choosing = my && p.rolls > 0 && !dice.rolling();
    play.classList.toggle('watching', !side);
    mine.hidden = !my;
    theirs.hidden = my || p.over;
    if (!theirs.hidden) renderWait();
    if (!side) return;

    if (my) {
      bar.say('Your turn');
      dice.show(p.dice, { kept: more ? kept : [], canTap: more && p.rolls > 0 });
    }
    renderNote(side, choosing);
    card.update(side, { choices: choosing ? state.private.choices : {}, waiting: my && p.rolls > 0, picked, just: !p.rolls && p.last && p.sides[p.last.side] === side ? p.last : null });
    // It stays like this between rolls, or everything would jump each time.
    card.el.classList.toggle('choosing', my && p.rolls > 0);

    // One thing to press at a time: rolling, until there's a box to score.
    buttons.classList.toggle('away', !my);
    const canRoll = more && !(p.rolls && kept.length === p.dice.length);
    roll.hidden = !canRoll;
    roll.className = picked ? '' : 'primary';
    roll.firstChild.textContent = p.rolls ? 'Roll again' : 'Roll';
    left.textContent = p.rolls ? `${ROLLS - p.rolls} left` : '';
    roll.disabled = !my || dice.rolling() || Boolean(asked);
    score.hidden = !picked;
    score.disabled = !choosing || Boolean(asked);
    score.textContent = choosing && picked ? `Score ${state.private.choices[picked]}` : '';
    prompt.hidden = !choosing || canRoll || Boolean(picked);
    renderClock();
  }

  /** A tap for each time the first of them hits the table. */
  function feelTheThrow(count) {
    if (!navigator.vibrate || reducedMotion()) return;
    const pattern = [0];
    let at = -PICK_UP_MS;
    for (const knock of knocks(count).filter(({ die, hard }) => die === 0 && hard > 0.2)) {
      const buzz = Math.round(6 + knock.hard * 12);
      pattern.push(Math.round(knock.at - at), buzz);
      at = knock.at + buzz;
    }
    navigator.vibrate(pattern);
  }

  function update(next) {
    state = next;
    const p = pub();
    if (!p) return;
    clearInterval(ticker);
    clearTimeout(waiting);
    const wait = p.over ? resultAt(p) - hostNow(state) : 0;
    const done = p.over && wait <= 0;
    play.hidden = done;
    over.hidden = !done;
    if (wait > 0) waiting = setTimeout(() => update(state), wait);
    if (done) {
      dice.destroy();
      say(spoken, '');
      const winners = p.sides.map((side) => side.players).filter((ids) => p.winners.includes(ids[0]));
      fill(over, h('h2', winnersTitle(state, winners)), scoreList(state, standings(p)));
      return;
    }
    const first = turn < 0;
    const newTurn = p.turn !== turn;
    if (newTurn || p.rolls !== rolls) {
      turn = p.turn;
      rolls = p.rolls;
      kept = p.kept;
      picked = null;
      clearTimeout(asked);
      asked = 0;
      if (newTurn) dice.show([]);
      if (newTurn && myTurn() && !first) {
        api.nudge();
        replay(mine, 'fresh');
      }
      // Someone who's just opened the page has missed the throw.
      if (p.rolls && !first && myTurn()) {
        dice.show(p.dice, { thrown: thrown(p) });
        feelTheThrow(thrown(p).length);
      }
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
      clearTimeout(waiting);
      clearTimeout(asked);
      dice.destroy();
      state = null;
      root.replaceChildren();
    },
  };
}
