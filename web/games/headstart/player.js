// Head Start on a phone. Five boxes to fill, each marked if what's in it doesn't begin with the letter. Then
// everyone's answers, a category at a time as they're on the TV, to challenge any that don't look right.
//
// Each screen is built once and then updated in place: rebuilding would close the keyboard, or swap a button
// under someone's thumb.

import { fill, h } from '../../shared/client.js';
import { feel } from '../../shared/feel.js';
import {
  createScreens, createStatusBar, createWaitingNote, createWarning, finalScores, isPlaying, msLeft, nameFor, nextRoundLabel, playerOf, scoreList,
  standings, teamName, twoTap, watchingLine, whatsNext,
} from '../../shared/ui.js';
import { challenged, fits, loadStyle, MAX_ANSWER, partOf, roundLine, RULES, voters } from './common.js';

/** What's in a box is sent once nobody's typed in it for this long, in case the phone drops. */
const IDLE_MS = 1000;

/** Less of the page than this gone from the bottom isn't a keyboard. */
const KEYBOARD_LEAST = 120;

export function mount(root, api) {
  let state = null;

  loadStyle();
  const bar = createStatusBar();
  const letter = h('div.hs-letter');
  bar.el.prepend(letter);
  const warn = createWarning();
  const main = h('div.hs-main');
  const el = h('div.hs.hs-player', bar.el, main);
  root.append(el);

  const pub = () => state.public;
  const priv = () => state.private || {};
  const inGame = () => isPlaying(state);
  const ready = () => Boolean(pub().ready?.includes(state.you));
  /** Whoever hasn't done their part yet, other than whoever's reading. */
  const left = (from) => from.filter((id) => id !== state.you && !pub().ready.includes(id));

  function mode() {
    const p = pub();
    if (p.over) return 'over';
    if (p.phase === 'write' && !inGame()) return 'watch';
    if (p.phase === 'vote' && !inGame()) return 'check';
    return p.phase;
  }

  function update(next) {
    state = next;
    if (!pub()) return;
    screens.update(pub());
  }

  const busy = () => mode() === 'write' || (mode() === 'vote' && voters(pub()).includes(state.you));

  function tick() {
    if (busy() && !ready()) warn(state, partOf(pub()));
  }

  function renderTop() {
    const p = pub();
    // The result says it all.
    bar.el.hidden = p.over || p.phase === 'deal' || p.phase === 'rules';
    if (p.over) return;
    letter.hidden = p.phase === 'result';
    letter.textContent = p.letter;
    bar.say(roundLine(p));
    bar.time(state, { matters: !ready() });
  }

  /** A keyboard covers the page rather than shrinking it, so keep to the part that's left, with the letter and the clock in it. */
  function keepClear() {
    const view = window.visualViewport;
    const open = view && window.innerHeight - view.height > KEYBOARD_LEAST;
    el.style.maxHeight = open ? `${view.height - el.offsetTop}px` : '';
    if (!open) return;
    window.scrollTo(0, 0);
    const field = main.contains(document.activeElement) && document.activeElement.closest('.hs-field');
    if (field) field.scrollIntoView({ block: 'nearest' });
  }

  const BUILDERS = {
    /** The TV has an example as well. */
    rules() {
      main.append(h('div.hs-screen.hs-rules', RULES.map((rule) => h('p.hs-big', rule)), h('div.hs-foot', whatsNext(state, api, 'Start'))));
      return { update() {} };
    },

    /** The TV's turning the letter over, and then putting up the categories. */
    deal() {
      main.append(h('div.hs-screen.hs-centre', h('p.hs-big', 'Look at the TV')));
      return { update() {} };
    },

    write() {
      const begins = pub().letter;
      // What the host's phone has, or has been sent.
      const sent = [...priv().sheet];
      const typed = sent.map(() => 0);
      const fields = pub().categories.map((category, i) => {
        const input = h('input', {
          type: 'text', maxlength: MAX_ANSWER, 'aria-label': category, enterkeyhint: 'next',
          autocomplete: 'off', autocorrect: 'on', autocapitalize: 'sentences', spellcheck: 'false',
          oninput() { typed[i] = Date.now(); if (fits(input.value, begins)) mark(i); },
          onblur() { save(i); mark(i); },
          onkeydown(e) {
            if (e.key !== 'Enter' || e.isComposing) return;
            e.preventDefault();
            next(i);
          },
        });
        input.value = sent[i];
        return { input, el: h('label.hs-field', h('span', category), input, h('span.hs-wrong', `Needs a${/[AEFHILMNORS]/.test(begins) ? 'n' : ''} ${begins}`)) };
      });
      const note = createWaitingNote(api, partOf(pub()));
      const done = h('button.primary', {
        onclick() {
          fields.forEach((_, i) => { save(i); mark(i); });
          api.send({ type: 'done', on: !ready() });
        },
      });
      main.append(h('div.hs-fields', fields.map((field) => field.el)), h('div.hs-foot', note.el, done));
      window.visualViewport?.addEventListener('resize', keepClear);

      function save(i) {
        // Nothing gets in while it's paused. It goes once that's over.
        if (pub().paused) return;
        const text = fields[i].input.value.trim();
        if (text !== sent[i] && !ready() && api.send({ type: 'answer', i, text }) !== false) sent[i] = text;
      }
      function mark(i) {
        const { input, el: field } = fields[i];
        const wrong = Boolean(input.value.trim()) && !fits(input.value, begins);
        field.classList.toggle('wrong', wrong);
        input.setAttribute('aria-invalid', String(wrong));
      }
      /** The next empty one after this, going round, or if there aren't any put the keyboard away. */
      function next(i) {
        const after = [...fields.slice(i + 1), ...fields.slice(0, i)].find(({ input }) => !input.value.trim());
        if (after) after.input.focus();
        else fields[i].input.blur();
      }
      fields.forEach((_, i) => mark(i));
      return {
        update() {
          const on = ready();
          for (const { input } of fields) input.disabled = on;
          note.el.hidden = !on;
          note.update(state, on ? left(pub().players.map(({ id }) => id)) : []);
          done.className = on ? '' : 'primary';
          done.textContent = on ? 'Change something' : 'Done';
        },
        tick() {
          // Out of time with something in a box: better that than nothing.
          const out = !pub().paused && msLeft(state) <= 0;
          fields.forEach((_, i) => { if (out || Date.now() - typed[i] > IDLE_MS) save(i); });
        },
        destroy() {
          window.visualViewport?.removeEventListener('resize', keepClear);
          el.style.maxHeight = '';
        },
      };
    },

    /** Not playing, and there's nothing up yet. */
    watch() {
      const box = h('div.hs-screen');
      main.append(box);
      return { update() { fill(box, h('p.hs-big', watchingLine(state)), scoreList(state, standings(pub()))); } };
    },

    /** What everyone had for one category. */
    check() {
      const { category, at } = pub();
      const list = h('div.hs-answers');
      const { more } = pub();
      const go = whatsNext(state, api, more ? 'Next category' : pub().index + 1 < pub().rounds ? 'See the scores' : 'See who won');
      // Made once each, so a tap that's waiting for its second isn't lost.
      const buttons = new Map();
      const button = (by) => {
        if (!buttons.has(by)) {
          buttons.set(by, twoTap(`challenge:${partOf(pub())}:${by}`, {
            label: 'Challenge', armed: 'Tap again', act: () => api.send({ type: 'challenge', at, by }),
          }));
        }
        return buttons.get(by);
      };
      main.append(h('h2', category), list, h('div.hs-foot', go));
      let drawn = '';
      return {
        update() {
          go.hidden = pub().phase !== 'check';
          const now = JSON.stringify([pub().answers, pub().phase]);
          if (now === drawn) return;
          drawn = now;
          fill(list, pub().answers.map((answer) => {
            const { text, by, verdict } = answer;
            const open = verdict === 'counts' && !answer.challenged && inGame() && !by.includes(state.you) && pub().phase === 'check';
            return h(`div.hs-answer.${verdict}`, h('div', h('p.hs-said', text), h(`p.hs-by.seat-${playerOf(state, by[0]).colour}`, teamName(state, by))), open && button(by[0]));
          }));
        },
      };
    },

    /** Somebody's been challenged. */
    vote() {
      const p = pub();
      const { by, from } = p.challenge;
      const mine = by === state.you;
      const note = createWaitingNote(api, partOf(p));
      const about = { at: p.at, by };
      const buttons = mine
        ? [h('button', { onclick: () => api.send({ type: 'withdraw', ...about }) }, 'Fair enough, take it out')]
        : [true, false].map((yes) => h('button.hs-vote', { onclick: () => api.send({ type: 'vote', ...about, yes }) }, yes ? 'Yes' : 'No'));
      main.append(h('div.hs-screen',
        h('p.hint', p.category),
        h('div', h('p.hs-up', challenged(p).text), !mine && h(`p.hs-by.seat-${playerOf(state, by).colour}`, nameFor(state, by))),
        h('p.hs-big', mine ? `${nameFor(state, from)} doesn't think it counts` : 'Does it count?'),
        h('div.hs-foot', note.el, h('div.hs-votes', buttons))));
      return {
        update() {
          const { vote } = priv();
          if (!mine) {
            [true, false].forEach((yes, i) => {
              buttons[i].classList.toggle('on', vote === yes);
              buttons[i].setAttribute('aria-pressed', String(vote === yes));
            });
          }
          note.update(state, mine || vote != null ? left(voters(pub())) : []);
        },
      };
    },

    /** Between rounds. */
    result() {
      const box = h('div.hs-screen');
      const foot = h('div.hs-foot', whatsNext(state, api, nextRoundLabel(state)));
      main.append(box);
      return { update() { fill(box, scoreList(state, standings(pub())), foot); } };
    },

    /** What happens next is up to the room, in the strip under this. */
    over() {
      return { update() { fill(main, finalScores(state, standings(pub()))); } };
    },
  };

  const screens = createScreens(main, BUILDERS, {
    mode, tick,
    part: () => partOf(pub()),
    each: renderTop,
    // The TV has a sound for these, so phones only buzz.
    // Whoever's been challenged has something to say about it, too.
    began(name, was) { if (was && (busy() || (name === 'vote' && pub().challenge.by === state.you))) feel('start'); },
  });

  return {
    update,
    unmount() {
      screens.stop();
      state = null;
      root.replaceChildren();
    },
  };
}
