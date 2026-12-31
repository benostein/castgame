// Say No More on a phone. Whoever gives the clues has the board with whose each word is, and taps the ones their
// clue is for, which is where its number comes from. Whoever's guessing taps a word to suggest it, and any of them
// can turn over the one they've suggested. For everyone else, and between turns, it's the board as it is on the TV.

import { fill, h } from '../../shared/client.js';
import { feel } from '../../shared/feel.js';
import {
  createAnswerBox, createScreens, createStatusBar, createWaitingNote, createWarning, finalScores, isPlaying, nameFor, playerOf, standings, teamLine, twoTap,
  watchingLine, whoWon,
} from '../../shared/ui.js';
import { apart, capital, clueLine, createBoard, guessesLeft, loadStyle, sideColour, sideName, together, whatHappened } from './common.js';

/** The same as in Clues.kt. */
const LONGEST = 20;

export function mount(root, api) {
  let state = null;
  let was = null;         // { turned, phase, turn } the last time, to feel what's new
  let hasGiven = false;   // what the colours are is only worth saying until they've given a clue
  let hasPicked = false;

  loadStyle();
  const bar = createStatusBar();
  const warn = createWarning();
  const main = h('div.sn-main');
  root.append(h('div.sn-player', bar.el, main));

  const pub = () => state.public;
  const key = () => state.private?.key;
  const mySide = () => pub().sides.findIndex((side) => side.players.includes(state.you));
  const myTurn = () => pub().side === mySide();
  const guessing = () => pub().phase === 'guess' && pub().guessers.includes(state.you);
  const giving = () => pub().phase === 'clue' && pub().givers[pub().side] === state.you;
  const clue = () => pub().clues[pub().clues.length - 1];

  function mode() {
    const p = pub();
    if (p.over) return 'over';
    if (p.phase === 'givers') return 'givers';
    return key() ? 'key' : 'board';
  }

  function update(next) {
    state = apart(next);
    if (!pub()) return;
    feelIt();
    screens.update(pub());
  }

  function feelIt() {
    const { turned, owners, phase, turn, side } = pub();
    const before = was;
    was = { turned: turned.length, phase, turn, side };
    if (!before) return;
    if (turned.length > before.turned && before.side === mySide()) feel(owners[turned[turned.length - 1]] === mySide() ? 'good' : 'wrong');
    else if (guessing() && before.phase !== 'guess') feel('start');
  }

  function renderTop() {
    const p = pub();
    bar.el.hidden = p.over || p.phase === 'givers';
    if (bar.el.hidden) return;
    const colour = sideColour(state, p.side);
    if (p.phase === 'clue') bar.say(giving() ? 'Give your clue' : `${playerOf(state, p.givers[p.side]).name} is thinking of a clue`, colour);
    else if (guessing()) bar.say('Your turn to guess', colour);
    else if (p.guessers.length === 1) bar.say(`${playerOf(state, p.guessers[0]).name} is guessing`, colour);
    else bar.say(myTurn() ? 'Your team is guessing' : 'The other team is guessing', colour);
    bar.time(state);
  }

  function tick() {
    if (giving() || guessing()) warn(state, `${pub().turn}:${pub().phase}`);
  }

  /** The clue that's up, in a space that's kept for it. */
  function createClue() {
    const el = h('div.sn-top', { role: 'status' });
    return {
      el,
      update() {
        if (pub().phase === 'guess') fill(el, clueLine(clue()), h('small', guessesLeft(pub())));
        else el.replaceChildren();
      },
    };
  }

  const BUILDERS = {
    /** Each side needs somebody to give its clues. */
    givers() {
      const who = h('div');
      const what = h('p.big');
      const hint = h('p.hint');
      const offer = h('button.primary', { onclick: () => api.send({ type: 'give', on: true }) }, "I'll give the clues");
      const back = h('button', { onclick: () => api.send({ type: 'give', on: false }) }, "I'd rather guess");
      const note = createWaitingNote();
      main.append(h('div.sn-page', who, what, hint), h('div.sn-foot', note.el, offer, back));
      return {
        update() {
          const p = pub();
          const side = mySide();
          const giver = side < 0 ? null : p.givers[side];
          const me = giver === state.you;
          fill(who, side >= 0 && !together(p) && teamLine(state));
          what.textContent = side < 0 ? watchingLine(state)
            : me ? "You're giving the clues" : giver ? `${nameFor(state, giver)} is giving your clues` : 'Who wants to give the clues?';
          hint.textContent = side < 0 ? '' : me ? "You'll see whose every word is. Nobody else should see your phone."
            : giver ? "You're guessing, so think about what they might mean." : 'It takes a bit more thought than guessing.';
          offer.hidden = side < 0 || Boolean(giver);
          back.hidden = !me;
          const waiting = p.sides.flatMap((it, i) => (p.givers[i] ? [] : [i]));
          note.el.hidden = side >= 0 && !giver;
          if (!note.el.hidden) note.update(state, [], waiting.length ? `Waiting for ${sideName(state, waiting[0])}` : '');
        },
      };
    },

    /** Whoever gives the clues, all the way through, so what they've half thought of stays while the others play. */
    key() {
      let meant = [];
      let sent = -1;     // the turn they gave their last clue
      let problem = '';
      const board = createBoard({
        onTap(i) {
          problem = '';
          meant = meant.includes(i) ? meant.filter((other) => other !== i) : [...meant, i];
          draw();
        },
      });
      const box = createAnswerBox({
        label: 'Your clue', placeholder: 'One word', button: 'Give it', most: LONGEST,
        act(text) {
          if (!giving()) return;
          if (!meant.length) problem = 'Tap the words it goes with first';
          else {
            problem = '';
            api.send({ type: 'clue', go: pub().go, text, count: meant.length });
          }
          draw();
        },
      });
      const button = box.el.querySelector('button');
      box.input.addEventListener('input', () => { problem = ''; draw(); });
      const top = createClue();
      const line = h('p.hint.sn-line', { role: 'status' });
      const legend = h('p.sn-legend');
      main.append(top.el, box.el, line, board.el, legend);

      function draw() {
        const p = pub();
        const side = mySide();
        const busy = p.phase === 'guess' && myTurn();
        // Theirs has gone in, so the next is a fresh start once it's been played.
        if (busy && sent !== p.turn) {
          sent = p.turn;
          hasGiven = true;
          box.input.value = '';
          box.input.blur();
        } else if (!busy && sent >= 0) {
          sent = -1;
          meant = [];
        }
        meant = meant.filter((i) => !p.turned.includes(i));
        top.el.hidden = !busy;
        box.el.hidden = busy;
        if (busy) top.update();
        button.disabled = !giving();
        button.textContent = meant.length ? `Give it for ${meant.length}` : 'Give it';
        line.classList.toggle('wrong', Boolean(problem));
        line.textContent = problem || (busy ? 'Not a word, not a look' : !meant.length ? 'Tap the words your clue goes with' : giving() ? '' : "You can give it when it's your turn");
        const mine = p.sides[side].score < p.sides[side].of;
        board.update(state, { key: key(), meant, open: (i) => !busy && mine && key()[i] === side && !p.turned.includes(i) });
        legend.style.visibility = hasGiven ? 'hidden' : '';
      }
      fill(legend,
        h(`span.own.seat-${sideColour(state, mySide())}`, 'Yours'),
        !together(pub()) && h(`span.seat-${sideColour(state, 1 - mySide())}`, 'Theirs'),
        h('span.trap', 'The trap'));
      return {
        update: draw,
        /** What was wrong with a clue, where they're looking. */
        fail(message) {
          problem = message;
          draw();
          return true;
        },
      };
    },

    /** Guessing, or watching somebody else. */
    board() {
      const top = createClue();
      let picking = null;   // a tap that's on its way, so that the button doesn't wait for it
      const board = createBoard({
        onTap(i) {
          const mine = pub().picks[state.you] ?? null;
          hasPicked = true;
          picking = i;
          api.send({ type: 'pick', go: pub().go, i: mine === i ? null : i });
        },
      });
      const turn = h('button.primary', { onclick: () => api.send({ type: 'turn', go: pub().go, i: pub().picks[state.you] }) });
      const stop = twoTap('sn-stop', { label: 'Stop there', armed: 'Tap again to stop', spec: 'button', act: () => api.send({ type: 'stop', go: pub().go }) });
      const buttons = h('div.sn-foot', turn, stop);
      const watching = h('p.hint.sn-line');
      main.append(top.el, board.el, isPlaying(state) ? buttons : watching);
      watching.textContent = watchingLine(state);
      return {
        update() {
          const p = pub();
          const mine = guessing() ? p.picks[state.you] ?? null : null;
          if (picking === mine) picking = null;
          top.update();
          board.update(state, { mine, open: guessing() ? (i) => !p.turned.includes(i) : null });
          // Its space stays, so the board's the same size all the time.
          buttons.style.visibility = guessing() ? '' : 'hidden';
          turn.disabled = mine == null;
          turn.textContent = mine != null ? `Turn over ${capital(p.words[mine])}` : hasPicked ? 'Turn it over' : 'Tap a word to suggest it';
          stop.style.visibility = guessing() && clue().turned.length ? '' : 'hidden';
        },
      };
    },

    /** Who won, with the whole board under it to look back over. */
    over() {
      const board = createBoard();
      const top = h('div');
      main.append(top, board.el);
      return {
        update() {
          const p = pub();
          // Whoever turned over the trap could have found more.
          const entries = standings(p).sort((a, b) => won(b) - won(a)).map((entry) => (together(p) ? entry : { ...entry, score: `${entry.score} of ${entry.of}` }));
          fill(top, finalScores(state, entries, { title: whoWon(state, entries) }), whatHappened(state) && h('p.hint', whatHappened(state)));
          board.update(state);
        },
      };
    },
  };
  const won = (entry) => entry.players.some((id) => pub().winners.includes(id));

  let gave = '';   // the turn they were last asked for a clue
  const screens = createScreens(main, BUILDERS, {
    mode, tick,
    part: () => '',
    each() {
      renderTop();
      const now = giving() ? `${pub().turn}` : '';
      if (now && now !== gave) api.nudge();
      gave = now;
    },
  });

  return {
    update,
    showError: (message) => screens.now()?.fail?.(message) || false,
    unmount() {
      screens.stop();
      state = null;
      root.replaceChildren();
    },
  };
}
