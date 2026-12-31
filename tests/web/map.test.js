import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { closeUp, goneAlong, GOING_MS, leanings } from '../../web/shared/map/wall.js';
import { across, HEIGHT, onMap, placeAt, wayTo, WIDTH } from '../../web/shared/map/projection.js';
import { COUNTRIES, LINES } from '../../web/shared/map/world.js';

/** The points along line `n`, which goes backwards if it's ~n. */
function points(n) {
  let [x, y, ...steps] = LINES[n < 0 ? ~n : n];
  const out = [[x, y]];
  for (let i = 0; i < steps.length; i += 2) out.push([x += steps[i], y += steps[i + 1]]);
  return n < 0 ? out.reverse() : out;
}

/** Which countries a place is in, by the map. */
function countriesAt(place) {
  const { x, y } = onMap(place);
  return COUNTRIES.filter(([, shapes]) => {
    let inside = false;
    for (const shape of shapes) {
      const ring = shape.flatMap(points);
      ring.forEach(([x1, y1], i) => {
        const [x2, y2] = ring[(i + 1) % ring.length];
        if ((y1 > y) !== (y2 > y) && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) inside = !inside;
      });
    }
    return inside;
  }).map(([name]) => name);
}

test('a place on the map is the same place when you tap it', () => {
  for (const place of [[-0.13, 51.51], [151.21, -33.87], [-157.86, 21.31], [179.9, -16.8], [-179.9, 66], [15.6, 78.2]]) {
    const at = onMap(place);
    assert.ok(at.x >= 0 && at.x < WIDTH && at.y > 0 && at.y < HEIGHT, `${place} is on the map`);
    placeAt(at).forEach((n, i) => assert.ok(Math.abs(n - place[i]) < 1e-6, `${place} came back as ${placeAt(at)}`));
  }
});

test('the engine and the pages put places in the same spot', () => {
  for (const { place, at: [x, y], across: [km, far] } of JSON.parse(readFileSync(new URL('../shared/map.json', import.meta.url)))) {
    const at = onMap(place);
    assert.ok(Math.abs(at.x - x) < 0.1 && Math.abs(at.y - y) < 0.1, `${place} is at ${at.x}, ${at.y}`);
    assert.ok(Math.abs(across(km, place) - far) < 0.1, `${km} km at ${place}`);
  }
});

test('pins that would hide each other lean apart, and the rest stand up straight', () => {
  const lean = (xs) => leanings(xs.map((x) => ({ x, y: 0 })), 10);
  assert.deepEqual(lean([0, 50, 100]), [0, 0, 0]);
  assert.deepEqual(lean([4, 0, 90]), [24, -24, 0], 'the one on the left leans left');
  assert.deepEqual(lean([0, 9, 18]), [-48, 0, 48], 'near one that is near another');
  const crowd = lean(Array(8).fill(0));
  assert.ok(Math.max(...crowd) <= 70 && new Set(crowd).size === 8);
});

test('the TV moves in as far as it can without losing anything or running off the map', () => {
  const whole = { x: 0, y: 0, width: 1000 };
  const seen = (box) => closeUp(box, whole, 1000, 665);
  const on = (view, x) => view.x + (x / WIDTH) * view.width;
  const near = seen({ left: 4800, right: 5400, top: 2900, bottom: 3300 });
  assert.equal(Math.round(near.width), 6000);
  assert.ok(on(near, 4800) > 0 && on(near, 5400) < 1000);
  assert.equal(seen({ left: 100, right: 300, top: 100, bottom: 300 }).x, 0, 'up in the corner');
  assert.equal(seen({ left: 0, right: WIDTH, top: 0, bottom: HEIGHT }).width, 1000, 'all of it');
});

test('the coasts are where the pages put places', () => {
  const inland = {
    'United Kingdom': [-1.5, 52.5], France: [2.35, 48.86], Brazil: [-47.9, -15.8], Australia: [133.9, -23.7], Kenya: [36.8, -1.3],
    'United States': [-104.9, 39.7], Japan: [138.2, 36.2], Lesotho: [28.2, -29.5], 'South Africa': [26.2, -29.1],
  };
  for (const [name, place] of Object.entries(inland)) assert.deepEqual(countriesAt(place), [name]);
  // Either side of the date line, which is all the one country.
  assert.deepEqual(countriesAt([177, 66]), ['Russia']);
  assert.deepEqual(countriesAt([-176, 67]), ['Russia']);
  assert.deepEqual(countriesAt([-30, 40]), [], 'the middle of the Atlantic');
});

test('disputed borders go the way the UN has them', () => {
  assert.deepEqual(countriesAt([34.1, 45.2]), ['Ukraine'], 'Crimea');
  assert.deepEqual(countriesAt([-13, 26]), ['Western Sahara']);
  assert.deepEqual(countriesAt([-9.6, 30.2]), ['Morocco']);
  assert.deepEqual(countriesAt([33.4, 35.25]), ['Cyprus'], 'the north of it');
  assert.deepEqual(countriesAt([44.6, 9.6]), ['Somalia'], 'Hargeisa');
});

test('a circle round a place is a circle on the map', () => {
  for (const [lon, lat] of [[3.4, 6.5], [10.75, 59.91], [151.21, -33.87]]) {
    const [at, north, east] = [[lon, lat], [lon, lat + 1], [lon + 1 / Math.cos((lat * Math.PI) / 180), lat]].map(onMap);
    const [up, along] = [at.y - north.y, east.x - at.x];
    assert.ok(Math.abs(up / along - 1) < 0.03, `${up} up and ${along} along`);
    // A degree north is about 111 km.
    assert.ok(Math.abs(up / across(111.2, [lon, lat]) - 1) < 0.03);
  }
});

test('nothing on the map is too small to draw', () => {
  for (const [name, shapes] of COUNTRIES) {
    for (const shape of shapes) {
      for (const n of shape) assert.ok(points(n).length > 1, name);
      if (shape.length === 1) assert.ok(new Set(points(shape[0]).map(String)).size > 2, name);
    }
  }
});

test('every shape on the map closes up', () => {
  for (const [name, shapes] of COUNTRIES) {
    for (const shape of shapes) {
      shape.forEach((n, i) => {
        assert.deepEqual(points(n).at(-1), points(shape[(i + 1) % shape.length])[0], name);
      });
    }
  }
});

test('the shortest way bends north on the map, and the nearer end is got to first', () => {
  const [london, vancouver] = [[-0.13, 51.51], [-123.12, 49.28]];
  const way = wayTo(london, vancouver);
  for (const [end, at] of [[way[0], london], [way[way.length - 1], vancouver]]) {
    const { x, y } = onMap(at);
    assert.ok(Math.hypot(end.x - x, end.y - y) < 0.01);
  }
  const top = placeAt(way.reduce((a, b) => (b.y < a.y ? b : a)));
  assert.ok(top[1] > 65 && top[1] < 75, `goes as far north as ${top[1]}`);
  assert.deepEqual(goneAlong([1000, 4000], 0), [0, 0]);
  const [near, far] = goneAlong([1000, 4000], GOING_MS / 2);
  assert.ok(near === 1 && far === 0.5, `${near} and ${far}`);
  assert.deepEqual(goneAlong([1000, 4000], Infinity), [1, 1]);
});
