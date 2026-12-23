// Double Take on a phone: your card, to tap the picture that's on the TV's card too. The TV's card isn't
// shown here until it's gone, as looking from one to the other is the game. People who aren't in it see
// the TV's card instead.

import { fill, h, secondsLeft } from '../../shared/client.js';
import { createStatusBar, finalScores, lineUp, nameFor, playerOf, standings, watchingLine } from '../../shared/ui.js';
import { cardsLeft, createCard, createDemo, loadStyle, nameOf, takenBy } from './card.js';

/** The clock only shows once it matters. Most cards are gone long before. */
const LATE_SECONDS = 10;
const ERROR_MS = 2500;

export function mount(root, api) {
  let state = null;
  let ticker = 0;
  let calm = 0;        // timer
  let card = null;     // the one drawn: createCard's, with what's on it as `key`
  let was = {};        // { phase, out } when last drawn
  let tapped = false;  // so they know how
  let problem = '';    // something that went wrong, said under the card for a moment

  loadStyle();
  const bar = createStatusBar();
  const heading = h('p.dt-with');
  const countdown = h('div.dt-countdown');
  const ready = h('div.dt-ready', heading, createDemo(), h('p.dt-how', 'One picture is on both. Tap it first to take the card.', h('span', 'You get one tap for each card.')), countdown);
  const frame = h('div.dt-frame');
  const note = h('div.dt-note', { role: 'status' });
  const over = h('div.dt-over');
  root.append(h('div.dt.dt-player', bar.el, ready, frame, note, over));

  const pub = () => state.public;
  const priv = () => state.private || {};
  const mySide = () => pub().sides.find((side) => side.players.includes(state.you));

  function onTap(picture) {
    if (pub().phase !== 'find' || priv().out != null) return;
    tapped = true;
    api.send({ type: 'spot', turned: pub().turned, picture });
  }

  function renderCard() {
    const p = pub();
    const playing = Boolean(mySide());
    const pictures = playing ? priv().card : p.up;
    if (!pictures) return;
    const key = pictures.join();
    if (card?.key !== key) {
      const first = !card;
      card = { ...createCard(pictures, playing ? { onTap } : {}), key };
      if (!first) card.el.classList.add('new');
      fill(frame, card.el);
    }
    const match = p.phase !== 'taken' ? null : playing ? priv().match : p.taken?.picture;
    card.ring(match);
    // The host says which one was wrong, as a second finger can land before it's answered the first.
    const wrong = p.phase === 'find' ? priv().out ?? null : null;
    card.el.classList.toggle('out', wrong !== null);
    for (const [picture, item] of card.items) item.classList.toggle('wrong', picture === wrong);
    const by = takenBy(state);
    frame.className = `dt-frame${by ? ` seat-${by.colour}` : ''}`;
  }

  function renderNote() {
    const p = pub();
    if (p.phase === 'taken') {
      const mine = p.taken?.id === state.you;
      return fill(note,
        h(`b${p.taken ? `.seat-${takenBy(state).colour}` : ''}`, p.taken ? `${nameFor(state, p.taken.id)} got it` : 'Nobody got it'),
        mySide() && !mine && h('span', `Yours was the ${nameOf(priv().match)}`));
    }
    if (problem) return fill(note, h('b.bad', problem));
    if (!mySide()) return fill(note, h('span', watchingLine(state)));
    if (priv().out != null) return fill(note, h('b.bad', 'Not that one'), h('span', "You're back in for the next card"));
    fill(note, !tapped && h('span', "Tap the picture that's on the TV too"));
  }

  /** Under the card, as the usual pop-up would cover it. */
  function showError(message) {
    if (!state?.public || !['find', 'taken'].includes(pub().phase)) return false;
    // Just beaten to it, or tapping while out: what's on screen says so already.
    if (['Too late', "You're out until the next card"].includes(message)) return true;
    problem = message;
    renderNote();
    clearTimeout(calm);
    calm = setTimeout(() => { problem = ''; if (state?.public) renderNote(); }, ERROR_MS);
    return true;
  }

  function renderTime() {
    const p = pub();
    const left = p.deadline ? secondsLeft(p.deadline, state.clockOffset) : 0;
    countdown.textContent = p.paused ? 'Paused' : String(left);
    bar.time(state, { timed: p.phase === 'find' && left <= LATE_SECONDS });
  }

  function update(next) {
    state = next;
    const p = pub();
    if (!p) return;
    const playing = p.phase === 'find' || p.phase === 'taken';
    ready.hidden = p.phase !== 'ready';
    bar.el.hidden = !playing;
    frame.hidden = !playing;
    note.hidden = !playing;
    over.hidden = !p.over;

    if (p.phase === 'ready') {
      const { title: who, against, colour } = lineUp(state);
      heading.className = `dt-with${colour == null ? '' : ` seat-${colour}`}`;
      fill(heading, h('b', who), against && h('span', against));
    } else if (playing) {
      const side = mySide();
      if (side) bar.say(`${side.score} ${side.score === 1 ? 'card' : 'cards'}`, playerOf(state, side.players[0]).colour);
      else bar.say(cardsLeft(p));
      renderCard();
      if (priv().out != null && !was.out) navigator.vibrate?.(80);
      if (p.phase === 'taken' && was.phase === 'find' && p.taken?.id === state.you) navigator.vibrate?.([30, 40, 30]);
      renderNote();
    } else {
      fill(over, finalScores(state, standings(p)));
    }
    if (was.phase === 'ready' && p.phase === 'find') navigator.vibrate?.(60);
    was = { phase: p.phase, out: priv().out != null };

    renderTime();
    clearInterval(ticker);
    if (p.deadline) ticker = setInterval(renderTime, 250);
  }

  return {
    update,
    showError,
    unmount() {
      clearInterval(ticker);
      clearTimeout(calm);
      state = null;
      root.replaceChildren();
    },
  };
}
