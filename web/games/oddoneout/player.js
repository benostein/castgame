// Nod Along on a phone. A card with the secret word on it, or saying you're the bluffer, to turn over when nobody's
// looking, and which turns itself back. Then a button for when you've had your go, everyone to vote for, and for a
// bluffer who's been caught, the words to pick from.

import { fill, h } from '../../shared/client.js';
import { feel } from '../../shared/feel.js';
import { icon } from '../../shared/icons.js';
import {
  createScreens, createStatusBar, createWaitingNote, createWarning, finalScores, isPlaying, nameFor, nextRoundLabel, playerOf, scoreList,
  standings, watchingLine, whatsNext,
} from '../../shared/ui.js';
import { loadStyle, outcome, roundLine, RULES, speakers } from './common.js';

/** A tap this soon after a button turns up was meant for whatever was there before. */
const SETTLE_MS = 400;

/** How long the card stays up: enough to read what's under it as well, and then to be reminded. */
const LOOK_MS = 9000;
const PEEK_MS = 3000;

export function mount(root, api) {
  let state = null;
  let nudged = '';    // what they were last told they're needed for
  let looked = -1;    // the round they've turned their card over in

  loadStyle();
  const bar = createStatusBar();
  const warn = createWarning();
  const main = h('div.na-main');
  root.append(h('div.na.na-player', bar.el, main));

  const pub = () => state.public;
  const priv = () => state.private || {};
  const everyone = () => pub().players.map(({ id }) => id);
  const myGo = () => pub().phase === 'clue' && pub().speaker === state.you;
  const guessing = () => pub().phase === 'guess' && pub().bluffer === state.you;

  function mode() {
    const p = pub();
    if (p.over) return 'over';
    if (['look', 'clue', 'vote'].includes(p.phase) && !isPlaying(state)) return 'watch';
    if (p.phase === 'clue') return myGo() ? 'say' : 'listen';
    if (p.phase === 'guess') return guessing() ? 'guess' : 'hush';
    return p.phase === 'unmask' ? 'hush' : p.phase;
  }

  function update(next) {
    state = next;
    if (!pub()) return;
    screens.update(pub());
    const wanted = myGo() ? `say${pub().index}` : guessing() ? `guess${pub().index}` : '';
    if (wanted && wanted !== nudged) {
      nudged = wanted;
      api.nudge();
    }
  }

  function renderTop() {
    const p = pub();
    // The result says it all.
    bar.el.hidden = p.over || p.phase === 'rules';
    bar.say(roundLine(p));
    bar.time(state, { timed: guessing() });
  }

  /** The same size and colours whichever it is, so that nobody can tell from a glance across the sofa. */
  function face() {
    const { bluffing, word } = priv();
    return [h('span', bluffing ? "You don't get the word" : 'The secret word is'), h('b', bluffing ? "You're the bluffer" : pub().words[word])];
  }

  /** Face down unless it's being read, as phones are in hands and on laps for the whole argument. `turned` hears which way up it is. */
  function createCard(ms = PEEK_MS, turned = () => {}) {
    const el = h('button.na-card', { onclick: () => turn(!up) });
    let up = false;
    let timer = 0;
    function turn(on) {
      clearTimeout(timer);
      up = on;
      fill(el, up ? face() : [h('span', 'Keep it to yourself'), h('b', 'Tap to look')]);
      turned(up);
      if (up) timer = setTimeout(turn, ms, false);
    }
    turn(false);
    return el;
  }

  const BUILDERS = {
    rules() {
      main.append(h('ol.na-rules', RULES.map((rule, i) => h('li', h('span', String(i + 1)), rule))), h('div.na-foot', whatsNext(state, api, 'Start')));
      return { update() {} };
    },

    /** Your word, and time to think of something to say about it. */
    look() {
      // As many lines whichever it is, or that's what gives them away.
      const what = h('p.na-what', priv().bluffing
        ? ["It's one of the twelve on the TV.", h('br'), 'Think of a word that fits a few.']
        : ['Think of one word to say about it.', h('br'), 'Too easy, and the bluffer gets it.']);
      const ready = h('button.primary', { onclick: () => api.send({ type: 'ready', index: pub().index }) }, "I'm ready");
      const note = createWaitingNote(api, `look:${pub().index}`);
      const card = createCard(LOOK_MS, (up) => {
        if (up) looked = pub().index;
        what.classList.toggle('up', up);
        if (up) draw();
      });
      main.append(card, what, h('div.na-foot', ready, note.el));
      function draw() {
        const done = pub().ready.includes(state.you);
        const seen = done || looked === pub().index;
        card.classList.toggle('na-new', !seen);
        ready.hidden = !seen || done;
        note.el.hidden = !done;
        note.update(state, done ? everyone().filter((id) => id !== state.you && !pub().ready.includes(id)) : []);
      }
      return { update: draw };
    },

    say() {
      const { said } = pub();
      const made = performance.now();
      main.append(createCard(), h('p.na-big.na-centred', 'Say one word about it, out loud'), h('div.na-foot',
        h('button.primary', { onclick() { if (performance.now() - made > SETTLE_MS) api.send({ type: 'said', n: said }); } }, "I've said it")));
      return { update() {} };
    },

    listen() {
      const who = h('p.na-big.na-centred', { role: 'status' });
      main.append(createCard(), who);
      return { update() { who.textContent = `${nameFor(state, pub().speaker)}'s go`; } };
    },

    vote() {
      const p = pub();
      const note = createWaitingNote(api, `vote:${p.index}`);
      const at = (id) => p.players.findIndex((player) => player.id === id);
      const buttons = speakers(p).filter((id) => id !== state.you).map((id) => [at(id), h(`button.na-suspect.seat-${playerOf(state, id).colour}`, {
        onclick: () => api.send({ type: 'vote', index: p.index, who: id }),
      }, h('span.dot'), h('span.name', nameFor(state, id)), icon('check'))]);
      main.append(createCard(), h('h2', "Who's the bluffer?"), h('div.na-suspects', buttons.map(([, el]) => el)), h('div.na-foot', note.el));
      return {
        update() {
          const { vote } = priv();
          for (const [i, el] of buttons) {
            el.classList.toggle('on', i === vote);
            el.setAttribute('aria-pressed', String(i === vote));
          }
          note.update(state, vote == null ? [] : everyone().filter((id) => id !== state.you && !pub().ready.includes(id)));
        },
      };
    },

    /** Not playing. They can try to work it out, like the bluffer. */
    watch() {
      main.append(h('p.na-big', watchingLine(state)), scoreList(state, standings(pub())));
      return { update() {} };
    },

    hush() {
      main.append(h('p.na-big.na-middle', 'Look at the TV'));
      return { update() {} };
    },

    /** There's only one go at it, so picking one and saying so are two taps. */
    guess() {
      const p = pub();
      let picked = null;
      const words = p.words.map((word, i) => h('button', { onclick: () => { picked = i; draw(); } }, word));
      const sure = h('button.primary', { onclick: () => api.send({ type: 'guess', index: p.index, i: picked }) }, "That's the word");
      main.append(h('h2', "You're caught. What was the word?"), h('div.na-words', words), h('div.na-foot', sure));
      function draw() {
        words.forEach((el, i) => { el.classList.toggle('on', i === picked); el.setAttribute('aria-pressed', String(i === picked)); });
        sure.disabled = picked == null;
      }
      return { update: draw };
    },

    result() {
      const p = pub();
      const box = h('div.na-result');
      main.append(box, h('div.na-foot', whatsNext(state, api, nextRoundLabel(state))));
      return {
        update() {
          fill(box, h('p.na-big', outcome(p, nameFor(state, p.bluffer))), h('div.na-card', h('span', 'The word was'), h('b', p.words[p.secret])), scoreList(state, standings(pub())));
        },
      };
    },

    /** What happens next is up to the room, in the strip under this. */
    over() {
      return { update() { fill(main, finalScores(state, standings(pub()))); } };
    },
  };

  const screens = createScreens(main, BUILDERS, {
    mode,
    part: () => String(pub().index),
    each: renderTop,
    // Everyone at once, so it says nothing about who's got what.
    began(name, was) {
      if (was && (name === 'look' || name === 'vote')) feel('start');
      else if (was && name === 'result' && pub().players.some(({ id, gain }) => id === state.you && gain > 0)) feel('good');
    },
    tick() { if (guessing()) warn(state, `guess${pub().index}`); },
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
