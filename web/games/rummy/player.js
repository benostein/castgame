// Rummy on a phone: the melds on the table, the pack and the pile, and your hand. People who aren't in
// this game get the table.
//
// A turn is taking a card, laying whatever you like, then discarding. Two ways to do it that mix freely:
// - Tap cards to pick them out, then a button, or a meld they'd fit on.
// - Drag a card to the pile, a meld or the table. Dragging it along your hand moves it, on anyone's turn.
// What's picked out goes with it if the card is one of them.

import { fill, h } from '../../shared/client.js';
import { createDrag } from '../../shared/drag.js';
import { icon } from '../../shared/icons.js';
import { createStatusBar, createWarning, finalScores, isHost, isPlaying, moveOnButton, nextRoundLabel, playerOf, scoreList, slide, standings, watchingLine } from '../../shared/ui.js';
import { cardBack, cardFace, cardName, loadStyle, roundResult, sorted } from './cards.js';
import { addTo, meldOf, swapInto } from './melds.js';

// More than this and a hand takes two rows, to leave each card wide enough to tap.
const ONE_ROW = 8;

export function mount(root, api) {
  let state = null;
  let ticker = 0;
  let hand = [];           // in the order they're shown
  let picked = new Set();
  let order = 'suit';      // how Sort last left them
  let round = -1;
  let moveSeen = -1;
  let drag = null;         // { card, cards, over } while one's in the air. `over` is 'hand', 'pile', 'table' or which meld
  let tableRound = null;   // whose melds are on the table
  const faces = new Map(); // card -> its button in the hand, kept so they can move and deal in

  loadStyle();
  const bar = createStatusBar();
  const warn = createWarning();
  const table = h('div.rm-table');
  const piles = h('div.rm-piles');
  let pack = null;   // these two are buttons, unless you're watching
  let pile = null;
  const mine = h('div.rm-hand');
  const watching = h('p.rm-watching');
  const sort = h('button.tool', { onclick: sortHand }, icon('sort'), h('span', 'Sort'));
  const discard = h('button.primary', { onclick: () => discardCards([...picked]) }, 'Discard');
  const lay = h('button.primary', { onclick: () => layCards([...picked]) }, 'Lay down');
  const actions = h('div.rm-actions', sort, discard, lay);
  const play = h('div.rm-play', table, piles, mine, watching, actions);
  const result = h('div.rm-result', { hidden: true });
  const next = moveOnButton(api);
  root.append(h('div.rm.rm-player', bar.el, play, result));

  const pub = () => state.public;
  const inGame = () => isPlaying(state);
  const myTurn = () => pub().turn === state.you;
  /** Taken a card, so anything can be laid or discarded. */
  const canPlay = () => myTurn() && pub().drawn;

  function update(next) {
    state = next;
    const p = pub();
    if (!p) return;
    if (p.move !== moveSeen) {
      const mounted = moveSeen !== -1;
      moveSeen = p.move;
      api.closeSheet();
      if (mounted && myTurn()) api.nudge();
    }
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
    hand = [...hand.filter((card) => cards.includes(card)), ...cards.filter((card) => !hand.includes(card))];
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
    if (pub().drawn) return from === 'pile' && picked.size ? discardCards([...picked]) : api.toast("You've already taken a card");
    api.send({ type: 'draw', from });
  }

  function whyNotDiscard(cards) {
    if (notYet()) return notYet();
    if (cards.length !== 1) return cards.length ? 'You can only discard one card' : 'Tap the card you want to discard';
    return cards[0] === state.private?.stuckWith ? "You've just picked that up. Discard another one." : null;
  }

  function discardCards(cards) {
    const why = whyNotDiscard(cards);
    if (why) return api.toast(why);
    api.send({ type: 'discard', card: cards[0] });
  }

  function whyNotLay(cards) {
    if (notYet()) return notYet();
    if (!cards.length) return 'Tap the cards you want to lay down';
    return meldOf(cards) ? null : 'You need 3 or 4 of a kind, or 3 or more in a row in one suit';
  }

  function layCards(cards) {
    const why = whyNotLay(cards);
    if (why) return api.toast(why);
    api.send({ type: 'lay', cards });
  }

  const canAdd = (at, cards) => Boolean(addTo(pub().melds[at], cards));
  const canSwap = (at, cards) => cards.length === 1 && Boolean(swapInto(pub().melds[at], cards[0]));
  const fits = (at, cards) => canPlay() && cards.length > 0 && (canAdd(at, cards) || canSwap(at, cards));

  function addCards(at, cards) {
    if (notYet()) return api.toast(notYet());
    if (!cards.length) return api.toast('Tap the cards you want to add first');
    const add = () => api.send({ type: 'add', meld: at, cards });
    const swap = () => api.send({ type: 'swap', meld: at, card: cards[0] });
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

  function sortHand() {
    order = order === 'suit' ? 'rank' : 'suit';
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
      drag = { card, cards: picked.has(card) ? [...picked] : [card], over: null };
      navigator.vibrate?.(8);
      render();
    },
    ghost({ card }) {
      const box = faces.get(card).getBoundingClientRect();
      const more = drag.cards.length - 1;
      return { el: h('div.rm-dragged', cardFace(card), more > 0 && h('span.more', `+${more}`)), width: box.width, height: box.height };
    },
    move({ x, y, gx, gy }) {
      if (!drag) return 1;
      // Your hand goes by the finger, since the card floats above it. Everything else goes by the card.
      drag.over = null;
      if (within(mine, x, y, 6)) {
        drag.over = 'hand';
        moveTo(x, y);
      } else if (within(pile, gx, gy, 8)) {
        drag.over = 'pile';
      } else if (within(table, gx, gy)) {
        const at = [...table.children].findIndex((el) => within(el, gx, gy, 4));
        drag.over = at >= 0 ? at : 'table';
      }
      light();
      return 1.06;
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
    renderHand();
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
    pile.classList.toggle('over', drag?.over === 'pile' && !whyNotDiscard(cards));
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
  }

  function renderPiles() {
    const { pile: top } = pub();
    const taking = myTurn() && !pub().drawn;
    if (!pack) {
      const own = inGame();
      pack = own ? cardBack('button', { 'aria-label': 'Take the top card of the pack', onclick: () => draw('pack') }) : cardBack();
      pile = own ? h('button.rm-pile', { onclick: () => draw('pile') }) : h('div.rm-pile', { role: 'img' });
      piles.append(pack, pile);
    }
    pack.classList.toggle('ready', taking);
    pile.classList.toggle('ready', taking);
    if (pile.dataset.top === String(top)) return;
    pile.dataset.top = String(top);
    pile.setAttribute('aria-label', top ? `The pile: ${cardName(top)}` : 'The pile, empty');
    fill(pile, top && cardFace(top));
  }

  /** Cards keep their buttons between updates, so only a new one deals in. */
  function renderHand() {
    mine.style.gridTemplateColumns = `repeat(${hand.length > ONE_ROW ? Math.ceil(hand.length / 2) : Math.max(hand.length, 1)}, minmax(0, 60px))`;
    let fresh = 0;
    const els = hand.map((card) => {
      let el = faces.get(card);
      if (!el) {
        el = cardFace(card, 'button.dealt', { 'data-card': card, 'aria-label': cardName(card), onclick: () => tapCard(card) });
        el.style.animationDelay = `${fresh++ * 35}ms`;
        // The deal holds the transform while it runs. Let go after, so picking it can lift it.
        el.addEventListener('animationend', () => { el.classList.remove('dealt'); el.style.animationDelay = ''; }, { once: true });
        faces.set(card, el);
      }
      el.classList.toggle('picked', picked.has(card));
      el.classList.toggle('lifted', drag?.card === card);
      el.setAttribute('aria-pressed', String(picked.has(card)));
      return el;
    });
    for (const card of faces.keys()) if (!hand.includes(card)) faces.delete(card);
    els.forEach((el, i) => { if (mine.children[i] !== el) mine.insertBefore(el, mine.children[i] || null); });
    while (mine.children.length > els.length) mine.lastChild.remove();
  }

  /** They look disabled when they wouldn't do anything, but say why when they're tapped. */
  function renderActions() {
    const cards = [...picked];
    for (const [el, why] of [[discard, whyNotDiscard(cards)], [lay, whyNotLay(cards)]]) {
      if (why) el.setAttribute('aria-disabled', 'true'); else el.removeAttribute('aria-disabled');
    }
  }

  function say() {
    const p = pub();
    if (p.phase !== 'play') return bar.say('');
    if (!myTurn()) return bar.say(`${playerOf(state, p.turn).name}'s turn`, playerOf(state, p.turn).colour);
    bar.say(p.drawn ? 'Discard a card to finish' : 'Your turn. Take a card', playerOf(state, state.you).colour);
  }

  function tick() {
    bar.time(state, { timed: pub().phase === 'play', matters: myTurn() });
    if (myTurn()) warn(state, pub().move);
    if (pub().phase === 'reveal') next.textContent = nextRoundLabel(state);
  }

  /** What happens after the game is up to the room, in the strip under this. */
  function renderResult() {
    const p = pub();
    if (p.over) return fill(result, finalScores(state, standings(p)));
    fill(result, h('p.big', roundResult(state)), scoreList(state, standings(p)), isHost(state) && next);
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
      mine.hidden = actions.hidden = !own;
      watching.hidden = own;
      if (!own) watching.textContent = watchingLine(state);
      renderTable();
      renderPiles();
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
    unmount() {
      clearInterval(ticker);
      state = null;
      dragger.destroy();
      root.replaceChildren();
    },
  };
}
