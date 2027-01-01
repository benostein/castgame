// Loosely Defined on a phone. Everyone makes up a meaning for the word on the TV, then picks the one they think is
// real. How it went stays off the phones until the TV has been through it.

import { createVote, createWriting, howYouDid, revealed, standings } from '../../shared/bluff.js';
import { fill, h } from '../../shared/client.js';
import { feel } from '../../shared/feel.js';
import {
  createScreens, createStatusBar, createWaitingNote, createWarning, finalScores, isPlaying, keepClear, lastLabel, nextUp, scoreList,
  watchingLine,
} from '../../shared/ui.js';
import { KINDS, loadStyle, MAX_MEANING, partOf, progress, question } from './common.js';

/** How a meaning might begin, which says more than "noun" does. */
const BEGINNINGS = { things: 'Someone who\u2026, a kind of\u2026', doing: 'To\u2026', describing: 'Like a\u2026, full of\u2026' };

export function mount(root, api) {
  let state = null;
  let written = false;   // so they know what it's for

  loadStyle();
  const bar = createStatusBar();
  const warn = createWarning();
  const main = h('div.ld-main');
  const el = h('div.ld.ld-player', bar.el, main);
  root.append(el);

  const pub = () => state.public;
  const priv = () => state.private || {};
  const inGame = () => isPlaying(state);
  const ready = () => Boolean(pub().ready?.includes(state.you));
  /** Whoever hasn't done their part yet, other than whoever's reading. */
  const left = () => pub().players.map(({ id }) => id).filter((id) => id !== state.you && !pub().ready.includes(id));

  function mode() {
    const p = pub();
    if (p.over) return 'over';
    if (p.phase === 'reveal') return revealed(state) ? 'result' : 'hush';
    return !inGame() || priv().found ? 'look' : p.phase;
  }

  const busy = () => ['write', 'vote'].includes(mode());

  function renderTop() {
    const p = pub();
    // The result says it all.
    bar.el.hidden = p.over || mode() === 'result';
    if (bar.el.hidden) return;
    bar.say(progress(p));
    bar.time(state, { timed: p.phase !== 'reveal', matters: inGame() && !ready() });
  }

  const word = () => h('div.ld-word', h('h2', pub().word), h('p', KINDS[pub().kind]));

  const BUILDERS = {
    write() {
      const { index, kind } = pub();
      const writing = createWriting({
        label: 'Your meaning', placeholder: BEGINNINGS[kind], most: MAX_MEANING, rows: 2,
        note: createWaitingNote(),
        saved: () => priv().meaning,
        changing: () => priv().changing,
        change: () => api.send({ type: 'change', n: index }),
        hint: () => (written ? '' : 'Make up a meaning that people will believe'),
        send(text) {
          if (api.send({ type: 'meaning', text, n: index }) === false) return false;
          written = true;
        },
      });
      main.append(word(), writing.el);
      return {
        update: () => writing.update(state, left()),
        tick: () => writing.tick(state),
        destroy: keepClear(el, () => writing.el),
      };
    },

    vote() {
      const { index, answers } = pub();
      const { mine } = priv();
      const note = createWaitingNote();
      const list = createVote(answers, (i) => i !== mine, (i) => api.send({ type: 'vote', i, n: index }));
      main.append(
        h('h2.ld-question', question(pub())), list.el,
        h('div.ld-foot', mine != null && h('p.hint', `Yours is \u201c${answers[mine].text}\u201d`), note.el));
      return {
        update() {
          const { picked } = priv();
          list.show(picked);
          note.update(state, picked != null ? left() : []);
        },
      };
    },

    /** Nothing to do for this one: you know what it means, or you're not playing. */
    look() {
      const note = createWaitingNote();
      main.append(word(), h('p.big', inGame() ? "That's what it means! You've found it." : watchingLine(state)), h('div.ld-foot.ld-bottom', note.el));
      return { update() { note.update(state, left()); } };
    },

    /** The TV is going through the answers. */
    hush() {
      main.append(h('p.big.ld-middle', 'Look at the TV'));
      return { update() {} };
    },

    result() {
      const box = h('div.outcome');
      const { index, rounds } = pub();
      main.append(box, nextUp(state, api, index + 1 < rounds
        ? { what: `Word ${index + 2} of ${rounds}`, label: 'Next word' }
        : { what: 'That was the last word', label: lastLabel(state) }));
      return {
        update() {
          fill(box,
            h('div', h('p.hint', `What ${pub().word} means`), h('h2', pub().answers[pub().real].text)),
            howYouDid(state, pub().answers).map((line) => h('p.hint', line)),
            scoreList(state, standings(state)));
        },
      };
    },

    /** What happens next is up to the room, in the strip under this. */
    over() {
      return { update() { fill(main, finalScores(state, standings(state))); } };
    },
  };

  const screens = createScreens(main, BUILDERS, {
    mode,
    part: () => partOf(pub()),
    each: renderTop,
    tick() { if (busy() && !ready()) warn(state, partOf(pub())); },
    // Everyone starts together, and the TV has a sound for that, so phones only buzz.
    began(name, was) {
      if (was && busy()) feel('start');
      else if (was && name === 'result' && howYouDid(state, pub().answers).length) feel('good');
    },
  });

  return {
    update(next) {
      state = next;
      if (pub()) screens.update(pub());
    },
    unmount() {
      screens.stop();
      state = null;
      root.replaceChildren();
    },
  };
}
