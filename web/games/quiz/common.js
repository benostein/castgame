// Bits of the quiz that phones and the TV both go by.

import { addStyle, listNames, namesFor, phaseAge, standingsWhen } from '../../shared/ui.js';
import { countryBox } from '../../shared/map/draw.js';
import { loadMapStyle } from '../../shared/map/map.js';
import { GOING_MS, ZOOM_MS } from '../../shared/map/wall.js';

// The reveal on the TV: a beat, then everyone's pins land one by one, then the place itself, which it moves in on
// and lights up, then the points. Phones keep to it as well. Question.kt has how long
// it all takes (REVEAL_MS), and then it stays up until the host goes on.
export const PINS_MS = 600;
export const PIN_MS = 220;
export const SPOT_MS = 2900;
export const POINTS_MS = 5400;

// For a name: whatever's still covered goes, then the answer, then the points.
export const NAME_MS = 700;
export const NAMED_POINTS_MS = 2400;

// For which of two is nearer: it moves out to fit them both, goes to each, then the points. The answer's out once
// it's got to the further one. It has to fit how long wall.js takes.
export const MEASURED_MS = NAME_MS + ZOOM_MS + GOING_MS;
export const MEASURED_POINTS_MS = 4300;

// For a year: the pins land and it's shown just as on the map, but there's nowhere to move in on.
export const DATED_POINTS_MS = 4300;

// For things to put in order: they slide into it, each says when it was, then the points.
export const SORT_MS = 700;
export const WHEN_MS = 1500;
export const EACH_MS = 550;
export const SORTED_MS = 3300;
export const SORTED_POINTS_MS = 4400;

/** The map goes back out from the last answer before it shows what the next question's about. */
export const LOOK_MS = 900;

// What naming one is worth, falling by one at a time. Question.kt has the same.
const MOST = 10;
const LEAST = 4;

export function loadStyle(onLoad) {
  loadMapStyle(onLoad);
  addStyle(new URL('./quiz.css', import.meta.url), onLoad);
}

/** Whether there are names to pick from. */
export const isNaming = (p) => Boolean(p.options);

/** Whether it's a pin on the map that's wanted. */
export const isFinding = (p) => !isNaming(p) && p.kind !== 'year' && p.kind !== 'order';

/** Who answered in the end, and what each made. */
const answers = (p) => p.picks || p.years || p.orders || p.pins;

/** What this question made somebody: undefined if they had no answer. */
export const madeBy = (p, id) => answers(p)?.find((entry) => entry.id === id)?.points;

/** Whether there's a picture to uncover. */
export const hasPicture = (p) => p.kind === 'flag' || p.kind === 'shape';

/** Whether people are answering, rather than being shown the answer. */
export const isAsking = (p) => ['pin', 'pick', 'year', 'order'].includes(p.phase);

/** How far into the reveal the answer comes, and then the points. */
export function timesFor(p) {
  if (p.kind === 'year') return [SPOT_MS, DATED_POINTS_MS];
  if (p.kind === 'order') return [SORTED_MS, SORTED_POINTS_MS];
  if (!isNaming(p)) return [SPOT_MS, POINTS_MS];
  return p.kind === 'nearer' ? [MEASURED_MS, MEASURED_POINTS_MS] : [NAME_MS, NAMED_POINTS_MS];
}

/** Whether the TV has got to the answer. */
export const answerOut = (state) => state.public.phase === 'reveal' && phaseAge(state) >= timesFor(state.public)[0];

export const pointsOut = (state) => state.public.phase !== 'reveal' || phaseAge(state) >= timesFor(state.public)[1];

/** What it's worth to be right with `left` of `all` the time to go. */
export const worth = (left, all) => Math.max(LEAST, Math.min(MOST, Math.floor(LEAST + (left * (MOST - LEAST + 1)) / all)));

/** How much of the picture is showing, from 0 to 1. It's all there by the time it's worth the least. */
export const uncovered = (age, all) => Math.min(1, (age / all) * ((MOST - LEAST + 1) / (MOST - LEAST)));

