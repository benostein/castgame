// What the room and the TV count on from every game's pages, then each game's own sums and wording.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { answersShown, revealed, roundResult, standings } from '../../web/games/countdown/common.js';
import { tilesLeft } from '../../web/games/crosstiles/board.js';
import { fits } from '../../web/games/rummy/cards.js';
import { arrangeHands, arrangeTable, folded } from '../../web/games/rummy/tv.js';
import { keepUnder, settle } from '../../web/shared/zoom.js';
import * as quiz from '../../web/games/quiz/common.js';
import { tuneFrom } from '../../web/games/quiz/theme.js';
import { tapped } from '../../web/games/quiz/sorting.js';
import { lanes } from '../../web/games/quiz/timeline.js';
import { shuffled } from '../../web/games/quiz/uncover.js';
import { dialColour, dialView, onMark, standings as harmonyScores, ZONES } from '../../web/games/harmony/common.js';
import { spread, turnedTo, zoneAt } from '../../web/games/harmony/dial.js';
import { fits as begins } from '../../web/games/headstart/common.js';
import * as nod from '../../web/games/oddoneout/common.js';
import * as mistitled from '../../web/games/mistitled/common.js';
import { BOXES, HOLD_MS, isHighFive, thrown, turnsUntil } from '../../web/games/highfive/common.js';
import { whoWon } from '../../web/shared/ui.js';
import { COLOURS, INK, layout } from '../../web/games/doubletake/card.js';
import { PICTURES } from '../../web/games/doubletake/pictures.js';
import { letterCount } from '../../web/games/sketchit/common.js';
import * as threads from '../../web/games/threads/common.js';
import { squares } from '../../web/shared/trace.js';
import { sidesTitle } from '../../web/games/tileheist/board.js';
import { apart } from '../../web/games/saynomore/common.js';
import { gains, tally, whatHappened } from '../../web/games/tonguetied/common.js';
import { arrange, hits, mix, perform, pitch, RATE, renderPart } from '../../web/shared/music.js';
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

test('a phone knows which answers begin with the letter', () => {
  const examples = JSON.parse(readFileSync(new URL('../shared/starts.json', import.meta.url)));
  for (const { text, letter, fits } of examples) assert.equal(begins(text, letter), fits, `${text}, ${letter}`);
});

