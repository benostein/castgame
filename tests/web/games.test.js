// What the room and the TV count on from every game's pages, then each game's own sums and wording.
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { answersShown, revealed, roundResult, standings } from '../../web/games/countdown/common.js';
import { letterCount, ranked } from '../../web/games/sketchit/common.js';
import { SOUNDS } from '../../web/shared/sound.js';

const folder = new URL('../../web/games/', import.meta.url);
const games = readdirSync(folder, { withFileTypes: true }).filter((f) => f.isDirectory()).map((f) => f.name);

test('every game has its two pages and an icon', async () => {
  for (const id of games) {
    const [player, tv] = await Promise.all(['player', 'tv'].map((page) => import(new URL(`${id}/${page}.js`, folder))));
    assert.equal(typeof player.mount, 'function', id);
    assert.equal(typeof tv.mount, 'function', id);
    assert.equal(typeof tv.sounds, 'function', id);
    assert.ok(existsSync(new URL(`${id}/icon.svg`, folder)), id);
  }
});

/** The sounds between two views, checked to be ones there are. */
async function sounds(id, was, now) {
  const list = (await import(new URL(`${id}/tv.js`, folder))).sounds(was, now);
  for (const [name] of list) assert.ok(SOUNDS[name], `${id} plays "${name}"`);
  return list.map(([name]) => name);
}

test('games start, end and are won with the same sounds', async () => {
  assert.deepEqual(await sounds('crosstiles', null, { move: 0 }), ['start']);
  assert.deepEqual(await sounds('crosstiles', { move: 1 }, { move: 2, lastMove: { type: 'play', bonus: 0 } }), ['play', 'turn']);
  assert.deepEqual(await sounds('crosstiles', { move: 2 }, { move: 2 }), []);
  assert.deepEqual(await sounds('sketchit', { turn: 0, correct: [] }, { turn: 0, correct: [{}], phase: 'draw' }), ['good']);
  assert.deepEqual(await sounds('sketchit', { turn: 0 }, { over: true }), ['win']);
  assert.deepEqual(await sounds('tileheist', { phase: 'play', count: 1 }, { phase: 'play', count: 2, feed: [{ stolen: 0 }, { stolen: 2 }] }), ['good']);
  assert.deepEqual(await sounds('tileheist', { phase: 'play' }, { over: true }), ['end', 'win']);
  assert.deepEqual(await sounds('countdown', { index: 0, phase: 'pick' }, { index: 0, phase: 'think' }), ['start']);
});

/** Countdown, part-way through showing everyone's answers. */
const reveal = (age, more = {}) => ({
  you: 'a', clockOffset: 0, room: { players: [{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bob' }] },
  public: {
    phase: 'reveal', round: 'letters', time: 60_000, deadline: Date.now() + 60_000 - age,
    answers: [{ id: 'a', word: 'CAT', points: 0 }, { id: 'b', word: 'CATS', points: 4 }],
    players: [{ id: 'a', score: 10, gain: 0 }, { id: 'b', score: 12, gain: 4 }], ...more,
  },
});

test('Countdown keeps the points back until the TV has shown every answer', () => {
  assert.equal(answersShown(reveal(0)), 0);
  assert.equal(answersShown(reveal(1600)), 1);
  assert.equal(answersShown(reveal(5600)), 2);
  assert.equal(revealed(reveal(9000)), false);
  assert.deepEqual(standings(reveal(9000)).map((p) => [p.id, p.score]), [['a', 10], ['b', 8]]);
  assert.equal(revealed(reveal(10_600)), true);
  assert.deepEqual(standings(reveal(10_600)).map((p) => [p.id, p.score]), [['b', 12], ['a', 10]]);
  assert.equal(revealed(reveal(0, { deadline: null })), true, 'paused: nothing left to wait for');
});

test('Countdown says who won a round', () => {
  assert.equal(roundResult(reveal(0)), 'Bob gets 4');
  const both = [{ id: 'b', points: 3 }, { id: 'a', points: 3 }];
  assert.equal(roundResult(reveal(0, { answers: both })), 'You and Bob get 3');
  assert.equal(roundResult(reveal(0, { answers: [] })), 'Nobody answered');
});

test('Sketch It counts letters, not gaps', () => {
  assert.equal(letterCount("___ ____-_'_"), 9);
  assert.deepEqual(ranked({ players: [{ id: 'a', score: 1 }, { id: 'b', score: 5 }, { id: 'c', score: 5 }] }).map((p) => p.id), ['b', 'c', 'a']);
});
