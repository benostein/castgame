// Rummy on the TV: the melds with the pack and the pile under them, whose turn it is, and how many cards
// everyone has left. Until there's a meld, the pack and the pile are big and in the middle. Between rounds,
// what they were left holding.

import { fill, h } from '../../shared/client.js';
import { createClockBar, createScoreRows, playerOf, podium, reducedMotion, replay, standings } from '../../shared/ui.js';
import { cardBack, cardFace, cardName, fits, loadStyle, TALL, widthOf } from './cards.js';
import { isJoker } from './melds.js';
import tune from './tune.js';

// Cards on the table, by the size of the number on them, in vh.
const LARGEST = 8.4;
const USUAL = 6.4;     // long runs fold up before the cards get smaller than this
const SMALLEST = 3.4;   // --tv-small
const STEP = 0.2;
const TABLE = { width: 90, height: 67 };

// What people were left with, in vh: how much of the screen each has for their name, and between two columns.
const NAME_ROOM = 8;
const COLUMN_GAP = 4;

/** A run longer than this shows its two ends once the table is crowded. */
const FOLD_OVER = 4;

/** See "Sounds" in CLAUDE.md. */
export function sounds(was, now) {
  if (now.over) return was && !was.over ? [['win']] : [];
  if (!was) return [['start']];
  if (now.index !== was.index) return [['turn']];
  if (now.phase !== was.phase) return [[now.out ? 'good' : 'end']];
  if (now.move !== was.move) {
    const how = now.lastMove?.type;
    // What the ticks were leading up to.
    if (how === 'timeout') return [['end'], ['turn', 0.9]];
    return how === 'discard' ? [['play'], ['turn', 0.5]] : [['turn']];
  }
  if (now.melds.length > was.melds.length) return [['good']];
  // One off the pack only goes in their hand, but everyone can see what's been taken off the pile.
  if (now.lastMove?.type === 'pile' && was.lastMove?.type !== 'pile') return [['play']];
  return JSON.stringify(now.melds) === JSON.stringify(was.melds) ? [] : [['play']];
}

/** Only heard by someone who takes nearly all of their turn. */
export const tickTo = (p) => (p.phase === 'play' ? p.deadline : null);

/** All the way through a round, timed or not. It carries on from one turn to the next, as starting again each time would grate. */
export const music = (p) => ({ tune, on: p.phase === 'play' && !p.paused && (!p.timer || Boolean(p.deadline)) });

/** What to draw of a meld: its cards, with null where some are folded away. A joker always shows, as it's there to be taken. */
export const folded = (meld) => (meld.length > FOLD_OVER && !meld.some(isJoker) ? [meld[0], null, meld[meld.length - 1]] : meld);

/** The biggest the cards can be, and what's shown of each meld. Long runs only fold up once the table's crowded. */
export function arrangeTable(melds) {
  for (let size = LARGEST; size > USUAL - STEP / 2; size -= STEP) if (fits(size, melds, TABLE)) return { size, melds };
  const short = melds.map(folded);
  let size = USUAL;
  while (size > SMALLEST && !fits(size, short, TABLE)) size -= STEP;
  size = Math.max(size, SMALLEST);
  return { size, melds: fits(size, melds, TABLE) ? melds : short };
}

/** How to lay out what `hands` were left with: down the screen, in two columns if there are a lot, and as big as fits. */
export function arrangeHands(hands) {
  const columns = hands.length > 3 ? 2 : 1;
  const width = (90 - COLUMN_GAP * (columns - 1)) / columns;
  const tall = (90 / Math.ceil(hands.length / columns) - NAME_ROOM) / TALL;
  return { width, size: Math.min(USUAL, tall, width / Math.max(...hands.map(widthOf))) };
}

