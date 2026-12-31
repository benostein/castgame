// The quiz on a phone: names to pick from, a map or a line of years to put a pin on, or a few things to put in order.
// Once the TV has shown the answer it's the same thing that says how near yours was.
//
// The map's built once and stays for the whole game, as it takes a moment to draw. Everything else goes over it.

import { fill, h } from '../../shared/client.js';
import { feel } from '../../shared/feel.js';
import { createPinMap } from '../../shared/map/map.js';
import { createScreens, createStatusBar, createWarning, finalScores, isPlaying, nextRoundLabel, playerOf, signed, watchingLine, whatsNext } from '../../shared/ui.js';
import { createChoice } from './choice.js';
import { answerIn, answerOut, distance, fullName, isAsking, isFinding, isNaming, loadStyle, madeBy, pointsOut, question, standings, yearsOut } from './common.js';
import { createSorter } from './sorting.js';
import { createYearPicker } from './timeline.js';

export function mount(root, api) {
  let state = null;
  let arriving = true;   // it was already going when this page opened
  const known = new Set();   // hints they've no more use for, as they've had a go at one

  const bar = createStatusBar();
  const warn = createWarning();
  const main = h('div.qz-main');
  root.append(h('div.qz-player', bar.el, main));
  loadStyle();

  const pub = () => state.public;
  const locked = () => pub().ready?.includes(state.you);
  const busy = () => isAsking(pub()) && isPlaying(state) && !locked() && !pub().paused;

  function hint() {
    if (pub().kind === 'year') return 'Tap the line to guess a year';
    if (pub().kind === 'order') return 'Tap whichever came first';
    if (!isNaming(pub())) return 'Tap the map to drop your pin';
    return pub().kind === 'nearer' ? 'You get one go, but there\'s no rush' : 'You get one go. The sooner, the more it scores';
  }

  const BUILDERS = {
    /** Every question, from asking it to how you did. */
    play() {
      const place = h('h2.qz-place');
      const frame = h(`div.qz-map.seat-${playerOf(state, state.you).colour}`);
      const map = createPinMap(frame, {
        borders: pub().borders,
        onPin(at) { feel('tap'); api.send({ type: 'pin', n: pub().index, at }); update(); },
      });
      const choice = createChoice((option) => { known.add(hint()); api.send({ type: 'pick', n: pub().index, option }); });
      const years = createYearPicker((year) => { api.send({ type: 'year', n: pub().index, year }); update(); });
      const sorter = createSorter((order) => { api.send({ type: 'order', n: pub().index, order }); update(); });
      /** What they've put down so far, as the host wants it, or null if there's nothing to lock in yet. */
      function mine() {
        const { kind } = pub();
        if (kind === 'year') return years.year() == null ? null : { year: years.year() };
        if (kind === 'order') return sorter.full() ? { order: sorter.order() } : null;
        return map.pin() ? { at: map.pin() } : null;
      }
      const lock = h('button.primary', { onclick: () => api.send({ type: 'lock', n: pub().index, ...mine() }) });
      const note = h('p.hint');
      const result = h('div.qz-result');
      main.append(place, h('div.qz-room', frame, choice.el, years.el, sorter.el), h('div.qz-foot', lock, note, result));
      let index = null;
      let shown = false;
      let next = null;   // beside what they made

      function update() {
        const p = pub();
        const [naming, finding] = [isNaming(p), isFinding(p)];
        const { pin, year, order } = state.private || {};
        if (p.index !== index) {
          // The first one's the map as it comes, with a pin on it if this page has only been reloaded.
          if (index != null) map.clear();
          index = p.index;
          shown = false;
          map.setPin(pin || null);
          if (p.kind === 'year') years.start({ from: p.from, to: p.to }, year);
          if (p.kind === 'order') sorter.start(p.events, order);
          if (isAsking(p) && isPlaying(state) && !arriving) feel('start');
        }
        map.lock(!finding || !busy());
        if (answerOut(state) && !shown) {
          shown = true;
          // Whatever got to the host is what counted.
          map.setPin(pin || null);
          years.put(year ?? null);
          sorter.put(order || []);
          if (finding) map.show(answerIn(p));
          // Right or wrong is on the names already. For the rest it's how near, so that waits for the points.
          if (naming && !arriving && madeBy(p, state.you) != null) feel(madeBy(p, state.you) ? 'good' : 'wrong');
        }
        frame.classList.toggle('under', !finding);
        choice.el.hidden = !naming;
        years.el.hidden = p.kind !== 'year';
        sorter.el.hidden = p.kind !== 'order';
        if (naming) choice.show({ options: p.options, picked: state.private?.option, answer: shown ? p.answer : null, open: busy() });
        if (p.kind === 'year') years.show({ open: busy(), was: shown ? p.was : null });
        if (p.kind === 'order') sorter.show({ open: busy(), right: shown ? p.right : null, when: p.when });
        place.textContent = shown ? fullName(p) : question(p);
        const down = Boolean(mine());
        lock.hidden = !isAsking(p) || naming || !isPlaying(state) || !down;
        lock.disabled = locked();
        lock.textContent = locked() ? 'Locked in' : 'Lock it in';
        const started = down || (p.kind === 'order' && sorter.order().length > 0);
        note.hidden = !isAsking(p) || (isPlaying(state) && Boolean(naming ? known.has(hint()) || locked() : started));
        note.textContent = isPlaying(state) ? hint() : watchingLine(state);
        if (p.phase !== 'reveal' || !pointsOut(state)) return result.replaceChildren();
        if (next?.index !== p.index && !naming && !arriving && madeBy(p, state.you)) feel('good');
        if (next?.index !== p.index) next = { index: p.index, el: whatsNext(state, api, nextRoundLabel(state).replace('round', 'question')) };
        if (!result.contains(next.el)) fill(result, h('div.qz-made', outcome()), next.el);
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
    const { years, orders } = pub();
    if (orders) {
      const mine = orders.find((one) => one.id === state.you && one.order.length);
      return [mine ? h(`b${mine.points ? '' : '.none'}`, signed(mine.points) || '+0') : h('span', "You didn't put any in order")];
    }
    if (years) {
      const mine = years.find((one) => one.id === state.you);
      if (!mine) return [h('span', "You didn't guess a year")];
      const how = yearsOut(mine.off);
      return [h(`b${mine.points ? '' : '.none'}`, signed(mine.points) || '+0'), h('span', mine.closest && mine.off ? `Closest, ${how}` : how[0].toUpperCase() + how.slice(1))];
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
