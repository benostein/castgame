// Sketch It on a phone. The drawer gets the word and a drawing pad. Everyone else gets the
// blanks, the drawing as it goes, and a box for guesses (or, with guesses out loud, a nudge to
// shout). People not in this game see what guessers see, without the box.
//
// Each screen is built once per drawing and then updated in place: rebuilding would wipe the pad
// mid-stroke and close the keyboard on every new stroke.

import { fill, formatTime, h, secondsLeft } from '../../shared/client.js';
import { createSketchPad, createToolbar } from '../../shared/sketch/pad.js';
import { createSketchView } from '../../shared/sketch/sketch.js';
import { optionRow, watchingLine, winsTag } from '../../shared/ui.js';
import { letterCount, loadStyle, ranked, renderBlanks } from './common.js';

const WORD_CHOICES = [['easy', 'Easy'], ['mixed', 'Mixed'], ['hard', 'Hard']];
const GUESS_CHOICES = [['typed', 'Typed'], ['aloud', 'Out loud']];
const TIME_CHOICES = [[60, '60s'], [80, '80s'], [120, '2 min']];
const LAP_CHOICES = [[1, '1'], [2, '2'], [3, '3']];
const LEVELS = ['Easy', 'Medium', 'Hard'];

/** Game setup. Everyone sees the settings; only the host can change them. */
export function renderOptions(el, { options, canEdit, set }) {
  const row = (label, key, choices) => optionRow(label, choices, options[key], canEdit, (value) => set({ [key]: value }));
  el.replaceChildren(
    row('Words', 'words', WORD_CHOICES),
    row('Guesses', 'guessing', GUESS_CHOICES),
    row('Time to draw', 'time', TIME_CHOICES),
    row('Turns each', 'laps', LAP_CHOICES),
  );
}

