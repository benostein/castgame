// Bit Sus on the TV. The question, and under it a card for everyone, in the order they give their answers. They all
// open their eyes when it's time to give them, look at whoever's been picked, and turn over when it comes out.
//
// Nothing here says who's ready. Whoever's honest has nothing to make up, so they'd often be the first.

import { h } from '../../shared/client.js';
import { icon } from '../../shared/icons.js';
import { createClockBar, playerOf, podium, points, signed, standings } from '../../shared/ui.js';
import { loadStyle, questionLine } from './common.js';
import tune from './tune.js';

/** Longer than this and it has to be smaller. */
const LONG_QUESTION = 50;
const LONG_ANSWER = 26;

/** How far apart the cards are, in vh: this at most, and closer once there are too many to fit across. */
const APART = 30;
const ACROSS = 155;

/** With more people than this, names are a bit smaller. */
const ROOMY = 7;

/** The same as --tv-small. */
const SMALLEST = 3.4;

/** Any taller than this much of the screen and a name has gone over two lines. */
const ONE_LINE = 0.06;

/** See "Sounds" in CLAUDE.md. */
export function sounds(was, now) {
  if (now.over) return was && !was.over ? [['win']] : [];
  if (!was || was.n !== now.n) return [['start']];
  if (was.phase !== now.phase) {
    if (was.phase === 'think') return [['end']];
    if (now.phase === 'turn') return [['play']];
    if (was.phase === 'turn') return [[now.fooled ? 'wrong' : 'good']];
    return [['end']];
  }
  return [];
}

export const tickTo = (p) => (p.phase === 'think' ? p.deadline : null);

export const music = (p) => (p.phase === 'think' && !p.paused ? { tune, on: true, time: p.time, until: p.deadline } : { tune, on: false });

export function mount(root) {
  let state = null;
  let ticker = 0;

  loadStyle(() => measure());
  const clock = createClockBar();
  const question = h('div.bs-tv-question');
  const line = h('div.bs-tv-line');
  const ask = h('div.bs-tv-ask', clock.el, question, line);
  const asked = h('p.bs-tv-asked');
  const answer = h('div.bs-tv-answer');
  const more = h('p.bs-tv-more');
  const told = h('div.bs-tv-told', asked, answer, more);
  const row = h('div.bs-tv-row');
  const play = h('div.bs-tv-play', ask, told, row);
  const final = h('div.final', { hidden: true });
  root.append(h('div.bs.bs-tv', play, final));

  const cards = new Map();   // player -> the parts of their card
  let dealt = null;          // the question they're for

  const name = (id) => playerOf(state, id).name;

  function what() {
    const p = state.public;
    if (p.phase === 'think') return `${name(p.guesser)} is guessing${p.turn ? '' : '. Only one of the others will tell the truth'}`;
    if (p.phase === 'turn') return `Is ${name(p.picked)} lying?`;
    return p.caught.length ? `Who else is lying, ${name(p.guesser)}?` : `Say your answers, starting with ${name(p.speakers[0])}`;
  }

  /** Made afresh for each question, as the order's different. */
  function deal() {
    const p = state.public;
    dealt = p.n;
    cards.clear();
    const order = [p.guesser, ...p.speakers];
    const apart = Math.min(APART, ACROSS / order.length);
    row.style.setProperty('--w', `${apart}vh`);
    // No smaller than --tv-small. The one with the most words in it has less room to grow.
    row.style.setProperty('--word', `${Math.max(SMALLEST, apart * 0.15)}vh`);
    row.style.setProperty('--words', `${Math.max(SMALLEST, apart * 0.135)}vh`);
    row.classList.toggle('full', order.length > ROOMY);
    row.replaceChildren(...order.map((id) => {
      const eyes = h('div.bs-eyes', h('span', h('i')), h('span', h('i')));
      const mark = h('div.bs-mark');
      const card = h('div.bs-card', eyes, mark);
      const total = h('span');
      const gain = h('b');
      const el = h('div', card, h('div.name', name(id)), h('div.bs-tv-score', total, gain));
      cards.set(id, { el, mark, total, gain, verdict: '' });
      return el;
    }));
    measure();
  }

  /** Room for two lines only if somebody needs them, or the scores are left hanging. */
  function measure() {
    row.classList.remove('tall');
    const tallest = Math.max(...[...row.querySelectorAll('.name')].map((el) => el.scrollHeight));
    row.classList.toggle('tall', tallest > window.innerHeight * ONE_LINE);
  }

  /** What's come out about somebody, if anything has: [how it looks, the word, its picture]. */
  function verdictOn(id) {
    const p = state.public;
    if (p.phase === 'result' && id === p.guesser) {
      if (p.fooled) return ['fooled', 'Fooled'];
      return p.caught.length === p.speakers.length - 1 ? ['perfect', 'Got them all'] : [];
    }
    if (p.caught.includes(id)) return ['caught', 'Caught', 'x'];
    if (p.phase !== 'result') return [];
    return id === p.honest ? ['honest', 'Honest', 'check'] : ['away', 'Got away'];
  }

  function renderCards() {
    const p = state.public;
    if (dealt !== p.n) deal();
    const order = [...cards.keys()];
    const at = order.indexOf(p.picked);
    const scored = p.players.some(({ score }) => score);
    order.forEach((id, i) => {
      const { el, mark, total, gain, ...card } = cards.get(id);
      const [verdict = '', word, picture] = verdictOn(id);
      if (verdict !== card.verdict) {
        cards.get(id).verdict = verdict;
        mark.replaceChildren(...[picture && icon(picture), h('span', word)].filter(Boolean));
      }
      // The guesser has an eye on the others, and they'd rather not meet it.
      const look = at < 0 ? 1 : Math.sign(at - i);
      const asleep = p.phase === 'think' && id !== p.guesser;
      el.className = [`seat-${playerOf(state, id).colour}`, id === p.guesser && 'guesser', asleep && 'asleep', id === p.picked && 'picked',
        p.picked && id !== p.picked && id !== p.guesser && 'aside', playerOf(state, id).connected === false && 'gone', verdict].filter(Boolean).join(' ');
      el.style.setProperty('--look', look);
      el.querySelector('.name').textContent = name(id);
      const { score, gain: made } = p.players.find((player) => player.id === id);
      total.textContent = scored ? points(score) : '';
      gain.textContent = signed(made);
    });
  }

  const showClock = () => clock.show(state, { timed: state.public.phase === 'think', note: questionLine(state.public) });

  return {
    update(next) {
      state = next;
      const p = state.public;
      if (!p) return;
      clearInterval(ticker);
      play.hidden = p.over;
      final.hidden = !p.over;
      if (p.over) return final.replaceChildren(...podium(state, standings(p)));
      const over = p.phase === 'result';
      ask.hidden = over;
      told.hidden = !over;
      if (over) {
        asked.textContent = p.question;
        answer.textContent = p.answer;
        answer.classList.toggle('long', p.answer.length > LONG_ANSWER);
        more.textContent = p.more;
      } else {
        question.textContent = p.question;
        question.classList.toggle('long', p.question.length > LONG_QUESTION);
        line.textContent = what();
        line.classList.toggle('now', p.phase === 'turn');
        showClock();
      }
      renderCards();
      if (p.phase === 'think' && p.deadline) ticker = setInterval(showClock, 200);
    },
    unmount() {
      clearInterval(ticker);
      root.replaceChildren();
    },
  };
}
