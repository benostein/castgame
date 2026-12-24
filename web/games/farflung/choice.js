// A few names to pick from on a phone, with one go at it. It knows nothing about the question.

import { h } from '../../shared/client.js';
import { icon } from '../../shared/icons.js';

/**
 * createChoice(onPick) -> { el, show({ options, picked, answer, open }) }
 *   picked  which one they went for, or null
 *   answer  which is right, or null until that's out
 *   open    whether they can still pick
 */
export function createChoice(onPick) {
  const el = h('div.choice');
  let buttons = [];
  let asked = '';

  return {
    el,
    show({ options, picked = null, answer = null, open }) {
      if (options.join('|') !== asked) {
        asked = options.join('|');
        buttons = options.map((name, i) => h('button', { onclick: () => onPick(i) }, h('span', name)));
        el.replaceChildren(...buttons);
      }
      buttons.forEach((button, i) => {
        const right = answer === i;
        const wrong = answer != null && picked === i && !right;
        button.disabled = !open;
        button.classList.toggle('mine', picked === i);
        button.classList.toggle('right', right);
        button.classList.toggle('wrong', wrong);
        const mark = right ? 'check' : wrong ? 'x' : '';
        if ((button.dataset.mark || '') === mark) return;
        button.dataset.mark = mark;
        button.querySelector('.icon')?.remove();
        if (mark) button.append(icon(mark));
      });
    },
  };
}
