// A few things to put in order: on a phone by tapping them one after another, and on the TV, where they slide into
// the right order and then say when each was. It knows nothing about the question.

import { h } from '../../shared/client.js';
import { slide } from '../../shared/ui.js';

/**
 * What a tap does to the order so far. The next one goes on the end, and the last goes on by itself, as there's only
 * one place left for it. Tapping one that's in goes back to before it, as whatever came after was put after that.
 */
export function tapped(order, i, count) {
  const at = order.indexOf(i);
  if (at >= 0) return order.slice(0, at);
  const next = [...order, i];
  if (next.length < count - 1) return next;
  return [...next, ...Array.from({ length: count }, (_, j) => j).filter((j) => !next.includes(j))];
}

/**
 * createSorter(onChange) -> { el, start(names, order), show({ open, right, when }), order(), full() }
 *   onChange  called with the order so far, as places in `names`
 *   open      whether they can still change it
 *   right     the right order, or null until that's out
 *   when      when each was, to go with it
 */
export function createSorter(onChange) {
  const el = h('div.sorter');
  let rows = [];
  let order = [];
  let open = false;
  let out = false;

  function draw(right) {
    rows.forEach((row, i) => {
      const place = order.indexOf(i);
      row.number.textContent = place < 0 ? '' : String(place + 1);
      row.button.classList.toggle('in', place >= 0);
      row.button.classList.toggle('right', Boolean(right) && place >= 0 && right[place] === i);
      row.button.classList.toggle('wrong', Boolean(right) && place >= 0 && right[place] !== i);
      row.button.disabled = !open;
    });
  }

  return {
    el,
    start(names, so = []) {
      order = so;
      out = false;
      rows = names.map((name, i) => {
        const number = h('b.number');
        const when = h('span.when');
        const button = h('button', { onclick: () => { order = tapped(order, i, names.length); draw(null); onChange(order); } }, number, h('span.name', name), when);
        return { button, number, when };
      });
      el.replaceChildren(...rows.map((row) => row.button));
      draw(null);
    },
    show(next) {
      open = next.open;
      if (next.right && !out) {
        out = true;
        rows.forEach((row, i) => { row.when.textContent = next.when[i]; });
        slide(rows.map((row) => row.button), () => el.append(...next.right.map((i) => rows[i].button)));
      }
      draw(next.right);
    },
    /** Whatever got to the host is what counted. */
    put(so) { order = so; },
    order: () => order,
    full: () => rows.length > 0 && order.length === rows.length,
  };
}

/**
 * createSorted() -> { el, show({ key, names, right, when, said }) }
 *   key    which question it's for
 *   right  the right order, or null until it's time to slide into it
 *   said   how many of them have said when they were, earliest first
 */
export function createSorted() {
  const el = h('div.qz-tv-sorted');
  let up = null;
  let rows = [];
  return {
    el,
    show({ key, names, right, when, said }) {
      if (up !== key) {
        up = key;
        rows = names.map((name) => h('div.row', h('span', name), h('b')));
        el.replaceChildren(...rows);
      }
      rows.forEach((row, i) => {
        const place = right ? right.indexOf(i) : i;
        row.style.transform = `translateY(${place * 100}%)`;
        const told = Boolean(right) && place < said;
        if (told) row.lastChild.textContent = when[i];
        row.classList.toggle('told', told);
      });
    },
  };
}
