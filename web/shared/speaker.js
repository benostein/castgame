// Everything the TV plays: the sounds (sound.js) and the music (music.js).
//
// It all goes through <audio> elements, as if they were files, and not through Web Audio. A Chromecast can't
// keep up with Web Audio: it only gets round to asking for about four fifths of what it needs, whatever
// the settings, and the gaps are heard as crackling. It plays files at full speed.
//
// It can't have many players open, though. Eight at once restarted a Chromecast, and four are fine, so that's
// all there are: one for the music, and three that take turns with the sounds.

import { arrange, RATE } from './music.js';
import { force, SAME_SOUND_MS, SOUNDS } from './sound.js';

/**
 * How long a player takes to be heard, in seconds, so anything we know about in time is started early: with the
 * same sound as last time, with a new one, and with the music. Measured on a Chromecast, and on a laptop.
 */
const [AGAIN, NEW, MUSIC] = /CrKey/.test(navigator.userAgent) ? [0.12, 0.45, 0.23] : [0.03, 0.06, 0.05];
const PLAYERS = 3;
/** Heard the most, so they're in the players to begin with. */
const USUAL = ['play', 'good', 'turn'];

let worker = null;
const waiting = new Map();   // id -> what to do with it
let asked = 0;

/** Has the worker make something. */
function make(what) {
  if (!worker) {
    worker = new Worker(new URL('./mixer.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      waiting.get(data.id)?.(data);
      waiting.delete(data.id);
    };
  }
  return new Promise((done) => {
    waiting.set(++asked, done);
    worker.postMessage({ id: asked, ...what });
  });
}

/** An address for a WAV file with these pieces in it, one after another. */
function file(pieces) {
  const size = pieces.reduce((sum, piece) => sum + (piece.byteLength ?? piece.size), 0);
  const head = new DataView(new ArrayBuffer(44));
  const text = (at, letters) => [...letters].forEach((c, i) => head.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  head.setUint32(4, 36 + size, true);
  text(8, 'WAVEfmt ');
  head.setUint32(16, 16, true);
  head.setUint16(20, 1, true);
  head.setUint16(22, 2, true);
  head.setUint32(24, RATE, true);
  head.setUint32(28, RATE * 4, true);
  head.setUint16(32, 4, true);
  head.setUint16(34, 16, true);
  text(36, 'data');
  head.setUint32(40, size, true);
  return URL.createObjectURL(new Blob([head.buffer, ...pieces], { type: 'audio/wav' }));
}

function createPlayer(kind) {
  const audio = new Audio();
  audio.preload = 'auto';
  audio.dataset.kind = kind;
  return audio;
}

/** Plays the sounds. A browser on a laptop stays quiet until the page has been tapped; a Chromecast doesn't. */
export function createSounds() {
  const files = new Map();     // sound name -> the address of it
  const last = new Map();      // sound name -> when it was last due, in ms
  const players = Array.from({ length: PLAYERS }, () => ({ audio: createPlayer('sound'), name: '', used: 0 }));
  let on = true;

  // One that's been played is slow to start again, so it's wound back straight away.
  for (const { audio } of players) audio.onended = () => { audio.currentTime = 0; };

  /** Seconds before anything's heard. The dice take a moment to land. That's left out of the file, so they can start late. */
  const quiet = (name) => Math.min(...SOUNDS[name].hits.map((h) => h.at));

  function put(player, name) {
    player.name = name;
    player.audio.src = files.get(name);
  }

  function start(name) {
    if (!on || !files.has(name)) return;
    const idle = players.filter(({ audio }) => audio.paused);
    const player = idle.find((p) => p.name === name) || (idle.length ? idle : players).reduce((a, b) => (b.used < a.used ? b : a));
    const { audio } = player;
    player.used = performance.now();
    if (player.name !== name) put(player, name);
    else if (!audio.paused) audio.currentTime = 0;
    audio.volume = force();
    audio.play().catch(() => {});
  }

  return {
    /** Works every sound out ahead of time. */
    prepare() {
      for (const name of Object.keys(SOUNDS)) {
        make({ sound: name, skip: quiet(name) }).then(({ body }) => {
          files.set(name, file([body]));
          const player = players[USUAL.indexOf(name)];
          if (player && !player.name) put(player, name);
        });
      }
    },
    /** The host's "Sound effects" switch. */
    enable(value) { on = value; },
    /** Plays a sound now, or `after` seconds from now. */
    play(name, after = 0) {
      if (!on) return;
      const due = performance.now() + after * 1000;
      if (Math.abs(due - (last.get(name) ?? -Infinity)) < SAME_SOUND_MS) return;
      last.set(name, due);
      const wait = after + quiet(name) - (players.some((p) => p.name === name && p.audio.paused) ? AGAIN : NEW);
      if (wait > 0) setTimeout(start, wait * 1000, name); else start(name);
    },
  };
}

const CHECK_MS = 250;
const STEP_MS = 30;       // between changes in volume
const FADE = 0.35;
const QUICK = 0.15;       // when there's another to come
const LAPS = 10;          // how often a tune goes round before it has to be started again
const SAME_MS = 1000;
const FINISHED_MS = 400;  // the end of the clock and the news of it can be this far apart
const PART_WAY = 0.3;     // seconds. Any less and it may as well start from the top
const CLOSE = 0.1;

/** Plays tunes, one at a time. */
export function createMusic() {
  const audio = createPlayer('music');
  let on = true;
  let wanted = null;     // what should be playing: see play()
  let current = null;    // what is
  let timer = 0;
  let fading = 0;
  let ready = null;      // the last tune asked for: { tune, beat, address }, with no address until it's been made
  let kept = [];         // that and the one before, as the join screen's comes back after every game
  let starting = false;
  let stopping = false;
  let finding = 0.3;     // how long it takes to find a place part-way in, in seconds. A guess until it's been done once

  /** The same one still. When it ends is worked out afresh from every message, so it wobbles a little. */
  const same = (a, b) => a.tune === b.tune && Math.abs((a.until || 0) - (b.until || 0)) < SAME_MS;

  /** Goes through [volume, seconds to get there] one after another. */
  function fade(steps, then) {
    clearInterval(fading);
    let from = audio.volume;
    let began = performance.now();
    fading = setInterval(() => {
      const [to, seconds] = steps[0];
      const done = Math.min(1, (performance.now() - began) / 1000 / seconds);
      audio.volume = from + (to - from) * done;
      if (done < 1) return;
      steps.shift();
      from = to;
      began = performance.now();
      if (steps.length) return;
      clearInterval(fading);
      then?.();
    }, STEP_MS);
  }

  /** Fades it out. There's only the one player, so whatever's next waits until it has. */
  function stop(seconds = FADE) {
    if (!current) return;
    current = null;
    stopping = true;
    fade([[0, seconds]], () => {
      audio.pause();
      stopping = false;
      step();
    });
  }

  /** Puts the tune that's ready in the player, in place of the last one. */
  function load() {
    if (audio.src !== ready.address) audio.src = ready.address;
  }

  function prepare({ tune, time }) {
    // It's heard a little after it's started, so it's a little shorter, to end when the clock does.
    const ends = typeof tune.order === 'function';
    if (ends && !time) return;
    const { parts, beat } = arrange(tune, time / 1000);
    const pace = ends ? beat * (1 - MUSIC * 1000 / time) : beat;
    const is = (one) => one?.tune === tune && Math.abs(one.beat - pace) < 1e-6;
    if (is(ready)) return;
    const mine = kept.find(is) || { tune, beat: pace, address: '' };
    ready = mine;
    const had = kept.includes(mine);
    const others = kept.filter((one) => one !== mine);
    // Never the one that can be heard: the join screen's plays on while the host tries the options.
    const other = others.find((one) => one.address && one.address === audio.src && !audio.paused) || others[others.length - 1];
    for (const { address } of others) if (address && address !== other.address) URL.revokeObjectURL(address);
    kept = other ? [other, mine] : [mine];
    if (had) {
      if (mine.address && audio.paused) load();
      return;
    }
    make({ song: { tune: { gain: tune.gain, bar: tune.bar, parts: tune.parts }, parts, beat: pace, ends } }).then(({ opening, body }) => {
      if (!kept.includes(mine)) return;
      // The same piece again and again, which takes no more room than having it once, and no gap between them.
      const round = new Blob([body]);
      mine.address = file(ends ? [round] : [opening, body.subarray(opening.length), ...Array(LAPS - 1).fill(round)]);
      if (ready !== mine) return;
      if (audio.paused) load();
      step();
    });
  }

  async function begin() {
    const { time, until, fade: slowly } = wanted;
    const mine = { ...wanted };
    // Working from when it ends means someone who turns it on half-way, or a TV that connects late,
    // comes in at the right place.
    const place = () => (until ? (Date.now() - until + time) / 1000 - MUSIC : 0);
    if (place() < -MUSIC) return setTimeout(step, (-place() - MUSIC) * 1000);
    const partWay = place() > PART_WAY;
    clearInterval(fading);
    current = mine;
    starting = true;
    load();
    audio.volume = partWay || slowly ? 0 : 1;
    audio.currentTime = partWay ? place() + finding : 0;
    try {
      await audio.play();
      const off = place() - audio.currentTime;
      if (partWay && current === mine) {
        finding = Math.max(0, finding + off);
        // Nobody's heard any of it yet, so there's time for another go.
        if (Math.abs(off) > CLOSE) audio.currentTime = place() + finding;
      }
    } catch {
      // Not until the page has been tapped, or it's been stopped already.
      if (current === mine) current = null;
    }
    starting = false;
    if (current === mine && (partWay || slowly)) fade([[1, slowly || FADE]]);
  }

  function step() {
    if (!on || !wanted || current || starting || stopping) return;
    // One with a clock that's run out has nothing left to play.
    if (wanted.until && Date.now() > wanted.until - FINISHED_MS) return;
    prepare(wanted);
    if (ready?.address) begin();
  }

  // Round as many times as there are, so from the top.
  audio.onended = () => { if (current && !current.until) current = null; };

  const api = {
    /** Gets one ready that'll be wanted soon: {tune}, and `time` if it's known by now. */
    prepare(next) {
      if (on) prepare(next);
    },
    /** The host's "Music" switch. */
    enable(value) {
      if (on === value) return;
      on = value;
      if (on) step(); else stop();
    },
    /**
     * What should be playing from now on: {tune}, or for one with an ending {tune, time, until},
     * where it lasts `time` ms and finishes at `until` on this device's clock. Null for silence.
     * With `fade`, it takes that many seconds to come in.
     * Asking for what's already playing leaves it be.
     */
    play(next) {
      if (current && !(next && same(current, next))) {
        // One that's played to its end is left to ring.
        if (api.finished()) current = null; else stop(next ? QUICK : FADE);
      }
      wanted = next;
      clearInterval(timer);
      if (!wanted) return;
      timer = setInterval(step, CHECK_MS);
      step();
    },
    /** Drops back for a moment, so a sound can be heard over it. */
    dip() {
      if (current) fade([[Math.min(audio.volume, 0.45), 0.04], [Math.min(audio.volume, 0.45), 0.16], [1, 0.6]]);
    },
    /** True while a tune with an ending can be heard. It says when time's nearly up, so nothing else has to. */
    counting: () => Boolean(current?.until),
    /** True once that tune has reached its end. */
    finished: () => Boolean(current?.until) && Date.now() > current.until - FINISHED_MS,
  };
  return api;
}
