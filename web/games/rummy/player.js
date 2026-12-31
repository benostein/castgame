// Rummy on a phone: the melds on the table, your hand, and two big buttons under it. They're the pack and
// the pile, then once you've taken a card they're for laying down and discarding. People who aren't in this
// game get the table.
//
// A turn is taking a card, laying whatever you like, then discarding. Two ways to do it that mix freely:
// - Tap cards to pick them out, then a button, or a meld they'd fit on.
// - Drag a card to a button, a meld or the table. Dragging it along your hand moves it, on anyone's turn.
// What's picked out goes with it if the card is one of them.

import { fill, h } from '../../shared/client.js';
import { createDrag } from '../../shared/drag.js';
import { feel } from '../../shared/feel.js';
import { icon } from '../../shared/icons.js';
import { createStatusBar, createWarning, finalScores, isPlaying, lastLabel, MAKE_WAY, nextUp, playerOf, scoreList, slide, standings, watchingLine, whoNext } from '../../shared/ui.js';
import { cardBack, cardFace, cardName, fits as fitsOn, loadStyle, roundResult, sorted } from './cards.js';
import { addTo, meldOf, swapInto } from './melds.js';

// A hand is always two rows, so nothing above it moves as it grows. This many still go in one.
const ONE_ROW = 4;
const MANY = 7;           // across, and they only have room for the number and the suit
// The size of the number on the cards on the table, in px: as big as fits.
const LARGEST = 27;
const SMALLEST = 15;
// A tap this soon after the two buttons change what they do was meant for what they did before.
const SETTLE_MS = 400;
// Holding a card this near the top or bottom of a table that scrolls moves it along.
const EDGE = 30;

