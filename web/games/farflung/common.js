// Bits of Far Flung that phones and the TV both go by.

import { addStyle, listNames, namesFor, phaseAge, standingsWhen } from '../../shared/ui.js';
import { loadMapStyle } from '../../shared/map/map.js';

// The reveal on the TV: a beat, then everyone's pins land one by one, then the place itself, which it moves in on
// and lights up, then the points. Phones keep to it as well. FarFlung.kt leaves REVEAL_MS for it all, with a few
// seconds for the points.
export const PINS_MS = 600;
export const PIN_MS = 220;
export const SPOT_MS = 2900;
export const POINTS_MS = 5400;

// For a flag or a shape: whatever's still covered goes, then whose it is, then the points.
export const NAME_MS = 700;
export const NAMED_POINTS_MS = 2400;

// What naming one is worth, falling by one at a time. FarFlung.kt has the same.
const MOST = 10;
const LEAST = 4;

export function loadStyle(onLoad) {
  loadMapStyle(onLoad);
  addStyle(new URL('./farflung.css', import.meta.url), onLoad);
}

/** Whether there are names to pick from, instead of a map to put a pin on. */
export const isNaming = (p) => p.kind === 'flag' || p.kind === 'shape';

/** Whether people are finding or naming something, rather than being shown the answer. */
export const isAsking = (p) => p.phase === 'pin' || p.phase === 'pick';

/** Whether the TV has got to the answer. */
export const answerOut = (state) => state.public.phase === 'reveal' && phaseAge(state) >= (isNaming(state.public) ? NAME_MS : SPOT_MS);

export const pointsOut = (state) => state.public.phase !== 'reveal' || phaseAge(state) >= (isNaming(state.public) ? NAMED_POINTS_MS : POINTS_MS);

/** What it's worth to be right with `left` of `all` the time to go. */
export const worth = (left, all) => Math.max(LEAST, Math.min(MOST, Math.floor(LEAST + (left * (MOST - LEAST + 1)) / all)));

/** How much of the picture is showing, from 0 to 1. It's all there by the time it's worth the least. */
export const uncovered = (age, all) => Math.min(1, (age / all) * ((MOST - LEAST + 1) / (MOST - LEAST)));

/** "Where's Lima?", or "Where are the Maldives?" */
export function question({ kind, name }) {
  if (kind === 'flag') return 'Whose flag is this?';
  if (kind === 'shape') return 'Which country is this?';
  return where(name);
}

const where = (name) => (/^the .*s$/.test(name) && !/States$/.test(name) ? `Where are ${name}?` : `Where's ${name}?`);

/** "Lima, Peru". A country is only itself. */
export function fullName({ name, where }) {
  const text = where ? `${name}, ${where.replace(/^the /, '')}` : name;
  return text[0].toUpperCase() + text.slice(1);
}

/** "1,340 km away" */
export const distance = (km) => (km ? `${km.toLocaleString('en-GB')} km away` : 'right on it');

const FEW = 3;

/** How it went, in a line: who, then what they did. ["Ann", " was closest, 35 km away"], or nothing if nobody dropped a pin. */
export function howItWent(state) {
  const { pins, picks, players } = state.public;
  const names = (list) => listNames(namesFor(state, list.map((entry) => entry.id)));
  const those = (list) => {
    if (list.length === players.length) return list.length === 2 ? 'Both' : 'Everyone';
    return list.length > FEW ? `${list.length} of you` : names(list);
  };
  if (picks) {
    const right = picks.filter((pick) => pick.points);
    return [right.length ? those(right) : 'Nobody', ' got it'];
  }
  const found = pins.filter((pin) => pin.inside);
  if (found.length) return [those(found), ' found it'];
  const closest = pins.filter((pin) => pin.closest);
  if (!closest.length) return [];
  const who = closest.length > FEW ? `${closest.length} of you` : names(closest);
  return [who, ` ${closest.length > 1 ? 'were' : 'was'} closest, ${distance(closest[0].km)}`];
}

/** Scores, best first, each with what this one made. Until the TV has shown the points, they're as they were. */
export function standings(state) {
  const p = state.public;
  const gain = (id) => (p.phase === 'reveal' && (p.picks || p.pins).find((entry) => entry.id === id)?.points) || 0;
  return standingsWhen(pointsOut(state), { ...p, players: p.players.map((e) => ({ ...e, gain: gain(e.id) })) });
}

/** What the maps light up. For a shape it's only the country. */
export const answerIn = ({ at, country, lights = [0] }) => ({ at, country, far: lights });
