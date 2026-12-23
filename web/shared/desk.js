// The mixing desk: everything the TV plays, mixed into one stream a moment before it's heard (speaker.js says why).
// It's a worker, so a busy page, like one putting up a game, can't leave a hole in the sound.
//
// It's told what to play and when that should be heard, by the clock. The page keeps telling it how far the
// player has got, which is how it knows what time the next samples will be heard, and how many to make.

import { RATE } from './music.js';

/** Samples made at a time, for each ear: a twentieth of a second. */
export const CHUNK = 1200;
/** Seconds in hand to start with. A Chromecast won't start, or start again, with less than one. */
const TO_START = 1.6;
/** Seconds in hand to see it through a busy moment. */
const BRACED = 1.3;
const FADE = 0.35;
const PART_WAY = 300;    // ms. Any less and it may as well start from the top
const JUMP = 300;        // ms. Further out than this and there's been a gap, not a wobble
const UNHEARD = 2000;    // ms the page can say nothing before the desk stops guessing how far it's got

/** `send` takes each chunk. `say` is told when music begins and when it's cut short. */
export function createDesk({ lead, send, say = () => {}, now = Date.now }) {
  const kept = new Map();   // what can be played: id -> { opening, body }
  let open = false;         // somewhere to send it
  let running = false;      // and it can be heard
  let made = 0;             // samples since it opened
  let zero = 0;             // when the first of them was heard, in ms
  let last = { at: 0, wall: 0, waiting: true };
  let playing = [];
  let music = null;         // the tune that's wanted: what `music` was told

  /** When the next sample made will be heard. */
  const next = () => zero + made / RATE * 1000;
  const samples = (ms) => Math.round(ms / 1000 * RATE);

  function add(id, more) {
    const { opening, body } = kept.get(id);
    const one = { opening, body, length: body.length / 2, at: 0, wait: 0, level: 1, steps: [], ...more };
    playing.push(one);
    return one;
  }

  function begin() {
    const { id, until, length, fade } = music;
    if (!kept.has(id)) return;
    // Worked out back from when it ends, so whoever turns it on half-way comes in at the right place.
    const past = until ? next() - (until - length) : 0;
    const joined = past > PART_WAY;
    add(id, {
      tune: true, loops: !until, at: joined ? samples(past) : 0, wait: Math.max(0, samples(-past)),
      ...(joined || fade ? { level: 0, steps: [[1, fade || FADE]] } : {}),
    });
    say({ t: 'began', joined });
  }

  const tunes = () => playing.filter((one) => one.tune && !one.ending);

  /** Mixes one thing in. False once it's finished. */
  function mixIn(out, one) {
    const early = one.opening ? one.opening.length / 2 : 0;
    for (let i = 0; i < CHUNK; i++) {
      if (one.wait > 0) {
        one.wait--;
        continue;
      }
      if (!one.loops && one.at >= one.length) return false;
      const step = one.steps[0];
      if (step) {
        step.left ??= Math.max(1, Math.round(step[1] * RATE));
        one.level += (step[0] - one.level) / step.left;
        if (--step.left === 0) one.steps.shift();
      } else if (one.ending) return false;
      // The first time round there's nothing left over from the time before.
      const from = one.at < early ? one.opening : one.body;
      const at = (one.at++ % one.length) * 2;
      out[i * 2] += from[at] * one.level;
      out[i * 2 + 1] += from[at + 1] * one.level;
    }
    return true;
  }

  function chunk() {
    const mixed = new Float32Array(CHUNK * 2);
    playing = playing.filter((one) => mixIn(mixed, one));
    const out = new Int16Array(CHUNK * 2);
    for (let i = 0; i < out.length; i++) out[i] = Math.max(-32768, Math.min(32767, Math.round(mixed[i])));
    made += CHUNK;
    return out;
  }

  const desk = {
    /** Something to play later. `opening` is what to play in place of the start of `body`, the first time round. */
    keep({ id, opening, body }) { kept.set(id, { opening, body }); },
    drop({ id }) { kept.delete(id); },
    /** A new stream: nothing of the last one can be heard. */
    open() {
      open = true;
      running = false;
      made = 0;
      playing = [];
      last = { at: 0, wall: now(), waiting: true };
      desk.tick();
    },
    close() {
      open = false;
      running = false;
    },
    /** How far the player has got, in seconds, and when it had. */
    at({ at, wall, waiting }) {
      last = { at, wall, waiting };
      if (!open || waiting || at < 0.1) return;
      const seen = wall - at * 1000;
      if (!running) {
        running = true;
        zero = seen;
        if (music) begin();
      } else if (Math.abs(seen - zero) < JUMP) {
        zero += (seen - zero) * 0.1;
      } else {
        zero = seen;
        if (!music?.until || !tunes().length) return;
        // It has to end with the clock.
        playing = playing.filter((one) => !one.tune);
        begin();
      }
    },
    /** A sound, to be heard at `due` or as soon after as it can be. */
    sound({ id, due, force = 1 }) {
      if (running && kept.has(id)) add(id, { level: force, wait: Math.max(0, samples(due - next())) });
    },
    /** A tune, round and round, or lasting `length` ms and ending at `until`. With `fade`, it takes that many seconds to come in. */
    music(what) {
      music = what;
      if (running) begin();
    },
    stop({ seconds }) {
      music = null;
      const heard = tunes();
      for (const one of heard) Object.assign(one, { steps: [[0, seconds]], ending: true });
      if (heard.length) say({ t: 'cut' });
    },
    /** Drops back for a moment, so a sound can be heard over it. */
    dip() {
      for (const one of tunes()) one.steps = [[Math.min(one.level, 0.45), 0.04], [Math.min(one.level, 0.45), 0.16], [1, 0.6]];
    },
    /** Makes more than usual, the once. What comes next is heard a little later, until that's been used up. */
    brace() { desk.tick(BRACED); },
    /** Makes what's needed by now. */
    tick(ahead = lead) {
      if (!open) return;
      const { at, wall, waiting } = last;
      const heard = waiting ? at : at + Math.min(UNHEARD, now() - wall) / 1000;
      const want = heard + (running && !waiting ? ahead : TO_START);
      while (made / RATE < want) send(chunk());
    },
  };
  return desk;
}

const TICK_MS = 20;

// Only when it's running as a worker: the tests use it as it is.
if (typeof WorkerGlobalScope !== 'undefined') {
  let port = null;
  let desk = null;
  self.onmessage = ({ data }) => {
    if (data.t === 'set up') {
      const send = (out) => (port || self).postMessage(port ? out : { t: 'chunk', out }, [out.buffer]);
      desk = createDesk({ lead: data.lead, send, say: (what) => self.postMessage(what) });
      setInterval(() => desk.tick(), TICK_MS);
    } else if (data.t === 'port') {
      // Straight to the service worker (live.js), which says when the player has asked for the stream.
      port?.close();
      desk.close();
      port = data.port;
      if (port) port.onmessage = ({ data: t }) => desk[t]();
    } else desk[data.t](data);
  };
}
