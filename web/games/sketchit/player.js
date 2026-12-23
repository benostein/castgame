// Sketch It on a phone. The drawer gets the word and a drawing pad. Everyone else gets the
// blanks, the drawing as it goes, and a box for guesses (or, with guesses out loud, a nudge to
// shout). People not in this game see what guessers see, without the box, and so does the team that
// isn't drawing.
//
// Each screen is built once per drawing and then updated in place: rebuilding would wipe the pad
// mid-stroke and close the keyboard on every new stroke.

import { fill, h } from '../../shared/client.js';
import { createSketchPad, createToolbar } from '../../shared/sketch/pad.js';
import { createSketchView } from '../../shared/sketch/sketch.js';
import {
  createStatusBar, createWarning, nameFor, playerOf, refill, scoreList, standings, teamName, twoTap, watchingLine, winnersTitle,
} from '../../shared/ui.js';
import { guessers, letterCount, loadStyle, renderBlanks } from './common.js';

const LEVELS = ['Easy', 'Medium', 'Hard'];

export function mount(root, api) {
  let state = null;
  let screen = null;   // { key, update(), destroy() }
  let ticker = 0;

  loadStyle();
  const bar = createStatusBar();
  const warn = createWarning();
  const main = h('div.si-main');
  root.append(h('div.si.si-player', bar.el, main));

  const pub = () => state.public;
  const priv = () => state.private || {};
  const player = (id) => playerOf(state, id);
  const nameOf = (id) => nameFor(state, id);
  const inGame = () => pub().players.some((p) => p.id === state.you);
  const drawing = () => pub().drawer === state.you;

  function mode() {
    const p = pub();
    if (p.over) return 'over';
    if (p.phase === 'reveal') return 'reveal';
    if (p.phase === 'choose') return drawing() ? 'choose' : 'waiting';
    if (drawing()) return 'draw';
    if (!guessers(p).includes(state.you)) return 'watch';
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
    if (pub().phase === 'draw' && drawing()) warn(state, pub().turn);
  }

  function renderTop() {
    const p = pub();
    // The result says it all.
    bar.el.hidden = p.over;
    if (p.over) return;
    const who = player(p.drawer);
    if (p.phase === 'choose' && drawing()) bar.say('Your turn to draw', who.colour);
    else if (p.phase === 'draw') bar.say(drawing() ? "You're drawing" : `${who.name} is drawing`, who.colour);
    else bar.say(`Drawing ${p.turn + 1} of ${p.turns}`);
    bar.time(state, { timed: p.phase !== 'reveal', matters: p.phase === 'draw' });
  }

  const scoreboard = () => scoreList(state, standings(pub()));

  /** For anyone who isn't guessing this time. */
  const sittingOut = () => (inGame() ? `Only ${teamName(state, guessers(pub()))} can guess this one` : watchingLine(state));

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
          fill(box,
            h('p.si-big', `${player(pub().drawer).name} is picking a word`),
            !guessers(pub()).includes(state.you) && h('p.si-hint', sittingOut()),
            scoreboard(),
          );
        },
        destroy() {},
      };
    },

    /** The drawer: the word, the pad and its tools. */
    draw() {
      // For when nobody's going to get it: shows the word now rather than when the clock runs out.
      const giveUp = twoTap(`giveUp:${pub().turn}`, { label: 'Give up', spec: 'button.quiet.si-give-up', act: () => api.send({ type: 'giveUp' }) });
      const word = h('div.si-banner', h('span.si-the-word'), giveUp);
      const frame = h('div.si-pad-frame');
      const info = h('div.si-drawer-info');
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
      main.append(tools.el, info);

      function openAward() {
        api.sheet('Who said it first?',
          h('h2', 'Who said it first?'),
          guessers(pub()).map((id) =>
            h(`button.person.seat-${player(id).colour}`, { onclick: () => { api.closeSheet(); api.send({ type: 'award', player: id }); } },
              h('span.dot'), h('span', player(id).name))),
          h('button.quiet', { onclick: api.closeSheet }, 'Not yet'));
      }

      function awardButton() {
        const others = guessers(pub());
        const spec = 'button.primary.si-award';
        if (others.length > 1) return h(spec, { onclick: openAward }, 'Someone got it');
        // Only one: nobody to choose between, but a stray tap shouldn't end the drawing.
        const [id] = others;
        return twoTap(`award:${pub().turn}`, { label: `${player(id).name} got it`, armed: 'Tap again to confirm', spec, act: () => api.send({ type: 'award', player: id }) });
      }

      return {
        update() {
          const p = pub();
          word.firstChild.textContent = priv().word || '';
          if (p.aloud) {
            if (!info.firstChild) info.append(awardButton());
          } else {
            const got = p.correct.map((c) => player(c.id).name);
            const others = guessers(p).length;
            const last = p.feed[p.feed.length - 1];
            fill(info,
              got.length > 0 && h('span', `${got.length} of ${others} got it: ${got.join(', ')}`),
              last && h('span.si-last-guess', `${player(last.id).name}: ${last.text}`));
          }
        },
        destroy() {
          api.closeSheet();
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
          // Skipped before there was a word, so there's nothing to show for it.
          label.hidden = frame.hidden = !p.word;
          label.textContent = p.skipped ? 'Skipped' : 'The word was';
          answer.textContent = p.word || 'Skipped';
          view.show(p.strokes || [], { animate: false });
          const drawer = p.drawer;
          fill(results,
            p.correct.length
              ? scoreList(state, p.correct.map((c) => ({ id: c.id, score: c.points })), { text: (n) => `+${n}` })
              : !p.skipped && h('p.si-hint', 'Nobody got it.'),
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
          const { sides, winners: ids } = pub();
          const winners = sides ? sides.map((side) => side.players).filter((team) => ids.includes(team[0])) : ids.map((id) => [id]);
          box.replaceChildren(h('h2', winnersTitle(state, winners)), scoreboard());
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
    const chips = h('div.si-chips');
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
      bottom.append(h('p.si-hint', sittingOut()));
    }

    return {
      update() {
        const p = pub();
        renderBlanks(blanks, p.blanks || '');
        count.textContent = `${letterCount(p.blanks || '')} letters`;
        view.show(p.strokes || []);
        // Your own is the big one at the bottom.
        const others = p.correct.filter((c) => c.id !== state.you);
        const correct = others.map((c) => h(`span.si-chip.seat-${player(c.id).colour}`, h('span.dot'), `${player(c.id).name} got it`));
        const wrong = p.feed.slice(-4).map((g) => h('div.si-guess-line', h('b', nameOf(g.id)), ` ${g.text}`));
        refill(chips, correct);
        refill(feed, correct.length && chips, wrong);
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
