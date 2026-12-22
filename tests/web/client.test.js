// The connection to the host's phone, with a pretend socket and browser.
import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { connect } from '../../web/shared/client.js';

let sockets;
let stored;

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
  const heard = { states: [], status: [], errors: [], refused: [], stopped: [] };
  const client = connect({
    onState: (s) => heard.states.push(s.rev),
    onStatus: (s) => heard.status.push(s),
    onError: (m) => heard.errors.push(m),
    onRefused: (m) => heard.refused.push(m),
    onStopped: (m) => heard.stopped.push(m),
  });
  client.start('Ann');
  sockets[0].open();
  return { client, heard };
}

beforeEach(() => {
  sockets = [];
  stored = new Map();
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout'] });
  globalThis.WebSocket = FakeSocket;
  globalThis.location = { search: '?r=room', protocol: 'http:', host: 'phone:8765' };
  globalThis.document = { addEventListener() {}, hidden: false };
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
