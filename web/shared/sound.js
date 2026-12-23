// The sounds: one wooden bar, hit with a soft mallet. The music (music.js) is built on the same one.
//
// Everything is that same bar, so the games sound like they belong together. What changes is only
// which note, how many, and how long it rings. The same kind of moment sounds the same in every
// game, whoever it's about.
//
// There are no audio files. Each sound is a short list of hits, worked out into samples the first
// time it's needed, so there's nothing to download, decode or license. render() is plain maths and
// runs in Node too, which is how the levels are checked.
//
// Loudness is set per sound, in dB, by how often it's heard: the more often, the quieter. Measured
// the way broadcasters do it, TV speech is about -24 LUFS. The winner comes close to that, and
// everything else stays under it.

import { knocks } from './throw.js';

// Few notes, from one chord, so any that overlap sound fine together.
const [G3, D4, G4, B4, D5, G5] = [196.0, 293.66, 392.0, 493.88, 587.33, 783.99];

// How the bar is made: how softly it starts (seconds), how much of the brighter ring on top is
// heard, and how much of the mallet landing. Turning any of these up makes it harsher.
const ATTACK = 0.0045;
const OVERTONE = 0.08;
const KNOCK = 0.06;

/** One hit: when (seconds), which note, how hard, and how long it rings. */
const hit = (at, f, v, ring) => ({ at, f, v, ring });

/** Dice on a table: a dry knock each time one lands, when the ones on the screen do (dice.js). */
const clatter = (count) => knocks(count).map(({ at, die, hard }) => hit(at / 1000, [B4, G4, D5, G4, B4, D4][die % 6], hard, 0.016 + hard * 0.012));

export const SOUNDS = {
  // Someone did something.
  join: { level: -28, hits: [hit(0, D5, 1, 0.22)] },
  /** A game picked from the shelf. One short knock, lower than the join screen's melody, or it would pass for part of it. */
  pick: { level: -27, hits: [hit(0, G3, 1, 0.07), hit(0, D4, 0.6, 0.05)] },
  play: { level: -30, hits: [hit(0, G4, 1, 0.11)] },
  /** A play worth looking up for: the same note, then a jump up. */
  good: { level: -27, hits: [hit(0, G4, 0.7, 0.1), hit(0.09, D5, 1, 0.2)] },
  /** Someone's been caught out, and has to stop. Low, twice: everything else either stays put or moves about higher up. */
  wrong: { level: -24.5, hits: [hit(0, G3, 0.9, 0.08), hit(0.13, G3, 1, 0.2)] },
  /** Dice being thrown, one for each number of them. It takes the place of `play`. */
  roll1: { level: -30, hits: clatter(1) },
  roll2: { level: -29, hits: clatter(2) },
  roll3: { level: -28, hits: clatter(3) },
  roll4: { level: -28, hits: clatter(4) },
  roll5: { level: -28, hits: clatter(5) },
  roll6: { level: -28, hits: clatter(6) },
  /** Something put to one side, or picked up again. The lightest touch there is. */
  keep: { level: -31, hits: [hit(0, B4, 1, 0.05)] },
  turn: { level: -36, hits: [hit(0, D4, 1, 0.07)] },
  /** On your own phone. High, as phone speakers can't do low notes. */
  nudge: { level: -26, hits: [hit(0, G5, 0.75, 0.09), hit(0.13, G5, 1, 0.18)] },

  // The whole room: up to begin, down to end.
  start: { level: -25, hits: [hit(0, G4, 0.75, 0.16), hit(0.1, B4, 0.85, 0.16), hit(0.2, D5, 1, 0.3)] },
  end: { level: -25, hits: [hit(0, D5, 0.85, 0.2), hit(0.14, G4, 1, 0.36)] },
  win: { level: -22.5, hits: [hit(0, G4, 0.75, 0.16), hit(0.1, B4, 0.8, 0.16), hit(0.2, D5, 0.9, 0.2), hit(0.36, G5, 1, 0.42), hit(0.36, B4, 0.5, 0.42)] },
  // The note `end` starts on, so the count leads into it.
  tick: { level: -33, hits: [hit(0, D5, 1, 0.035)] },
};

/** Noise that's the same every time. */
export function createNoise() {
  let seed = 7;
  return () => { seed = (seed * 16807) % 2147483647; return seed / 1073741823.5 - 1; };
}

/** Adds one hit of the bar to `out`. */
export function strike(out, { at, f, v, ring }, rate, random) {
  const from = Math.round(at * rate);
  const length = Math.min(out.length - from, Math.ceil(tail(ring) * rate));
  const wave = new Float32Array(length);
  // Bars like these ring at about 4 and 9 times the note as well, for much less time.
  for (const [pitch, amp, decay] of [[f, 1, ring], [f * 3.93, OVERTONE, ring * 0.26], [f * 9.2, OVERTONE * 0.25, ring * 0.1]]) {
    // Too high for this many samples a second: it would fold back down as a wrong note.
    if (pitch < rate / 2) resonate(wave, pitch, amp, decay, rate);
  }
  // The mallet landing: a puff of noise with the hiss taken off.
  const cut = 1 - Math.exp(-2 * Math.PI * 1300 / rate);
  const fade = Math.exp(-1 / (0.006 * rate));
  let low = 0;
  let env = KNOCK;
  for (let i = 0; i < length && env > 1e-4; i++, env *= fade) {
    low += cut * (random() - low);
    wave[i] += low * env;
  }
  const soften = Math.exp(-1 / (ATTACK * rate));
  let closed = 1;
  for (let i = 0; i < length; i++, closed *= soften) out[from + i] += wave[i] * v * (1 - closed);
}

