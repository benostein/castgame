// Bits of Harmony that phones and the TV both draw.

import { addStyle, phaseAge, playerOf, playingWith, standings as everyone, teamColour, winnersTitle } from '../../shared/ui.js';
import { loadDialStyle } from './dial.js';

/** How far each zone goes from the spot, and what it's worth. As in Harmony.kt. */
export const ZONES = [[3, 5], [9, 3], [17, 1]];

// The reveal on the TV: a beat, then everyone's own guesses if they have them, then a light runs along the dial
// to the spot and the zones come up around it, then the points. Phones keep to it as well. Harmony.kt leaves
// REVEAL_MS for it all, with a few seconds for the points.
export const PINS_MS = 700;
export const WIND_MS = 2200;
export const SPOT_MS = 4200;
export const POINTS_MS = 5000;

export function loadStyle(onLoad) {
  loadDialStyle(onLoad);
  addStyle(new URL('./harmony.css', import.meta.url), onLoad);
}

/** How far the reveal has got. */
export const pointsOut = (state) => state.public.phase !== 'reveal' || phaseAge(state) >= POINTS_MS;

/** Who's guessing: everyone but whoever gave the clue or, in teams, the rest of their team. */
export const guessers = (pub) => playingWith(pub, pub.giver);

/** Everyone against a target, rather than each other. */
export const together = (pub) => Boolean(pub.target);

/** The class for the colour of the dial: the team's whose it is or, if it's `you` turning your own, yours. */
export function dialColour(state, you) {
  const p = state.public;
  if (together(p)) return '';
  const team = p.sides?.find((side) => side.players.includes(p.giver));
  if (team) return `seat-${teamColour(state, team.players)}`;
  return you ? `seat-${playerOf(state, you).colour}` : '';
}

/**
 * What the dial shows of this clue so far. A shared one stays where it was put, for everyone to see how near
 * that was. So does your own, on your phone. The TV has everyone's, with their names.
 */
export function dialView(state) {
  const p = state.public;
  const shared = Boolean(p.sides);
  const tv = !state.you;
  const revealing = p.phase === 'reveal';
  const age = phaseAge(state);
  const pins = p.pins || [];
  return {
    top: p.top,
    bottom: p.bottom,
    at: (shared ? p.dial : tv ? null : pins.find((pin) => pin.id === state.you)?.at) ?? null,
    rest: shared ? 50 : null,
    // With only the one guess, which they've all seen, there's nothing to wait for.
    spot: revealing && age >= (shared ? PINS_MS : WIND_MS) ? p.spot : null,
    wind: Math.max(0, SPOT_MS - age),
    names: tv && !shared,
    pins: tv && revealing && age >= PINS_MS ? pins.map(({ id, at }) => {
      const { name, colour } = playerOf(state, id);
      return { at, colour, name };
    }) : [],
  };
}

/** What this clue has made for someone, or for a side. */
function gain(pub, ids) {
  if (pub.phase !== 'reveal') return 0;
  const pins = (pub.pins || []).filter((pin) => ids.includes(pin.id)).reduce((sum, pin) => sum + pin.points, 0);
  return pins + (ids.includes(pub.giver) ? pub.points : 0);
}

/** Scores, best first, each with what this clue made. Until the TV has shown the points, they're as they were. */
export function standings(state) {
  const p = state.public;
  const out = pointsOut(state);
  const list = (p.sides || p.players).map((e) => {
    const made = gain(p, e.players || [e.id]);
    return { ...e, gain: out ? made : 0, score: out ? e.score : e.score - made };
  });
  return everyone(p.sides ? { sides: list } : { players: list });
}

/** How it ended, as a heading. Everyone playing together either all win or nobody does. */
export function overTitle(state) {
  const { players, sides, target, winners } = state.public;
  if (target) return !winners.length ? 'Not this time' : players.length > 2 ? 'Everyone wins' : 'You both win';
  return winnersTitle(state, sides ? sides.map((side) => side.players).filter((team) => winners.includes(team[0])) : winners.map((id) => [id]));
}
