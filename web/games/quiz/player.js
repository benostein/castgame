// The quiz on a phone: names to pick from, a map or a line of years to put a pin on, or a few things to put in order.
// Once the TV has shown the answer it's the same thing that says how near yours was, with
// everyone's scores under it.
//
// The map's built once and stays for the whole game, as it takes a moment to draw. Everything else goes over it.

import { fill, h } from '../../shared/client.js';
import { feel } from '../../shared/feel.js';
import { createPinMap } from '../../shared/map/map.js';
import {
  createScreens, createStatusBar, createWaitingNote, createWarning, finalScores, isPlaying, lastLabel, nextUp, playerOf, scoreList, watchingLine,
} from '../../shared/ui.js';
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
      const lock = h('button.primary', { onclick: () => api.send({ type: 'lock', n: pub().index, ...mine() }) }, 'Lock it in');
      const hintLine = h('p.hint');
      const waiting = createWaitingNote();
      const undo = h('button', { onclick: () => api.send({ type: 'lock', n: pub().index, on: false }) }, 'Change it');
      const done = h('div.qz-done', waiting.el, undo);
      const foot = h('div.qz-foot', lock, hintLine, done);
      const made = h('p.qz-made');
      const scores = h('div');
      const room = h('div.qz-room', frame, choice.el, years.el, sorter.el);
      // The same page for asking and for the answer, as the map can't be drawn afresh each time. What's under it changes.
      const page = h('div.qz-page', place, made, room, scores);
      main.append(page, foot);
      let index = null;
      let shown = false;
      let next = null;   // the drawer under the answer

      function update() {
        const p = pub();
        const [naming, finding] = [isNaming(p), isFinding(p)];
        const { pin, year, order } = state.private || {};
        if (p.index !== index) {
          // The first one's the map as it comes, with a pin on it if this page has only been reloaded.
          if (index != null) map.clear();
          index = p.index;
          shown = false;
          next?.remove();
          next = null;
          page.scrollTop = 0;
          map.setPin(pin || null);
          if (p.kind === 'year') years.start({ from: p.from, to: p.to }, year);
          if (p.kind === 'order') sorter.start(p.events, order);
          if (isAsking(p) && isPlaying(state) && !arriving) feel('start');
        }
        map.lock(!finding || !busy());
        const telling = answerOut(state);
        page.classList.toggle('outcome', telling);
        made.hidden = scores.hidden = !telling;
        foot.hidden = telling;
        // Two names don't need the room that four do.
        room.classList.toggle('few', naming && p.options.length < 3);
        if (telling && !shown) {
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
        const playing = isPlaying(state);
        lock.hidden = !isAsking(p) || naming || !playing || !down || locked();
        const started = down || (p.kind === 'order' && sorter.order().length > 0);
        const waits = isAsking(p) && (!playing || locked());
        hintLine.hidden = isAsking(p) && playing && (waits || (naming ? known.has(hint()) : started));
        hintLine.textContent = !isAsking(p) ? 'Look at the TV' : playing ? hint() : watchingLine(state);
        done.hidden = !waits;
        // A name's the only thing that can't be changed.
        undo.hidden = !playing || naming;
        if (waits) waiting.update(state, p.players.map(({ id }) => id).filter((id) => id !== state.you && !p.ready.includes(id)));
        if (!telling) return;
        made.textContent = pointsOut(state) ? outcome() : '';
        fill(scores, scoreList(state, standings(state)));
        if (next || !pointsOut(state)) return;
        if (!naming && !arriving && madeBy(p, state.you)) feel('good');
        next = nextUp(state, api, p.index + 1 < p.rounds
          ? { what: `Question ${p.index + 2} of ${p.rounds}`, label: 'Next question' }
          : { what: 'That was the last question', label: lastLabel(state) });
        main.append(next);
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

  /** How whoever's reading did. What they made is beside their name. */
  function outcome() {
    if (!isPlaying(state)) return '';
    const mineIn = (list) => list.find((entry) => entry.id === state.you);
    const { kind, picks, years, orders, pins } = pub();
    if (picks) {
      const mine = mineIn(picks);
      return !mine ? "You didn't pick one" : mine.points ? 'You got it' : 'Not this time';
    }
    if (orders) {
      const mine = mineIn(orders);
      if (!mine?.order.length) return "You didn't put any in order";
      const right = mine.order.filter((event, i) => pub().right[i] === event).length;
      return right === pub().right.length ? 'You got them all' : right ? `${right} in the right place` : 'None in the right place';
    }
    const mine = mineIn(years || pins);
    if (!mine) return kind === 'year' ? "You didn't guess a year" : "You didn't drop a pin";
    if (mine.inside) return 'You found it';
    const how = years ? yearsOut(mine.off) : distance(mine.km);
    return mine.closest && (years ? mine.off : mine.km) ? `Closest, ${how}` : how[0].toUpperCase() + how.slice(1);
  }

  function renderTop() {
    const p = pub();
    // The answer says it all, and how far through it is comes under that.
    bar.el.hidden = p.over || answerOut(state);
    if (bar.el.hidden) return;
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
