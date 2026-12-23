// How the TV's sound is put together: the desk that mixes it, and the service worker that makes it a WAV.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { CHUNK, createDesk } from '../../web/shared/desk.js';

const RATE = 24000;
const steady = (seconds, level) => new Int16Array(Math.round(seconds * RATE) * 2).fill(level);

/** A desk with a player that's heard everything `behind` seconds after the clock started, and a way to move time on. */
function setUp(lead = 0.6) {
  let time = 1_000_000;
  const start = time;
  const out = [];
  const said = [];
  const desk = createDesk({ lead, now: () => time, send: (chunk) => out.push(...chunk), say: (what) => said.push(what) });
  desk.open();
  return {
    desk, said, start,
    seconds: () => out.length / 2 / RATE,
    /** Plays on, with the page saying how far it's got ten times a second. `stuck` has the page say nothing. */
    run(seconds, { stuck = false } = {}) {
      for (const end = time + seconds * 1000; time < end;) {
        time += 20;
        if (!stuck && time % 100 === 0) desk.at({ at: (time - start) / 1000, wall: time, waiting: false });
        desk.tick();
      }
    },
    now: () => time,
    /** What's heard at a time by the clock, on the left. */
    at: (ms) => out[Math.round((ms - start) / 1000 * RATE) * 2],
  };
}

test('the desk keeps just far enough ahead, even when the page is busy', () => {
  const { desk, run, seconds, now, start } = setUp();
  assert.ok(seconds() >= 1.5, 'enough for a Chromecast to start');
  run(3);
  const ahead = () => seconds() - (now() - start) / 1000;
  assert.ok(ahead() > 0.599 && ahead() < 0.7, `${ahead()}`);
  run(1.5, { stuck: true });
  assert.ok(ahead() > 0.599 && ahead() < 0.7, `busy: ${ahead()}`);
  desk.at({ at: (now() - start) / 1000, wall: now(), waiting: true });
  desk.tick();
  assert.ok(ahead() >= 1.5, 'enough to start again, if it ran out');
});

test('it can get further ahead for a busy moment, and then goes back to usual', () => {
  const { desk, run, seconds, now, start } = setUp();
  const ahead = () => seconds() - (now() - start) / 1000;
  run(3);
  desk.brace();
  assert.ok(ahead() > 1.299 && ahead() < 1.4, `${ahead()}`);
  run(1);
  assert.ok(ahead() > 0.599 && ahead() < 0.7, `after: ${ahead()}`);
});

test('a sound is heard when it is due, or as soon as it can be', () => {
  const { desk, run, now, at } = setUp();
  desk.keep({ id: 'knock', body: steady(0.1, 1000) });
  run(2);
  const due = now() + 900;
  const asked = now();
  desk.sound({ id: 'knock', due });
  desk.sound({ id: 'knock', due: asked });
  run(2);
  assert.equal(at(due - 5), 0);
  assert.equal(at(due + 5), 1000);
  assert.equal(at(due + 105), 0);
  assert.equal(at(asked + 690), 1000, 'late, by no more than it has to be');
  assert.equal(at(asked + 590), 0);
});

test('a tune with an ending ends with the clock, wherever it is joined', () => {
  for (const late of [0, 4000]) {
    const { desk, run, said, now, at } = setUp();
    const body = steady(10, 500);
    body.fill(900, body.length - RATE * 2);   // the last second
    desk.keep({ id: 'tune', opening: new Int16Array(0), body });
    run(2);
    const until = now() + 11_000 - late;
    desk.music({ id: 'tune', until, length: 10_000 });
    run(12);
    assert.deepEqual(said, [{ t: 'began', joined: late > 0 }]);
    assert.equal(at(until - 1010), 500);
    assert.equal(at(until - 990), 900);
    assert.equal(at(until - 10), 900);
    assert.equal(at(until + 10), 0);
  }
});

