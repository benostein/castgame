// The quiz on the TV: the question, over the map, and beside it the clock and the scores. When everyone's done
// their pins land on the map together, then it moves in on the real place, the land round it lights up and the
// points go on. A flag or the shape of a country goes where the map does, and is uncovered a tile at a time. For a
// capital its country's lit up, and for which of two is nearer the map shows the way to each. A tune to name is played, with the bars it's played on.
// A year goes on a line of them, where everyone's pins land in the same way, and things to put in order slide into it.

import { fill, h } from '../../shared/client.js';
import { countryOutline } from '../../shared/map/draw.js';
import { createWallMap } from '../../shared/map/wall.js';
import { createClockBar, createScoreRows, phaseAge, playerOf, podium, reducedMotion, refill } from '../../shared/ui.js';
import {
  ALL, answerIn, answerOut, EACH_MS, fullName, hasPicture, howItWent, isAsking, isFinding, isNaming, loadStyle, LOOK_MS, NAME_MS, PIN_MS, PINS_MS, pointsOut,
  question, SORT_MS, SPOT_MS, standings, timesFor, uncovered, WHEN_MS, worth,
} from './common.js';
import { createSorted } from './sorting.js';
import { createTimeline } from './timeline.js';
import tune from './tune.js';
import { tuneFrom } from './theme.js';
import { createUncover } from './uncover.js';

// What's asked goes on one line if that's big enough to read from the sofa, or else over two, with room for the line
// under it. In vh.
const MOST = 9.4;
const ONE_LINE = 5.6;
const TWO_LINES = 5.8;
/** Two lines only ever fill up to about this much, as words don't break. */
const FILLS = 0.86;
/** For the two names under it, about how wide a letter is, in em, on the generous side. */
const WIDE = 104;
const LETTER = 0.56;
/** On the instrument that plays the tunes. */
const BARS = 8;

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
  if (isNaming(p)) return [[p.picks.some((pick) => pick.points) ? 'good' : 'play', from + timesFor(p)[0]]];
  if (p.kind === 'order') return p.right.map((_, i) => [i === p.right.length - 1 && p.orders.some((one) => one.points === ALL) ? 'good' : 'play', from + WHEN_MS + i * EACH_MS]);
  const pins = p.years || p.pins;
  return [...pins.map((_, i) => ['play', from + PINS_MS + i * PIN_MS]), [pins.some((pin) => pin.points > 2) ? 'good' : 'play', from + SPOT_MS]];
}

export const tickTo = (p) => (isAsking(p) ? p.deadline : null);

/**
 * Everyone's usually done before the clock is, so it goes round and round instead of building to an end. A tune to
 * name is the question, so that plays even with the music off.
 */
export const music = (p) => ({ ...(p.kind === 'tune' ? { tune: tuneFrom(p), always: true } : { tune }), on: isAsking(p) && !p.paused });

