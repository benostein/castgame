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
  createAnswerBox, createScreens, createStatusBar, createWarning, finalScores, isHost, isPlaying, listNames, nameFor, playerOf, refill, signed,
  teamName, twoTap, watchingLine, whatsNext,
} from '../../shared/ui.js';
import { dialColour, dialView, guessers, loadStyle, pointsOut, sayClue, standings, tint, together, ZONES } from './common.js';
import { createDial } from './dial.js';

/** As in Harmony.kt. */
const MAX_CLUE = 30;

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
      const box = h('div.hm-waiting');
      // Two taps, as it cuts off whatever they're writing.
      const go = twoTap('goOn:write', { label: 'Go on without them', act: () => api.room({ t: 'skip' }) });
      main.append(box, isHost(state) ? go : '');
      return {
        update() {
          const left = pub().players.map((p) => p.id).filter((id) => !pub().ready.includes(id));
          refill(box,
            h('h2', `${listNames(left.map((id) => nameFor(state, id)))} ${left.length > 1 ? 'are' : 'is'} still writing`),
            !inGame() && h('p.hint', watchingLine(state)));
        },
      };
    },

    /** A clue on the dial, from everyone turning it to what that was worth, then the next one. */
    play() {
      const clue = h('h2.hm-clue');
      const shared = Boolean(pub().sides);
      const dial = createDial({
        label: 'Where the clue belongs', live: shared, zones: ZONES,
        onPlace(at, held) { api.send(shared ? { type: 'pin', at, held } : { type: 'pin', at }); drawLock(); },
      });
      const lock = h('button.primary', { onclick: () => api.send({ type: 'lock', at: dial.at() }) });
      const note = h('p.hint');
      const result = h('div.hm-result');
      const foot = h('div.hm-foot', lock, note, result);
      main.append(clue, dial.el, foot);
      let buzzed = null;
      let next = null;   // beside what a clue made

      /** Whoever else has hold of it. */
      function other() {
        const { holder, heldUntil } = pub();
        // If their phone drops, it's only held until then.
        return holder && holder !== state.you && hostNow(state) < heldUntil ? playerOf(state, holder).name : null;
      }
      const turning = () => pub().phase === 'guess' && guessing();

      function drawLock() {
        const ready = pub().ready.includes(state.you);
        const busy = other();
        const alone = guessers(pub()).length === 1;
        const left = guessers(pub()).filter((id) => !pub().ready.includes(id));
        // Your own stays put once it's locked. A shared one can always be turned, and then nobody's agreed to it.
        dial.setFree(!pub().paused && (shared ? !busy : !ready));
        lock.disabled = dial.at() == null || ready || Boolean(busy);
        lock.textContent = busy ? `${busy} is turning it`
          : dial.at() == null ? 'Turn the dial'
          : !ready ? (shared && !alone ? 'Ready' : 'Lock it in')
          : shared ? `Waiting for ${listNames(left.map((id) => nameFor(state, id)))}` : 'Locked in';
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
        note.hidden = revealing || turning();
        result.hidden = !revealing;
        if (turning()) drawLock();
        else if (revealing && !pointsOut(state)) result.replaceChildren();
        else if (revealing) {
          if (next?.turn !== p.turn && !arriving && made() > 0) feel('good');
          if (next?.turn !== p.turn) next = { turn: p.turn, el: whatsNext(state, api, !p.last ? 'Next clue' : together(p) ? 'See how you did' : 'See who won') };
          if (!result.contains(next.el)) fill(result, h('div.hm-made', outcome()), next.el);
        }
        else {
          note.textContent = p.giver === state.you ? "Keep a straight face. They'll be watching you."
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