export function mount(root) {
  let state = null;
  let ticker = 0;
  let tableKey = null;
  let turnKey = null;
  let pileWas = null;    // what was on top before the last change
  let seen = null;       // and which change that was
  let news = '';

  loadStyle();
  const table = h('div.rm-tv-table');
  const pile = h('div.rm-tv-pile');
  const piles = h('div.rm-tv-piles', cardBack(), pile);
  const board = h('div.tv-board.rm-tv-board', table, piles);
  const turn = h('div.tv-heading');
  const clock = createClockBar();
  const scores = createScoreRows();
  const latest = h('div.tv-latest');
  const layout = h('div.tv-split', board, h('div.tv-side', turn, clock.el, scores.el, latest));
  const final = h('div.final', { hidden: true });
  root.append(h('div.rm.rm-tv', layout, final));

  function renderTable() {
    const { index, melds } = state.public;
    const key = JSON.stringify([index, melds]);
    if (key === tableKey) return;
    const before = tableKey && !tableKey.startsWith('left') ? new Set(JSON.parse(tableKey)[1].flat()) : null;
    tableKey = key;
    const shown = arrangeTable(melds);
    table.className = 'rm-tv-table';
    table.style.fontSize = `${shown.size}vh`;
    fill(table, shown.melds.map((meld) => h('div.rm-meld', meld.map((card) =>
      (card ? cardFace(card, before && !before.has(card) ? 'span.fresh' : 'span') : h('span.rm-card.fold', '\u2026'))))));
  }

  function renderPile() {
    const { pile: top } = state.public;
    if (pile.dataset.top === String(top)) return;
    const first = pile.dataset.top === undefined;
    pile.dataset.top = String(top);
    fill(pile, top && cardFace(top, first ? 'span' : 'span.fresh'));
  }

  /** The first meld of a round sends the pack and the pile down out of its way. */
  function makeRoom(playing) {
    const bare = playing && !state.public.melds.length;
    if (bare === board.classList.contains('bare')) return;
    const was = piles.getBoundingClientRect();
    board.classList.toggle('bare', bare);
    if (bare || !playing || !piles.animate || reducedMotion()) return;
    const is = piles.getBoundingClientRect();
    const up = was.top + was.height / 2 - (is.top + is.height / 2);
    piles.animate([{ transform: `translateY(${up}px) scale(${was.height / is.height})` }, { transform: 'none' }], { duration: 450, easing: 'cubic-bezier(0.65, 0, 0.35, 1)' });
  }

  /** What everyone was caught with, and what it was worth to whoever went out. */
  function renderLeft() {
    const { index, players, out } = state.public;
    const key = `left ${index}`;
    if (key === tableKey) return;
    tableKey = key;
    table.className = 'rm-tv-left';
    const others = players.filter(({ id }) => id !== out);
    const { width, size } = arrangeHands(others.map(({ hand }) => hand));
    table.style.fontSize = `${size}vh`;
    fill(table, others.map(({ id, hand, left }, i) => {
      const who = playerOf(state, id);
      return h(`div.seat-${who.colour}`, { style: `width: ${width}vh; animation-delay: ${i * 120}ms` },
        h('div.who', h('span.name', who.name), out && h('span.left', String(left))),
        h('div.rm-meld', hand.map((card) => cardFace(card))));
    }));
  }

  function renderHeading() {
    const p = state.public;
    const about = p.phase === 'play' ? p.turn : p.out;
    const key = `${p.phase}:${about}`;
    if (key === turnKey) return;
    const first = turnKey === null;
    turnKey = key;
    const who = about && playerOf(state, about);
    turn.className = `tv-heading${who ? ` seat-${who.colour}` : ''}`;
    fill(turn, who ? [h('span.name', who.name), p.phase === 'play' ? "'s turn" : ' goes out'] : 'The pack ran out');
    if (!first) replay(turn, 'fresh');
  }

  /** Only what can't be seen on the table: what came off the pile, a joker changing hands, or a turn that never was. */
  function renderNews() {
    const { phase, lastMove: last } = state.public;
    let text = '';
    if (last && phase === 'play') {
      const { name } = playerOf(state, last.player);
      if (last.type === 'pile') text = pileWas ? `${name} took the ${cardName(pileWas)}` : `${name} took from the pile`;
      else if (last.type === 'swap') text = `${name} took a joker`;
      else if (last.type === 'timeout') text = `${name} ran out of time`;
      else if (last.type === 'skipped') text = `${name} was skipped`;
    }
    if (text === news) return;
    news = text;
    fill(latest, text && h('div', text));
  }

  function renderScores() {
    const p = state.public;
    // In the order they play, so you can see who's next.
    scores.update(state, p.players.map(({ id, score, cards }) => ({
      ids: [id], score, active: p.turn === id,
      gain: p.phase !== 'play' && id === p.out ? p.gain : 0,
      note: p.phase === 'play' ? `${cards} ${cards === 1 ? 'card' : 'cards'}` : '',
    })));
  }

  function renderClock() {
    const p = state.public;
    const timed = p.phase === 'play' && (p.paused || Boolean(p.deadline));
    const note = p.rounds > 1 ? `Round ${p.index + 1} of ${p.rounds}` : '';
    clock.el.hidden = !timed && !note;
    clock.show(state, { timed, note });
  }

  return {
    update(next) {
      const p = next.public;
      if (!p) return;
      const change = `${p.move}:${JSON.stringify(p.lastMove)}`;
      if (change !== seen) {
        pileWas = seen === null ? null : state.public.pile;
        seen = change;
      }
      state = next;
      clearInterval(ticker);
      layout.hidden = p.over;
      final.hidden = !p.over;
      if (p.over) return fill(final, podium(state, standings(p)));
      const playing = p.phase === 'play';
      piles.hidden = !playing;
      makeRoom(playing);
      if (playing) {
        renderTable();
        renderPile();
      } else {
        renderLeft();
      }
      renderHeading();
      renderNews();
      renderScores();
      renderClock();
      if (playing && p.deadline) ticker = setInterval(renderClock, 250);
    },
    unmount() {
      clearInterval(ticker);
      root.replaceChildren();
    },
  };
}
