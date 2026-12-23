// The music: tunes played on the TV under a game, made in code like the sounds (sound.js), so there
// are no audio files here either.
//
// A tune is a few short parts, each a list of who plays what, and an order to play them in:
//
//   { gain, beat, parts: { name: { beats, lines: [[voice, how hard, notes], ...] } }, order }
//     beat    seconds
//     bar     3 for a waltz
//     notes   [[beat, 'E3 G3 C4', how long in beats], ...], or for drums a string with a character
//             for each quarter of a beat: x a hit, o a softer one, . nothing. It repeats to fill the part
//     order   the parts to play, over and over. A function if the tune has an ending instead: given
//             the seconds there are to fill, which parts fill them. The beat then stretches a
//             little, so the last part finishes exactly on time
//
// Each part is mixed into one piece of audio before it's due. However busy a tune gets, an old
// Chromecast only ever has two or three things to play at once.
//
// A tune only says what's played. How it's played is the same for all of them: where everyone sits
// (PLACES), the room they're in (addHall in sound.js), and the small differences between one note and the next (touch).

import { addHall, addRoom, createNoise, resonate, strike } from './sound.js';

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
  /** Warmer than the pad, to go under a tune without being noticed. */
  glow: [[1, 0.2, 0.07], 0.35, 0.6],
  brass: [[1, 0.62, 0.42, 0.26, 0.15, 0.08, 0.04], 0.03, 0.09],
  pad: [[1, 0.3, 0.12, 0.04], 0.5, 0.7],
  /** The same, but it grows until it stops. */
  swell: [[1, 0.35, 0.2, 0.08], 0.02, 0.35],
};

