// What the room and the TV count on from every game's pages, then each game's own sums and wording.
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { answersShown, revealed, roundResult, standings } from '../../web/games/countdown/common.js';
import { tilesLeft } from '../../web/games/crosstiles/board.js';
import { keepUnder, settle } from '../../web/games/crosstiles/zoom.js';
import { BOXES, HOLD_MS, isHighFive, thrown, turnsUntil } from '../../web/games/highfive/common.js';
import { letterCount } from '../../web/games/sketchit/common.js';
import { sidesTitle } from '../../web/games/tileheist/board.js';
import { arrange, hits, pitch, RATE, renderPart } from '../../web/shared/music.js';
import { loudest, SOUNDS } from '../../web/shared/sound.js';
import lobbyTune from '../../web/tv/tune.js';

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

test('a zoomed board stays under the fingers and never leaves a gap', () => {
  // 100 across in a space of 100, zoomed to twice that about a spot a quarter of the way along.
  assert.equal(keepUnder(0, 25, 25, 2), -25);
  assert.equal(keepUnder(0, 25, 35, 2), -15, 'the fingers moved 10 as well');
  assert.equal(settle(-25, 200, 100), -25);
  assert.equal(settle(10, 200, 100), 0);
  assert.equal(settle(-130, 200, 100), -100);
  assert.equal(settle(-25, 100, 160), 30, 'it fits, so it sits in the middle');
});

test('the tiles still to draw are counted in words', () => {
  assert.deepEqual([52, 1, 0].map((n) => tilesLeft(n).join(' ')), ['52 tiles left', '1 tile left', '0 tiles left']);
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
  assert.deepEqual(await sounds('crosstiles', { move: 1 }, { move: 2, lastMove: { type: 'timeout' } }), ['end', 'turn']);
  const lastMove = { type: 'play', bonus: 0 };
  assert.deepEqual(await sounds('crosstiles', { move: 2, lastMove }, { move: 3, lastMove, over: true }), ['win'], 'stopped by the host');
  const draw = { turn: 0, phase: 'draw', correct: [], feed: [], blanks: '___' };
  assert.deepEqual(await sounds('sketchit', null, { turn: 0, phase: 'choose' }), ['start']);
  assert.deepEqual(await sounds('sketchit', { turn: 0, phase: 'choose' }, draw), ['start']);
  assert.deepEqual(await sounds('sketchit', draw, { ...draw, strokes: [[0]] }), [], 'another line');
  assert.deepEqual(await sounds('sketchit', draw, { ...draw, feed: [{ id: 'a', text: 'cat' }] }), ['play']);
  assert.deepEqual(await sounds('sketchit', draw, { ...draw, blanks: '_a_' }), ['play']);
  assert.deepEqual(await sounds('sketchit', draw, { ...draw, correct: [{}] }), ['good']);
  assert.deepEqual(await sounds('sketchit', draw, { ...draw, correct: [{}], phase: 'reveal' }), ['good', 'end']);
  assert.deepEqual(await sounds('sketchit', { ...draw, phase: 'reveal' }, { turn: 1, phase: 'choose' }), ['turn']);
  assert.deepEqual(await sounds('sketchit', { turn: 0 }, { over: true }), ['win']);
  assert.deepEqual(await sounds('tileheist', { phase: 'play', count: 1 }, { phase: 'play', count: 2, feed: [{ stolen: 0 }, { stolen: 2 }] }), ['good']);
  assert.deepEqual(await sounds('tileheist', { phase: 'play' }, { over: true }), ['end', 'win']);
  assert.deepEqual(await sounds('countdown', null, { index: 0, phase: 'pick' }), ['start']);
  assert.deepEqual(await sounds('countdown', { index: 0, phase: 'reveal' }, { index: 1, phase: 'pick' }), ['turn']);
  assert.deepEqual(await sounds('countdown', { index: 0, phase: 'pick' }, { index: 0, phase: 'think' }), ['start']);
});

