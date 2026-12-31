// Bit Sus on a phone. Everyone with an answer to give has the real one, and whether to say it or make one up. The
// guesser has a button for each of them.
//
// Whoever's honest has the same screen as the liars, down to the length of the lines, as the guesser may be sitting
// next to them.

import { fill, h } from '../../shared/client.js';
import { feel } from '../../shared/feel.js';
import {
  createScreens, createStatusBar, createWaitingNote, createWarning, finalScores, isPlaying, lastLabel, nameFor, nextUp, playerOf, scoreList,
  standings, twoTap, watchingLine, whoNext,
} from '../../shared/ui.js';
import { loadStyle } from './common.js';

export function mount(root, api) {
  let state = null;

  loadStyle();
  const bar = createStatusBar();
  const warn = createWarning();
  const main = h('div.bs-main');
  root.append(h('div.bs.bs-player', bar.el, main));

  const pub = () => state.public;
  const guessing = () => pub().guesser === state.you;
  const ready = () => Boolean(pub().ready?.includes(state.you));
  const act = (type, more) => api.send({ type, n: pub().n, ...more });

  function mode() {
    const p = pub();
    if (p.over) return 'over';
    if (p.phase === 'result') return 'result';
    if (!isPlaying(state)) return 'watch';
    if (guessing()) return p.phase === 'think' ? 'wait' : 'guess';
    return p.caught.includes(state.you) ? 'caught' : 'say';
  }

  function renderTop() {
    const p = pub();
    // The result says it all.
    bar.el.hidden = p.over || p.phase === 'result';
    if (bar.el.hidden) return;
    if (guessing()) bar.say("You're guessing");
    else bar.say(`${nameFor(state, p.guesser)} is guessing`, playerOf(state, p.guesser).colour);
    // The pause after a pick has one too, but there's nothing to hurry over.
    bar.time(state, { timed: p.phase === 'think', matters: mode() === 'say' && !ready() });
  }

  function feelResult(was) {
    const { players, caught, fooled } = pub();
    if (players.some((p) => p.id === state.you && p.gain)) feel('good');
    // The last one to be caught, or a guesser who's lost the lot.
    else if ((was === 'say' && caught.includes(state.you)) || (was === 'guess' && fooled)) feel('wrong');
  }

  const BUILDERS = {
    /** What to say, until it's all come out. */
    say() {
      const { question, guesser, speakers, n } = pub();
      const { real, lie } = state.private;
      const who = nameFor(state, guesser);
      const place = speakers.indexOf(state.you);
      const note = createWaitingNote();
      const button = h('button.primary', { onclick: () => act('ready') }, "I'm ready");
      const turn = h('p.bs-turn', place ? `You go after ${nameFor(state, speakers[place - 1])}` : 'You go first');
      main.append(h('div.bs-screen',
        h('p.bs-question', question),
        h('div.bs-real', h('p.hint', 'The real answer'), h('p.bs-answer', real)),
        h('div',
          h('p.bs-job', lie ? 'Make something up' : 'Say the real answer'),
          h('p.hint', lie ? `You get 1 for everyone ${who} picks, as long as you're never one of them.`
            : `You want ${who} to pick you. You get 1 for each liar they haven't caught.`)),
        h('div.bs-foot', note.el, button, turn)));
      return {
        update() {
          const p = pub();
          const thinking = p.phase === 'think';
          button.hidden = !thinking || ready();
          note.el.hidden = !thinking || !ready();
          if (thinking) note.update(state, ready() ? speakers.filter((id) => id !== state.you && !p.ready.includes(id)) : []);
          // Once the picking has started, everyone's had their say.
          turn.hidden = p.phase !== 'ask' || p.caught.length > 0;
        },
      };
    },

    caught() {
      main.append(h('div.bs-screen.bs-centre', h('p.big', `${nameFor(state, pub().guesser)} caught you`)));
      return { update() {} };
    },

    /** Guessing, while the others work out what to say. */
    wait() {
      const { question, n } = pub();
      main.append(h('div.bs-screen',
        h('p.bs-question', question),
        h('p.hint', 'Everyone else is working out what to say.'),
        h('div.bs-foot', twoTap(`swap:${n}`, { label: 'I know this one', armed: 'Tap again for another', spec: 'button', act: () => act('swap') }))));
      return { update() {} };
    },

    guess() {
      const { speakers, n } = pub();
      // The same all the way through: the names under it mustn't move, and it's what they need to decide whether to stop.
      const how = h('p.hint', 'You get 1 for each liar, and 1 more for all of them. Pick the honest one and you lose the lot.');
      const foot = h('div.bs-foot');
      const people = new Map(speakers.map((id) => {
        const { name, colour } = playerOf(state, id);
        const button = twoTap(`pick:${n}:${id}`, { label: name, armed: `${name}? Tap again`, spec: 'button', act: () => act('pick', { player: id }) });
        const el = h(`div.bs-person.seat-${colour}`, button);
        return [id, { el, button, name, caught: false }];
      }));
      main.append(h('div.bs-screen', h('div', h('p.bs-job', "Who's making it up?"), how), h('div.bs-people', [...people.values()].map(({ el }) => el)), foot));
      let count = -1;
      let stop = null;
      return {
        update() {
          const { caught, phase } = pub();
          for (const [id, person] of people) {
            person.button.disabled = phase !== 'ask';
            if (person.caught || !caught.includes(id)) continue;
            person.caught = true;
            fill(person.el, h('p.bs-out', h('span', person.name), h('b', 'Caught')));
          }
          if (count !== caught.length) {
            if (count >= 0) feel('good');
            count = caught.length;
            stop = twoTap(`stop:${n}:${count}`, { label: count ? `Stop there and keep ${count}` : "Don't pick anyone", spec: 'button', act: () => act('stop') });
            fill(foot, stop);
          }
          if (stop) stop.disabled = phase !== 'ask';
        },
      };
    },

    watch() {
      const box = h('div.bs-screen');
      const note = createWaitingNote();
      const foot = h('div.bs-foot', note.el);
      main.append(box);
      return {
        update() {
          const { phase, speakers, ready: done } = pub();
          note.update(state, phase === 'think' ? speakers.filter((id) => !done.includes(id)) : []);
          fill(box, h('p.big', watchingLine(state)), scoreList(state, standings(pub())), foot);
        },
      };
    },

    result() {
      const p = pub();
      const box = h('div.outcome');
      main.append(box, nextUp(state, api,
        p.next ? { what: whoNext(state, p.next, ' guesses next', 'You guess next'), about: `Question ${p.turn + 2} of ${p.turns}`, label: 'Next question' }
          : { what: 'That was the last question', label: lastLabel(state) }));
      return { update() { fill(box, h('h2', `${nameFor(state, p.honest)} ${p.honest === state.you ? 'were' : 'was'} telling the truth`), scoreList(state, standings(pub()))); } };
    },

    /** What happens next is up to the room, in the strip under this. */
    over() {
      return { update() { fill(main, finalScores(state, standings(pub()))); } };
    },
  };

  const screens = createScreens(main, BUILDERS, {
    mode,
    part: () => pub().n,
    each: renderTop,
    // Ready or not, as a phone on the table can be heard, and whoever isn't ready is probably making something up.
    tick() { if (mode() === 'say') warn(state, pub().n); },
    // The TV has a sound for these, so phones only buzz.
    began(name, was) {
      if (!was) return;
      if (name === 'say' || name === 'guess') feel('start');
      else if (name === 'caught') feel('wrong');
      else if (name === 'result') feelResult(was);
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
