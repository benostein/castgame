// Run with: node --test "tests/web/*.test.js"
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { work } from '../../web/games/countdown/sums.js';
import { addTo, meldOf, swapInto } from '../../web/games/rummy/melds.js';
import { formatTime, secondsLeft } from '../../web/shared/client.js';
import { decode, encode, MAX_STROKE_MS, simplify } from '../../web/shared/sketch/sketch.js';
import { render, SOUNDS } from '../../web/shared/sound.js';
import { isHost, isPlaying, lastGameLine, listNames, namesFor, nextRoundLabel, playerOf, points, ranked, resultTitle, whoWon } from '../../web/shared/ui.js';

// The same examples go through the engine, in SameOnThePagesTest.kt.
const examples = (name) => JSON.parse(readFileSync(new URL(`../shared/${name}`, import.meta.url)));

test('sums come out the same as in the engine', () => {
  for (const [x, op, y, result] of examples('sums.json')) {
    const { value, problem } = work(x, op, y);
    assert.equal(value ?? null, result, `${x} ${op} ${y}`);
    assert.equal(Boolean(problem), result === null, 'says why when it is not allowed');
  }
});

test('strokes are sent the way the engine reads them', () => {
  for (const { why, points, colour, size, ms, stroke } of examples('strokes.json')) {
    assert.deepEqual(encode(points, colour, size, ms), stroke, why);
    assert.ok(decode(stroke).ms <= MAX_STROKE_MS);
  }
  assert.deepEqual(decode([3, 2, 250, 100, 100, 5, -3]).points, [[100, 100], [105, 97]]);
});

test('simplifying a line keeps its shape and drops the rest', () => {
  assert.deepEqual(simplify([[0, 0], [5, 0], [10, 0]], 1), [[0, 0], [10, 0]]);
  assert.deepEqual(simplify([[0, 0], [5, 8], [10, 0]], 1), [[0, 0], [5, 8], [10, 0]]);
});

test('no text on the TV is too small to read from the sofa', () => {
  const web = new URL('../../web/', import.meta.url);
  const games = readdirSync(new URL('games/', web)).map((id) => `games/${id}/${id}.css`);
  const css = Object.fromEntries(['tv/tv.css', ...games].map((file) => [file, readFileSync(new URL(file, web), 'utf8')]));
  const smallest = Number(css['tv/tv.css'].match(/--tv-small: ([\d.]+)vh/)[1]);
  assert.ok(smallest >= 3.4);
  // Only the TV is sized in vh.
  for (const [file, text] of Object.entries(css)) {
    for (const [rule, size] of text.matchAll(/(?:font-size|--tv-\w+): ([\d.]+)vh/g)) assert.ok(Number(size) >= smallest, `${rule} in ${file}`);
  }
});

test('names and results read as sentences', () => {
  assert.equal(listNames(['Ann', 'Bob', 'Cy']), 'Ann, Bob and Cy');
  assert.equal(resultTitle([]), 'Nobody scored');
  assert.equal(resultTitle(['Ann']), 'Ann wins');
  assert.equal(resultTitle(['You']), 'You win');
  assert.equal(resultTitle(['You', 'Ann']), 'You and Ann tie');
  const room = { players: [{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bob' }], last: { game: 'Crosstiles', winners: ['a', 'b'] } };
  assert.equal(lastGameLine(room, 'b'), 'Last game: you and Ann won Crosstiles');
  assert.equal(lastGameLine({ players: [] }), '');
});

test('people and scores', () => {
  const state = { you: 'b', room: { players: [{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bob' }] } };
  assert.deepEqual(namesFor(state, ['a', 'b']), ['You', 'Ann']);
  assert.equal(playerOf(state, 'gone').name, 'Someone', 'they may have been removed from the room');
  const scores = [{ id: 'a', score: 1 }, { id: 'b', score: 5 }, { id: 'c', score: 5 }];
  assert.deepEqual(ranked(scores).map((p) => [p.id, p.i]), [['b', 1], ['c', 2], ['a', 0]], 'ties keep their order');
  assert.equal(points(-8), '\u22128');
});

test('times', () => {
  assert.equal(formatTime(75), '1:15');
  assert.equal(formatTime(5), '0:05');
  assert.equal(secondsLeft(Date.now() - 1000, 0), 0);
  // This device's clock is a minute behind the host's.
  assert.equal(secondsLeft(Date.now() + 90_000, 60_000), 30);
});

test('every sound is audible and never clips', () => {
  for (const name of Object.keys(SOUNDS)) {
    let peak = 0;
    for (const v of render(name, 8000)) {
      assert.ok(Number.isFinite(v), name);
      peak = Math.max(peak, Math.abs(v));
    }
    assert.ok(peak > 0.01 && peak < 1, `${name} peaks at ${peak}`);
  }
});

test('people who played together are told what they got, not that they won', () => {
  const state = { you: 'b', room: { players: [{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bob' }] }, public: { winners: [] } };
  const together = (score) => whoWon(state, [{ players: ['a', 'b'], score }]);
  assert.deepEqual([together(9), together(1), together(-2)], ['You & Ann got 9 points', 'You & Ann got 1 point', 'You & Ann got −2 points']);
  assert.equal(whoWon(state, [{ id: 'a', score: 0 }, { id: 'b', score: 0 }]), 'Nobody scored');
});

test('melds match the engine', () => {
  const cards = (text) => text.split(' ').filter(Boolean);
  for (const example of examples('melds.json')) {
    const result = example.of ? meldOf(cards(example.of))
      : example.add ? addTo(cards(example.add), cards(example.cards)) : swapInto(cards(example.swap), example.cards);
    assert.deepEqual(result, example.gives && cards(example.gives), JSON.stringify(example));
  }
});

test('who is reading, and what comes after a round', () => {
  const state = (you, more) => ({ you, clockOffset: 0, room: { players: [{ id: 'a', host: true }, { id: 'b' }, { id: 'c' }] }, public: { players: [{ id: 'a' }, { id: 'b' }], index: 0, rounds: 2, ...more } });
  assert.deepEqual(['a', 'b', 'c'].map((id) => [isPlaying(state(id)), isHost(state(id))]), [[true, true], [true, false], [false, false]]);
  assert.equal(nextRoundLabel(state('a')), 'Next round');
  assert.equal(nextRoundLabel(state('a', { index: 1, deadline: Date.now() + 8900 })), 'See who won (9)');
});