function hold(voice, f, seconds, ear) {
  const [partials, attack, release] = HELD[voice];
  const out = new Float32Array(Math.ceil((seconds + release) * RATE));
  partials.forEach((amp, i) => {
    const n = i + 1;
    // Two of each, a hair apart, is what makes it sound like more than one player.
    // The right ear gets another two, or it would all come from the middle.
    for (const off of ear ? [0.9972, 1.0008] : [0.9985, 1.0015]) if (f * n < RATE * 0.45) resonate(out, f * n * off, amp / 3, 1e6, RATE);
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

/** A small bell: high, soft and slow to fade. For a note or two in the gaps, up where nothing else is. */
function bell(f) {
  const out = new Float32Array(Math.ceil(2.6 * RATE));
  for (const [times, amp, ring] of [[1, 0.8, 0.5], [2.76, 0.1, 0.16], [5.4, 0.03, 0.05]]) if (f * times < RATE * 0.45) resonate(out, f * times, amp, ring, RATE);
  const start = 0.004 * RATE;
  for (let i = 0; i < start; i++) out[i] *= i / start;
  return out;
}

const NOTE_VOICES = {
  bar: (f, seconds) => bar(f, Math.min(0.42, 0.2 * (523 / f) ** 0.5) * (seconds > 1 ? 1.7 : 1)),
  pluck: (f) => bar(f, Math.min(0.2, 0.1 * (523 / f) ** 0.5)),
  bass,
  bell,
  brass: (f, seconds, ear) => hold('brass', f, seconds, ear),
  glow: (f, seconds, ear) => hold('glow', f, seconds, ear),
  pad: (f, seconds, ear) => hold('pad', f, seconds, ear),
  swell: (f, seconds, ear) => hold('swell', f, seconds, ear),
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
  /** A big one, left to ring. Most of it's above the note, as TV speakers can't do the note itself. */
  boom: () => drum([[65.4, 0.8, 0.5], [98, 0.85, 0.42], [130.8, 0.75, 0.36], [156, 0.4, 0.26], [196, 0.35, 0.2]], [0.5, 0.02, 0.05]),
  kick: () => drum([[78, 1, 0.09], [150, 0.5, 0.04]], [0.15, 0.006, 0.1]),
  crash: () => drum([], [0.3, 0.28, 0.9]),
};

/** Seeds in a shaker: they take a moment to land, where a hat is all at once. */
function shake() {
  const out = drum([], [1, 0.03, 0.9]);
  const start = 0.018 * RATE;
  for (let i = 0; i < start; i++) out[i] *= i / start;
  return out;
}
DRUMS.shaker = shake;

/** The samples for one note, kept in `made` for the next time it comes up. */
function voice(made, name, note, seconds, ear = 0) {
  const key = `${name} ${note} ${seconds.toFixed(3)} ${ear}`;
  if (!made.has(key)) made.set(key, note ? NOTE_VOICES[name](pitch(note), seconds, ear) : DRUMS[name]());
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

/**
 * Where everyone sits, from -1 on the left to 1 on the right, and how much of them comes back off the walls.
 * The tune and anything low stay in the middle. Held notes are on both sides at once.
 */
const PLACES = {
  bar: [0, 0.5], pluck: [-0.4, 0.5], bell: [0.45, 0.9], bass: [0, 0.06],
  pad: [0, 0.6], glow: [0, 0.6], swell: [0, 0.8], brass: [0, 0.5],
  tick: [-0.4, 0.25], tock: [0.4, 0.25], block: [0.35, 0.5], hat: [0.5, 0.2], shaker: [-0.5, 0.2],
  snare: [0.12, 0.4], tom: [-0.2, 0.4], kick: [0, 0.06], boom: [0, 0.6], crash: [-0.3, 0.5],
};
/** How far apart the notes of a chord are, from the lowest on the left to the highest on the right. */
const FAN = 0.3;

const LOW = Math.log2(130);
const ROLLED = ['bar', 'pluck'];
const STEADY = ['tick', 'tock'];   // a clock doesn't wander
const LATE = 0.004;                // seconds
const ROLL = 0.006;                // seconds later for each octave up, so a chord goes from the bottom

/**
 * Everything in a part as it's played: [voice, note, seconds, when, how hard, where]. With `touch`, notes
 * are a hair early or late, never quite as hard as the last, and lean on the beat and on the high notes,
 * the way people do. It comes out the same every time.
 */
export function perform(tune, name, beat, touch = true) {
  const { beats, lines } = tune.parts[name];
  const random = createNoise();
  for (let i = 0; i < name.length + name.charCodeAt(0); i++) random();
  // Everyone's early or late together. Apart, two playing the same note would cancel each other out.
  const slips = new Map();
  const slip = (at) => {
    if (!slips.has(at)) slips.set(at, random() * LATE);
    return slips.get(at);
  };
  const leads = lines.some(([who]) => who === 'bar');
  return lines.flatMap((line) => {
    const [who] = line;
    const all = hits(line, beats);
    const heights = all.map(([, note]) => (note ? Math.log2(pitch(note)) : 0));
    const middle = heights.reduce((sum, v) => sum + v, 0) / heights.length;
    return all.map(([at, note, long, force], i) => {
      const chord = note ? all.filter(([when]) => when === at).map(([, other]) => pitch(other)).sort((a, b) => a - b) : [];
      const place = chord.indexOf(note && pitch(note));
      let side = PLACES[who][0];
      // With no bar to play it, the plucks have the tune.
      if (who === 'pluck' && chord.length === 1 && !leads) side = 0;
      if (chord.length > 1) side += FAN * (place / (chord.length - 1) - 0.5);
      let when = at * beat;
      let hard = force;
      if (touch && STEADY.includes(who)) hard *= 1 + random() * 0.05;
      else if (touch) {
        when = Math.max(0, when + slip(at) + (ROLLED.includes(who) ? Math.max(0, heights[i] - LOW) * ROLL : 0));
        const weight = at % (tune.bar === 3 ? 3 : 2) === 0 ? 1.12 : at % 1 === 0 ? 1.06 : 0.95;
        hard *= weight * (1 + random() * 0.09) * (note ? 1 + 0.2 * Math.max(-1, Math.min(1, heights[i] - middle)) : 1);
      }
      return [who, note, long * beat, when, hard, side];
    });
  });
}

/** Makes a part a little at a time, and returns it: the samples for each ear. They run past its end, by however long the last notes ring. */
function* making(tune, name, beat, made, { sides = true, hall = true, touch = true } = {}) {
  const played = [];
  for (const [who, note, seconds, when, force, side] of perform(tune, name, beat, touch)) {
    const samples = [voice(made, who, note, seconds), HELD[who] && sides ? voice(made, who, note, seconds, 1) : null];
    const angle = ((sides ? side : 0) + 1) * Math.PI / 4;
    played.push({ who, from: Math.round(when * RATE), samples, gains: [Math.cos(angle), Math.sin(angle)].map((v) => v * Math.SQRT2 * force), force });
    yield;
  }
  const length = Math.max(Math.ceil(tune.parts[name].beats * beat * RATE), ...played.map((p) => p.from + p.samples[0].length)) + (hall ? RATE : RATE / 20);
  const ears = [new Float32Array(length), new Float32Array(length)];
  const sent = hall && new Float32Array(length);
  for (const { who, from, samples: [one, other], gains, force } of played) {
    ears.forEach((ear, n) => {
      const samples = n && other ? other : one;
      for (let i = 0; i < samples.length; i++) ear[from + i] += samples[i] * gains[n];
    });
    const share = PLACES[who][1] * force;
    if (hall) for (let i = 0; i < one.length; i++) sent[from + i] += one[i] * share;
    yield;
  }
  for (const ear of ears) { addRoom(ear, RATE); yield; }
  if (hall) yield* addHall(ears, sent, RATE);
  const end = RATE / 20;
  for (const ear of ears) for (let i = 0; i < length; i++) ear[i] *= tune.gain * Math.min(1, (length - 1 - i) / end);
  return ears;
}

/** The whole of a part at once: [left, right]. */
export function renderPart(tune, name, beat, made = new Map(), how = {}) {
  const work = making(tune, name, beat, made, how);
  for (;;) {
    const { done, value } = work.next();
    if (done) return value;
  }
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
        if (!mine.buffers.has(name)) mine.buffers.set(name, filled(context, yield* making(tune, name, beat, mine.made)));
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

  function filled(context, ears) {
    const made = context.createBuffer(2, ears[0].length, RATE);
    ears.forEach((ear, side) => made.getChannelData(side).set(ear));
    return made;
  }

  /** A part, made there and then if it isn't ready. */
  function buffer(context, { tune, beat, buffers, made }, name) {
    if (!buffers.has(name)) buffers.set(name, filled(context, renderPart(tune, name, beat, made)));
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