export function mount(root, api) {
  let state = null;
  let ticker = 0;
  let hand = [];           // in the order they're shown
  let picked = new Set();
  let order = 'suit';      // how Sort last left them
  let round = -1;
  let moveSeen = -1;
  let taken = null;        // the card they've just got, to show which it is
  let drag = null;         // { card, cards, over, lit } while one's in the air. `over` is 'hand', 'pile', 'table' or which meld, and `lit` is that if it can go there
  let leaving = null;      // one that's been dropped somewhere it can go, until the host's phone says so
  let tableRound = null;   // whose melds are on the table
  const faces = new Map(); // card -> its button in the hand, kept so they can move and deal in

  loadStyle();
  const bar = createStatusBar();
  const warn = createWarning();
  const table = h('div.rm-table');
  let pack = null;         // the two big buttons, or just pictures if you're watching. This one's for laying down too
  let pile = null;         // and this one for discarding
  let acting = null;       // whether they're for laying and discarding now
  let changed = -Infinity; // when that last changed
  let topSeen;             // what was on the pile
  const mine = h('div.rm-hand');
  const watching = h('p.rm-watching');
  const sort = h('button.tool', { onclick: sortHand }, icon('sort'), h('span', 'Sort'));
  const actions = h('div.rm-actions', sort);
  const play = h('div.rm-play', table, mine, watching, actions);
  const result = h('div.rm-result', { hidden: true });
  let next = null;         // under the result of a round
  root.append(h('div.rm.rm-player', bar.el, play, result));
  const resizer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fitTable) : null;
  resizer?.observe(table);

  const pub = () => state.public;
  const inGame = () => isPlaying(state);
  const myTurn = () => pub().turn === state.you;
  /** Taken a card, so anything can be laid or discarded. */
  const canPlay = () => myTurn() && pub().drawn;

  function update(next) {
    const playing = state?.public?.phase === 'play';
    state = next;
    const p = pub();
    if (!p) return;
    if (playing && p.phase !== 'play' && p.out === state.you) feel('good');
    if (p.move !== moveSeen) {
      const mounted = moveSeen !== -1;
      moveSeen = p.move;
      taken = null;
      api.closeSheet();
      if (mounted && myTurn()) api.nudge();
    }
    leaving = null;
    keepOrder(state.private?.hand || []);
    render();
    clearInterval(ticker);
    if (p.deadline) ticker = setInterval(tick, 250);
  }

  /** Whatever order they've put their cards in stays, with a new one on the end. */
  function keepOrder(cards) {
    if (pub().index !== round && cards.length) {
      round = pub().index;
      picked.clear();
      faces.clear();   // or one they had last time wouldn't be dealt in
      hand = sorted(cards, order);
      return;
    }
    const added = cards.filter((card) => !hand.includes(card));
    if (added.length) [taken] = added;
    hand = [...hand.filter((card) => cards.includes(card)), ...added];
    picked = new Set([...picked].filter((card) => cards.includes(card)));
  }

  // ---------- Playing ----------

  /** Why nothing can be played yet, or null if it can. */
  function notYet() {
    if (!myTurn()) return `It's ${playerOf(state, pub().turn).name}'s turn`;
    return pub().drawn ? null : 'Take a card first';
  }

  function draw(from) {
    if (!myTurn()) return api.toast(notYet());
    api.send({ type: 'draw', from });
  }

  /** If they dropped a card to do this, it doesn't go back to their hand while it's on its way. */
  function send(action) {
    if (drag) { leaving = drag.card; feel('tap'); }
    api.send(action);
  }

  function whyNotDiscard(cards) {
    if (notYet()) return notYet();
    if (cards.length !== 1) return cards.length ? 'You can only discard one card' : 'Tap the card you want to discard';
    return cards[0] === state.private?.stuckWith ? "You've just picked that up. Discard another one." : null;
  }

  function discardCards(cards) {
    const why = whyNotDiscard(cards);
    if (why) return api.toast(why);
    send({ type: 'discard', card: cards[0] });
  }

  function whyNotLay(cards) {
    if (notYet()) return notYet();
    if (!cards.length) return 'Tap the cards you want to lay down';
    return meldOf(cards) ? null : 'You need 3 or 4 of a kind, or 3 or more in a row in one suit';
  }

  function layCards(cards) {
    const why = whyNotLay(cards);
    if (why) return api.toast(why);
    send({ type: 'lay', cards });
  }

  const canAdd = (at, cards) => Boolean(addTo(pub().melds[at], cards));
  const canSwap = (at, cards) => cards.length === 1 && Boolean(swapInto(pub().melds[at], cards[0]));
  const fits = (at, cards) => canPlay() && cards.length > 0 && (canAdd(at, cards) || canSwap(at, cards));

  function addCards(at, cards) {
    if (notYet()) return api.toast(notYet());
    if (!cards.length) return api.toast('Tap the cards you want to add first');
    const add = () => send({ type: 'add', meld: at, cards });
    const swap = () => send({ type: 'swap', meld: at, card: cards[0] });
    if (canAdd(at, cards) && canSwap(at, cards)) {
      const choose = (act) => () => { api.closeSheet(); act(); };
      return api.sheet('Add it or take the joker?',
        h('h2', `Your ${cardName(cards[0])}`),
        h('button', { onclick: choose(swap) }, 'Swap it for the joker'),
        h('button', { onclick: choose(add) }, 'Add it to the set'));
    }
    if (canAdd(at, cards)) return add();
    if (canSwap(at, cards)) return swap();
    api.toast(cards.length > 1 ? "Those don't go there" : "That doesn't go there");
  }

  function tapCard(card) {
    if (picked.has(card)) picked.delete(card); else picked.add(card);
    render();
  }

  /** Puts them back in order if they're out of it, say with a new one on the end. Otherwise it's the other order. */
  function sortHand() {
    if (hand.join() === sorted(hand, order).join()) order = order === 'suit' ? 'rank' : 'suit';
    hand = sorted(hand, order);
    slide(faces.values(), render);
  }

  // ---------- Dragging ----------

  const within = (el, x, y, spare = 0) => {
    const box = el.getBoundingClientRect();
    return x >= box.left - spare && x <= box.right + spare && y >= box.top - spare && y <= box.bottom + spare;
  };

  const dragger = createDrag(play, {
    pick(target) {
      const card = target.closest('.rm-hand .rm-card')?.dataset.card;
      return card && pub().phase === 'play' ? { card } : null;
    },
    start({ card }) {
      drag = { card, cards: picked.has(card) ? [...picked] : [card], over: null, lit: null };
      feel('tap');
      render();
    },
    ghost({ card }) {
      const box = faces.get(card).getBoundingClientRect();
      const more = drag.cards.length - 1;
      return { el: h('div.rm-dragged', cardFace(card), more > 0 && h('span.more', `+${more}`)), width: box.width, height: box.height };
    },
    move({ x, y, gx, gy }) {
      if (!drag) return 1;
      // Your hand and what's under it go by the finger, since the card floats above it. The table goes by the card.
      drag.over = null;
      if (within(mine, x, y, 6)) {
        drag.over = 'hand';
        moveTo(x, y);
      } else if (within(pile, x, y, 8)) {
        drag.over = 'pile';
      } else if (within(pack, x, y, 8)) {
        drag.over = 'table';
      } else if (within(table, gx, gy)) {
        const at = [...table.children].findIndex((el) => within(el, gx, gy, 4));
        drag.over = at >= 0 ? at : 'table';
      }
      light();
      return 1.06;
    },
    frame({ gx, gy }) {
      if (!within(table, gx, gy)) return false;
      const { top, bottom } = table.getBoundingClientRect();
      const was = table.scrollTop;
      if (gy - top < EDGE) table.scrollTop -= 5; else if (bottom - gy < EDGE) table.scrollTop += 5;
      return table.scrollTop !== was;
    },
    drop() {
      const { over, cards } = drag;
      if (over === 'pile') discardCards(cards);
      else if (over === 'table') layCards(cards);
      else if (typeof over === 'number') addCards(over, cards);
    },
    end() {
      drag = null;
      if (state) render();
    },
    home: ({ card }) => (leaving === card ? null : faces.get(card)),
  });

  /** The card in the air takes the nearest place in the hand. */
  function moveTo(x, y) {
    let to = 0;
    let nearest = Infinity;
    [...mine.children].forEach((el, i) => {
      const away = Math.hypot(el.offsetLeft + el.offsetWidth / 2 - (x - mine.getBoundingClientRect().left),
        el.offsetTop + el.offsetHeight / 2 - (y - mine.getBoundingClientRect().top));
      if (away < nearest) [nearest, to] = [away, i];
    });
    const from = hand.indexOf(drag.card);
    if (from < 0 || from === to) return;
    hand.splice(from, 1);
    hand.splice(to, 0, drag.card);
    feel('tick');
    slide([...faces].filter(([card]) => card !== drag.card).map(([, el]) => el), renderHand, MAKE_WAY);
  }

  // ---------- Drawing ----------

  /** What could be tapped now, or dropped on. */
  function light() {
    const cards = drag ? drag.cards : [...picked];
    [...table.children].forEach((el, at) => {
      el.classList.toggle('fits', fits(at, cards));
      el.classList.toggle('over', drag?.over === at && fits(at, cards));
    });
    table.classList.toggle('over', drag?.over === 'table' && !whyNotLay(cards));
    pack.classList.toggle('over', drag?.over === 'table' && !whyNotLay(cards));
    pile.classList.toggle('over', drag?.over === 'pile' && !whyNotDiscard(cards));
    if (!drag) return;
    const lit = play.querySelector('.over') ? drag.over : null;
    if (lit !== null && lit !== drag.lit) feel('tick');
    drag.lit = lit;
  }

  /** Melds stay put while cards are added to them, so tabbing along doesn't start again from the top. */
  function renderTable() {
    const { melds } = pub();
    const first = tableRound === null;   // just opened, so nothing's new
    if (tableRound !== pub().index) fill(table);
    tableRound = pub().index;
    melds.forEach((meld, at) => {
      let el = table.children[at];
      if (!el) {
        el = inGame() ? h('button.rm-meld', { onclick: () => addCards(at, [...picked]) }) : h('div.rm-meld', { role: 'img' });
        table.append(el);
      }
      const cards = meld.join();
      if (el.dataset.cards === cards) return;
      const before = (el.dataset.cards || '').split(',');
      el.dataset.cards = cards;
      el.setAttribute('aria-label', meld.map(cardName).join(', '));
      fill(el, meld.map((card) => cardFace(card, first || before.includes(card) ? 'span' : 'span.fresh')));
    });
    fitTable();
  }

  /** The cards on the table are as big as there's room for. Past that, it scrolls. */
  function fitTable() {
    const { melds } = state?.public || {};
    if (!melds || !table.clientHeight) return;
    // Less the padding, and the gap after the last one each way.
    const room = { width: table.clientWidth - 18, height: table.clientHeight - 18 };
    let size = LARGEST;
    while (size > SMALLEST && !fitsOn(size, melds, room)) size--;
    table.style.fontSize = `${size}px`;
  }

  /** Cards keep their buttons between updates, so only a new one deals in. */
  function renderHand() {
    // With a space for the card they'll take, so the others don't change size when it comes.
    const spaces = hand.length + (canPlay() ? 0 : 1);
    const across = Math.max(Math.ceil(spaces / 2), Math.min(spaces, ONE_ROW));
    mine.style.gridTemplateColumns = `repeat(${across}, minmax(0, var(--widest)))`;
    mine.classList.toggle('many', across >= MANY);
    let fresh = 0;
    const els = hand.map((card) => {
      let el = faces.get(card);
      if (!el) {
        el = cardFace(card, 'button.dealt', { 'data-card': card, onclick: () => tapCard(card) });
        el.style.animationDelay = `${fresh++ * 35}ms`;
        // The deal holds the transform while it runs. Let go after, so picking it can lift it.
        el.addEventListener('animationend', () => { el.classList.remove('dealt'); el.style.animationDelay = ''; }, { once: true });
        faces.set(card, el);
      }
      const isNew = canPlay() && card === taken;
      el.classList.toggle('new', isNew);
      el.setAttribute('aria-label', `${cardName(card)}${isNew ? ', just taken' : ''}`);
      el.classList.toggle('picked', picked.has(card));
      el.classList.toggle('lifted', drag?.card === card || leaving === card);
      el.setAttribute('aria-pressed', String(picked.has(card)));
      return el;
    });
    for (const card of faces.keys()) if (!hand.includes(card)) faces.delete(card);
    els.forEach((el, i) => { if (mine.children[i] !== el) mine.insertBefore(el, mine.children[i] || null); });
    while (mine.children.length > els.length) mine.lastChild.remove();
  }

  /**
   * The two big buttons. They're the same two all through, so whoever's on one with a keyboard stays there.
   * They look disabled when they wouldn't do anything, but say why when they're tapped.
   */
  function renderActions() {
    const playing = canPlay();
    if (!pack) {
      const button = (cls, act) => {
        if (!inGame()) return h(`div.${cls}`, { role: 'img' });
        return h(`button.${cls}`, { onclick: () => { if (performance.now() - changed > SETTLE_MS) act([...picked]); } });
      };
      pack = button('rm-pack', (cards) => (canPlay() ? layCards(cards) : draw('pack')));
      pile = button('rm-pile', (cards) => (canPlay() ? discardCards(cards) : draw('pile')));
      actions.append(pack, pile);
    }
    if (acting !== playing) {
      if (acting !== null) changed = performance.now();
      acting = playing;
      fill(pack, playing ? 'Lay down' : [cardBack(), h('span', 'Pack')]);
      if (playing) pack.removeAttribute('aria-label'); else pack.setAttribute('aria-label', inGame() ? 'Take the top card of the pack' : 'The pack');
      delete pile.dataset.top;
    }
    renderPile();
    const cards = drag ? drag.cards : [...picked];
    for (const [el, why] of [[pack, whyNotLay(cards)], [pile, whyNotDiscard(cards)]]) {
      el.classList.toggle('primary', playing);
      el.classList.toggle('ready', myTurn() && !playing);
      if (playing ? why : !myTurn()) el.setAttribute('aria-disabled', 'true'); else el.removeAttribute('aria-disabled');
    }
  }

  function renderPile() {
    const { pile: top, lastMove } = pub();
    if (pile.dataset.top === String(top)) return;
    // Not one that was under the card somebody took.
    const landed = topSeen !== undefined && topSeen !== top && !['pack', 'pile'].includes(lastMove?.type);
    topSeen = top;
    pile.dataset.top = String(top);
    if (canPlay()) {
      pile.removeAttribute('aria-label');
      return fill(pile, 'Discard');
    }
    pile.setAttribute('aria-label', top ? `The pile: ${cardName(top)}` : 'The pile, empty');
    fill(pile, top ? cardFace(top, landed ? 'span.fresh' : 'span') : h('span.rm-card.none'), h('span', 'Pile'));
  }

  function say() {
    const p = pub();
    if (p.phase !== 'play') return bar.say('');
    if (!myTurn()) return bar.say(`${playerOf(state, p.turn).name}'s turn`, playerOf(state, p.turn).colour);
    bar.say(p.drawn ? 'Lay what you can, then discard' : 'Your turn. Take a card', playerOf(state, state.you).colour);
  }

  function tick() {
    bar.time(state, { timed: pub().phase === 'play', matters: myTurn() });
    if (myTurn()) warn(state, pub().move);
  }

  /** What happens after the game is up to the room, in the strip under this. */
  function renderResult() {
    const p = pub();
    result.classList.toggle('has-next', !p.over);
    if (p.over) return fill(result, finalScores(state, standings(p)));
    if (next?.index !== p.index) {
      next = { index: p.index, box: h('div.outcome'), el: nextUp(state, api, p.next
        ? { what: whoNext(state, p.next, ' starts', 'You start'), about: `Round ${p.index + 2} of ${p.rounds}`, label: 'Next round' }
        : { what: 'That was the last round', label: lastLabel(state) }) };
      fill(result, next.box, next.el);
    }
    fill(next.box, h('h2', roundResult(state)), scoreList(state, standings(p).map((entry) => ({ ...entry, gain: entry.id === p.out ? p.gain : 0 }))));
  }

  function render() {
    const p = pub();
    const playing = p.phase === 'play';
    if (!playing) dragger.cancel();
    play.hidden = !playing;
    result.hidden = playing;
    bar.el.hidden = !playing;
    if (playing) {
      const own = inGame();
      mine.hidden = sort.hidden = !own;
      actions.classList.toggle('watching', !own);
      watching.hidden = own;
      if (!own) watching.textContent = watchingLine(state);
      renderTable();
      renderHand();
      renderActions();
      light();
      say();
    } else {
      renderResult();
    }
    tick();
  }

  return {
    update,
    /** Turned down, so what was dropped is still theirs. The message goes in the usual place. */
    showError() {
      if (leaving && state) { leaving = null; render(); }
      return false;
    },
    unmount() {
      clearInterval(ticker);
      state = null;
      dragger.destroy();
      resizer?.disconnect();
      root.replaceChildren();
    },
  };
}