export function mount(root, api) {
  let state = null;
  let screen = null;   // { key, update(), destroy() }
  let ticker = 0;
  let warned = -1;     // the drawing we've already buzzed the ten-second warning for

  loadStyle();
  const status = h('div.si-status');
  // The drawer's phone has dropped and the game is stuck on them: the host can move it on.
  const skip = h('button.si-skip', { hidden: true, onclick: () => api.room({ t: 'skip', id: pub().drawer }) });
  const timer = h('div.si-timer');
  const main = h('div.si-main');
  root.append(h('div.si.si-player', h('div.si-top', status, skip, timer), main));

  const pub = () => state.public;
  const priv = () => state.private || {};
  const player = (id) => state.room.players.find((p) => p.id === id) || { name: 'Someone', colour: 0 };
  const nameOf = (id) => (id === state.you ? 'You' : player(id).name);
  const inGame = () => pub().players.some((p) => p.id === state.you);
  const drawing = () => pub().drawer === state.you;

  function mode() {
    const p = pub();
    if (p.over) return 'over';
    if (p.phase === 'reveal') return 'reveal';
    if (p.phase === 'choose') return drawing() ? 'choose' : 'waiting';
    if (drawing()) return 'draw';
    if (!inGame()) return 'watch';
    return p.aloud ? 'shout' : 'guess';
  }

  function update(next) {
    state = next;
    if (!state.public) return;
    const key = `${mode()}:${pub().turn}`;
    if (screen?.key !== key) {
      screen?.destroy();
      const build = BUILDERS[mode()];
      main.replaceChildren();
      screen = { key, ...build() };
      if (mode() === 'choose') api.nudge();
    }
    screen.update();
    renderTop();
    clearInterval(ticker);
    if (pub().deadline) ticker = setInterval(tick, 500);
  }

  function tick() {
    renderTop();
    const p = pub();
    if (p.phase !== 'draw' || !drawing() || warned === p.turn || !p.deadline) return;
    if (secondsLeft(p.deadline, state.clockOffset) <= 10) {
      warned = p.turn;
      navigator.vibrate?.(30);
    }
  }

  function renderTop() {
    const p = pub();
    const who = p.drawer ? player(p.drawer) : null;
    let text;
    // The result says it all.
    status.parentElement.hidden = p.over;
    if (p.over) return;
    if (p.phase === 'choose') text = drawing() ? 'Your turn to draw' : `${who.name} is choosing`;
    else if (p.phase === 'draw') text = drawing() ? "You're drawing" : `${who.name} is drawing`;
    else text = `Drawing ${p.turn + 1} of ${p.turns}`;
    status.className = `si-status${who && p.phase !== 'reveal' ? ` seat-${who.colour}` : ''}`;
    status.textContent = text;
    const self = state.room.players.find((q) => q.id === state.you);
    const stuck = self?.host && who && !drawing() && who.connected === false && (p.phase === 'choose' || p.phase === 'draw');
    skip.hidden = !stuck;
    if (stuck) skip.textContent = `Skip ${who.name}`;
    const left = p.deadline ? secondsLeft(p.deadline, state.clockOffset) : null;
    timer.textContent = p.paused ? 'Paused' : left == null || p.phase === 'reveal' ? '' : formatTime(left);
    timer.classList.toggle('low', p.phase === 'draw' && left != null && left <= 10);
  }

  function scoreboard() {
    return h('ul.si-scores', ranked(pub()).map((entry) =>
      h(`li.seat-${player(entry.id).colour}${entry.id === state.you ? '.you' : ''}`,
        h('span.dot'), h('span.name', nameOf(entry.id)), pub().over && winsTag(player(entry.id)), h('span.points', String(entry.score)))));
  }

  const BUILDERS = {
    /** The drawer picks one of three words. */
    choose() {
      const box = h('div.si-choose');
      main.append(box);
      return {
        update() {
          const offered = priv().offered || [];
          const mixed = state.room.options.words === 'mixed';
          box.replaceChildren(
            h('h2', 'Pick something to draw'),
            h('p.si-hint', 'Only you can see these.'),
            h('div.si-words', offered.map((word, i) =>
              h('button.si-word', { onclick: () => api.send({ type: 'choose', i }) },
                h('span', word), mixed && h('small', LEVELS[i])))),
          );
        },
        destroy() {},
      };
    },

    /** Someone else is choosing. */
    waiting() {
      const box = h('div.si-waiting');
      main.append(box);
      return {
        update() {
          box.replaceChildren(
            h('p.si-big', `${player(pub().drawer).name} is picking a word`),
            inGame() ? h('p.si-hint', 'Get ready to guess.') : h('p.si-hint', watchingLine(state)),
            scoreboard(),
          );
        },
        destroy() {},
      };
    },

    /** The drawer: the word, the pad and its tools. */
    draw() {
      // For when nobody's going to get it: shows the word now rather than when the clock runs out.
      let givingUp = 0;
      const giveUp = h('button.quiet.si-give-up', { onclick: () => {
        if (Date.now() < givingUp) return api.send({ type: 'giveUp' });
        givingUp = Date.now() + 3000;
        giveUp.textContent = 'Tap again';
        giveUp.classList.add('armed');
        setTimeout(() => { giveUp.textContent = 'Give up'; giveUp.classList.remove('armed'); }, 3000);
      } }, 'Give up');
      const word = h('div.si-banner', h('span.si-label', 'Draw'), h('span.si-the-word'), giveUp);
      const frame = h('div.si-pad-frame');
      const info = h('div.si-drawer-info');
      const sheet = h('div.si-sheet-wrap', { hidden: true });
      main.append(word, frame);
      const pad = createSketchPad(frame, {
        onChange(change) {
          if (change.type === 'stroke') api.send({ type: 'stroke', s: change.stroke });
          else api.send({ type: change.type });
        },
        onFull: () => api.toast('The page is full. Undo or clear to draw more.'),
      });
      // After a reload mid-drawing, carry on from what the host has.
      pad.load(pub().strokes || []);
      const tools = createToolbar(pad);
      main.append(tools.el, info, sheet);

      let armed = 0;
      function openAward(e) {
        const guessers = pub().players.filter((p) => p.id !== state.you);
        if (guessers.length === 1) {
          // Two of you: nobody to choose between, but a stray tap shouldn't end the drawing.
          const button = e.currentTarget;
          const name = player(guessers[0].id).name;
          if (Date.now() < armed) return api.send({ type: 'award', player: guessers[0].id });
          armed = Date.now() + 3000;
          button.textContent = 'Tap again to confirm';
          setTimeout(() => { button.textContent = `${name} got it`; }, 3000);
          return;
        }
        sheet.replaceChildren(h('div.si-sheet',
          h('h2', 'Who said it first?'),
          h('div.si-award-list', guessers.map((p) =>
            h(`button.seat-${player(p.id).colour}`, { onclick: () => { sheet.hidden = true; api.send({ type: 'award', player: p.id }); } },
              h('span.dot'), h('span', player(p.id).name)))),
          h('button.quiet', { onclick: () => { sheet.hidden = true; } }, 'Not yet')));
        sheet.hidden = false;
      }

      return {
        update() {
          const p = pub();
          word.children[1].textContent = priv().word || '';
          if (p.aloud) {
            if (!info.firstChild) {
              const others = p.players.filter((q) => q.id !== state.you);
              const label = others.length === 1 ? `${player(others[0].id).name} got it` : 'Someone got it';
              info.append(h('button.primary.si-award', { onclick: openAward }, label));
            }
          } else {
            const got = p.correct.map((c) => player(c.id).name);
            const others = p.players.length - 1;
            const last = p.feed[p.feed.length - 1];
            fill(info,
              h('span', got.length ? `${got.length} of ${others} got it: ${got.join(', ')}` : 'Nobody has it yet'),
              last && h('span.si-last-guess', `${player(last.id).name}: ${last.text}`));
          }
        },
        destroy() {
          tools.destroy();
          pad.destroy();
        },
      };
    },

    guess: () => watcherScreen('guess'),
    shout: () => watcherScreen('shout'),
    watch: () => watcherScreen('watch'),

    /** The word, the drawing, and who got it. */
    reveal() {
      const box = h('div.si-reveal');
      const label = h('p.si-label');
      const answer = h('div.si-answer');
      const frame = h('div.si-view-frame.small');
      const results = h('div.si-results');
      box.append(label, answer, frame, results);
      main.append(box);
      const view = createSketchView(frame);
      return {
        update() {
          const p = pub();
          label.textContent = p.skipped ? 'Skipped' : 'The word was';
          answer.textContent = p.word || 'Not chosen';
          view.show(p.strokes || [], { animate: false });
          const drawer = p.drawer;
          fill(results,
            p.correct.length
              ? h('ul.si-got-list', p.correct.map((c) =>
                h(`li.seat-${player(c.id).colour}`, h('span.dot'), h('span.name', nameOf(c.id)), h('span.points', `+${c.points}`))))
              : h('p.si-hint', p.skipped ? 'On to the next one.' : 'Nobody got it.'),
            p.drawerPoints > 0 && h('p.si-hint', `${nameOf(drawer)} ${drawer === state.you ? 'get' : 'gets'} +${p.drawerPoints} for drawing it`),
          );
        },
        destroy() { view.destroy(); },
      };
    },

    /** Final scores. */
    over() {
      const box = h('div.si-over');
      main.append(box);
      return {
        update() {
          const p = pub();
          // "You and Bob tie" reads better than "Bob and You tie".
          const names = [...p.winners].sort((a, b) => (b === state.you) - (a === state.you)).map(nameOf);
          const title = !names.length ? 'Nobody scored' : names.length > 1 ? `${names.join(' and ')} tie` : `${names[0]} ${names[0] === 'You' ? 'win' : 'wins'}`;
          box.replaceChildren(h('h2', title), scoreboard());
        },
        destroy() {},
      };
    },
  };

  /** Guessing, shouting or just watching: blanks, the drawing, and what everyone's guessed. */
  function watcherScreen(kind) {
    const blanks = h('div.si-blanks');
    const count = h('div.si-count');
    const frame = h('div.si-view-frame');
    const feed = h('div.si-feed');
    const bottom = h('div.si-bottom');
    main.append(h('div.si-word-area', blanks, count), frame, feed, bottom);
    const view = createSketchView(frame);

    let input = null;
    let got = null;
    if (kind === 'guess') {
      input = h('input', {
        type: 'text', maxlength: 40, placeholder: 'Type a guess', 'aria-label': 'Your guess',
        autocomplete: 'off', autocorrect: 'off', autocapitalize: 'none', spellcheck: 'false', enterkeyhint: 'send',
      });
      const form = h('form.si-guess', {
        onsubmit: (e) => {
          e.preventDefault();
          const text = input.value.trim();
          if (!text) return;
          api.send({ type: 'guess', text });
          input.value = '';
        },
      }, input, h('button.primary', { type: 'submit' }, 'Guess'));
      got = h('div.si-got', { hidden: true });
      bottom.append(form, got);
    } else if (kind === 'shout') {
      bottom.append(h('p.si-shout', 'Shout out your guesses!'));
    } else {
      bottom.append(h('p.si-hint', watchingLine(state)));
    }

    return {
      update() {
        const p = pub();
        renderBlanks(blanks, p.blanks || '');
        count.textContent = `${letterCount(p.blanks || '')} letters`;
        view.show(p.strokes || []);
        const correct = p.correct.map((c) => h(`span.si-chip.seat-${player(c.id).colour}`, h('span.dot'), `${nameOf(c.id)} got it`));
        const wrong = p.feed.slice(-4).map((g) => h('div.si-guess-line', h('b', nameOf(g.id)), ` ${g.text}`));
        fill(feed, correct.length ? h('div.si-chips', correct) : null, ...wrong);
        if (kind === 'guess') {
          const mine = p.correct.find((c) => c.id === state.you);
          if (mine && got.hidden) {
            got.hidden = false;
            got.textContent = `You got it! +${mine.points}`;
            bottom.firstChild.hidden = true;
            input.blur();
            navigator.vibrate?.(40);
          }
        }
      },
      destroy() { view.destroy(); },
    };
  }

  return {
    update,
    unmount() {
      clearInterval(ticker);
      screen?.destroy();
      state = null;
      root.replaceChildren();
    },
  };
}
