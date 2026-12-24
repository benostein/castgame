// Far Flung on the TV: where to find, over the map, and beside it the clock and the scores. When everyone's done
// their pins land on the map together, then it moves in on the real place, the land round it lights up and the
// points go on. A flag or the shape of a country goes where the map does, and is uncovered a tile at a time.

import { fill, h } from '../../shared/client.js';
import { countryOutline } from '../../shared/map/draw.js';
import { createWallMap } from '../../shared/map/wall.js';
import { createClockBar, createScoreRows, phaseAge, playerOf, podium, reducedMotion, refill } from '../../shared/ui.js';
import {
  answerIn, answerOut, fullName, howItWent, isAsking, isNaming, loadStyle, NAME_MS, PIN_MS, PINS_MS, pointsOut, question, SPOT_MS, standings, uncovered, worth,
} from './common.js';
import tune from './tune.js';
import { createUncover } from './uncover.js';

// The place goes over two lines at most, so it's smaller when it's long. In vh.
const WIDE = 104;
const MOST = 9.4;
/** About how wide a letter is, in em, on the generous side. */
const LETTER = 0.56;

/** See "Sounds" in CLAUDE.md. */
export function sounds(was, now) {
  if (now.over) return was && !was.over ? [['win']] : [];
  if (!was) return [['start']];
  if (now.phase !== was.phase || now.index !== was.index) return [[now.phase === 'reveal' ? 'end' : 'start']];
  return (now.ready?.length || 0) > (was.ready?.length || 0) ? [['play']] : [];
}

/** Each pin landing, then the answer: worth looking up for if somebody was near it. */
export function cues(p) {
  if (p.phase !== 'reveal' || !p.deadline) return [];
  const from = p.deadline - p.time;
  if (isNaming(p)) return [[p.picks.some((pick) => pick.points) ? 'good' : 'play', from + NAME_MS]];
  return [...p.pins.map((_, i) => ['play', from + PINS_MS + i * PIN_MS]), [p.pins.some((pin) => pin.points > 2) ? 'good' : 'play', from + SPOT_MS]];
}

export const tickTo = (p) => (isAsking(p) ? p.deadline : null);

/** Everyone's usually done before the clock is, so it goes round and round instead of building to an end. */
export const music = (p) => ({ tune, on: isAsking(p) && !p.paused });

export function mount(root) {
  let state = null;
  let ticker = 0;
  let settled = true;   // nothing more to show until the next update

  loadStyle(() => map.fit());
  const place = h('div.ff-tv-place');
  // Long names give way to the rest of it.
  const line = h('div.tv-heading.ff-tv-line');
  const frame = h('div.ff-tv-map');
  const map = createWallMap(frame);
  const picture = h('div.ff-tv-picture', { hidden: true });
  const cover = createUncover(picture);
  let up = null;        // which question the picture's for
  frame.append(picture);
  const clock = createClockBar();
  const scores = createScoreRows();
  const layout = h('div.tv-split', h('div.tv-board', h('div.ff-tv-top', place, line), frame), h('div.tv-side', h('div.ff-tv-clock', clock.el), scores.el));
  const final = h('div.final', { hidden: true });
  root.append(h('div.ff-tv', layout, final));

  function say(text) {
    if (place.textContent === text) return;
    place.textContent = text;
    const longest = Math.max(...text.split(' ').map((word) => word.length));
    // On one line if that's big enough to read from the sofa.
    const single = WIDE / (text.length * LETTER);
    place.style.fontSize = `${Math.min(MOST, WIDE / (longest * LETTER), single > 6.4 ? single : 7.4)}vh`;
    if (!reducedMotion()) place.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: 'ease-out' });
  }

  function renderClock() {
    const p = state.public;
    clock.show(state, { timed: isAsking(p) || p.paused, note: `${p.index + 1} of ${p.rounds}` });
  }

  /** The flag or the shape. It stays for the answer, but a shape gives way to where it is on the map. */
  function renderPicture() {
    const p = state.public;
    const naming = isNaming(p);
    if (naming && up !== p.index) {
      up = p.index;
      picture.hidden = false;
      picture.className = `ff-tv-picture ${p.kind}`;
      // They come off in a different order in every game.
      const seed = state.room.round * 31 + p.index;
      // Square tiles, whichever it is.
      if (p.kind === 'flag') cover.show(h('img', { src: new URL(`./flags/${p.flag}.svg`, import.meta.url).href, alt: '' }), { across: 8, down: 6, seed });
      else cover.show(countryOutline(p.shape), { across: 9, down: 6, seed });
    }
    // Stopped, it stays as it was.
    if (naming && !(isAsking(p) && p.paused)) cover.uncover(isAsking(p) ? uncovered(phaseAge(state), p.time) : 1);
    frame.classList.toggle('pictured', naming && !(p.kind === 'shape' && answerOut(state)));
  }

  function renderLine() {
    const p = state.public;
    if (p.phase === 'pick') return refill(line, !p.paused && h('span', `Worth ${worth(p.time - phaseAge(state), p.time)} points`));
    const [who, how] = p.phase === 'reveal' && pointsOut(state) ? howItWent(state) : [];
    refill(line, who && [h('span.name', who), h('span', how)]);
  }

  function render() {
    const p = state.public;
    const revealing = p.phase === 'reveal';
    say(answerOut(state) ? fullName(p) : question(p));
    renderLine();
    renderPicture();
    map.show({
      borders: p.borders,
      pins: !revealing || isNaming(p) ? [] : p.pins.map(({ id, at }, i) => {
        const { name, colour } = playerOf(state, id);
        return { id, at, colour, letter: [...name][0].toUpperCase(), wait: Math.max(0, PINS_MS + i * PIN_MS - Math.min(phaseAge(state), SPOT_MS)) };
      }),
      answer: answerOut(state) && p.kind !== 'flag' ? answerIn(p) : null,
    });
    scores.update(state, standings(state).map(({ id, score, gain }) => ({ ids: [id], score, gain, got: !revealing && p.ready.includes(id) })));
    renderClock();
    settled = pointsOut(state);
  }

  return {
    update(next) {
      state = next;
      const p = state.public;
      if (!p) return;
      clearInterval(ticker);
      layout.hidden = p.over;
      final.hidden = !p.over;
      if (p.over) return fill(final, podium(state, standings(state)));
      render();
      if (!p.deadline) return;
      // The reveal goes on as time passes, not as messages arrive.
      ticker = setInterval(() => {
        if (!settled) return render();
        renderClock();
        if (p.phase !== 'pick') return;
        renderLine();
        renderPicture();
      }, 100);
    },
    unmount() {
      clearInterval(ticker);
      map.stop();
      root.replaceChildren();
    },
  };
}
