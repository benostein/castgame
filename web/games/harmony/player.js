// Harmony on a phone. First everyone writes their clues, each for a spot on a dial that only they can see. Then
// the clues are played one by one: turn it to where you think it belongs. People on the same side share a
// dial, which moves on all their phones. Whoever wrote the clue, people who aren't playing and the team that
// isn't guessing see the dial but can't turn it.
//
// Each screen is built once and then updated in place, so nothing's lost while someone types or drags. All the
// writing is one screen and all the guessing another, so the dial turns from one clue to the next.

import { fill, h, hostNow } from '../../shared/client.js';
import { feel } from '../../shared/feel.js';
import {
  createAnswerBox, createScreens, createStatusBar, createWaitingNote, createWarning, finalScores, isPlaying, lastLabel, nextUp, playerOf, signed,
  teamName, watchingLine, whoNext,
} from '../../shared/ui.js';
import { dialColour, dialView, guessers, loadStyle, pointsOut, sayClue, standings, tint, together, ZONES } from './common.js';
import { createDial } from './dial.js';

/** As in Harmony.kt. */
const MAX_CLUE = 30;

const SETTLE_MS = 400;

export function mount(root, api) {
  let state = null;
  let arriving = true;   // it was already going when this page opened

  const bar = createStatusBar();
  const warn = createWarning();
  const main = h('div.hm-main');
  root.append(h('div.hm.hm-player', bar.el, main));
  loadStyle(() => screens.now()?.fit?.());

  const pub = () => state.public;
  const priv = () => state.private || {};
  const inGame = () => isPlaying(state);
  const guessing = () => guessers(pub()).includes(state.you);
  /** Whoever hasn't done their part yet, other than whoever's reading. */
  const left = (from) => from.filter((id) => id !== state.you && !pub().ready.includes(id));
  const seat = () => playerOf(state, state.you).colour;

  function mode() {
    const p = pub();
    if (p.phase === 'write') return priv().spot == null ? 'waiting' : 'write';
    return p.phase === 'over' ? 'over' : 'play';
  }

  function update(next) {
    state = next;
    if (!state.public) return;
    screens.update(pub());
    arriving = false;
  }

  function tick() {
    const { phase } = pub();
    if ((mode() === 'write' || (phase === 'guess' && guessing())) && !pub().ready.includes(state.you)) warn(state, `${phase}:${pub().turn}`);
  }

  function renderTop() {
    const p = pub();
    bar.el.hidden = p.over;
    if (p.over) return;
    if (p.phase === 'write') bar.say(mode() === 'waiting' ? 'Clues' : priv().clues > 1 ? `Clue ${priv().written + 1} of ${priv().clues}` : 'Write a clue');
    else if (p.giver === state.you) bar.say('Your clue', seat());
    else bar.say(`${playerOf(state, p.giver).name}'s clue`, playerOf(state, p.giver).colour);
    bar.time(state, { timed: p.phase !== 'reveal' });
  }

  const BUILDERS = {
    /** A dial pointing to the spot, and a box for the clue. The points can wait: they're about the guesses. */
    write() {
      const dial = createDial();
      const hint = h('p.hint', "Write a clue that belongs where it's pointing. Only you can see this.");
      let written = priv().written;
      const { el: form, input } = createAnswerBox({
        label: 'Your clue', placeholder: 'Type a clue', button: 'Done', most: MAX_CLUE,
        attrs: { autocapitalize: 'sentences', autocorrect: 'on', spellcheck: 'true', enterkeyhint: 'done' },
        act: (text) => api.send({ type: 'clue', text, n: priv().written }),
      });
      const problem = h('p.hm-problem', { role: 'alert' });
      const swap = h('button.quiet', {
        onclick() {
          // Whatever they'd started on was for the old one.
          input.value = '';
          problem.textContent = '';
          api.send({ type: 'swap', n: priv().written });
        },
      }, 'Swap for another');
      input.addEventListener('input', () => { problem.textContent = ''; });
      main.append(hint, dial.el, problem, form, swap);
      return {
        fit: dial.fit,
        destroy: dial.stop,
        update() {
          const { top, bottom, spot, canSwap } = priv();
          if (priv().written !== written) {
            written = priv().written;
            input.value = '';
            problem.textContent = '';
            // The keyboard goes, as the next thing to do is look at the dial.
            input.blur();
          }
          dial.show({ top, bottom, at: spot, swing: true });
          // Once they've done one, they know. Their room stays, so the dial doesn't jump.
          hint.style.visibility = written ? 'hidden' : '';
          swap.style.visibility = canSwap ? '' : 'hidden';
        },
        error(message) { problem.textContent = message; return true; },
      };
    },

    /** Theirs is in, or they're only watching. */
    waiting() {
      const note = createWaitingNote();
      main.append(
        h('div.hm-waiting', h('h2', !inGame() ? "Everyone's writing clues" : priv().clues > 1 ? 'Your clues are in' : 'Your clue is in'),
          !inGame() && h('p.hint', watchingLine(state))),
        note.el);
      return { update() { note.update(state, left(pub().players.map(({ id }) => id))); } };
    },

    /** A clue on the dial, from everyone turning it to what that was worth, then the next one. */
    play() {
      const clue = h('h2.hm-clue');
      const shared = Boolean(pub().sides);
      const dial = createDial({
        label: 'Where the clue belongs', live: shared, zones: ZONES,
        onPlace(at, held) { api.send(shared ? { type: 'pin', at, held } : { type: 'pin', at }); drawLock(); },
      });
      const locked = () => pub().ready.includes(state.you);
      let agreed = 0;   // when they last said they were ready
      const lock = h('button', {
        onclick() {
          if (!locked()) {
            agreed = performance.now();
            api.send({ type: 'lock', at: dial.at() });
            // A second tap straight after was for the same thing.
          } else if (performance.now() - agreed > SETTLE_MS) api.send({ type: 'lock', on: false });
        },
      });
      const line = h('p.hint');
      const note = createWaitingNote();
      const tally = h('div.hm-made');
      const foot = h('div.hm-foot', line, note.el, tally, lock);
      main.append(clue, dial.el, foot);
      let buzzed = null;
      let next = null;   // under what a clue made

      /** Whoever else has hold of it. */
      function other() {
        const { holder, heldUntil } = pub();
        // If their phone drops, it's only held until then.
        return holder && holder !== state.you && hostNow(state) < heldUntil ? playerOf(state, holder).name : null;
      }
      const turning = () => pub().phase === 'guess' && guessing();

      function drawLock() {
        const ready = locked();
        const busy = other();
        const alone = guessers(pub()).length === 1;
        // Your own stays put once it's locked, unless you have another think. A shared one can always be turned, and
        // then nobody's agreed to it.
        dial.setFree(!pub().paused && (shared ? !busy : !ready));
        lock.disabled = dial.at() == null || Boolean(busy);
        lock.className = ready ? '' : 'primary';
        lock.textContent = busy ? `${busy} is turning it`
          : dial.at() == null ? 'Turn the dial'
          : ready ? 'Change it'
          : shared && !alone ? 'Ready' : 'Lock it in';
      }

      function look() {
        const p = pub();
        if (turning()) return { top: p.top, bottom: p.bottom, rest: 50, at: shared ? p.dial : priv().at };
        // The clue giver has known all along where it is, so there's nothing for them to wait for.
        if (p.giver === state.you) return { ...dialView(state), spot: p.spot ?? priv().secret ?? null, wind: 0 };
        return dialView(state);
      }

      function update() {
        const p = pub();
        const revealing = p.phase === 'reveal';
        sayClue(clue, p.clue);
        tint(dial, dialColour(state, guessing() ? state.you : null));
        dial.offer(turning());
        dial.show(look());
        lock.hidden = !turning();
        line.hidden = revealing || turning();
        note.el.hidden = revealing || (turning() && !locked());
        if (!note.el.hidden) note.update(state, left(guessers(p)));
        const done = revealing && pointsOut(state);
        if (!done && next) {
          next.remove();
          tally.replaceChildren();
          next = null;
        } else if (done && !next) {
          fill(tally, outcome());
          if (!arriving && made() > 0) feel('good');
          next = nextUp(state, api, p.next
            ? { what: whoNext(state, p.next.giver, "'s clue is next", 'Your clue is next'), about: `Clue ${p.next.turn + 1} of ${p.turns}`, label: 'Next clue' }
            : { what: 'That was the last clue', label: lastLabel(state) });
          main.append(next);
        }
        if (turning()) drawLock();
        else if (!revealing) {
          line.textContent = p.giver === state.you ? "Keep a straight face. They'll be watching you."
            : inGame() ? `Only ${teamName(state, guessers(p))} can guess this one` : watchingLine(state);
        }
        // Everyone starts together, and the TV has a sound for that, so phones only buzz.
        const go = turning() ? p.turn : null;
        if (go != null && go !== buzzed && !arriving) feel('start');
        buzzed = go;
      }
      return {
        fit: dial.fit,
        destroy: dial.stop,
        update,
        // It goes on as time passes, not as messages arrive.
        tick() { if (pub().phase === 'reveal') update(); else if (turning()) drawLock(); },
        // They both reached for it at once, and can see who got it.
        error: () => Boolean(shared && turning() && other()),
      };
    },

    over() {
      return { update() { fill(main, finalScores(state, standings(state))); } };
    },
  };

  /** What this clue made whoever's reading, or their team. */
  function made() {
    const p = pub();
    if (p.sides ? p.sides.some((side) => side.players.includes(p.giver) && side.players.includes(state.you)) : p.giver === state.you) return p.points;
    return p.pins?.find((pin) => pin.id === state.you)?.points || 0;
  }

  /** What this clue came to for whoever's reading. */
  function outcome() {
    const p = pub();
    const made = (n, what) => [h(`b${n ? '' : '.none'}`, signed(n) || '+0'), what && h('span', what)];
    if (p.sides) {
      if (p.dial == null) return [h('span', 'Nobody turned the dial')];
      return made(p.points, !together(p) && `for ${teamName(state, p.sides.find((side) => side.players.includes(p.giver)).players)}`);
    }
    if (p.giver === state.you) return p.pins.length ? made(p.points, 'for your clue') : [h('span', 'Nobody guessed')];
    const mine = p.pins.find((pin) => pin.id === state.you);
    if (mine) return made(mine.points);
    return guessing() ? [h('span', "You didn't turn yours")] : [];
  }

  const screens = createScreens(main, BUILDERS, {
    mode, tick,
    part: () => '',
    each: renderTop,
  });

  return {
    update,
    /** What's wrong with a clue goes by the box, where it stays until they change it. */
    showError(message) {
      return screens.now()?.error?.(message) || false;
    },
    unmount() {
      screens.stop();
      state = null;
      root.replaceChildren();
    },
  };
}