/** How long a hit takes to die away completely. */
const tail = (ring) => ring * 7 + 0.06;

/** Adds a note that dies away. Two multiplications a sample, as an old Chromecast is slow at sines. */
export function resonate(wave, f, amp, decay, rate) {
  const w = 2 * Math.PI * f / rate;
  const r = Math.exp(-1 / (decay * rate));
  const a = 2 * r * Math.cos(w);
  const b = r * r;
  let y1 = 0;
  let y2 = -amp * Math.sin(w) / r;
  for (let i = 0; i < wave.length; i++) {
    const y = a * y1 - b * y2;
    wave[i] += y;
    y2 = y1;
    y1 = y;
  }
}

/** A little of the room: a few faint, dulled echoes, so it doesn't sound like it's in a vacuum. */
export function addRoom(out, rate) {
  const dry = out.slice();
  for (const [ms, gain] of [[11, 0.16], [19, 0.12], [29, 0.08], [43, 0.05]]) {
    const delay = Math.round(ms * rate / 1000);
    let low = 0;
    for (let i = delay; i < out.length; i++) {
      low += 0.3 * (dry[i - delay] - low);
      out[i] += low * gain;
    }
  }
}

/** How loud the loudest tenth of a second is. Not the peak: a click peaks high but sounds quiet. */
export function loudest(out, rate) {
  const window = Math.round(rate / 10);
  let sum = 0;
  let most = 0;
  for (let i = 0; i < out.length; i++) {
    sum += out[i] * out[i] - (i >= window ? out[i - window] * out[i - window] : 0);
    most = Math.max(most, sum);
  }
  return Math.sqrt(most / window);
}

/** The samples for a sound, from -1 to 1. */
export function render(name, rate = 48000) {
  const { level, hits } = SOUNDS[name];
  const out = new Float32Array(Math.ceil(Math.max(...hits.map((h) => h.at + tail(h.ring))) * rate));
  const random = createNoise();
  for (const h of hits) strike(out, h, rate, random);
  addRoom(out, rate);
  const gain = 10 ** (level / 20) / loudest(out, rate);
  const end = Math.round(rate * 0.01);
  for (let i = 0; i < out.length; i++) out[i] *= gain * Math.min(1, (out.length - 1 - i) / end);
  return out;
}

const SAME_SOUND_MS = 120;

/**
 * Plays sounds on this page. Browsers keep a page quiet until it's been tapped, so every tap
 * makes sure it's awake: iPhones also put it back to sleep after a call or a spell in the background.
 *
 * With `ambient`, iPhones treat it as background sound: the silent switch mutes it, and it isn't
 * meant to stop someone's music. For phones, not the TV.
 */
export function createSounds({ ambient = false } = {}) {
  const Context = window.AudioContext || window.webkitAudioContext;
  const buffers = new Map();   // sound name -> AudioBuffer
  const last = new Map();      // sound name -> when it was last due, in ms
  let context = null;
  let on = true;

  function wake() {
    if (!Context) return;
    if (!context) {
      try {
        if (ambient && navigator.audioSession) navigator.audioSession.type = 'ambient';
        context = new Context();
      } catch {
        return;   // no sound card, or too many pages using it: the game's fine without
      }
    }
    if (context.state !== 'running') context.resume()?.catch?.(() => {});
  }
  for (const type of ['click', 'touchend', 'keydown']) document.addEventListener(type, wake, { capture: true, passive: true });

  function buffer(name) {
    if (!buffers.has(name)) {
      const samples = render(name, context.sampleRate);
      const made = context.createBuffer(1, samples.length, context.sampleRate);
      made.getChannelData(0).set(samples);
      buffers.set(name, made);
    }
    return buffers.get(name);
  }

  return {
    wake,
    /** What everything here plays through, once there is one. The music shares it. */
    get context() { return context; },
    /** Works every sound out ahead of time, in small steps, so the first one isn't late on a slow TV. */
    prepare() {
      const names = Object.keys(SOUNDS);
      const next = () => {
        if (!context || !names.length) return;
        buffer(names.shift());
        setTimeout(next, 50);
      };
      next();
    },
    /** The host's "Sound effects" switch. */
    enable(value) { on = value; },
    /** Plays a sound now, or `after` seconds from now. */
    play(name, after = 0) {
      if (!on || !context) return;
      // Asleep. Better to miss this one than have it turn up late.
      if (context.state !== 'running') return wake();
      // Several people at once would otherwise stack up into one loud hit.
      const due = performance.now() + after * 1000;
      if (Math.abs(due - (last.get(name) ?? -Infinity)) < SAME_SOUND_MS) return;
      last.set(name, due);
      const source = context.createBufferSource();
      source.buffer = buffer(name);
      // Nobody hits a bar exactly as hard twice, and an exact repeat is what gets tiring.
      const force = context.createGain();
      force.gain.value = 1 - Math.random() * 0.2;
      source.connect(force);
      force.connect(context.destination);
      source.start(context.currentTime + after);
    },
  };
}