test('High Five is heard when the dice land and when a box is filled', async () => {
  const play = (was, now) => sounds('highfive', was, now);
  const rolled = { turn: 3, rolls: 1, dice: [1, 2, 3, 4, 6], kept: [] };
  const scored = { type: 'score', box: 'ones', points: 3, extra: 0, bonus: 0 };
  assert.deepEqual(await play(null, { turn: 0, rolls: 0 }), ['start']);
  assert.deepEqual(await play({ turn: 3, rolls: 0 }, rolled), ['roll5']);
  assert.deepEqual(await play(rolled, { ...rolled, kept: [1] }), ['keep']);
  assert.deepEqual(await play(rolled, { ...rolled }), [], 'something else about the room');
  assert.deepEqual(await play(rolled, { turn: 3, rolls: 2, dice: [4, 4, 4, 4, 4], kept: [0, 1] }), ['roll3', 'good']);
  const next = (last) => play(rolled, { turn: 4, rolls: 0, last: { ...scored, ...last } });
  assert.deepEqual(await next(), ['play']);
  assert.deepEqual(await next({ bonus: 35 }), ['good']);
  assert.deepEqual(await next({ box: 'five', points: 50 }), ['good']);
  assert.deepEqual(await next({ box: 'five', points: 0 }), ['play']);
  assert.deepEqual(await next({ type: 'timeout' }), ['end']);
  assert.deepEqual(await next({ type: 'skipped', box: null }), []);
  assert.deepEqual(await play(rolled, { ...rolled, rolls: 0, over: true }), ['win'], 'stopped by the host');
});

test("High Five's last box stays up before what's next", async () => {
  const { cues } = await import(new URL('highfive/tv.js', folder));
  const { resultAt } = await import(new URL('highfive/player.js', folder));
  const sides = [{ players: ['a'] }, { players: ['b'] }];
  const p = { sides, turn: 4, rolls: 0, last: { at: 1000 }, over: false };
  assert.deepEqual(cues(p), [['turn', 1000 + HOLD_MS]]);
  assert.deepEqual(cues({ ...p, rolls: 1 }), [], "whoever's next didn't wait");
  assert.deepEqual(cues({ ...p, turn: 0, last: null }), [], 'nobody has been yet');
  const over = { ...p, turn: 26, over: true };
  assert.deepEqual(cues(over), [['win', 1000 + HOLD_MS]]);
  assert.equal(resultAt(over), 1000 + HOLD_MS, 'phones say who won when the TV does');
  assert.deepEqual(cues({ ...p, over: true }), [], 'the host stopped it');
  assert.equal(resultAt({ ...p, over: true }), 0);
});

test('High Five knows which dice were thrown', () => {
  assert.equal(BOXES.length, 13);
  assert.deepEqual(thrown({ dice: [1, 2, 3, 4, 5], kept: [1, 3] }), [0, 2, 4]);
  assert.equal(isHighFive([2, 2, 2, 2, 2]), true);
  assert.equal(isHighFive([2, 2, 2, 2, 3]), false);
  assert.equal(isHighFive([]), false);
});

test('High Five knows how long until your turn', () => {
  const alone = { turn: 4, sides: [{ players: ['a'] }, { players: ['b'] }, { players: ['c'] }] };
  assert.deepEqual(['b', 'c', 'a'].map((id) => turnsUntil(alone, id)), [0, 1, 2]);
  // a, d, b, d, c, d, a...
  const teams = { turn: 1, sides: [{ players: ['a', 'b', 'c'] }, { players: ['d'] }] };
  assert.deepEqual(['d', 'b', 'c', 'a'].map((id) => turnsUntil(teams, id)), [0, 1, 3, 5]);
  assert.equal(turnsUntil({ ...alone, turn: 38 }, 'a'), null, "they've had their last");
});

test('Countdown can be heard turning things over', async () => {
  const { cues } = await import(new URL('countdown/tv.js', folder));
  const heard = (p) => cues(p).map(([name, at]) => [name, at - (p.deadline - p.time)]);
  const shown = reveal(0).public;
  assert.deepEqual(heard(shown), [['play', 1500], ['play', 5500], ['good', 10_500]]);
  assert.deepEqual(heard({ ...shown, answers: [{ points: 0 }] }), [['play', 1500]], 'nobody scored');
  assert.deepEqual(heard({ ...shown, round: 'conundrum' }), []);
  assert.deepEqual(cues({ ...shown, deadline: null }), [], 'paused');
  const deal = heard({ phase: 'deal', time: 7000, deadline: Date.now(), numbers: [1, 2, 3, 4, 5, 6] });
  assert.deepEqual(deal.map(([name]) => name), [...Array(6).fill('play'), 'good']);
});

