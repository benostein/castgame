// Everything the TV plays: the sounds (sound.js) and the music (music.js).
//
// It's all mixed into one stream (desk.js), which goes to one <audio> element that never stops, with silence in it
// when there's nothing to hear. A Chromecast leaves no other way that sounds right:
//
//   - Web Audio only gets asked for about four fifths of what's needed, and the gaps are heard as crackling.
//   - Each <audio> element is a player of its own, and one that isn't playing holds up all the others, while they
//     still say they're playing. Left paused, there's silence. Even starting one breaks up the music, as it waits
//     until it has a second in hand. And more than a few restart the Chromecast.
//
// To an <audio> element the stream is a file, live.wav, that a service worker answers for (tv/live.js). Where there
// can't be one, like the pages in web/dev/, a laptop plays the same stream through Web Audio.

import { arrange, RATE } from './music.js';
import { force, SAME_SOUND_MS, SOUNDS } from './sound.js';

const SCOPE = new URL('../tv/', import.meta.url).href;
const CAN_STREAM = window.isSecureContext && 'serviceWorker' in navigator && window.location.href.startsWith(SCOPE);
/** How far ahead of what's heard the mixing is, in seconds. Any less and a Chromecast runs out. */
const LEAD = /CrKey/.test(navigator.userAgent) ? 0.6 : 0.35;
/** What isn't known about in time is heard this much later, once it's been handed over too. */
const LATE = LEAD + 0.05;

const REPORT_MS = 100;
const AWAKE_MS = 5000;      // a service worker with nothing to do is stopped after 30 seconds
const STUCK_MS = 4000;      // not getting anywhere for this long means starting again
const AGAIN_MS = 1000;
const TAKEOVER_MS = 5000;

let maker = null;
const waiting = new Map();   // id -> what to do with it
let asked = 0;

/** Has a worker make something. Not the desk, as an old Chromecast can take ten seconds over a tune. */
function make(what) {
  if (!maker) {
    maker = new Worker(new URL('./mixer.js', import.meta.url), { type: 'module' });
    maker.onmessage = ({ data }) => {
      waiting.get(data.id)?.(data);
      waiting.delete(data.id);
    };
  }
  return new Promise((done) => {
    waiting.set(++asked, done);
    maker.postMessage({ id: asked, ...what });
  });
}

let desk = null;

/** Tells the desk something, setting it up the first time. */
function tell(what, handOver = []) {
  if (!desk) {
    desk = new Worker(new URL('./desk.js', import.meta.url), { type: 'module' });
    desk.postMessage({ t: 'set up', lead: LEAD });
    if (CAN_STREAM) stream().catch(playHere); else playHere();
  }
  desk.postMessage(what, handOver);
}

/** The service worker, once it's answering for this page. */
async function serviceWorker() {
  const { serviceWorker: workers } = navigator;
  await workers.register(new URL('live.js', SCOPE));
  if (workers.controller) return;
  const taken = new Promise((done, fail) => {
    workers.addEventListener('controllerchange', done, { once: true });
    setTimeout(fail, TAKEOVER_MS, new Error('No service worker'));
  });
  // It takes over by itself when it's new, but not after a reload that was told to skip it.
  (await workers.ready).active.postMessage({ t: 'claim' });
  await taken;
}

/** Plays the stream in the one player, and starts it again whenever it stops. */
async function stream() {
  await serviceWorker();
  const audio = new Audio();
  let moved = 0;      // when it last got anywhere
  let was = 0;
  let again = 0;

  function start() {
    clearTimeout(again);
    again = 0;
    was = 0;
    moved = performance.now();
    const id = `${Date.now()}-${Math.random()}`;
    const { port1, port2 } = new MessageChannel();
    tell({ t: 'port', port: port1 }, [port1]);
    navigator.serviceWorker.controller?.postMessage({ t: 'port', id, port: port2 }, [port2]);
    audio.src = new URL(`live.wav?${id}`, SCOPE).href;
    // A browser on a laptop won't until the page has been tapped. A Chromecast doesn't mind.
    audio.play().catch(restart);
  }
  function restart() {
    if (again) return;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    again = setTimeout(start, AGAIN_MS);
  }

  audio.onended = restart;
  audio.onerror = () => { if (audio.hasAttribute('src')) restart(); };
  setInterval(() => {
    if (again) return;
    const at = audio.currentTime;
    if (at !== was) moved = performance.now();
    was = at;
    if (performance.now() - moved > STUCK_MS) return restart();
    tell({ t: 'at', at, wall: Date.now(), waiting: audio.readyState < 3 });
  }, REPORT_MS);
  setInterval(() => navigator.serviceWorker.controller?.postMessage({ t: 'awake' }), AWAKE_MS);
  start();
}

/** Plays the stream through Web Audio, which is fine on a laptop. */
function playHere() {
  const context = new AudioContext();
  let made = 0;    // seconds
  let next = 0;    // when the next chunk goes, by the context's clock
  const wake = () => context.resume().catch(() => {});
  for (const type of ['click', 'keydown']) document.addEventListener(type, wake, { capture: true, passive: true });
  desk.onmessage = ({ data }) => {
    if (data.t !== 'chunk') return;
    const { out } = data;
    const buffer = context.createBuffer(2, out.length / 2, RATE);
    for (const side of [0, 1]) buffer.getChannelData(side).forEach((_, i, ear) => { ear[i] = out[i * 2 + side] / 32768; });
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    next = Math.max(next, context.currentTime + 0.02);
    source.start(next);
    next += buffer.duration;
    made += buffer.duration;
  };
  tell({ t: 'open' });
  setInterval(() => tell({ t: 'at', at: made - (next - context.currentTime), wall: Date.now(), waiting: context.state !== 'running' }), REPORT_MS);
}

