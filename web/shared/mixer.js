// Makes the TV's sounds and music, in a worker: on the page itself it'd hold up whatever's moving.
// Told what to make by speaker.js, with an `id` that goes back with it.

import { mix, RATE, toWav } from './music.js';
import { render } from './sound.js';

self.onmessage = ({ data: { id, sound, skip, song } }) => {
  if (sound) {
    const body = toWav(render(sound, RATE), Math.round(skip * RATE));
    self.postMessage({ id, body }, [body.buffer]);
  } else {
    const { opening, body } = mix(song.tune, song.parts, song.beat, song.ends);
    self.postMessage({ id, opening, body }, [opening.buffer, body.buffer]);
  }
};
