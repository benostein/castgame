// Harmony on a phone. First everyone writes their clues, each for a spot on a dial that only they can see. Then
// the clues are played one by one: turn it to where you think it belongs. People on the same side share a
// dial, which moves on all their phones. Whoever wrote the clue, people who aren't playing and the team that
// isn't guessing see the dial but can't turn it.
//
// Each screen is built once and then updated in place, so nothing's lost while someone types or drags.

import { fill, h } from '../../shared/client.js';
import {
  createStatusBar, createWarning, listNames, nameFor, playerOf, refill, scoreList, teamName, watchingLine,
} from '../../shared/ui.js';
import { dialColour, dialView, guessers, loadStyle, overTitle, pointsOut, standings, together, ZONES } from './common.js';
import { createDial } from './dial.js';

/** As in Harmony.kt. */
const MAX_CLUE = 30;
/** Someone has let go of the dial, or their phone has dropped, if it's this long since they were last heard from. */
const HOLD_MS = 1500;

export function mount(root, api) {
  let state = null;
  let screen = null;   // { key, update() }
  let ticker = 0;

  const bar = createStatusBar();
  const warn = createWarning();
  const main = h('div.hm-main');
  root.append(h('div.hm.hm-player', bar.el, main));
  loadStyle(() => screen?.fit?.());

  const pub = () => state.public;
  const priv = () => state.private || {};
  const inGame = () => pub().players.some((p) => p.id === state.you);
  const guessing = () => guessers(pub()).includes(state.you);
  const seat = () => playerOf(state, state.you).colour;

  function mode() {
    const p = pub();
    if (p.phase === 'write') return priv().spot == null ? 'waiting' : 'write';
    if (p.phase === 'guess') return guessing() ? 'guess' : 'watch';
    return p.phase;
  }

  function update(next) {
    state = next;
    if (!state.public) return;
    const was = screen?.mode;
    const now = mode();
    // A second clue is a new screen, even though it's the same one.
    const key = `${now}:${pub().turn}:${priv().written ?? ''}`;
    if (screen?.key !== key) {
      screen?.stop?.();
      main.replaceChildren();
      screen = { key, mode: now, ...BUILDERS[now]() };
      if ((now === 'write' && was !== 'write') || now === 'guess') api.nudge();
    }
    screen.update();
    renderTop();
    clearInterval(ticker);
    if (pub().deadline) ticker = setInterval(tick, 250);
  }

  function tick() {
    renderTop();
    screen.tick?.();
    if (pub().phase === 'reveal') screen.update();
    else if (screen.mode !== 'waiting' && screen.mode !== 'watch' && !pub().ready.includes(state.you)) warn(state, `${pub().phase}:${pub().turn}`);
  }

  function renderTop() {
    const p = pub();
    bar.el.hidden = p.over;
    if (p.over) return;
    if (p.phase === 'write') bar.say(screen.mode === 'waiting' ? 'Clues' : priv().clues > 1 ? `Clue ${priv().written + 1} of ${priv().clues}` : 'Write a clue');
    else if (p.giver === state.you) bar.say('Your clue', seat());
    else bar.say(`${playerOf(state, p.giver).name}'s clue`, playerOf(state, p.giver).colour);
    bar.time(state, { timed: p.phase !== 'reveal' });
  }

  const clueLine = () => h('h2.hm-clue', pub().clue);
  /** It's the same colour all through a clue. */
  const colour = (dial, cls) => { if (cls) dial.el.classList.add(cls); return dial; };

  const BUILDERS = {
    /** A dial with the spot on it, and a box for the clue. */
    write() {
      const dial = createDial({ zones: ZONES });
      const input = h('input', {
        type: 'text', maxlength: MAX_CLUE, placeholder: 'Type a clue', 'aria-label': 'Your clue',
        autocomplete: 'off', autocapitalize: 'sentences', enterkeyhint: 'done',
      });
      const problem = h('p.hm-problem', { role: 'alert' });
      const swap = h('button.quiet', {
        onclick() {
          // Whatever they'd started on was for the old one.
          input.value = '';
          problem.textContent = '';
          api.send({ type: 'swap' });
        },
      }, 'Swap for another');
      input.addEventListener('input', () => { problem.textContent = ''; });
      main.append(
        // Once they've done one, they know.
        priv().written ? '' : h('p.hint', "Write a clue that belongs where it's pointing. Only you can see this."),
        dial.el, problem,
        h('form.hm-write', {
          onsubmit(e) {
            e.preventDefault();
            if (input.value.trim()) api.send({ type: 'clue', text: input.value });
          },
        }, input, h('button.primary', { type: 'submit' }, 'Done')),
        swap);
      return {
        fit: dial.fit,
        update() {
          const { top, bottom, spot, canSwap } = priv();
          dial.show({ top, bottom, spot });
          // Its room stays, so the dial doesn't jump.
          swap.style.visibility = canSwap ? '' : 'hidden';
        },
        error(message) { problem.textContent = message; return true; },
      };
    },

    /** Theirs is in, or they're only watching. */
    waiting() {
      const box = h('div.hm-waiting');
      main.append(box);
      return {
        update() {
          const left = pub().players.map((p) => p.id).filter((id) => !pub().ready.includes(id));
          refill(box,
            h('h2', `${listNames(left.map((id) => nameFor(state, id)))} ${left.length > 1 ? 'are' : 'is'} still writing`),
            !inGame() && h('p.hint', watchingLine(state)));
        },
      };
    },

    guess() {
      const shared = Boolean(pub().sides);
      const alone = guessers(pub()).length === 1;
      let heard = 0;   // when the dial last moved, or was last held still
      const dial = colour(createDial({
        label: 'Where the clue belongs', live: shared, zones: ZONES,
        onPlace(at, held) { api.send(shared ? { type: 'pin', at, held } : { type: 'pin', at }); draw(); },
      }), dialColour(state, state.you));
      const lock = h('button.primary', { onclick: () => api.send({ type: 'lock', at: dial.at() }) });
      main.append(clueLine(), dial.el, lock);

      /** Whoever else has hold of it. */
      function other() {
        const { holder } = pub();
        return holder && holder !== state.you && Date.now() - heard < HOLD_MS ? playerOf(state, holder).name : null;
      }
      function draw() {
        const ready = pub().ready.includes(state.you);
        const busy = other();
        const left = guessers(pub()).filter((id) => !pub().ready.includes(id));
        // Your own stays put once it's locked. A shared one can always be turned, and then nobody's agreed to it.
        dial.setFree(shared ? !busy : !ready);
        lock.disabled = dial.at() == null || ready || Boolean(busy);
        lock.textContent = busy ? `${busy} is turning it`
          : dial.at() == null ? 'Turn the dial'
          : !ready ? (shared && !alone ? 'Ready' : 'Lock it in')
          : shared ? `Waiting for ${listNames(left.map((id) => nameFor(state, id)))}` : 'Locked in';
      }
      return {
        fit: dial.fit,
        stop: dial.stop,
        tick: draw,
        update() {
          heard = Date.now();
          const { top, bottom } = pub();
          dial.show({ top, bottom, rest: 50, at: shared ? pub().dial : priv().at });
          draw();
        },
        // They both reached for it at once, and can see who got it.
        error: () => Boolean(shared && other()),
      };
    },

    /** The clue giver, who can see the spot, and anyone who isn't guessing this time. */
    watch() {
      const dial = colour(createDial({ zones: ZONES }), dialColour(state));
      const note = h('p.hint');
      main.append(clueLine(), dial.el, note);
      return {
        fit: dial.fit,
        update() {
          dial.show({ ...dialView(state), spot: priv().secret ?? null, wind: 0 });
          note.textContent = pub().giver === state.you ? "Keep a straight face. They'll be watching you."
            : inGame() ? `Only ${teamName(state, guessers(pub()))} can guess this one` : watchingLine(state);
        },
      };
    },

    reveal() {
      const dial = colour(createDial({ zones: ZONES }), dialColour(state, state.you));
      const result = h('div.hm-result');
      main.append(clueLine(), dial.el, result);
      return {
        fit: dial.fit,
        update() {
          dial.show(dialView(state));
          if (pointsOut(state)) refill(result, outcome());
        },
      };
    },

    over() {
      const box = h('div.hm-over');
      main.append(box);
      return {
        update() {
          fill(box, h('h2', overTitle(state)), together(pub())
            ? h('p.hm-total', h('b', String(pub().sides[0].score)), `${pub().target} to win`)
            : scoreList(state, standings(state)));
        },
      };
    },
  };

  /** What this clue came to for whoever's reading. */
  function outcome() {
    const p = pub();
    const made = (n, what) => [h(`b${n ? '' : '.none'}`, `+${n}`), what && h('span', what)];
    if (p.sides) {
      if (p.dial == null) return [h('span', 'Nobody turned the dial')];
      return made(p.points, !together(p) && `for ${teamName(state, p.sides.find((side) => side.players.includes(p.giver)).players)}`);
    }
    if (p.giver === state.you) return p.pins.length ? made(p.points, 'for your clue') : [h('span', 'Nobody guessed')];
    const mine = p.pins.find((pin) => pin.id === state.you);
    if (mine) return made(mine.points);
    return guessing() ? [h('span', "You didn't turn yours")] : [];
  }

  return {
    update,
    /** What's wrong with a clue goes by the box, where it stays until they change it. */
    showError(message) {
      return screen?.error?.(message) || false;
    },
    unmount() {
      clearInterval(ticker);
      screen?.stop?.();
      state = null;
      root.replaceChildren();
    },
  };
}