/** Plays the sounds. */
export function createSounds() {
  const last = new Map();      // sound name -> when it was last due, in ms
  let on = true;

  /** Seconds before anything's heard. The dice take a moment to land. That's left out of what's made, so they can start late. */
  const quiet = (name) => Math.min(...SOUNDS[name].hits.map((h) => h.at));

  return {
    /** Anything known about this many seconds before it's due is heard right on time. */
    ahead: LATE,
    /** Works every sound out ahead of time. */
    prepare() {
      for (const name of Object.keys(SOUNDS)) {
        make({ sound: name, skip: quiet(name) }).then(({ body }) => tell({ t: 'keep', id: name, body }, [body.buffer]));
      }
    },
    /** Gets a bit further ahead, for when the page is about to be busy. Play what goes with that first, or it's late. */
    brace() { tell({ t: 'brace' }); },
    /** The host's "Sound effects" switch. */
    enable(value) { on = value; },
    /** Plays a sound now, or `after` seconds from now. */
    play(name, after = 0) {
      if (!on) return;
      const due = Date.now() + after * 1000;
      if (Math.abs(due - (last.get(name) ?? -Infinity)) < SAME_SOUND_MS) return;
      last.set(name, due);
      tell({ t: 'sound', id: name, due: due + quiet(name) * 1000, force: force() });
    },
  };
}

const CHECK_MS = 250;
const FADE = 0.35;
const QUICK = 0.15;       // when there's another to come
const SAME_MS = 1000;
const FINISHED_MS = 400;  // the end of the clock and the news of it can be this far apart

/** Plays tunes, one at a time. */
export function createMusic() {
  let on = true;
  let wanted = null;     // what should be playing: see play()
  let current = null;    // what is, with the `song` it's playing
  let timer = 0;
  let ready = null;      // the last tune asked for: { id, tune, beat, length, made }
  let kept = [];         // that and the one before, as the join screen's comes back after every game
  let songs = 0;

  /** The same one still. When it ends is worked out afresh from every message, so it wobbles a little. */
  const same = (a, b) => a.tune === b.tune && Math.abs((a.until || 0) - (b.until || 0)) < SAME_MS;

  function stop(seconds = FADE) {
    if (!current) return;
    current = null;
    tell({ t: 'stop', seconds });
  }

  function prepare({ tune, time }) {
    const ends = typeof tune.order === 'function';
    if (ends && !time) return;
    const { parts, beat } = arrange(tune, time / 1000);
    // The clock starts it, and it's heard a little after that. So it's a little shorter, to end when the clock does.
    const length = ends ? time - LATE * 1000 : 0;
    const pace = ends ? beat * length / time : beat;
    const mine = kept.find((one) => one.tune === tune && Math.abs(one.beat - pace) < 1e-6) || { id: `tune ${++songs}`, tune, beat: pace, length, made: false };
    ready = mine;
    const had = kept.includes(mine);   // made already, or being made
    const others = kept.filter((one) => one !== mine);
    // Never the one that can be heard: the join screen's plays on while the host tries the options.
    const other = others.find((one) => one === current?.song) || others[others.length - 1];
    for (const one of others) if (one !== other) tell({ t: 'drop', id: one.id });
    kept = other ? [other, mine] : [mine];
    if (had) return;
    make({ song: { tune: { gain: tune.gain, bar: tune.bar, parts: tune.parts }, parts, beat: pace, ends } }).then(({ opening, body }) => {
      if (!kept.includes(mine)) return;
      tell({ t: 'keep', id: mine.id, opening, body }, [opening.buffer, body.buffer]);
      mine.made = true;
      if (ready === mine) step();
    });
  }

  function step() {
    if (!wanted || current || !(on || wanted.always)) return;
    // One with a clock that's run out has nothing left to play.
    if (wanted.until && Date.now() > wanted.until - FINISHED_MS) return;
    prepare(wanted);
    if (!ready?.made) return;
    current = { ...wanted, song: ready };
    tell({ t: 'music', id: ready.id, until: wanted.until, length: ready.length, fade: wanted.fade });
  }

  return {
    /** Gets one ready that'll be wanted soon: {tune}, and `time` if it's known by now. */
    prepare(next) {
      if (on || next.always) prepare(next);
    },
    /** The host's "Music" switch. */
    enable(value) {
      if (on === value) return;
      on = value;
      if (on) step(); else if (!current?.always) stop();
    },
    /**
     * What should be playing from now on: {tune}, or for one with an ending {tune, time, until},
     * where it lasts `time` ms and finishes at `until` on this device's clock. Null for silence.
     * With `fade`, it takes that many seconds to come in. With `always`, the host's switch makes no difference.
     * Asking for what's already playing leaves it be.
     */
    play(next) {
      if (current && !(next && same(current, next))) {
        // One that's played to its end is left to ring.
        if (this.finished()) current = null; else stop(next ? QUICK : FADE);
      }
      wanted = next;
      clearInterval(timer);
      if (!wanted) return;
      timer = setInterval(step, CHECK_MS);
      step();
    },
    /** Drops back for a moment, so a sound can be heard over it. */
    dip() {
      if (current) tell({ t: 'dip' });
    },
    /** True while a tune with an ending can be heard. It says when time's nearly up, so nothing else has to. */
    counting: () => Boolean(current?.until),
    /** True once that tune has reached its end. */
    finished: () => Boolean(current?.until) && Date.now() > current.until - FINISHED_MS,
  };
}