test('the TV says who was bluffing a step at a time, and phones say how it went', () => {
  const at = (age, more) => nod.unmasked({ public: { time: 8500, left: 8500 - age, bluffer: 'a', ...more } });
  assert.deepEqual([0, 1000, 4000, 6000].map((age) => at(age, { accused: 'b' })), [0, 1, 2, 3]);
  assert.deepEqual([0, 1000, 4000].map((age) => at(age, { accused: 'a' })), [0, 1, 3], "it's over once they're caught");
  assert.equal(at(4000), 2, 'a tie');
  assert.equal(nod.outcome({ bluffer: 'a', accused: 'b' }, 'Ann'), 'Ann got away with it');
  assert.equal(nod.outcome({ bluffer: 'a', accused: 'a', guess: 2, secret: 2 }, 'You'), 'Caught, but you knew the word');
  assert.equal(nod.outcome({ bluffer: 'a', accused: 'a', secret: 2 }, 'You'), "Caught, and you didn't know the word");
  assert.deepEqual(nod.speakers({ index: 4, players: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] }), ['b', 'c', 'a']);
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
  const title = { phase: 'title', lap: 0, at: 0, ready: [] };
  assert.deepEqual(await sounds('mistitled', null, { phase: 'draw', lap: 0, at: 0, ready: [] }), ['start']);
  assert.deepEqual(await sounds('mistitled', title, { ...title, ready: ['a'] }), ['play']);
  assert.deepEqual(await sounds('mistitled', title, { ...title, phase: 'vote' }), ['start']);
  assert.deepEqual(await sounds('mistitled', { ...title, phase: 'vote' }, { ...title, phase: 'reveal' }), ['end']);
  assert.deepEqual(await sounds('mistitled', { ...title, phase: 'reveal' }, { ...title, at: 1 }), ['start']);
  assert.deepEqual(await sounds('mistitled', title, { over: true }), ['win']);
  const write = { phase: 'write', index: 0, ready: [] };
  assert.deepEqual(await sounds('looselydefined', null, write), ['start']);
  assert.deepEqual(await sounds('looselydefined', write, { ...write, ready: ['a'] }), ['play']);
  assert.deepEqual(await sounds('looselydefined', { ...write, phase: 'vote' }, { ...write, phase: 'reveal' }), ['end']);
  assert.deepEqual(await sounds('looselydefined', { ...write, phase: 'reveal' }, { ...write, index: 1 }), ['start']);
  assert.deepEqual(await sounds('looselydefined', write, { over: true }), ['win']);
  const list = { phase: 'write', index: 0, ready: [] };
  const looking = { phase: 'check', index: 0, at: 0, answers: [{ verdict: 'counts' }] };
  const voting = { ...looking, phase: 'vote', ready: ['b'] };
  assert.deepEqual(await sounds('headstart', null, { phase: 'deal', index: 0 }), ['start']);
  assert.deepEqual(await sounds('headstart', { phase: 'deal', index: 0 }, list), ['start']);
  assert.deepEqual(await sounds('headstart', list, { ...list, ready: ['a'] }), ['play']);
  assert.deepEqual(await sounds('headstart', list, looking), ['end']);
  assert.deepEqual(await sounds('headstart', looking, { ...looking, at: 1 }), ['play']);
  assert.deepEqual(await sounds('headstart', looking, voting), ['good']);
  assert.deepEqual(await sounds('headstart', voting, { ...voting, ready: ['b', 'c'] }), ['play']);
  assert.deepEqual(await sounds('headstart', voting, { ...looking, answers: [{ verdict: 'out' }] }), ['wrong']);
  assert.deepEqual(await sounds('headstart', voting, looking), ['play'], 'it stands');
  assert.deepEqual(await sounds('headstart', looking, { over: true }), ['win']);
  const look = { phase: 'look', index: 0, ready: [] };
  const go = { phase: 'clue', index: 0, said: 1 };
  const argue = { phase: 'vote', index: 0, ready: [] };
  assert.deepEqual(await sounds('oddoneout', null, look), ['start']);
  assert.deepEqual(await sounds('oddoneout', look, { ...look, ready: ['a'] }), ['play']);
  assert.deepEqual(await sounds('oddoneout', look, go), ['turn']);
  assert.deepEqual(await sounds('oddoneout', go, { ...go, said: 2 }), ['turn']);
  assert.deepEqual(await sounds('oddoneout', go, argue), ['good']);
  assert.deepEqual(await sounds('oddoneout', argue, { ...argue, ready: ['a'] }), ['play']);
  assert.deepEqual(await sounds('oddoneout', argue, { phase: 'unmask' }), [], 'see cues');
  assert.deepEqual(await sounds('oddoneout', { phase: 'unmask' }, { phase: 'guess' }), ['turn']);
  assert.deepEqual(await sounds('oddoneout', { phase: 'guess' }, { phase: 'result', guess: 3, secret: 3 }), ['good']);
  assert.deepEqual(await sounds('oddoneout', { phase: 'guess' }, { phase: 'result', secret: 3 }), ['wrong']);
  assert.deepEqual(await sounds('oddoneout', { phase: 'result' }, { over: true }), ['win']);
  const think = { phase: 'think', n: 1, ready: [] };
  const asking = { phase: 'ask', n: 1, caught: [] };
  const picked = { ...asking, phase: 'turn' };
  assert.deepEqual(await sounds('bitsus', null, think), ['start']);
  assert.deepEqual(await sounds('bitsus', think, { ...think, ready: ['a'] }), [], 'it could be a clue');
  assert.deepEqual(await sounds('bitsus', { ...think, ready: ['a'] }, { ...think, n: 2 }), ['start'], 'another question');
  assert.deepEqual(await sounds('bitsus', think, asking), ['end']);
  assert.deepEqual(await sounds('bitsus', asking, picked), ['play']);
  assert.deepEqual(await sounds('bitsus', picked, { ...asking, caught: ['a'] }), ['good']);
  assert.deepEqual(await sounds('bitsus', picked, { ...asking, phase: 'result', fooled: false }), ['good'], 'all of them');
  assert.deepEqual(await sounds('bitsus', picked, { ...asking, phase: 'result', fooled: true }), ['wrong']);
  assert.deepEqual(await sounds('bitsus', asking, { ...asking, phase: 'result', fooled: false }), ['end'], 'they stopped');
  assert.deepEqual(await sounds('bitsus', asking, { over: true }), ['win']);
  const board = { phase: 'givers', turn: 0, side: 0, givers: [null, null], turned: [], owners: [0, 1, -1, -2], winners: [], trapped: null };
  const thinking = { ...board, phase: 'clue', givers: ['a', 'b'] };
  const asked = { ...thinking, phase: 'guess' };
  assert.deepEqual(await sounds('saynomore', null, board), ['start']);
  assert.deepEqual(await sounds('saynomore', board, { ...board, givers: ['a', null] }), ['play']);
  assert.deepEqual(await sounds('saynomore', { ...board, givers: ['a', null] }, thinking), ['turn']);
  assert.deepEqual(await sounds('saynomore', thinking, asked), ['turn'], 'the clue is there');
  assert.deepEqual(await sounds('saynomore', asked, { ...asked, picks: { c: 1 } }), [], 'only a suggestion');
  assert.deepEqual(await sounds('saynomore', asked, { ...asked, turned: [0] }), ['good']);
  assert.deepEqual(await sounds('saynomore', asked, { ...thinking, turn: 1, side: 1, turned: [0] }), ['good'], 'their last guess, and it was right');
  assert.deepEqual(await sounds('saynomore', asked, { ...thinking, turn: 1, side: 1, turned: [1] }), ['wrong']);
  assert.deepEqual(await sounds('saynomore', asked, { ...thinking, turn: 1, side: 1 }), ['turn'], 'they stopped');
  assert.deepEqual(await sounds('saynomore', asked, { ...thinking, turn: 1, side: 1, ranOut: true }), ['end', 'turn']);
  assert.deepEqual(await sounds('saynomore', asked, { ...asked, over: true, turned: [3], trapped: 0, winners: ['b'] }), ['wrong', 'win']);
  assert.deepEqual(await sounds('saynomore', asked, { ...asked, over: true, turned: [3], trapped: 0, target: 9 }), ['wrong'], 'nobody wins');
  assert.deepEqual(await sounds('saynomore', asked, { ...asked, over: true, turned: [0], winners: ['a'] }), ['win']);
  assert.deepEqual(await sounds('saynomore', asked, { ...asked, over: true, target: 9 }), ['end'], 'out of clues');
  assert.deepEqual(await sounds('tileheist', { phase: 'play', count: 1 }, { phase: 'play', count: 2, feed: [{ stolen: 0 }, { stolen: 2 }] }), ['good']);
  assert.deepEqual(await sounds('tileheist', { phase: 'play' }, { over: true }), ['end', 'win']);
  const hunt = { phase: 'play', index: 0, sides: [{ count: 1 }, { count: 0 }] };
  assert.deepEqual(await sounds('threads', null, { ...hunt, phase: 'ready' }), [], 'the ticks count down to the letters');
  assert.deepEqual(await sounds('threads', { ...hunt, phase: 'ready' }, hunt), ['start']);
  assert.deepEqual(await sounds('threads', hunt, { ...hunt, sides: [{ count: 1 }, { count: 1 }] }), ['play']);
  assert.deepEqual(await sounds('threads', hunt, { ...hunt, phase: 'reveal' }), ['end']);
  assert.deepEqual(await sounds('threads', { ...hunt, phase: 'reveal' }, { over: true }), ['win']);
  const cards = { index: 0, phase: 'play', move: 3, melds: [['a']], lastMove: { type: 'pack' } };
  assert.deepEqual(await sounds('rummy', null, cards), ['start']);
  assert.deepEqual(await sounds('rummy', { ...cards, lastMove: null }, cards), [], 'one off the pack');
  assert.deepEqual(await sounds('rummy', { ...cards, lastMove: null }, { ...cards, lastMove: { type: 'pile' } }), ['play'], 'one off the pile');
  assert.deepEqual(await sounds('rummy', cards, { ...cards, melds: [['a'], ['b']] }), ['good']);
  assert.deepEqual(await sounds('rummy', cards, { ...cards, melds: [['a', 'b']] }), ['play']);
  assert.deepEqual(await sounds('rummy', cards, { ...cards, move: 4, lastMove: { type: 'discard' } }), ['play', 'turn']);
  assert.deepEqual(await sounds('rummy', cards, { ...cards, move: 4, lastMove: { type: 'timeout' } }), ['end', 'turn']);
  assert.deepEqual(await sounds('rummy', cards, { ...cards, move: 4, phase: 'reveal', out: 'a' }), ['good']);
  assert.deepEqual(await sounds('rummy', cards, { ...cards, move: 4, phase: 'reveal', out: null }), ['end'], 'the pack ran out');
  assert.deepEqual(await sounds('rummy', { ...cards, phase: 'reveal' }, { ...cards, index: 1 }), ['turn']);
  assert.deepEqual(await sounds('rummy', { ...cards, phase: 'reveal' }, { ...cards, phase: 'over', over: true }), ['win']);
  assert.deepEqual(await sounds('countdown', null, { index: 0, phase: 'pick' }), ['start']);
  assert.deepEqual(await sounds('countdown', { index: 0, phase: 'reveal' }, { index: 1, phase: 'pick' }), ['turn']);
  assert.deepEqual(await sounds('countdown', { index: 0, phase: 'pick' }, { index: 0, phase: 'think' }), ['start']);
  const guess = { turn: 0, phase: 'guess', ready: [] };
  assert.deepEqual(await sounds('harmony', null, { turn: 0, phase: 'write', ready: [] }), ['start']);
  assert.deepEqual(await sounds('harmony', { turn: 0, phase: 'write', ready: ['a', 'b'] }, guess), ['start']);
  assert.deepEqual(await sounds('harmony', guess, { ...guess, ready: ['a'] }), ['play']);
  assert.deepEqual(await sounds('harmony', guess, { ...guess }), [], 'someone moved a pin');
  assert.deepEqual(await sounds('harmony', guess, { turn: 0, phase: 'reveal' }), ['end']);
  assert.deepEqual(await sounds('harmony', { turn: 0, phase: 'reveal' }, { ...guess, turn: 1 }), ['start']);
  assert.deepEqual(await sounds('harmony', { turn: 0, phase: 'reveal' }, { over: true }), ['win']);
  assert.deepEqual(await sounds('harmony', { turn: 3, phase: 'reveal' }, { over: true, target: 24, winners: ['a', 'b'] }), ['win']);
  assert.deepEqual(await sounds('harmony', { turn: 3, phase: 'reveal' }, { over: true, target: 24, winners: [] }), ['end'], 'they did not get there');
  const ready = { turn: 0, phase: 'ready', cards: [] };
  const talk = { ...ready, phase: 'describe' };
  const after = (...hows) => ({ ...talk, cards: hows.map((how) => ({ how })) });
  assert.deepEqual(await sounds('tonguetied', null, ready), ['start']);
  assert.deepEqual(await sounds('tonguetied', ready, talk), ['start']);
  assert.deepEqual(await sounds('tonguetied', talk, after('got')), ['good']);
  assert.deepEqual(await sounds('tonguetied', after('got'), after('got', 'buzzed')), ['wrong']);
  assert.deepEqual(await sounds('tonguetied', talk, after('passed')), ['play']);
  // The next person's up straight away, with the turn that's just ended still showing.
  const next = (...hows) => ({ ...ready, turn: 1, last: after(...hows) });
  assert.deepEqual(await sounds('tonguetied', talk, next('unsolved')), ['end']);
  assert.deepEqual(await sounds('tonguetied', talk, next('got')), ['good', 'end'], 'on the buzzer');
  assert.deepEqual(await sounds('tonguetied', talk, { ...next('got'), turn: 0, phase: 'recap' }), ['good', 'end'], 'the last turn');
  assert.deepEqual(await sounds('tonguetied', next('buzzed'), next('unsolved')), [], 'put right');
  assert.deepEqual(await sounds('tonguetied', next('got'), { ...next('got'), turn: 2 }), ['turn'], 'they were skipped');
  assert.deepEqual(await sounds('tonguetied', talk, { over: true }), ['win']);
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

test('Double Take is heard when a card turns up, is taken or goes', async () => {
  const find = { phase: 'find', turned: 1 };
  assert.deepEqual(await sounds('doubletake', { phase: 'ready', turned: 0 }, find), ['start']);
  assert.deepEqual(await sounds('doubletake', find, find), [], 'a wrong tap');
  assert.deepEqual(await sounds('doubletake', find, { phase: 'taken', turned: 1, taken: {} }), ['good']);
  assert.deepEqual(await sounds('doubletake', find, { phase: 'taken', turned: 1, taken: null }), ['end']);
  assert.deepEqual(await sounds('doubletake', { phase: 'taken', turned: 1 }, { phase: 'find', turned: 2 }), ['play']);
  assert.deepEqual(await sounds('doubletake', { phase: 'taken' }, { phase: 'over', over: true }), ['win']);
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

test("Head Start's letter and categories are heard as they come up", async () => {
  const { cues } = await import(new URL('headstart/tv.js', folder));
  const p = { phase: 'deal', time: 8500, deadline: 9500, categories: ['A', 'B', 'C', 'D', 'E'] };
  const heard = cues(p);
  assert.deepEqual(heard.map(([name]) => name), ['good', ...Array(5).fill('play')]);
  assert.ok(heard.every(([, at], i) => at > (heard[i - 1]?.[1] ?? 1000) && at < p.deadline));
  assert.deepEqual(cues({ ...p, deadline: null }), [], 'paused');
  assert.deepEqual(cues({ ...p, phase: 'write' }), []);
});

test('Loose Threads goes through the best words before any points', async () => {
  const { cues } = await import(new URL('threads/tv.js', folder));
  const at = (age, more) => ({
    you: 'a', clockOffset: 0,
    public: {
      phase: 'reveal', time: 15_000, deadline: Date.now() + 15_000 - age, index: 0, rounds: 3,
      sides: [{ players: ['a'], score: 5, gain: 1 }, { players: ['b'], score: 6, gain: 3 }],
      best: [{ side: 0, id: 'a', word: 'CAT' }, { side: 1, id: 'b', word: 'COATS' }], missed: { word: 'SCOATS' },
      finds: [{ word: 'TOE', by: [0, 1] }, { word: 'CAT', by: [0] }, { word: 'OATS', by: [0] }, { word: 'COATS', by: [1] }], ...more,
    },
  });
  const p = at(0).public;
  const heard = (q) => cues(q).map(([name, when]) => [name, when - (q.deadline - q.time)]);
  assert.deepEqual(heard(p), [['play', 1500], ['play', 4100], ['play', 6700], ['good', 10_100]]);
  assert.deepEqual(cues({ ...p, deadline: null }), [], 'paused');
  assert.deepEqual([0, 1600, 4200, 6800].map((age) => threads.stepShown(at(age))?.word), [undefined, 'CAT', 'COATS', 'SCOATS']);
  assert.deepEqual([9900, 10_200].map((age) => threads.revealed(at(age))), [false, true]);
  assert.equal(threads.stepShown(at(0, { deadline: null })).word, 'SCOATS', 'it stays up until the host goes on');
  assert.deepEqual(threads.wordsOf(p, 0), [{ word: 'OATS', others: [] }, { word: 'CAT', others: [] }, { word: 'TOE', others: [1] }]);
  assert.deepEqual(['CAT', 'COATS'].map(threads.worth), [1, 3]);
  const room = { players: [{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bob' }] };
  const said = (you, more) => threads.outcome({ ...at(0, more), room, you });
  assert.deepEqual(['a', 'b', 'c'].map((you) => said(you)), ['2 words nobody else found', '1 word nobody else found', 'Bob found COATS']);
  const none = { best: [], finds: [{ word: 'TOE', by: [0, 1] }] };
  assert.deepEqual([said('a', none), said('a', { best: [], finds: [] }), said('c', none)], ['Somebody else found all of yours', 'No words this time', 'Nobody scored']);
});

test("the words in the example of how Loose Threads goes can be made from its letters", async () => {
  const { EXAMPLE: { size, letters, word, path, shared } } = await import(new URL('threads/rules.js', folder));
  const { touching } = squares(null, () => size);
  assert.equal(path.map((i) => letters[i]).join(''), word);
  assert.ok(path.slice(1).every((i, n) => touching(path[n], i)));
  const joins = (left, from, used) => !left || [...letters].some((letter, i) =>
    letter === left[0] && !used.includes(i) && (from == null || touching(from, i)) && joins(left.slice(1), i, [...used, i]));
  assert.ok(joins(shared, null, []));
});

test('Mistitled goes through who was fooled, then the real title, before any points', async () => {
  const { cues } = await import(new URL('mistitled/tv.js', folder));
  const at = (age, more = {}) => ({
    you: 'a', clockOffset: 0,
    room: { players: [{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bob' }] },
    public: {
      phase: 'reveal', time: 30_000, deadline: Date.now() + 30_000 - age, steps: [2, 0], real: 0, knew: ['b'],
      titles: [{ text: 'Real', by: [], votes: ['a'] }, { text: 'Fake', by: ['a'], votes: [] }, { text: 'Fooled', by: ['b'], votes: ['c'] }],
      players: [{ id: 'a', score: 100, gain: 100 }, { id: 'b', score: 50, gain: 0 }], ...more,
    },
  });
  const p = at(0).public;
  assert.deepEqual(cues(p).map(([name, when]) => [name, when - (p.deadline - p.time)]), [['play', 1500], ['good', 5500]]);
  assert.deepEqual(cues({ ...p, deadline: null }), [], 'paused');
  assert.deepEqual([0, 1600, 5600].map((age) => mistitled.stepsShown(at(age))), [0, 1, 2]);
  assert.deepEqual(mistitled.standings(at(9000)).map((e) => [e.id, e.score, e.gain]), [['b', 50, 0], ['a', 0, 0]]);
  assert.deepEqual(mistitled.standings(at(10_600)).map((e) => [e.id, e.score, e.gain]), [['a', 100, 100], ['b', 50, 0]]);
  assert.deepEqual(mistitled.foundBy(p), ['a', 'b'], 'picking it or typing it');
});

/** The quiz, part-way through showing where everyone's pins landed. */
const landing = (age, more = {}) => ({
  you: 'a', clockOffset: 0, room: { players: [{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bob' }, { id: 'c', name: 'Cy' }] },
  public: {
    phase: 'reveal', index: 0, time: 11_000, deadline: Date.now() + 11_000 - age, name: 'Lima', where: 'Peru', at: [-77, -12], lights: [64, 192, 383],
    pins: [{ id: 'a', km: 1340, points: 3, closest: false, inside: false }, { id: 'b', km: 35, points: 12, closest: true, inside: false }],
    players: [{ id: 'a', score: 13 }, { id: 'b', score: 12 }, { id: 'c', score: 9 }], ...more,
  },
});

test('The quiz drops the pins, then says where it was, then gives the points', async () => {
  const { cues } = await import(new URL('quiz/tv.js', folder));
  const heard = (p) => cues(p).map(([name, at]) => [name, at - (p.deadline - p.time)]);
  const p = landing(0).public;
  assert.deepEqual(heard(p), [['play', 600], ['play', 820], ['good', 2900]]);
  assert.deepEqual(heard({ ...p, pins: [{ points: 2 }] }), [['play', 600], ['play', 2900]], 'nobody was near');
  assert.deepEqual(cues({ ...p, deadline: null }), [], 'paused');
  assert.deepEqual([2000, 3000].map((age) => quiz.answerOut(landing(age))), [false, true]);
  const scores = (age) => quiz.standings(landing(age)).map((e) => [e.id, e.score, e.gain]);
  assert.deepEqual(scores(3000), [['a', 10, 0], ['c', 9, 0], ['b', 0, 0]]);
  assert.deepEqual(scores(6000), [['a', 13, 3], ['b', 12, 12], ['c', 9, 0]]);
  assert.deepEqual(await sounds('quiz', { phase: 'pin', index: 0, ready: [] }, { phase: 'pin', index: 0, ready: ['a'] }), ['play']);
  assert.deepEqual(await sounds('quiz', { phase: 'pin', index: 0 }, { phase: 'reveal', index: 0 }), ['end']);
  assert.deepEqual(await sounds('quiz', { phase: 'reveal', index: 0 }, { phase: 'pin', index: 1 }), ['start']);
});

test('The quiz asks, answers and says who was closest', () => {
  assert.deepEqual(['Lima', 'the Maldives', 'the United States', 'the Eiffel Tower'].map((name) => quiz.question({ kind: 'pin', name })),
    ["Where's Lima?", 'Where are the Maldives?', "Where's the United States?", "Where's the Eiffel Tower?"]);
  assert.equal(quiz.fullName({ name: 'the Grand Canyon', where: 'the United States' }), 'The Grand Canyon, United States');
  assert.equal(quiz.fullName({ name: 'Peru' }), 'Peru');
  const line = (pins) => quiz.howItWent(landing(0, { pins })).join('');
  const pin = (id, more) => ({ id, km: 0, inside: false, closest: false, ...more });
  assert.equal(quiz.howItWent(landing(0)).join(''), 'Bob was closest, 35 km away');
  assert.equal(line([pin('b', { km: 1340, closest: true }), pin('a', { km: 1340, closest: true })]), 'You and Bob were closest, 1,340 km away');
  assert.equal(line([pin('b', { inside: true }), pin('a', { km: 400 })]), 'Bob found it');
  assert.equal(line(['a', 'b', 'c'].map((id) => pin(id, { inside: true }))), 'Everyone found it');
  assert.equal(line([pin('b', { closest: true })]), 'Bob was closest, right on it');
  assert.equal(line([]), '');
});

/** The same for a flag: Ann got it, Bob didn't, and Cy never picked. */
const naming = (age, more = {}) => {
  const { pins, at, lights, where, ...rest } = landing(0).public;
  const picks = [{ id: 'a', option: 1, points: 8 }, { id: 'b', option: 0, points: 0 }];
  return { ...landing(0), public: { ...rest, kind: 'flag', flag: 'pe', name: 'Peru', options: ['Poland', 'Peru', 'Canada', 'Austria'], answer: 1, picks, time: 7500, deadline: Date.now() + 7500 - age, ...more } };
};

test('The quiz uncovers a flag, and says who knew it', async () => {
  const { cues } = await import(new URL('quiz/tv.js', folder));
  assert.equal(quiz.question({ kind: 'flag' }), 'Whose flag is this?');
  assert.equal(quiz.question({ kind: 'shape' }), 'Which country is this?');
  const heard = (p) => cues(p).map(([name, at]) => [name, at - (p.deadline - p.time)]);
  assert.deepEqual(heard(naming(0).public), [['good', 700]]);
  assert.deepEqual(heard(naming(0, { picks: [] }).public), [['play', 700]]);
  assert.deepEqual([500, 900].map((age) => quiz.answerOut(naming(age))), [false, true]);
  const scores = (age) => quiz.standings(naming(age)).map((e) => [e.id, e.score, e.gain]);
  assert.deepEqual(scores(1000), [['b', 12, 0], ['c', 9, 0], ['a', 5, 0]]);
  assert.deepEqual(scores(3000), [['a', 13, 8], ['b', 12, 0], ['c', 9, 0]]);
  const line = (picks) => quiz.howItWent(naming(0, { picks })).join('');
  assert.equal(line([{ id: 'b', points: 4 }, { id: 'a', points: 0 }]), 'Bob got it');
  assert.equal(line(['a', 'b', 'c'].map((id) => ({ id, points: 9 }))), 'Everyone got it');
  assert.equal(line([]), 'Nobody got it');
  // The same examples as in QuizTest.kt.
  assert.deepEqual([30_000, 25_800, 25_700, 4_400, 4_200, 0].map((left) => quiz.worth(left, 30_000)), [10, 10, 9, 5, 4, 4]);
  assert.deepEqual([0, 15_000, 30_000].map((age) => Math.round(quiz.uncovered(age, 30_000) * 100)), [0, 58, 100]);
  assert.equal(quiz.worth(30_000 - 25_715, 30_000), 4, "worth the least once it's all there");
});

test('The quiz goes both ways before it says which is nearer', async () => {
  const { cues } = await import(new URL('quiz/tv.js', folder));
  const p = { kind: 'nearer', from: 'Paris', name: 'the Taj Mahal', options: ['Lima', 'Taj Mahal'], answer: 1, picks: [{ id: 'a', option: 1, points: 5 }], time: 9500 };
  const at = (age) => naming(0, { ...p, deadline: Date.now() + 9500 - age });
  assert.equal(quiz.question(p), 'Which is nearer to Paris?');
  assert.equal(quiz.fullName(p), "It's the Taj Mahal");
  assert.deepEqual([2900, 3300].map((age) => quiz.answerOut(at(age))), [false, true]);
  assert.deepEqual([3300, 4500].map((age) => quiz.standings(at(age)).find((e) => e.id === 'a').gain), [0, 5]);
  assert.ok(quiz.MEASURED_POINTS_MS > quiz.MEASURED_MS);
  assert.deepEqual(cues(at(0).public).map(([name]) => name), ['good']);
  assert.equal(quiz.question({ kind: 'capital', where: 'the United States' }), "What's the capital of the United States?");
  assert.equal(quiz.fullName({ kind: 'capital', name: 'Lima', where: 'Peru' }), 'Lima, Peru');
  assert.deepEqual(quiz.answerIn({ kind: 'capital', country: 'Peru', at: [1, 2] }), { country: 'Peru', far: [0] });
  assert.ok(quiz.answerIn({ kind: 'capital', country: 'Tonga' }).far.length > 1, 'too small to see without a glow');
});

test('The quiz says how many years out people were, and who had everything in order', async () => {
  const { cues } = await import(new URL('quiz/tv.js', folder));
  const heard = (p) => cues(p).map(([name, at]) => [name, at - (p.deadline - p.time)]);
  const { pins, at, lights, where, name, ...rest } = landing(0).public;
  const dated = (age, years) => ({ ...landing(0), public: { ...rest, kind: 'year', ask: 'When did the Titanic sink?', from: 1800, to: 2000, was: 1912, lights: [5, 15, 40], years, time: 9000, deadline: Date.now() + 9000 - age } });
  const year = (id, off, more) => ({ id, year: 1912 + off, off, points: 0, closest: false, ...more });
  const some = [year('a', 14, { points: 6 }), year('b', 1, { points: 12, closest: true })];
  assert.equal(quiz.question(dated(0, []).public), 'When did the Titanic sink?');
  assert.equal(quiz.fullName(dated(0, []).public), 'When did the Titanic sink?', 'the year goes on the line');
  assert.deepEqual(heard(dated(0, some).public), [['play', 600], ['play', 820], ['good', 2900]]);
  const line = (years) => quiz.howItWent(dated(0, years)).join('');
  assert.deepEqual([some, [year('b', 0, { closest: true })], [year('a', 3, { closest: true }), year('b', 3, { closest: true })], []].map(line),
    ['Bob was closest, 1 year out', 'Bob got it exactly', 'You and Bob were closest, 3 years out', '']);
  assert.deepEqual([4000, 4500].map((age) => quiz.standings(dated(age, some)).find((e) => e.id === 'b').gain), [0, 12]);

  const sorted = (age, orders) => ({ ...landing(0), public: { ...rest, kind: 'order', events: ['A', 'B', 'C', 'D'], right: [3, 1, 2, 0], when: ['1912', '44 BC', '1066', '79'], orders, time: 10_000, deadline: Date.now() + 10_000 - age } });
  const two = [{ id: 'a', order: [3, 1, 2, 0], points: 10 }, { id: 'b', order: [3], points: 2 }];
  assert.deepEqual(heard(sorted(0, two).public), [['play', 1500], ['play', 2050], ['play', 2600], ['good', 3150]]);
  assert.equal(heard(sorted(0, []).public)[3][0], 'play');
  assert.deepEqual([3000, 3400].map((age) => quiz.answerOut(sorted(age, two))), [false, true], 'once every year is up');
  assert.deepEqual([two, two.slice(1)].map((orders) => quiz.howItWent(sorted(0, orders)).join('')), ['You got them all', 'Nobody got them all']);
});

test('things to put in order go in one by one, and back out again', () => {
  assert.deepEqual(tapped([], 2, 4), [2]);
  assert.deepEqual(tapped([2], 0, 4), [2, 0]);
  assert.deepEqual(tapped([2, 0], 3, 4), [2, 0, 3, 1], 'the last has only one place to go');
  assert.deepEqual(tapped([2, 0, 3, 1], 0, 4), [2], 'back to before that one');
  assert.deepEqual(tapped([2], 2, 4), []);
});

test("pins for the same years stack, and the rest stay down", () => {
  assert.deepEqual(lanes([10, 40, 80]), [0, 0, 0]);
  assert.deepEqual(lanes([40, 41, 40, 80]), [0, 2, 1, 0]);
  assert.deepEqual(lanes([10, 14, 18]), [0, 1, 0], 'the third clears the first');
});

test('a tune to name is made from its notes, and plays even with the music off', async () => {
  const { cues, music, sounds: heard } = await import(new URL('quiz/tv.js', folder));
  const p = { phase: 'pick', kind: 'tune', index: 0, beat: 0.5, notes: ['F#5:4', '-', 'Bb4', 'C5:0.5'], options: ['Swan Lake', 'Spring'], ready: [] };
  const { tune, on, always } = music(p);
  assert.ok(on && always);
  assert.equal(music({ ...p, ready: ['a'], notes: [...p.notes] }).tune, tune, 'the very same one, or it would start again');
  assert.notEqual(music({ ...p, notes: ['C4'] }).tune, tune);
  assert.equal(music({ phase: 'pick', kind: 'flag' }).always, undefined, 'any other is only there for company');
  assert.deepEqual(tune.parts.theme.lines[0][2], [[3, 'F#5', 4], [8, 'Bb4', 1], [9, 'C5', 0.5]], 'after a moment');
  assert.equal(tune.parts.theme.beats, 9.5);
  assert.equal(quiz.question(p), "What's this tune?");
  assert.equal(quiz.fullName({ kind: 'tune', name: 'Swan Lake', by: 'Tchaikovsky' }), 'Swan Lake, by Tchaikovsky');
  assert.equal(quiz.fullName({ kind: 'tune', name: 'Jingle Bells' }), 'Jingle Bells');
  assert.deepEqual(heard(null, p), [['start']]);
  assert.deepEqual(cues({ ...p, phase: 'reveal', time: 7500, deadline: 7500, picks: [{ points: 9 }] }), [['good', 700]]);
});

/** Every tune there is to name, as the engine sends them. */
const themes = readFileSync(new URL('../../engine/src/main/resources/quiz/tunes.txt', import.meta.url)).toString().split('\n')
  .map((line) => line.replace(/#.*/, '').split('|').map((part) => part.trim())).filter((parts) => parts.length === 5)
  .map(([name, , , beat, notes]) => [name, tuneFrom({ beat: Number(beat), notes: notes.split(/\s+/).map((note) => note.replace('s', '#')) })]);

test('every tune to name can be heard, and sits under the winner', () => {
  assert.ok(themes.length > 50);
  const winner = 10 ** (SOUNDS.win.level / 20);
  for (const [name, tune] of themes) {
    const { beats: long, lines } = tune.parts.theme;
    for (const line of lines) for (const [at, note] of hits(line, long)) assert.ok(at < long && pitch(note) < RATE / 4, `${name} ${note}`);
    const level = Math.max(...renderPart(tune, 'theme', tune.beat).map((ear) => loudest(ear, RATE)));
    assert.ok(level > winner * 0.35 && level < winner * 1.1, `${name} is ${(20 * Math.log10(level / winner)).toFixed(1)} dB from the winner`);
  }
});

test('a covered picture loses its tiles in an order of its own', () => {
  const order = shuffled(48, 3);
  assert.deepEqual([...order].sort((a, b) => a - b), Array.from({ length: 48 }, (_, i) => i));
  assert.deepEqual(order, shuffled(48, 3));
  assert.notDeepEqual(order, shuffled(48, 4));
  assert.notDeepEqual(shuffled(48, 0).slice(0, 5), shuffled(48, 31).slice(0, 5));
  assert.notDeepEqual(order, [...order].sort((a, b) => a - b));
});

const tuneOf = async (id) => (await import(new URL(`${id}/tune.js`, folder))).default;
const beats = (tune, parts) => parts.reduce((sum, name) => sum + tune.parts[name].beats, 0);

test('music plays while people are playing, and stops with the clock if there is one', async () => {
  for (const [id, phase] of [
    ['countdown', 'think'], ['sketchit', 'draw'], ['tileheist', 'play'], ['harmony', 'write'], ['harmony', 'guess'],
    ['looselydefined', 'write'], ['looselydefined', 'vote'],
    ['tonguetied', 'describe'], ['quiz', 'pin'], ['quiz', 'pick'], ['quiz', 'year'], ['quiz', 'order'], ['headstart', 'write'], ['mistitled', 'draw'], ['mistitled', 'title'], ['mistitled', 'vote'],
    ['oddoneout', 'look'], ['oddoneout', 'clue'], ['bitsus', 'think'], ['threads', 'play'],
  ]) {
    const { music } = await import(new URL(`${id}/tv.js`, folder));
    assert.equal(music({ phase, paused: false }).on, true, id);
    assert.equal(music({ phase, paused: true }).on, false, id);
    assert.equal(music({ phase: 'reveal', paused: false }).on, false, id);
  }
  for (const [id, phase] of [['crosstiles', 'play'], ['rummy', 'play'], ['highfive', 'play'], ['saynomore', 'clue'], ['saynomore', 'guess']]) {
    const { music } = await import(new URL(`${id}/tv.js`, folder));
    assert.equal(music({ phase, timer: 60, deadline: 1, paused: false }).on, true, id);
    assert.equal(music({ phase, timer: 60, deadline: null, paused: true }).on, false, id);
    assert.equal(music({ phase, timer: 60, deadline: null, paused: false }).on, false, `${id}: nobody's turn is running`);
    assert.equal(music({ phase, timer: 0, deadline: null, paused: false }).on, true, `${id}: turns aren't timed`);
  }
  const take = await import(new URL('doubletake/tv.js', folder));
  assert.equal(take.music({ phase: 'taken', paused: false }).on, true, 'on through to the next card');
  assert.equal(take.music({ phase: 'find', paused: true }).on, false);
  assert.equal(take.music({ phase: 'ready', paused: false }).on, false);
});

test('tunes that end with the clock fill it exactly, at close to their own speed', async () => {
  for (const [id, lengths] of [
    ['countdown', [30, 45, 60]], ['sketchit', [60, 80, 120]], ['tileheist', [120, 180, 300]], ['tonguetied', [45, 60, 90, 120]],
    ['mistitled', [25, 45, 60, 90, 120]], ['headstart', [60, 90, 120]], ['bitsus', [45]], ['threads', [60, 120, 180]],
    ['looselydefined', [60, 90, 120]],
  ]) {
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
  for (const tune of [lobbyTune, ...await Promise.all(games.map(tuneOf))]) {
    for (const [name, { beats: long, lines }] of Object.entries(tune.parts)) {
      for (const line of lines) {
        for (const [at, note] of hits(line, long)) {
          assert.ok(at >= 0 && at < long, `${name} ${line[0]} at ${at}`);
          if (note) assert.ok(pitch(note) > 20 && pitch(note) < RATE / 4, `${name} ${note}`);
        }
      }
      for (const [ear, samples] of renderPart(tune, name, tune.beat).entries()) {
        assert.ok(samples.every(Number.isFinite), name);
        const level = loudest(samples, RATE);
        assert.ok(level > 0.01 && level < winner * 1.1, `${name} is at ${20 * Math.log10(level)} dB in ear ${ear}`);
      }
    }
  }
});

test('a whole tune fits on one track, and one that goes round has no gap or jump where it joins', async () => {
  for (const [id, tune] of [['the join screen', lobbyTune], ...await Promise.all(games.map(async (game) => [game, await tuneOf(game)]))]) {
    const ends = typeof tune.order === 'function';
    const { parts, beat } = arrange(tune, 60);
    const { opening, body } = mix(tune, parts, beat, ends);
    const length = Math.round(beats(tune, parts) * beat * RATE) * 2;
    if (ends) assert.ok(body.length > length && !opening.length, `${id} rings on after its end`);
    else {
      assert.equal(body.length, length, id);
      assert.ok(opening.length > 0 && opening.length < length, id);
      // The first time round is the same as any other, less what's still ringing from the time before.
      assert.ok(opening.some((v, i) => v !== body[i]), id);
      assert.ok(Math.abs(body[opening.length - 2] - opening[opening.length - 2]) < 40, `${id} jumps after its opening`);
      assert.ok(Math.abs(body[0] - body[length - 2]) < 1500, `${id} jumps by ${body[0] - body[length - 2]}`);
    }
    // Any louder and adding the parts together could go off the end of what 16 bits hold.
    assert.ok(body.reduce((most, v) => Math.max(most, Math.abs(v)), 0) < 32767 * 0.9, id);
  }
});

test('notes are played a little differently each time, but never out of time, and the clock keeps steady', () => {
  const played = perform(lobbyTune, 'second', lobbyTune.beat);
  assert.deepEqual(perform(lobbyTune, 'second', lobbyTune.beat), played, 'the same part comes out the same');
  const written = perform(lobbyTune, 'second', lobbyTune.beat, false);
  assert.equal(played.length, written.length);
  played.forEach(([who, , , when, force, side], i) => {
    assert.ok(Math.abs(when - written[i][3]) < 0.02, `${who} is ${when - written[i][3]} seconds out`);
    if (who === 'tick') assert.equal(when, written[i][3]);
    assert.ok(Math.abs(force / written[i][4] - 1) < 0.5 && Math.abs(side) <= 1, who);
  });
  assert.ok(new Set(played.filter(([who]) => who === 'shaker').map((n) => n[4])).size > 10, 'no two shakes the same');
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
  assert.equal(revealed(reveal(0, { deadline: null })), true, 'nothing left to wait for');
  const paused = (left) => reveal(0, { deadline: null, paused: true, left });
  const { time } = reveal(0).public;
  assert.equal(answersShown(paused(time - 1600)), 1, 'it stays where it was');
  assert.equal(revealed(paused(time - 9000)), false);
});

test('Countdown says who won a round', () => {
  assert.equal(roundResult(reveal(0)), 'Bob gets 4');
  const both = [{ id: 'b', points: 3 }, { id: 'a', points: 3 }];
  assert.equal(roundResult(reveal(0, { answers: both })), 'You and Bob get 3');
  assert.equal(roundResult(reveal(0, { answers: [] })), 'Nobody answered');
});

test('Rummy folds long runs before it shrinks the cards', () => {
  const run = ['AS1', '2S1', '3S1', '4S1', '5S1', '6S1'];
  const set = ['7S1', '7H1', '7D1'];
  const roomy = arrangeTable([set, set]);
  assert.equal(roomy.size, 8.4);
  const some = arrangeTable([run, set, set, set, set]);
  assert.deepEqual(some.melds[0], run);
  assert.ok(some.size >= 6.3 && some.size < 8.4);
  const long = [...'A23456789TJQK'].map((rank) => `${rank}S1`);
  assert.deepEqual(arrangeTable([long]).melds, [['AS1', null, 'KS1']], "a run that's wider than the table");
  assert.equal(fits(6.4, [long], { width: 90, height: 67 }), false);
  const crowded = arrangeTable([run, run, run, ...Array(9).fill(set)]);
  assert.deepEqual(crowded.melds[0], ['AS1', null, '6S1']);
  assert.ok(crowded.size >= 3.4 && crowded.size < 6.4);
  for (const [people, cards] of [[1, 11], [3, 8], [5, 8], [6, 8]]) {
    assert.ok(arrangeHands(Array(people).fill(Array(cards).fill('AS1'))).size >= 3.4, `${people} people left with ${cards}`);
  }
  assert.deepEqual(folded(['4H1', '5H1', '?1', '7H1', '8H1']).length, 5, 'a joker is there to be taken');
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

/** Harmony on the TV, part-way through a reveal: Bob gave the clue, Ann was spot on and Cy was well off. */
const ringing = (age, more = {}) => ({
  clockOffset: 0, room: { players: [['a', 'Ann'], ['b', 'Bob'], ['c', 'Cy']].map(([id, name], colour) => ({ id, name, colour })) },
  public: {
    phase: 'reveal', time: 9000, deadline: Date.now() + 9000 - age, giver: 'b', top: 'Up', bottom: 'Down', spot: 40, points: 5,
    pins: [{ id: 'a', at: 41, points: 5 }, { id: 'c', at: 55, points: 1 }],
    players: [{ id: 'a', score: 10 }, { id: 'b', score: 15 }, { id: 'c', score: 9 }], ...more,
  },
});
/** The same with everyone sharing a dial, which they left at 46. */
const sharing = (more) => ({ pins: undefined, dial: 46, points: 3, sides: [{ players: ['a', 'b', 'c'], score: 16 }], target: 12, ...more });

test('Harmony shows the guesses, then the spot, then the points', async () => {
  const shows = (age, more) => { const { spot, pins } = dialView(ringing(age, more)); return [pins.length, spot]; };
  assert.deepEqual(shows(0), [0, null]);
  assert.deepEqual(shows(1000), [2, null]);
  assert.deepEqual(shows(2300), [2, 40], 'on its way there');
  assert.ok(dialView(ringing(2700)).wind > 1400);
  assert.equal(dialView(ringing(4300)).wind, 0);
  assert.deepEqual(shows(0, { deadline: null }), [2, 40], 'nothing left to wait for');
  const scores = (age, more) => harmonyScores(ringing(age, more)).map((e) => [e.id ?? e.players.join(''), e.score, e.gain]);
  assert.deepEqual(scores(3000), [['b', 10, 0], ['c', 8, 0], ['a', 5, 0]]);
  assert.deepEqual(scores(5100), [['b', 15, 5], ['a', 10, 5], ['c', 9, 1]]);
  const { cues } = await import(new URL('harmony/tv.js', folder));
  const heard = (more) => { const p = ringing(0, more).public; return cues(p).map(([name, at]) => [name, at - (p.deadline - p.time)]); };
  assert.deepEqual(heard(), [['play', 700], ['good', 4200]]);
  assert.deepEqual(heard({ points: 1 }), [['play', 700], ['play', 4200]], 'nobody was close');
  assert.deepEqual(heard({ pins: [], points: 0 }), [['play', 4200]]);
  assert.deepEqual(heard(sharing()), [['good', 4200]]);
  assert.deepEqual(cues(ringing(0, { deadline: null }).public), [], 'paused');
});

test("Harmony's dial shows a guess where it was left", () => {
  const view = (more, you) => { const { at, rest, names } = dialView({ ...ringing(4300, more), you }); return [at, rest, names]; };
  assert.deepEqual(view(), [null, null, true], 'on the TV it goes to the spot, with everyone round it');
  assert.deepEqual(view({}, 'a'), [41, null, false], 'on your phone it stays with yours');
  assert.deepEqual(view({}, 'b'), [null, null, false], 'and the clue giver has none');
  for (const you of [undefined, 'a', 'b']) assert.deepEqual(view(sharing(), you), [46, 50, false]);
  assert.deepEqual(view(sharing({ dial: 0 })), [0, 50, false]);
  assert.deepEqual(view(sharing({ dial: undefined })), [null, 50, false], 'nobody touched it');

  const state = ringing(0, sharing());
  assert.equal(dialColour(state, 'a'), '', "everyone's");
  assert.equal(dialColour(ringing(0), 'c'), 'seat-2', 'your own');
  const teams = ringing(0, sharing({ target: undefined, sides: [{ players: ['c'] }, { players: ['a', 'b'] }] }));
  assert.equal(dialColour(teams, 'c'), 'seat-0', "the clue giver's team's");
  assert.deepEqual(harmonyScores(ringing(5100, sharing())).map((e) => [e.score, e.gain]), [[16, 3]]);
  assert.deepEqual(harmonyScores(ringing(3000, sharing())).map((e) => [e.score, e.gain]), [[13, 0]]);
});

test('playing Harmony together, everyone wins or nobody does', () => {
  const title = (more) => { const state = ringing(0, { over: true, ...more }); return whoWon(state, harmonyScores(state)); };
  assert.equal(title(sharing({ winners: ['a', 'b', 'c'] })), 'Everyone wins');
  assert.equal(title(sharing({ winners: [] })), 'Not this time');
  assert.equal(title(sharing({ winners: ['a', 'b'], sides: [{ players: ['a', 'b'], score: 16 }] })), 'You both win');
  assert.equal(title({ winners: ['b'] }), 'Bob wins');
  assert.equal(title({ sides: [{ players: ['a', 'b'] }, { players: ['c'] }], winners: ['a', 'b'] }), 'Ann & Bob win');
});

test('the zones on a dial are the same either side', () => {
  assert.deepEqual([40, 43, 44, 49, 50, 57, 58, 37, 31, 22].map((at) => zoneAt(ZONES, at, 40)), [0, 0, 1, 1, 2, 2, -1, 0, 1, -1]);
});

test('a dot goes on a mark, in the zone the guess was in', () => {
  assert.deepEqual([41, 39, 40, 43, 58].map((at) => onMark(at, 40)), [40, 40, 40, 42, 58]);
  for (let spot = 6; spot <= 94; spot += 2) for (let at = 0; at <= 100; at++) {
    const dot = onMark(at, spot);
    assert.equal(dot % 2, 0);
    assert.equal(zoneAt(ZONES, dot, spot), zoneAt(ZONES, at, spot), `${at}, with the spot at ${spot}`);
  }
});

test('names round a dial never overlap and stay by their marks', () => {
  assert.deepEqual(spread([], 10, 0, 100), []);
  assert.deepEqual(spread([80, 20], 10, 0, 100), [80, 20], 'plenty of room');
  assert.deepEqual(spread([50, 50], 10, 0, 100), [45, 55], 'shared out either side');
  assert.deepEqual(spread([0, 0, 0], 10, 0, 100), [0, 10, 20], 'kept in the room there is');
  assert.deepEqual(spread([100, 99], 10, 0, 100), [100, 90]);
  for (const crowd of [Array(8).fill(97), [1, 2, 3, 50, 51, 52, 98, 99], [30, 10, 31, 12, 90, 11, 29, 9]]) {
    const places = spread(crowd, 11, 0, 100).sort((a, b) => a - b);
    assert.ok(places[0] >= 0 && places[7] <= 100.001, `${places}`);
    assert.ok(places.every((at, i) => !i || at - places[i - 1] >= 10.999), `${places}`);
  }
});

test('a finger turns the dial to where it is, and past the end is the end', () => {
  assert.equal(turnedTo(0, -1), 50, 'straight up');
  assert.equal(turnedTo(-1, 1), 0);
  assert.equal(turnedTo(1, 1), 100);
  assert.equal(turnedTo(-1, 0), 17);
  assert.equal(turnedTo(-0.1, 1), 0, 'in the gap, nearer the start');
  assert.equal(turnedTo(0.1, 1), 100);
});

test('Say No More gives its teams colours that are easy to tell apart', () => {
  const people = (colours) => colours.map((colour, i) => ({ id: `${i}`, name: `${i}`, colour }));
  const state = (colours, ...sides) => ({ room: { players: people(colours) }, public: { sides: sides.map((players) => ({ players, of: 9 })) } });
  // Yellow, orange, lime and green: only the last two pairs up well with the first two.
  const four = apart(state([0, 1, 7, 2], ['0', '1'], ['2', '3']));
  assert.deepEqual(four.public.sides.map((side) => side.players), [['1', '0'], ['3', '2']]);
  assert.equal(four.public.sides[0].of, 9);
  assert.deepEqual(apart(four), four, 'the same on every page');
  const one = state([0, 1], ['0', '1']);
  assert.equal(apart(one), one);
  assert.equal(apart({ room: {}, public: null }).public, null);
});

test('Tongue Tied adds up a turn', () => {
  const cards = [{ how: 'got', by: 'b' }, { how: 'passed' }, { how: 'got', by: 'c' }, { how: 'buzzed', by: 'd', said: 'sand' }, { how: 'unsolved' }];
  assert.equal(tally(cards), '2 right, 1 slip');
  assert.equal(tally([]), 'none right');
  assert.deepEqual([...gains({ describer: 'a', cards })], [['a', 1], ['b', 1], ['c', 1]]);
  assert.deepEqual([...gains({ describer: 'b', cards: [], last: { describer: 'a', cards } })], [['a', 1], ['b', 1], ['c', 1]], 'still there while the next person gets ready');
  assert.deepEqual([...gains({ describer: 'a', cards: [{ how: 'got' }] })], [['a', 1]], 'in teams nobody says who');
  const state = { you: 'b', room: { players: [{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bob' }] }, public: { describer: 'a' } };
  assert.deepEqual([cards[0], cards[3], { how: 'got' }].map((card) => whatHappened(state, 'a', card)), ['You got it', 'Ann said “sand”', '']);
  assert.equal(whatHappened(state, 'a', { how: 'buzzed' }), 'Ann slipped up', 'put in afterwards, without the word');
});

/** How far apart two colours are in brightness, the way WCAG counts it: 1 for the same, 21 for black and white. */
function contrast(a, b) {
  const light = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const [dim, bright] = [light(a), light(b)].sort((x, y) => x - y);
  return (bright + 0.05) / (dim + 0.05);
}

test('Double Take\'s pictures stand out from the card, and the lines on them from the colours', () => {
  const card = readFileSync(new URL('../../web/shared/tokens.css', import.meta.url), 'utf8').match(/--tile: (#\w{6});/)[1];
  assert.ok(contrast(INK, card) > 7, 'every picture has an ink outline');
  for (const [name, colour] of Object.entries(COLOURS)) {
    assert.ok(contrast(INK, colour) > 4.5, `ink on ${name}`);
    assert.ok(contrast(card, colour) > 1.3, `${name} on the card`);
  }
  assert.equal(new Set(PICTURES.map(([name]) => name)).size, PICTURES.length);
  for (const [name, colour, areas, blank, lines] of PICTURES) {
    assert.ok(COLOURS[colour] && areas && lines, name);
    // A browser stops drawing at the first thing it can't read, and says nothing.
    for (const d of [areas, blank, lines]) assert.doesNotMatch(d, /[a-z],|[^\d\s,.a-z-]/i, name);
  }
});

test('Double Take\'s pictures never touch each other or the edge, and are all big enough to tap', () => {
  for (const many of [6, 8]) {
    for (let card = 0; card < 300; card++) {
      const pictures = Array.from({ length: many }, (_, i) => (card * 31 + i * (7 + (card % 11))) % 57);
      const spots = layout(pictures);
      spots.forEach((a, i) => {
        assert.ok(Math.hypot(a.x, a.y) + a.r < 0.97, `${pictures} is off the edge`);
        // On a card 340 across, which is a small phone.
        assert.ok(a.r * 1.86 * 170 > 64, `${a.r} is too small for a finger`);
        for (const b of spots.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > (a.r + b.r) - 0.01, `${pictures} overlap`);
      });
    }
  }
});
