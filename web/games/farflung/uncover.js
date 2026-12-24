// A picture on the TV under a sheet of tiles, which come off one at a time. It knows nothing about what's under
// there or what it's for.

import { h } from '../../shared/client.js';

/** Which order the tiles come off in. It's the same every time for the same `seed`, so a TV that's reloaded carries on. */
export function shuffled(count, seed) {
  const order = Array.from({ length: count }, (_, i) => i);
  let n = (seed + 1) * 7919;
  for (let i = count - 1; i > 0; i--) {
    n = (n * 48271) % 2147483647;
    const j = n % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

/** createUncover(frame) -> { show(picture, {across, down, seed}), uncover(part) }. `part` goes from 0 to 1. */
export function createUncover(frame) {
  let tiles = [];
  let gone = 0;

  return {
    show(picture, { across, down, seed }) {
      gone = 0;
      const all = Array.from({ length: across * down }, (_, i) => {
        const tile = h('div.cover');
        // They overlap a little, or the picture shows through between two of them.
        tile.style.cssText = `left: ${((i % across) / across) * 100}%; top: ${(Math.floor(i / across) / down) * 100}%; width: calc(${100 / across}% + 0.2vh); height: calc(${100 / down}% + 0.2vh)`;
        return tile;
      });
      tiles = shuffled(all.length, seed).map((i) => all[i]);
      frame.replaceChildren(picture, ...all);
    },
    /** Tiles only ever come off. */
    uncover(part) {
      const to = Math.ceil(Math.min(1, Math.max(0, part)) * tiles.length);
      for (; gone < to; gone++) tiles[gone].classList.add('off');
    },
  };
}
