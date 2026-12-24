// Bits of Far Flung that phones and the TV both draw.

import { addStyle, listNames, namesFor, phaseAge, standingsWhen } from '../../shared/ui.js';
import { loadMapStyle } from '../../shared/map/map.js';

// The reveal on the TV: a beat, then everyone's pins land one by one, then the place itself, which it moves in on
// and lights up, then the points. Phones keep to it as well. FarFlung.kt leaves REVEAL_MS for it all, with a few
// seconds for the points.
export const PINS_MS = 600;
export const PIN_MS = 220;
export const SPOT_MS = 2900;
export const POINTS_MS = 5400;

export function loadStyle(onLoad) {
  loadMapStyle(onLoad);
  addStyle(new URL('./farflung.css', import.meta.url), onLoad);
}

/** Whether the TV has got to the place itself. */
export const spotOut = (state) => state.public.phase === 'reveal' && phaseAge(state) >= SPOT_MS;

export const pointsOut = (state) => state.public.phase !== 'reveal' || phaseAge(state) >= POINTS_MS;

/** "Where's Lima?", or "Where are the Maldives?" */
export const question = (name) => (/^the .*s$/.test(name) && !/States$/.test(name) ? `Where are ${name}?` : `Where's ${name}?`);

/** "Lima, Peru". A country is only itself. */
export function fullName({ name, where }) {
  const text = where ? `${name}, ${where.replace(/^the /, '')}` : name;
  return text[0].toUpperCase() + text.slice(1);
}

/** "1,340 km away" */
export const distance = (km) => (km ? `${km.toLocaleString('en-GB')} km away` : 'right on it');

const FEW = 3;

/** How it went, in a line: who, then what they did. ["Ann", " was closest, 35 km away"], or nothing if nobody dropped a pin. */
export function howClose(state) {
  const { pins } = state.public;
  const found = pins.filter((pin) => pin.inside);
  const names = (list) => listNames(namesFor(state, list.map((pin) => pin.id)));
  if (found.length) {
    if (found.length === state.public.players.length) return [found.length === 2 ? 'Both' : 'Everyone', ' found it'];
    return [found.length > FEW ? `${found.length} of you` : names(found), ' found it'];
  }
  const closest = pins.filter((pin) => pin.closest);
  if (!closest.length) return [];
  const who = closest.length > FEW ? `${closest.length} of you` : names(closest);
  return [who, ` ${closest.length > 1 ? 'were' : 'was'} closest, ${distance(closest[0].km)}`];
}

/** Scores, best first, each with what this place made. Until the TV has shown the points, they're as they were. */
export function standings(state) {
  const p = state.public;
  const gain = (id) => (p.phase === 'reveal' && p.pins.find((pin) => pin.id === id)?.points) || 0;
  return standingsWhen(pointsOut(state), { ...p, players: p.players.map((e) => ({ ...e, gain: gain(e.id) })) });
}

/** What the maps light up. */
export const answerIn = ({ at, country, lights }) => ({ at, country, far: lights });