/** "Where's Lima?", or "Where are the Maldives?" */
export function question({ kind, name, where: country, from, ask }) {
  if (kind === 'year') return ask;
  if (kind === 'order') return 'Put these in order, earliest first';
  if (kind === 'flag') return 'Whose flag is this?';
  if (kind === 'shape') return 'Which country is this?';
  if (kind === 'capital') return `What's the capital of ${country}?`;
  if (kind === 'nearer') return `Which is nearer to ${from}?`;
  if (kind === 'tune') return "What's this tune?";
  return whereIs(name);
}

const whereIs = (name) => (/^the .*s$/.test(name) && !/States$/.test(name) ? `Where are ${name}?` : `Where's ${name}?`);

/** "Lima, Peru", or "Swan Lake, by Tchaikovsky". A country is only itself, and the nearer of two is "It's Lima", as the question has only just been up. For a year or an order the answer's in the
 *  picture, so the question stays. */
export function fullName(p) {
  const { kind, name, where, by } = p;
  if (kind === 'year' || kind === 'order') return question(p);
  if (kind === 'nearer') return `It's ${name}`;
  if (by) return `${name}, by ${by}`;
  const text = where ? `${name}, ${where.replace(/^the /, '')}` : name;
  return text[0].toUpperCase() + text.slice(1);
}

/** "1,340 km away" */
export const distance = (km) => (km ? `${km.toLocaleString('en-GB')} km away` : 'right on it');

/** "3 years out" */
export const yearsOut = (off) => (off ? `${off} ${off > 1 ? 'years' : 'year'} out` : 'exactly right');

/** What it's worth to have them all in order. Question.kt has the same. */
export const ALL = 10;

const FEW = 3;

/** How it went, in a line: who, then what they did. ["Ann", " was closest, 35 km away"], or nothing if nobody dropped a pin. */
export function howItWent(state) {
  const { pins, picks, years, orders, players } = state.public;
  const names = (list) => listNames(namesFor(state, list.map((entry) => entry.id)));
  const those = (list) => {
    if (list.length === players.length) return list.length === 2 ? 'Both' : 'Everyone';
    return list.length > FEW ? `${list.length} of you` : names(list);
  };
  if (picks) {
    const right = picks.filter((pick) => pick.points);
    return [right.length ? those(right) : 'Nobody', ' got it'];
  }
  if (orders) {
    const all = orders.filter((order) => order.points === ALL);
    return [all.length ? those(all) : 'Nobody', ' got them all'];
  }
  const found = (years || pins).filter((pin) => (years ? !pin.off : pin.inside));
  if (found.length) return [those(found), years ? ' got it exactly' : ' found it'];
  const closest = (years || pins).filter((pin) => pin.closest);
  if (!closest.length) return [];
  const who = closest.length > FEW ? `${closest.length} of you` : names(closest);
  return [who, ` ${closest.length > 1 ? 'were' : 'was'} closest, ${years ? yearsOut(closest[0].off) : distance(closest[0].km)}`];
}

/** Scores, best first, each with what this one made. Until the TV has shown the points, they're as they were. */
export function standings(state) {
  const p = state.public;
  const gain = (id) => (p.phase === 'reveal' && answers(p).find((entry) => entry.id === id)?.points) || 0;
  return standingsWhen(pointsOut(state), { ...p, players: p.players.map((e) => ({ ...e, gain: gain(e.id) })) });
}

// A country smaller than this on the map is a speck on the TV, so it has a glow round it to say where to look.
const SPECK = 50;
const GLOW = [0, 45, 100];

/** What the maps light up. With names to pick from it's only the country. */
export function answerIn({ at, country, lights }) {
  if (lights) return { at, country, far: lights };
  const { left, right, top, bottom } = countryBox(country);
  return { country, far: Math.max(right - left, bottom - top) < SPECK ? GLOW : [0] };
}
