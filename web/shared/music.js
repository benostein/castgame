// The music: tunes played on the TV under a game, made in code like the sounds (sound.js), so there
// are no audio files here either.
//
// A tune is a few short parts, each a list of who plays what, and an order to play them in:
//
//   { gain, beat, parts: { name: { beats, lines: [[voice, how hard, notes], ...] } }, order }
//     beat    seconds
//     notes   [[beat, 'E3 G3 C4', how long in beats], ...], or for drums a string with a character
//             for each quarter of a beat: x a hit, o a softer one, . nothing. It repeats to fill the part
//     order   the parts to play, over and over. A function if the tune has an ending instead: given
//             the seconds there are to fill, which parts fill them. The beat then stretches a
//             little, so the last part finishes exactly on time
//
// Each part is mixed into one piece of audio before it's due. However busy a tune gets, an old
// Chromecast only ever has two or three things to play at once.

import { addRoom, createNoise, resonate, strike } from './sound.js';

/** Plenty for these instruments, and half the work and memory of the usual 48000. */
export const RATE = 24000;

const NOTES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** 'Bb3' in Hz. */
export function pitch(name) {
  const [, letter, sign, octave] = name.match(/^([A-G])([#b]?)(\d)$/);
  const steps = NOTES[letter] + (sign === '#' ? 1 : sign === 'b' ? -1 : 0) + (octave - 4) * 12;
  return 440 * 2 ** ((steps - 9) / 12);
}

/** Notes that last as long as they're held. [partials, seconds to start, seconds to stop] */
const HELD = {
  brass: [[1, 0.62, 0.42, 0.26, 0.15, 0.08, 0.04], 0.03, 0.09],
  pad: [[1, 0.3, 0.12, 0.04], 0.5, 0.7],
  /** The same, but it grows until it stops. */
  swell: [[1, 0.35, 0.2, 0.08], 0.02, 0.35],
};

function hold(voice, f, seconds) {
  const [partials, attack, release] = HELD[voice];
  const out = new Float32Array(Math.ceil((seconds + release) * RATE));
  partials.forEach((amp, i) => {
    const n = i + 1;
    // Two of each, a hair apart, is what makes it sound like more than one player.
    for (const off of [0.9985, 1.0015]) if (f * n < RATE * 0.45) resonate(out, f * n * off, amp / 3, 1e6, RATE);
  });
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    const grown = voice === 'swell' ? 0.15 + 0.85 * Math.min(1, t / seconds) ** 2 : 1;
    out[i] *= Math.min(1, t / attack) * Math.min(1, (out.length - i) / (release * RATE)) * grown;
  }
  return out;
}

/** The wooden bar the sounds are made of. Low ones ring for longer. */
function bar(f, ring) {
  const out = new Float32Array(Math.ceil((ring * 7 + 0.06) * RATE));
  strike(out, { at: 0, f, v: 0.8, ring }, RATE, createNoise());
  return out;
}

/** A plucked string. Mostly overtones, as TV speakers can't do the note itself this low. */
function bass(f, seconds) {
  const out = new Float32Array(Math.ceil(1.6 * RATE));
  [0.8, 0.7, 0.4, 0.22, 0.12].forEach((amp, i) => resonate(out, f * (i + 1), amp, Math.min(0.42, seconds * 0.6 + 0.08) / (1 + i * 0.5), RATE));
  const start = 0.006 * RATE;
  for (let i = 0; i < start; i++) out[i] *= i / start;
  return out;
}

const NOTE_VOICES = {
  bar: (f, seconds) => bar(f, Math.min(0.42, 0.2 * (523 / f) ** 0.5) * (seconds > 1 ? 1.7 : 1)),
  pluck: (f) => bar(f, Math.min(0.2, 0.1 * (523 / f) ** 0.5)),
  bass,
  brass: (f, seconds) => hold('brass', f, seconds),
  pad: (f, seconds) => hold('pad', f, seconds),
  swell: (f, seconds) => hold('swell', f, seconds),
};

/** Wood and noise: [pitch, how much, how long it rings] for each, then the noise the same way, with how bright. */
function drum(tones, [noise, ring, bright] = [0, 0, 1]) {
  const out = new Float32Array(Math.ceil((Math.max(ring, ...tones.map((t) => t[2])) * 6 + 0.01) * RATE));
  for (const [f, amp, decay] of tones) resonate(out, f, amp, decay, RATE);
  const random = createNoise();
  let low = 0;
  let env = noise;
  const fade = Math.exp(-1 / ((ring || 1) * RATE));
  for (let i = 0; noise && i < out.length; i++, env *= fade) {
    const v = random();
    low += 0.25 * (v - low);
    out[i] += (bright * (v - low) + (1 - bright) * low * 2) * env;
  }
  for (let i = 0; i < 24; i++) out[i] *= i / 24;
  return out;
}

const DRUMS = {
  tick: () => drum([[2100, 0.5, 0.012], [3300, 0.25, 0.007]], [0.12, 0.004, 0.5]),
  tock: () => drum([[1500, 0.45, 0.014], [2350, 0.2, 0.008]], [0.1, 0.004, 0.5]),
  block: () => drum([[880, 0.6, 0.03], [1340, 0.3, 0.018]]),
  hat: () => drum([], [0.3, 0.016, 1]),
  snare: () => drum([[195, 0.35, 0.03]], [0.4, 0.045, 0.6]),
  tom: () => drum([[118, 0.9, 0.09], [190, 0.3, 0.05]], [0.12, 0.01, 0.1]),
  kick: () => drum([[78, 1, 0.09], [150, 0.5, 0.04]], [0.15, 0.006, 0.1]),
  crash: () => drum([], [0.3, 0.28, 0.9]),
};

/** The samples for one note, kept in `made` for the next time it comes up. */
function voice(made, name, note, seconds) {
  const key = `${name} ${note} ${seconds.toFixed(3)}`;
  if (!made.has(key)) made.set(key, note ? NOTE_VOICES[name](pitch(note), seconds) : DRUMS[name]());
  return made.get(key);
}

/** Every hit in a line: [beat, note or null for a drum, beats, how hard]. */
export function hits(line, beats) {
  const [, force, notes] = line;
  if (typeof notes !== 'string') {
    return notes.flatMap(([at, names, long = 0.4]) => names.split(' ').map((n) => [at, n, long, force]));
  }
  const out = [];
  for (let i = 0; i < beats * 4; i++) {
    const c = notes[i % notes.length];
    if (c !== '.') out.push([i / 4, null, 0, c === 'x' ? force : force * 0.5]);
  }
  return out;
}

/** A part's samples. They run past its end, by however long the last notes ring. */
export function renderPart(tune, name, beat, made = new Map()) {
  const { beats, lines } = tune.parts[name];
  const played = lines.flatMap((line) => hits(line, beats)
    .map(([at, note, long, force]) => ({ from: Math.round(at * beat * RATE), force, samples: voice(made, line[0], note, long * beat) })));
  const out = new Float32Array(Math.max(Math.ceil(beats * beat * RATE), ...played.map((p) => p.from + p.samples.length)) + RATE / 20);
  for (const { from, force, samples } of played) for (let i = 0; i < samples.length; i++) out[from + i] += samples[i] * force;
  addRoom(out, RATE);
  for (let i = 0; i < out.length; i++) out[i] *= tune.gain;
  return out;
}

/** Which parts to play, and how long a beat is. With `seconds`, for a tune with an ending, they fill it exactly. */
export function arrange(tune, seconds) {
  if (typeof tune.order !== 'function') return { parts: tune.order, beat: tune.beat };
  const parts = tune.order(seconds);
  return { parts, beat: seconds / parts.reduce((sum, name) => sum + tune.parts[name].beats, 0) };
}

const AHEAD = 1.5;        // seconds. A part is lined up this long before it's due
const SLICE_MS = 8;       // how long to work at making them before letting the page draw
const REST_MS = 12;
const CHECK_MS = 250;
const FADE = 0.35;
const SAME_MS = 1000;
const FINISHED_MS = 400;  // the end of the clock and the news of it can be this far apart

/** Plays tunes through the same output as the sounds, one at a time. */
export function createMusic(sounds) {
  let on = true;
  let wanted = null;     // what should be playing: see play()
  let current = null;    // what is
  let timer = 0;
  let ready = null;      // the parts of the last tune asked for: { tune, beat, parts, buffers, made }

  /** The same one still. When it ends is worked out afresh from every message, so it wobbles a little. */
  const same = (a, b) => a.tune === b.tune && Math.abs((a.until || 0) - (b.until || 0)) < SAME_MS;

  function stop(fade = FADE) {
    if (!current) return;
    const { out, context, sources } = current;
    current = null;
    const now = context.currentTime;
    const level = out.gain.value;
    out.gain.cancelScheduledValues(now);
    out.gain.setValueAtTime(level, now);
    out.gain.linearRampToValueAtTime(0, now + fade);
    sources.forEach((s) => s.stop(now + fade));
  }

  /**
   * Makes every part, a few notes at a time. All at once would freeze an old Chromecast for a second
   * or more, just as a round starts.
   */
  function prepare(context, { tune, time }) {
    const { parts, beat } = time ? arrange(tune, time / 1000) : { parts: Object.keys(tune.parts), beat: tune.beat };
    if (ready?.tune === tune && Math.abs(ready.beat - beat) < 1e-6) return;
    const mine = { tune, beat, buffers: new Map(), made: new Map() };
    ready = mine;
    const work = (function* () {
      for (const name of new Set(parts)) {
        for (const line of tune.parts[name].lines) {
          for (const [, note, long] of hits(line, tune.parts[name].beats)) {
            voice(mine.made, line[0], note, long * beat);
            yield;
          }
        }
        buffer(context, mine, name);
        yield;
      }
      mine.made.clear();
    })();
    const slice = () => {
      if (ready !== mine) return;
      for (const end = performance.now() + SLICE_MS; performance.now() < end;) if (work.next().done) return;
      setTimeout(slice, REST_MS);
    };
    slice();
  }

  function begin(context) {
    const { tune, time, until } = wanted;
    prepare(context, wanted);
    // Working from when it ends means someone who turns it on half-way, or a TV that connects late,
    // comes in at the right place.
    const from = context.currentTime + (until ? (until - time - Date.now()) / 1000 : 0.1);
    const out = context.createGain();
    out.connect(context.destination);
    if (wanted.fade) {
      out.gain.setValueAtTime(0, context.currentTime);
      out.gain.linearRampToValueAtTime(1, context.currentTime + wanted.fade);
    }
    current = { ...wanted, ...arrange(tune, time / 1000), context, out, next: 0, due: from, sources: new Set(), ready };
  }

  function buffer(context, { tune, beat, buffers, made: notes }, name) {
    if (!buffers.has(name)) {
      const samples = renderPart(tune, name, beat, notes);
      const made = context.createBuffer(1, samples.length, RATE);
      made.getChannelData(0).set(samples);
      buffers.set(name, made);
    }
    return buffers.get(name);
  }

  function step() {
    const { context } = sounds;
    if (!on || !wanted || !context) return;
    // Its time stands still while it's asleep, so what was lined up would come out late.
    if (context.state !== 'running') return stop(0);
    if (!current) begin(context);
    const c = current;
    while (c.due < context.currentTime + AHEAD) {
      if (c.next === c.parts.length) {
        if (c.until) return;
        c.next = 0;
      }
      const name = c.parts[c.next];
      // One that goes round and round has no time to keep to, so it waits until this part's been made.
      if (!c.until && !c.ready.buffers.has(name)) {
        c.due = Math.max(c.due, context.currentTime + 0.1);
        return;
      }
      c.next++;
      const at = c.due;
      c.due += c.tune.parts[name].beats * c.beat;
      // Already over, if it's come in part-way.
      if (c.due <= context.currentTime) continue;
      const source = context.createBufferSource();
      source.buffer = buffer(context, c.ready, name);
      source.connect(c.out);
      const missed = Math.max(0, context.currentTime - at);
      if (missed > 0.05) {
        c.out.gain.setValueAtTime(0, context.currentTime);
        c.out.gain.linearRampToValueAtTime(1, context.currentTime + FADE);
      }
      source.start(Math.max(at, context.currentTime), missed);
      c.sources.add(source);
      source.onended = () => c.sources.delete(source);
    }
  }

  const api = {
    /** Gets one ready that'll be wanted soon: {tune}, and `time` if it's known by now. */
    prepare(next) {
      if (on && sounds.context) prepare(sounds.context, next);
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
        if (api.finished()) current = null; else stop();
      }
      wanted = next;
      clearInterval(timer);
      if (!wanted) return;
      timer = setInterval(step, CHECK_MS);
      step();
    },
    /** Drops back for a moment, so a sound can be heard over it. */
    dip() {
      if (!current) return;
      const { gain } = current.out;
      const now = current.context.currentTime;
      const level = gain.value;
      const low = Math.min(level, 0.45);
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(level, now);
      gain.linearRampToValueAtTime(low, now + 0.04);
      gain.setValueAtTime(low, now + 0.2);
      gain.linearRampToValueAtTime(1, now + 0.8);
    },
    /** True while a tune with an ending can be heard. It says when time's nearly up, so nothing else has to. */
    counting: () => Boolean(current?.until),
    /** True once that tune has reached its end. */
    finished: () => Boolean(current?.until) && Date.now() > current.until - FINISHED_MS,
  };
  return api;
}
