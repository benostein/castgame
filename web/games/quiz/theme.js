// Turns the notes of a tune to name into one the TV can play. Only the tune, on the wooden bar: working out what it is
// from that is the question.

/** Seconds of quiet before it starts, and before it comes round again, so it's clear of the sound a question makes. */
const GAP = 1.2;
/** Seconds. A longer note than this is held as well, as a wooden bar doesn't ring for long. */
const RINGS = 0.5;
/** Louder than music that's only there for company, but not than the winner. */
const GAIN = 0.105;

let last = null;   // what plays has to be the very same one each time, or it'd start again

export function tuneFrom({ notes, beat }) {
  const key = `${beat} ${notes.join(' ')}`;
  if (last?.key === key) return last.tune;
  let at = Math.ceil(GAP / beat);
  const played = [];
  for (const note of notes) {
    const [name, beats = 1] = note.split(':');
    if (name !== '-') played.push([at, name, Number(beats)]);
    at += Number(beats);
  }
  const held = played.filter(([, , beats]) => beats * beat > RINGS).map(([from, name, beats]) => [from, name, beats * 0.9]);
  const lines = [['bar', 0.6, played]];
  if (held.length) lines.push(['glow', 0.22, held]);
  last = { key, tune: { gain: GAIN, beat, parts: { theme: { beats: at, lines } }, order: ['theme'] } };
  return last.tune;
}
