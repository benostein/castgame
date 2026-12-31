// Loose Threads on a phone: the buttons to trace words on, and the words you've found under them. When the time's
// up it's which of yours nobody else had, once the TV has been through the best ones.

import { fill, h } from '../../shared/client.js';
import { feel, feelDrag } from '../../shared/feel.js';
import { createTracer, MIN_WORD } from '../../shared/trace.js';
import {
  createReady, createScreens, createStatusBar, createWarning, finalScores, lastLabel, msLeft, nextUp, scoreList, standings, standingsWhen,
  teamName, watchingLine,
} from '../../shared/ui.js';
import { createButtons, loadStyle, outcome, revealed, roundLine, sideColour, sideOf, wordCount, wordsOf } from './common.js';

/** How long it says why a word was turned down. */
const ERROR_MS = 2500;

/** Room for two rows of words under the buttons. */
const WORDS_LEAST = 84;

export function mount(root, api) {
  let state = null;
  let traced = false;   // once they've made a word they know how

  loadStyle(() => screens.now()?.fit?.());
  const bar = createStatusBar();
  const warn = createWarning();
  const main = h('div.lt-main');
  const el = h('div.lt.lt-player', bar.el, main);
  root.append(el);

  const pub = () => state.public;
  const mySide = () => sideOf(pub(), state.you);
  const mine = () => state.private?.words || [];

  function mode() {
    if (pub().over) return 'over';
    if (pub().phase === 'reveal') return revealed(state) ? 'result' : 'reveal';
    return pub().phase === 'play' && mySide() < 0 ? 'watch' : pub().phase;
  }

  function renderTop() {
    bar.el.hidden = pub().phase !== 'play';
    if (bar.el.hidden) return;
    if (mySide() < 0) bar.say(roundLine(pub())); else bar.say(wordCount(mine().length), sideColour(state, mySide()));
    bar.time(state);
  }

  const BUILDERS = {
    ready() {
      const ready = createReady();
      main.append(ready.el);
      const tick = () => ready.update(state);
      return { update: tick, tick };
    },

    play() {
      const side = mySide();
      const colour = sideColour(state, side);
      const { index } = pub();
      const board = createButtons();
      const word = h('div.lt-word');
      const list = h('div.lt-words');
      const frame = h('div.lt-frame', board.el);
      const clear = h('button', { onclick: () => tracer.clear() }, 'Clear');
      const add = h('button.primary', { onclick: () => tracer.submit() }, 'Add');
      const buttons = h('div.lt-buttons', { hidden: true }, clear, add);
      // Before anything goes in it, as on an iPhone what can be felt is laid over the buttons.
      board.update(pub());
      const notch = feelDrag(board.el);
      let path = [];
      let note = null;      // what the last word did, until the next one's started
      let noteTimer = 0;
      let shown = mine().length;
      let sent = false;     // whatever was being traced at zero
      main.append(word, frame, h('div.lt-under', list, buttons));

      const tracer = createTracer(board, {
        canTrace: () => pub().phase === 'play' && !pub().paused && !sent,
        change(next, tapping) {
          if (next.length && next.length !== path.length) notch();
          path = next;
          if (path.length) note = null;
          if (path.length) board.thread(path, colour); else board.letGo();
          buttons.hidden = !tapping;
          list.hidden = tapping;
          add.disabled = path.length < MIN_WORD;
          renderWord();
        },
        reach: board.reach,
        play(cells) {
          // Letting go after a letter or two is a slip or a change of mind, not a word.
          if (cells.length < MIN_WORD) return;
          // It stays up until there's word of it.
          show({ word: cells.map((i) => pub().letters[i]).join(''), sent: true });
          api.send({ type: 'word', round: index, path: cells });
        },
      });

      function renderWord() {
        if (path.length) fill(word, h('span.lt-spelt', path.map((i) => pub().letters[i]).join('')));
        else if (note?.error) fill(word, h('span.lt-error', { role: 'alert' }, note.error));
        else if (note) fill(word, h(`span.lt-spelt${note.sent ? '' : '.good'}`, note.word));
        else fill(word, !traced && h('span.lt-note', 'Drag across the letters'));
      }

      function show(next) {
        note = next;
        renderWord();
        clearTimeout(noteTimer);
        noteTimer = setTimeout(() => { note = null; renderWord(); }, ERROR_MS);
      }

      function renderWords() {
        fill(list, [...mine()].reverse().map((found) => h('span', found)));
      }

      /** As big as it can be with room left for the words. */
      function fit() {
        const px = Math.floor(Math.max(200, Math.min(main.clientWidth - 32, main.clientHeight - word.offsetHeight - WORDS_LEAST)));
        board.el.style.width = board.el.style.height = `${px}px`;
        board.resize(px);
      }
      window.addEventListener('resize', fit);

      return {
        fit,
        /** Takes the place of the traced word, as the usual pop-up would cover the buttons. */
        error(message) {
          feel('wrong');
          // Already on to the next word: that matters more than what was wrong with the last.
          if (!path.length) show({ error: message });
        },
        update() {
          if (pub().paused) tracer.clear();
          if (mine().length > shown) {
            traced = true;
            // In a team it could be somebody else's.
            if (note?.sent && mine().includes(note.word)) {
              show({ word: note.word });
              feel('ok');
            }
          }
          shown = mine().length;
          renderWords();
          renderWord();
          fit();
        },
        tick() {
          // Out of time with a word half traced: better that than nothing.
          if (sent || pub().paused || !pub().deadline || msLeft(state) > 0) return;
          tracer.submit();
          sent = true;
        },
        destroy() {
          clearTimeout(noteTimer);
          window.removeEventListener('resize', fit);
          tracer.destroy();
        },
      };
    },

    /** The buttons are on the TV, and nothing here should look like it wants tapping. */
    watch() {
      const box = h('div.lt-screen');
      main.append(box);
      return { update() { fill(box, h('p.big', watchingLine(state)), scoreList(state, standings(pub()))); } };
    },

    /** The TV's going through the best ones. */
    reveal() {
      main.append(h('div.lt-screen.lt-centre', h('p.big', 'Look at the TV')));
      return { update() {} };
    },

    result() {
      const p = pub();
      const side = mySide();
      const words = side < 0 ? [] : wordsOf(p, side);
      // Whoever else had one is a dot in their colour, as the scores under it say whose that is.
      const others = (sides) => [
        ...sides.map((other) => h(`i.seat-${sideColour(state, other)}`)),
        h('span.unseen', ` ${sides.map((other) => teamName(state, p.sides[other].players)).join(', ')} too`),
      ];
      main.append(
        h('div.outcome',
          h('h2', outcome(state)),
          words.length > 0 && h('ul.lt-found', words.map(({ word, others: too }) => h(`li${too.length ? '.shared' : ''}`, h('span', word), ...(too.length ? others(too) : [])))),
          scoreList(state, standingsWhen(true, p))),
        nextUp(state, api, p.index + 1 < p.rounds
          ? { what: 'New letters next', about: `Round ${p.index + 2} of ${p.rounds}`, label: 'Next round' }
          : { what: 'That was the last round', label: lastLabel(state) }));
      return { update() {} };
    },

    /** What happens next is up to the room, in the strip under this. */
    over() {
      return { update() { fill(main, finalScores(state, standings(pub()))); } };
    },
  };

  const screens = createScreens(main, BUILDERS, {
    mode,
    part: () => pub().index,
    each: renderTop,
    tick() { if (mode() === 'play') warn(state, pub().index); },
    began(name, was) { 
      if (was && name === 'play') feel('start');
      else if (was && name === 'result' && pub().sides[mySide()]?.gain) feel('good');
    },
  });

  return {
    update(next) {
      state = next;
      if (pub()) screens.update(pub());
    },
    showError(message) {
      const { error } = screens.now() || {};
      error?.(message);
      // One that was too late isn't worth a pop-up over the result.
      return Boolean(error) || pub()?.phase === 'reveal';
    },
    unmount() {
      screens.stop();
      state = null;
      root.replaceChildren();
    },
  };
}
