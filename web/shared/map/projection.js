// Where places go on the map. It's Mercator, so countries are the shape people know them by and a circle round
// a place is still a circle. It's WIDTH units across, from just west of Alaska all the way round.
// tools/build_world.py puts the coasts in the same places, so change both together. A place is [longitude,
// latitude], in degrees.

export const WIDTH = 10_000;
const WEST = -168.5;
const NORTH = 84;
const SOUTH = -57;

const RAD = Math.PI / 180;
const A_RADIAN = WIDTH / (2 * Math.PI);
const EARTH = 6371;   // km
const up = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2));
const down = (lat) => (up(NORTH) - up(lat)) * A_RADIAN;

export const HEIGHT = down(SOUTH);

/** A place -> {x, y} on the map. */
export const onMap = ([lon, lat]) => ({
  x: ((((lon - WEST) % 360) + 360) % 360) / 360 * WIDTH,
  y: down(lat),
});

/**
 * How far `km` goes on the map, starting from a place. The map stretches as it goes north, so a long way isn't
 * the same in every direction. This goes by how it is at the place, so circles round it have it in the middle.
 */
export const across = (km, [, lat]) => (km / EARTH / Math.cos(lat * RAD)) * A_RADIAN;

/** {x, y} on the map -> the place that's there. */
export const placeAt = ({ x, y }) => [
  ((x / WIDTH) * 360 + WEST + 540) % 360 - 180,
  (Math.atan(Math.exp(up(NORTH) - y / A_RADIAN)) * 2) / RAD - 90,
];
