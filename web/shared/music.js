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
// The whole tune is mixed into one track before it's played (mix, and speaker.js has the playing). However
// busy a tune gets, an old Chromecast only ever has the one thing to play.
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

/** A part: the samples for each ear. They run past its end, by however long the last notes ring. */
export function renderPart(tune, name, beat, made = new Map(), { sides = true, hall = true, touch = true } = {}) {
  const played = perform(tune, name, beat, touch).map(([who, note, seconds, when, force, side]) => {
    const samples = [voice(made, who, note, seconds), HELD[who] && sides ? voice(made, who, note, seconds, 1) : null];
    const angle = ((sides ? side : 0) + 1) * Math.PI / 4;
    return { who, from: Math.round(when * RATE), samples, gains: [Math.cos(angle), Math.sin(angle)].map((v) => v * Math.SQRT2 * force), force };
  });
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
  }
  for (const ear of ears) addRoom(ear, RATE);
  if (hall) addHall(ears, sent, RATE);
  const end = RATE / 20;
  for (const ear of ears) for (let i = 0; i < length; i++) ear[i] *= tune.gain * Math.min(1, (length - 1 - i) / end);
  return ears;
}

/** Which parts to play, and how long a beat is. With `seconds`, for a tune with an ending, they fill it exactly. */
export function arrange(tune, seconds) {
  if (typeof tune.order !== 'function') return { parts: tune.order, beat: tune.beat };
  const parts = tune.order(seconds);
  return { parts, beat: seconds / parts.reduce((sum, name) => sum + tune.parts[name].beats, 0) };
}

/** Samples as a WAV file holds them: left and right in turn, 16 bits each. */
export function toWav([left, right], from = 0) {
  const out = new Int16Array((left.length - from) * 2);
  for (let i = 0; i < out.length; i += 2) {
    out[i] = Math.max(-1, Math.min(1, left[from + i / 2])) * 32767;
    out[i + 1] = Math.max(-1, Math.min(1, right[from + i / 2])) * 32767;
  }
  return out;
}

/**
 * The parts one after another, each still ringing as the next comes in: { opening, body }, as toWav has them.
 * One that `ends` is all in `body`, with room for the last notes. Otherwise `body` is made to go straight
 * round again, so it starts with the last notes of the time before. The first time there wasn't one, so
 * `opening` is what to play in place of the start of it.
 */
export function mix(tune, parts, beat, ends) {
  const starts = [];
  let total = 0;
  for (const name of parts) {
    starts.push(Math.round(total * beat * RATE));
    total += tune.parts[name].beats;
  }
  const length = Math.round(total * beat * RATE);
  // One part at a time, wherever it comes, so there's never more than one of them in memory.
  const made = new Map();
  const body = new Int16Array(length * 2);
  let over = new Int16Array(0);
  for (const name of new Set(parts)) {
    const samples = toWav(renderPart(tune, name, beat, made));
    parts.forEach((other, n) => {
      if (other !== name) return;
      const from = starts[n] * 2;
      const past = from + samples.length - body.length;
      if (past > over.length) {
        const longer = new Int16Array(past);
        longer.set(over);
        over = longer;
      }
      for (let i = 0; i < samples.length; i++) {
        const at = from + i;
        if (at < body.length) body[at] += samples[i]; else over[at - body.length] += samples[i];
      }
    });
  }
  if (ends) {
    const whole = new Int16Array(body.length + over.length);
    whole.set(body);
    whole.set(over, body.length);
    return { opening: new Int16Array(0), body: whole };
  }
  over = over.subarray(0, body.length);
  const opening = body.slice(0, over.length);
  for (let i = 0; i < over.length; i++) body[i] += over[i];
  return { opening, body };
}
