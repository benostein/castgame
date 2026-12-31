// The connection to the host's phone, with a pretend socket and browser.
import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { connect } from '../../web/shared/client.js';

let sockets;
let stored;
let noted;       // sessionStorage, which a reload keeps
let reloads;
let shown;       // what the page does when it's brought back up
let answers;     // whether the host's phone answers when asked for the page

class FakeSocket {
  static OPEN = 1;
  static CONNECTING = 0;
  readyState = 0;
  sent = [];
  constructor(url) { this.url = url; sockets.push(this); }
  send(text) { this.sent.push(JSON.parse(text)); }
  open() { this.readyState = 1; this.onopen(); }
  receive(msg) { this.onmessage({ data: JSON.stringify(msg) }); }
  close() { this.readyState = 3; this.onclose(); }
}

function start() {
  const { client, heard } = begin();
  sockets[0].open();
  return { client, heard };
}

/** Starts joining, with the socket still connecting. */
function begin() {
  const heard = { states: [], status: [], errors: [], refused: [], stopped: [], blocked: 0 };
  const client = connect({
    onState: (s) => heard.states.push(s.rev),
    onStatus: (s) => heard.status.push(s),
    onError: (m) => heard.errors.push(m),
    onRefused: (m) => heard.refused.push(m),
    onStopped: (m) => heard.stopped.push(m),
    onBlocked: () => heard.blocked++,
  });
  client.start('Ann');
  return { client, heard };
}

beforeEach(() => {
  sockets = [];
  stored = new Map();
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout'] });
  globalThis.WebSocket = FakeSocket;
  noted = new Map();
  reloads = 0;
  answers = true;
  globalThis.location = { search: '?r=room', protocol: 'http:', host: 'phone:8765', href: 'http://phone:8765/player/?r=room', reload: () => reloads++ };
  globalThis.fetch = async () => { if (!answers) throw new TypeError('Load failed'); return { ok: true }; };
  globalThis.sessionStorage = { getItem: (k) => noted.get(k) ?? null, setItem: (k, v) => noted.set(k, v), removeItem: (k) => noted.delete(k) };
  globalThis.document = { addEventListener(type, act) { shown = act; }, hidden: false };
  globalThis.localStorage = { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v) };
});

test('joins, then takes the same seat back after a drop', () => {
  const { heard } = start();
  assert.deepEqual(sockets[0].sent[0], { t: 'join', name: 'Ann', secret: null, host: null });
  sockets[0].receive({ t: 'joined', id: 'a', secret: 's3' });
  sockets[0].close();
  assert.equal(heard.status.at(-1), 'offline');
  mock.timers.tick(300);
  sockets[1].open();
  assert.equal(sockets[1].sent[0].secret, 's3');
});

test('ignores states that arrive out of order, and old sockets', () => {
  const { heard } = start();
  sockets[0].receive({ t: 'joined', id: 'a', secret: 's' });
  for (const rev of [5, 4, 6]) sockets[0].receive({ t: 'state', rev, now: Date.now() });
  assert.deepEqual(heard.states, [5, 6]);
  sockets[0].close();
  mock.timers.tick(300);
  sockets[0].receive({ t: 'state', rev: 9, now: Date.now() });
  assert.deepEqual(heard.states, [5, 6]);
});

test('gives up when refused, but keeps trying when the host has only stopped', () => {
  const refused = start();
  sockets[0].receive({ t: 'refused', reason: 'full' });
  sockets[0].close();
  mock.timers.tick(60_000);
  assert.equal(sockets.length, 1);
  assert.deepEqual(refused.heard.refused, ['full']);

  sockets = [];
  const stopped = start();
  sockets[0].receive({ t: 'stopped', reason: 'paused' });
  sockets[0].close();
  assert.equal(sockets.length, 1);
  mock.timers.tick(5000);
  assert.equal(sockets.length, 2);
  assert.deepEqual(stopped.heard.stopped, ['paused']);
});

test('says so when a move cannot be sent', () => {
  const { client, heard } = start();
  assert.equal(client.send({ t: 'act' }), true);
  sockets[0].readyState = 3;
  assert.equal(client.send({ t: 'act' }), false);
  assert.equal(heard.errors.length, 1);
});

/** Long enough for a socket to be given up on, and for the host's phone to answer or not. */
async function getStuck() {
  mock.timers.tick(5000);
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

test('reloads once when a socket never connects, then says so and keeps trying', async () => {
  begin();
  await getStuck();
  assert.equal(reloads, 1);

  // The page starts again, and what the old one was waiting to do goes with it.
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout'] });
  sockets = [];
  const { client, heard } = begin();
  assert.equal(client.wasJoining(), true);
  await getStuck();
  assert.equal(reloads, 1);
  assert.equal(heard.blocked, 1);

  mock.timers.tick(300);
  sockets[1].open();
  sockets[1].receive({ t: 'joined', id: 'a', secret: 's' });
  assert.equal(heard.status.at(-1), 'online');
  assert.equal(client.wasJoining(), false);
});

test("doesn't reload when the host is out of reach, as the page would be lost", async () => {
  answers = false;
  const { heard } = begin();
  await getStuck();
  assert.equal(reloads, 0);
  assert.equal(heard.blocked, 0);
  assert.equal(heard.status.at(-1), 'offline');
  mock.timers.tick(300);
  assert.equal(sockets.length, 2);
});

test('leaves a socket alone once it has connected', async () => {
  start();
  sockets[0].receive({ t: 'joined', id: 'a', secret: 's' });
  await getStuck();
  assert.equal(sockets.length, 1);
  assert.equal(reloads, 0);
});

/** One that's died without a word: it says it's open, and closing it gets no answer either. */
function dieQuietly(socket) {
  socket.close = () => {};
}

test('gets a new socket when the host stops answering on one that says it is open', () => {
  const { heard } = start();
  sockets[0].receive({ t: 'joined', id: 'a', secret: 's3' });
  dieQuietly(sockets[0]);
  mock.timers.tick(4000);
  assert.deepEqual(sockets[0].sent.at(-1), { t: 'ping' });
  assert.equal(heard.status.at(-1), 'online');
  mock.timers.tick(5000);
  assert.equal(heard.status.at(-1), 'offline');
  mock.timers.tick(300);
  sockets[1].open();
  assert.equal(sockets[1].sent[0].secret, 's3');
});

test('stays on a socket for as long as the host answers', () => {
  start();
  sockets[0].receive({ t: 'joined', id: 'a', secret: 's' });
  for (let i = 0; i < 20; i++) {
    mock.timers.tick(4000);
    assert.deepEqual(sockets[0].sent.at(-1), { t: 'ping' });
    mock.timers.tick(3000);
    sockets[0].receive({ t: 'pong' });
  }
  assert.equal(sockets.length, 1);
});

test('checks straight away when the page is brought back up', () => {
  const { heard } = start();
  sockets[0].receive({ t: 'joined', id: 'a', secret: 's' });
  dieQuietly(sockets[0]);
  shown();
  assert.deepEqual(sockets[0].sent.at(-1), { t: 'ping' });
  mock.timers.tick(5000);
  assert.equal(heard.status.at(-1), 'offline');
});

test('gives up on a socket that opens but never gets an answer to joining', () => {
  start();
  dieQuietly(sockets[0]);
  mock.timers.tick(5000);
  mock.timers.tick(300);
  assert.equal(sockets.length, 2);
});
