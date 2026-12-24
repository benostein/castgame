// Far Flung on a phone: a map to drop a pin on, for each place in turn. Once the TV has shown everyone's pins it's
// the same map that shows the real place, and how far off yours was. For anything else it's names to pick from instead.
//
// The map's built once and stays for the whole game, as it takes a moment to draw. The names go over it.

import { fill, h } from '../../shared/client.js';
import { createPinMap } from '../../shared/map/map.js';
import { createScreens, createStatusBar, createWarning, finalScores, isPlaying, playerOf, refill, signed, watchingLine } from '../../shared/ui.js';
import { createChoice } from './choice.js';
import { answerIn, answerOut, distance, fullName, isAsking, isNaming, loadStyle, pointsOut, question, standings } from './common.js';

export function mount(root, api) {
  let state = null;
  let arriving = true;   // it was already going when this page opened
  const known = new Set();   // hints they've no more use for, as they've had a go at one

  const bar = createStatusBar();
  const warn = createWarning();
  const main = h('div.ff-main');
  root.append(h('div.ff-player', bar.el, main));
  loadStyle();

  const pub = () => state.public;
  const locked = () => pub().ready?.includes(state.you);
  const busy = () => isAsking(pub()) && isPlaying(state) && !locked();

  function hint() {
    if (!isNaming(pub())) return 'Tap the map to drop your pin';
    return pub().kind === 'nearer' ? 'You get one go, but there\'s no rush' : 'You get one go. The sooner, the more it scores';
  }

  const BUILDERS = {
    /** Every question, from asking it to how you did. */
    play() {
      const place = h('h2.ff-place');
      const frame = h(`div.ff-map.seat-${playerOf(state, state.you).colour}`);
      const map = createPinMap(frame, {
        borders: pub().borders,
        onPin(at) { api.send({ type: 'pin', n: pub().index, at }); update(); },
      });
      const choice = createChoice((option) => { known.add(hint()); api.send({ type: 'pick', n: pub().index, option }); });
      const lock = h('button.primary', { onclick: () => api.send({ type: 'lock', n: pub().index, at: map.pin() }) });
      const note = h('p.hint');
      const result = h('div.ff-result');
      main.append(place, h('div.ff-room', frame, choice.el), h('div.ff-foot', lock, note, result));
      let index = null;
      let shown = false;

      function update() {
        const p = pub();
        const naming = isNaming(p);
        if (p.index !== index) {
          // The first one's the map as it comes, with a pin on it if this page has only been reloaded.
          if (index != null) map.clear();
          index = p.index;
          shown = false;
          map.setPin(state.private?.pin || null);
          if (isAsking(p) && isPlaying(state) && !arriving) navigator.vibrate?.(60);
        }
        map.lock(naming || !busy());
        if (answerOut(state) && !shown) {
          shown = true;
          // Whatever got to the host is what counted.
          map.setPin(state.private?.pin || null);
          if (!naming) map.show(answerIn(p));
        }
        frame.classList.toggle('under', naming);
        choice.el.hidden = !naming;
        if (naming) choice.show({ options: p.options, picked: state.private?.option, answer: shown ? p.answer : null, open: busy() });
        place.textContent = shown ? fullName(p) : question(p);
        const mine = map.pin();
        lock.hidden = p.phase !== 'pin' || !isPlaying(state) || !mine;
        lock.disabled = locked();
        lock.textContent = locked() ? 'Locked in' : 'Lock it in';
        note.hidden = !isAsking(p) || (isPlaying(state) && Boolean(naming ? known.has(hint()) || locked() : mine));
        note.textContent = isPlaying(state) ? hint() : watchingLine(state);
        refill(result, p.phase === 'reveal' && pointsOut(state) ? outcome() : []);
      }
      return {
        update,
        destroy: map.destroy,
        // The reveal goes on as time passes, not as messages arrive.
        tick() { if (pub().phase === 'reveal') update(); },
      };
    },

    over() {
      return { update() { fill(main, finalScores(state, standings(state))); } };
    },
  };

  /** How whoever's reading did. */
  function outcome() {
    if (!isPlaying(state)) return [];
    if (isNaming(pub())) {
      const mine = pub().picks.find((pick) => pick.id === state.you);
      // Right or wrong, that's marked on the names.
      return [mine ? h(`b${mine.points ? '' : '.none'}`, signed(mine.points) || '+0') : h('span', "You didn't pick one")];
    }
    const mine = pub().pins.find((pin) => pin.id === state.you);
    if (!mine) return [h('span', "You didn't drop a pin")];
    return [
      h(`b${mine.points ? '' : '.none'}`, signed(mine.points) || '+0'),
      h('span', mine.inside ? 'You found it' : `${mine.closest ? 'Closest, ' : ''}${distance(mine.km)}`),
    ];
  }

  function renderTop() {
    const p = pub();
    bar.el.hidden = p.over;
    if (p.over) return;
    bar.say(`${p.index + 1} of ${p.rounds}`);
    bar.time(state, { timed: isAsking(p) });
  }

  const screens = createScreens(main, BUILDERS, {
    mode: () => (pub().over ? 'over' : 'play'),
    part: () => '',
    each: renderTop,
    tick() { if (busy()) warn(state, pub().index); },
  });

  return {
    update(next) {
      state = next;
      if (!state.public) return;
      screens.update(pub());
      arriving = false;
    },
    unmount() {
      screens.stop();
      state = null;
      root.replaceChildren();
    },
  };
}