export function mount(root) {
  let state = null;
  let ticker = 0;
  let settled = true;   // nothing more to show until the next update

  loadStyle(() => { map.fit(); fitPlace(); });
  const place = h('div.qz-tv-place');
  // Long names give way to the rest of it.
  const line = h('div.tv-heading.qz-tv-line');
  const frame = h('div.qz-tv-map');
  const map = createWallMap(frame);
  const picture = h('div.qz-tv-picture', { hidden: true });
  const cover = createUncover(picture);
  let up = null;        // which question the picture's for
  const timeline = createTimeline();
  const sorted = createSorted();
  frame.append(picture, timeline.el, sorted.el);
  const clock = createClockBar();
  const scores = createScoreRows();
  const layout = h('div.tv-split', h('div.tv-board', h('div.qz-tv-top', place, line), frame), h('div.tv-side', h('div.qz-tv-clock', clock.el), scores.el));
  const final = h('div.final', { hidden: true });
  root.append(h('div.qz-tv', layout, final));

  /** Makes the question as big as fits. */
  function fitPlace() {
    Object.assign(place.style, { whiteSpace: 'nowrap', fontSize: `${MOST}vh` });
    // A hair less than all of it, or it wraps when it only just fits.
    const single = place.clientWidth ? (MOST * 0.98 * place.clientWidth) / place.scrollWidth : 0;
    const big = single >= ONE_LINE ? single : Math.min(TWO_LINES, single * 2 * FILLS || TWO_LINES);
    Object.assign(place.style, { whiteSpace: '', fontSize: `${big}vh` });
  }

  function say(text) {
    if (place.textContent === text) return;
    place.textContent = text;
    fitPlace();
    if (!reducedMotion()) place.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: 'ease-out' });
  }

  function renderClock() {
    const p = state.public;
    clock.show(state, { timed: isAsking(p) || p.paused, note: `${p.index + 1} of ${p.rounds}` });
  }

  /** The line of years, with everyone's pins on it once they're done. */
  function renderYears() {
    const p = state.public;
    if (p.kind !== 'year') return;
    timeline.show({
      line: { from: p.from, to: p.to },
      pins: (p.years || []).map(({ id, year }, i) => ({ id, year, ...pinFor(id, i) })),
      was: answerOut(state) ? p.was : null,
      lights: p.lights,
    });
  }

  function renderOrder() {
    const p = state.public;
    if (p.kind !== 'order') return;
    const age = p.phase === 'reveal' ? phaseAge(state) : -1;
    sorted.show({ key: p.index, names: p.events, right: age >= SORT_MS ? p.right : null, when: p.when, said: Math.floor((age - WHEN_MS) / EACH_MS) + 1 });
  }

  /** How somebody's pin looks, and how long until it lands. */
  function pinFor(id, i) {
    const { name, colour } = playerOf(state, id);
    return { colour, letter: [...name][0].toUpperCase(), wait: Math.max(0, PINS_MS + i * PIN_MS - Math.min(phaseAge(state), SPOT_MS)) };
  }

  /** The flag or the shape. It stays for the answer, but a shape gives way to where it is on the map. */
  function renderPicture() {
    const p = state.public;
    if (p.kind === 'tune') {
      if (up !== p.index) {
        up = p.index;
        picture.hidden = false;
        picture.replaceChildren(...Array.from({ length: BARS }, () => h('i')));
      }
      picture.className = `qz-tv-picture tune${isAsking(p) && !p.paused ? ' playing' : ''}`;
      frame.classList.add('pictured');
      return;
    }
    const naming = hasPicture(p);
    if (naming && up !== p.index) {
      up = p.index;
      picture.hidden = false;
      picture.className = `qz-tv-picture ${p.kind}`;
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
    // Both names, for as long as there's nothing else to say.
    const names = p.kind === 'nearer' && !answerOut(state);
    line.style.fontSize = names ? `${Math.min(5.6, WIDE / (p.options.join(' or ?').length * LETTER))}vh` : '';
    if (names) return refill(line, h('span.name', p.options[0]), h('span', ' or '), h('span.name', p.options[1]));
    if (p.phase === 'pick') return refill(line, !p.paused && h('span', `Worth ${worth(p.time - phaseAge(state), p.time)} points`));
    const [who, how] = p.phase === 'reveal' && pointsOut(state) ? howItWent(state) : [];
    refill(line, who && [h('span.name', who), h('span', how)]);
  }

  /** What's lit or marked on the map, for a question or its answer. */
  function onTheMap() {
    const p = state.public;
    const out = answerOut(state);
    if (['flag', 'tune', 'year', 'order'].includes(p.kind)) return {};
    if (p.kind === 'capital') return looked() ? { answer: answerIn(p), spot: out ? p.at : null } : {};
    if (p.kind !== 'nearer') return { answer: out ? answerIn(p) : null };
    const going = p.phase === 'reveal' && phaseAge(state) >= NAME_MS;
    return {
      spot: looked() ? p.start : null,
      ways: going ? p.options.map((name, i) => ({ to: p.ends[i], name, km: p.kms[i], best: i === p.answer })) : null,
    };
  }

  /** Whether the map's had time to go back out from the last one. */
  const looked = () => state.public.phase !== 'pick' || phaseAge(state) >= LOOK_MS;

  function render() {
    const p = state.public;
    const revealing = p.phase === 'reveal';
    say(answerOut(state) ? fullName(p) : question(p));
    renderLine();
    renderPicture();
    renderYears();
    renderOrder();
    frame.classList.toggle('dated', p.kind === 'year');
    frame.classList.toggle('sorting', p.kind === 'order');
    map.show({
      borders: p.borders,
      pins: revealing && isFinding(p) ? p.pins.map(({ id, at }, i) => ({ id, at, ...pinFor(id, i) })) : [],
      answer: null,
      ...onTheMap(),
    });
    scores.update(state, standings(state).map(({ id, score, gain }) => ({ ids: [id], score, gain, got: !revealing && p.ready.includes(id) })));
    renderClock();
    settled = pointsOut(state) && looked();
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