test('a tune goes round with no gap, starting from its opening the first time only', () => {
  const { desk, run, now, at } = setUp();
  desk.keep({ id: 'tune', opening: steady(0.5, 100), body: steady(2, 700) });
  run(2);
  const from = now() + 700;
  desk.music({ id: 'tune', length: 0 });
  run(6);
  assert.equal(at(from), 100);
  for (let ms = 600; ms < 5000; ms += 7) assert.equal(at(from + ms), 700, `${ms}`);
});

test('a tune drops back for a sound, and fades when it is stopped', () => {
  const { desk, run, said, now, at } = setUp();
  desk.keep({ id: 'tune', opening: new Int16Array(0), body: steady(2, 1000) });
  desk.music({ id: 'tune', length: 0 });
  run(3);
  const dip = now();
  desk.dip();
  run(3);
  assert.equal(at(dip + 750), 450);
  assert.equal(at(dip + 2000), 1000);
  const stop = now();
  desk.stop({ seconds: 0.35 });
  run(2);
  assert.ok(at(stop + 850) > 100 && at(stop + 850) < 900, 'on its way out');
  assert.equal(at(stop + 1100), 0);
  assert.deepEqual(said.map(({ t }) => t), ['began', 'cut']);
});

test('after a new stream, the tune that was on carries on', () => {
  const { desk, run, said } = setUp();
  desk.keep({ id: 'tune', opening: new Int16Array(0), body: steady(2, 1000) });
  run(1);
  desk.music({ id: 'tune', length: 0 });
  run(1);
  desk.open();
  run(1);
  assert.equal(said.filter(({ t }) => t === 'began').length, 2);
});

test('the service worker makes a WAV that never ends, at twice the rate', async () => {
  const listeners = {};
  const self = { addEventListener: (type, then) => { listeners[type] = then; }, clients: { claim() {} }, skipWaiting() {} };
  vm.runInNewContext(readFileSync(new URL('../../web/tv/live.js', import.meta.url), 'utf8'), { self, URL, Response, ReadableStream, Int16Array, Uint8Array, DataView, ArrayBuffer, setTimeout: (then) => setTimeout(then, 50) });
  const ask = (url) => {
    let answer = null;
    listeners.fetch({ request: { url }, respondWith: (given) => { answer = given; } });
    return answer;
  };
  assert.equal(ask('https://a.b/tv/tv.js'), null, 'everything else goes by it');
  assert.equal((await ask('https://a.b/tv/live.wav?gone')).status, 404);

  const said = [];
  const port = { postMessage: (what) => said.push(what) };
  const asked = ask('https://a.b/tv/live.wav?7');   // the player can be the first to get there
  listeners.message({ data: { t: 'port', id: '7', port } });
  const reader = (await asked).body.getReader();
  const head = Buffer.from((await reader.read()).value);
  assert.equal(head.toString('latin1', 0, 4) + head.toString('latin1', 8, 12), 'RIFFWAVE');
  assert.equal(head.readUInt32LE(24), 48000);
  assert.deepEqual(said, ['open']);

  // A note goes in and the same note comes out, with no join where one chunk meets the next.
  const wave = (i, rate) => 8000 * Math.sin(2 * Math.PI * 1000 * i / rate);
  const heard = [];
  for (let n = 0; n < 4; n++) {
    port.onmessage({ data: Int16Array.from({ length: CHUNK * 2 }, (_, i) => (i & 1 ? 0 : wave(n * CHUNK + (i >> 1), RATE))) });
    const { buffer, byteOffset, byteLength } = (await reader.read()).value;
    heard.push(...new Int16Array(buffer, byteOffset, byteLength / 2));
  }
  assert.equal(heard.length, CHUNK * 4 * 4);
  const delay = 32;   // samples it waits for, to know what's coming
  for (let i = 200; i < heard.length / 2; i++) {
    assert.ok(Math.abs(heard[i * 2] - wave(i - delay, 48000)) < 12, `${i}: ${heard[i * 2]}`);
    assert.equal(heard[i * 2 + 1], 0);
  }
  await reader.cancel();
  assert.deepEqual(said, ['open', 'close']);
});