const tuneOf = async (id) => (await import(new URL(`${id}/tune.js`, folder))).default;
const beats = (tune, parts) => parts.reduce((sum, name) => sum + tune.parts[name].beats, 0);

test('music only plays while the clock is running', async () => {
  for (const [id, phase] of [['countdown', 'think'], ['sketchit', 'draw'], ['tileheist', 'play']]) {
    const { music } = await import(new URL(`${id}/tv.js`, folder));
    assert.equal(music({ phase, paused: false }).on, true, id);
    assert.equal(music({ phase, paused: true }).on, false, id);
    assert.equal(music({ phase: 'reveal', paused: false }).on, false, id);
  }
  const { music } = await import(new URL('crosstiles/tv.js', folder));
  assert.equal(music({ timer: 60, deadline: 1, paused: false }).on, true);
  assert.equal(music({ timer: 60, deadline: null, paused: true }).on, false);
  assert.equal(music({ timer: 0, deadline: null, paused: false }), null, 'turns aren\'t timed');
  const five = await import(new URL('highfive/tv.js', folder));
  assert.equal(five.music({ timer: 45, deadline: 1, paused: false }).on, true);
  assert.equal(five.music({ timer: 45, deadline: null, paused: true }).on, false);
  assert.equal(five.music({ timer: 0, deadline: null, paused: false }), null, 'turns aren\'t timed');
});

test('tunes that end with the clock fill it exactly, at close to their own speed', async () => {
  for (const [id, lengths] of [['countdown', [30, 45, 60]], ['sketchit', [60, 80, 120]], ['tileheist', [120, 180, 300]]]) {
    const tune = await tuneOf(id);
    for (const seconds of lengths) {
      const { parts, beat } = arrange(tune, seconds);
      assert.ok(Math.abs(beats(tune, parts) * beat - seconds) < 0.001, `${id} ${seconds}`);
      assert.ok(Math.abs(beat / tune.beat - 1) < 0.03, `${id} at ${seconds}s runs at ${beat / tune.beat}`);
    }
  }
});

test('every note in every tune can be played, in its own part and under the winner', async () => {
  const winner = 10 ** (SOUNDS.win.level / 20);
  for (const tune of [lobbyTune, ...await Promise.all(['countdown', 'crosstiles', 'highfive', 'sketchit', 'tileheist'].map(tuneOf))]) {
    for (const [name, { beats: long, lines }] of Object.entries(tune.parts)) {
      for (const line of lines) {
        for (const [at, note] of hits(line, long)) {
          assert.ok(at >= 0 && at < long, `${name} ${line[0]} at ${at}`);
          if (note) assert.ok(pitch(note) > 20 && pitch(note) < RATE / 4, `${name} ${note}`);
        }
      }
      const samples = renderPart(tune, name, tune.beat);
      assert.ok(samples.every(Number.isFinite), name);
      const level = loudest(samples, RATE);
      assert.ok(level > 0.01 && level < winner * 1.1, `${name} is at ${20 * Math.log10(level)} dB`);
    }
  }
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
});

test('Tile Heist says which side won, whether or not it\'s a team', () => {
  const people = [['a', 'Ann'], ['b', 'Bob'], ['c', 'Cy'], ['d', 'Di']].map(([id, name]) => ({ id, name }));
  const title = (you, winners, ...sides) => sidesTitle({ you, room: { players: people }, public: { winners, sides: sides.map((players) => ({ players })) } });
  assert.equal(title(null, [0], ['a'], ['b']), 'Ann wins');
  assert.equal(title('a', [0], ['a'], ['b']), 'You win');
  assert.equal(title(null, [1], ['a', 'c'], ['b', 'd']), 'Bob & Di win');
  assert.equal(title('d', [0, 1], ['a', 'c'], ['b', 'd']), 'You & Bob and Ann & Cy tie');
  assert.equal(title('a', [], ['a'], ['b']), 'Nobody scored');
});
