// Spelling with a set of letters on a phone: a tray the word builds up in, and the letters under it.
// Tap a letter to use it, tap it in the tray to put it back.
//
// The buttons are made once and then changed. Making new ones for every tap would drop the focus of
// anyone using a keyboard or a switch, and lose the second of two quick taps.

import { h } from '../../shared/client.js';
import { onTap } from './controls.js';

/** onChange(tiles) hears the places of the letters in the tray, in order, after every tap. */
export function createSpeller(letters, onChange) {
  let tiles = [];
  const order = [...letters].map((_, i) => i);   // how the letters are laid out below; shuffling changes only this

  const keys = [...letters].map((letter, i) => {
    const key = h('button.cd-tile', letter);
    onTap(key, () => add(i));
    return key;
  });
  const places = keys.map((_, place) => {
    const button = h('button');
    onTap(button, () => remove(place));
    return button;
  });
  const rack = h('div.cd-rack', keys);
  const spelt = h('p.cd-unseen', { role: 'status' });
  const el = h('div.cd-speller', h('div.cd-tray', places), spelt, rack);

  function render(fresh = -1) {
    places.forEach((button, place) => {
      const i = tiles[place];
      button.className = i == null ? 'cd-slot' : `cd-tile${place === fresh ? ' fresh' : ''}`;
      button.textContent = i == null ? '' : letters[i];
      button.disabled = i == null;
      if (i == null) button.removeAttribute('aria-label');
      else button.setAttribute('aria-label', `Put back ${letters[i]}`);
    });
    // Not disabled, which would throw away the focus of whoever just pressed it.
    keys.forEach((key, i) => key.setAttribute('aria-disabled', String(tiles.includes(i))));
    spelt.textContent = word();
  }

  const word = () => tiles.map((i) => letters[i]).join('');

  function set(next, fresh) {
    tiles = next;
    render(fresh);
    onChange(tiles);
  }

  function add(i) {
    if (!tiles.includes(i)) set([...tiles, i], tiles.length);
  }

  function remove(place) {
    if (place >= tiles.length) return;
    // This place is about to be empty if it held the last letter: move back to the one before.
    if (place === tiles.length - 1 && document.activeElement === places[place]) (places[place - 1] || keys[tiles[place]]).focus();
    set(tiles.filter((_, at) => at !== place));
  }

  render();
  return {
    el,
    tiles: () => tiles,
    word,
    back: () => remove(tiles.length - 1),
    clear: () => set([]),
    shuffle() {
      const before = order.join();
      while (order.join() === before) {
        for (let i = order.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [order[i], order[j]] = [order[j], order[i]];
        }
      }
      rack.append(...order.map((i) => keys[i]));
    },
  };
}
