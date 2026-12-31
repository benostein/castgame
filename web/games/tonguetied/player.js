// Tongue Tied on a phone. The describer gets the card, with buttons for how it went. The listeners get the
// same card, and tap the word they heard, twice so that a brush of the hand isn't a slip. Whoever's guessing
// has nothing to look at: they should be looking at the describer. With two people there are no listeners, so
// the describer owns up to their own slips.
//
// On the describer's, blue is always for a right answer and sits just under the card, whoever's playing, so
// it can be found without reading.
//
// Once a turn's over, whoever had the card can put right what was tapped by mistake.

import { fill, h } from '../../shared/client.js';
import { feel } from '../../shared/feel.js';
import { icon } from '../../shared/icons.js';
import {
  ARMED_MS, createScreens, createStatusBar, createWarning, finalScores, isHost, joinNames, nameFor, namesFor, playerOf, replay, scoreList, standings, waitingForHost, watchingLine,
} from '../../shared/ui.js';
import { loadStyle, mark, tally, whatHappened } from './common.js';

// Everything on the card and under it changes at once. A tap this soon after was meant for what was
// there before: a double tap, or one that crossed with somebody else's.
const SETTLE_MS = 400;

export function mount(root, api) {
  let state = null;
  let changed = 0;          // when something was last tapped, or what there is to tap last changed
  let hasDescribed = false; // the rules are only worth saying until they've done it once
  let hasBuzzed = false;
  let hasFixed = false;
  let felt = null;          // { turn, n }: how many cards had been and gone

  loadStyle();
  const bar = createStatusBar();
  const warn = createWarning();
  const main = h('div.tt-main');
  root.append(h('div.tt-player', bar.el, main));

  const pub = () => state.public;
  const player = (id) => playerOf(state, id);
  const describing = () => pub().describer === state.you;
  const listening = () => pub().listeners.includes(state.you);
  const together = () => !pub().listeners.length;
  const hasLast = () => Boolean(pub().last?.cards.length);
  const people = (ids) => joinNames(namesFor(state, ids));
  const settling = () => performance.now() - changed < SETTLE_MS;
  const tap = (act) => (...args) => {
    if (settling()) return;
    changed = performance.now();
    act(...args);
  };

  function mode() {
    const p = pub();
    if (p.over) return 'over';
    if (p.phase === 'recap') return 'recap';
    if (p.phase === 'ready') return describing() ? 'start' : 'waiting';
    if (describing()) return 'describe';
    if (listening()) return 'listen';
    return 'guess';
  }

  function update(next) {
    state = next;
    if (!state.public) return;
    feelCard();
    screens.update(pub());
  }

  /** A card's gone because of somebody else's tap, or because you got it. */
  function feelCard() {
    const { turn, cards = [] } = pub();   // none once it's over
    const was = felt;
    felt = { turn, n: cards.length };
    if (was?.turn !== turn || cards.length <= was.n) return;
    const { how, by } = cards[cards.length - 1];
    if (by === state.you) { if (how === 'got') feel('good'); }
    else if (describing()) { if (how === 'buzzed' && !together()) feel('wrong'); }
    else if (listening()) feel('tap');
  }

  function tick() {
    if (pub().phase === 'describe' && describing()) warn(state, pub().turn);
  }

  function renderTop() {
    const p = pub();
    // The result says it all, and between turns the drawer says who's next: up here it would be over the last turn.
    bar.el.hidden = p.over || (p.phase === 'ready' && hasLast());
    if (bar.el.hidden) return;
    const who = player(p.describer);
    if (p.phase === 'ready' && describing()) bar.say('Your turn to describe', who.colour);
    else if (p.phase === 'describe') bar.say(describing() ? "You're describing" : `${who.name} is describing`, who.colour);
    else if (p.phase === 'recap') bar.say('That was the last turn');
    else bar.say(`Turn ${p.turn + 1} of ${p.turns}`);
    bar.time(state, { timed: p.phase === 'describe' });
  }

  /** What the person holding this phone is there for. */
  function myPart() {
    const { describer, guessers } = pub();
    if (listening()) return `You're listening. Their card will be on your phone, so tap a word if ${player(describer).name} says it.`;
    return guessers.includes(state.you) ? "You're guessing. Shout out whatever comes to mind." : watchingLine(state);
  }

  /**
   * The card, to read or with words to tap. It stays where it is, and only the words on it change. With `twice`,
   * the first tap on a word asks and the second does it, unless they leave it or the card changes.
   */
  function createCard({ short, tapping, twice } = {}) {
    const words = Array.from({ length: 5 }, () => h('span.tt-text'));
    const [word, ...off] = words;
    const el = tapping
      ? h('div.tt-card.tap', words.map((it, i) => h(`button${i ? '' : '.tt-word'}`, { onclick: () => choose(i) }, it)))
      : h(`div.tt-card${short ? '.short' : ''}`, h('div.tt-word', word), h('div.tt-off', off));
    const again = twice && h('small', `Tap again if ${player(pub().describer).name} said it`);
    let asked = null;
    let lapse = 0;
    function ask(i) {
      clearTimeout(lapse);
      asked = i;
      el.classList.toggle('asking', i !== null);
      [...el.children].forEach((button, at) => button.classList.toggle('armed', at === i));
      if (i === null) return again.remove();
      el.children[i].append(again);
      lapse = setTimeout(() => ask(null), ARMED_MS);
    }
    const slipped = tap((i) => {
      if (twice) ask(null);
      buzz(i);
    });
    function choose(i) {
      if (!twice || asked === i) slipped(i);
      else if (!settling()) ask(i);
    }
    let n = -1;
    return {
      el,
      destroy: () => clearTimeout(lapse),
      update() {
        const card = state.private?.card;
        const now = pub().cards.length;
        if (!card || n === now) return;
        if (twice) ask(null);
        [card.word, ...card.off].forEach((text, i) => { words[i].textContent = text; });
        if (n >= 0) replay(el, 'next');
        n = now;
        changed = performance.now();
      },
    };
  }

  const cardNumber = () => pub().cards.length;

  function buzz(i) {
    hasBuzzed = true;
    api.send({ type: 'buzz', n: cardNumber(), i });
  }

  /**
   * A line over the card: what became of the last one, as cards change without warning when somebody else taps.
   * It's there from the start, so the card never moves.
   */
  function createNews() {
    const el = h('p.tt-news', { role: 'status' });
    let n = -1;
    return {
      el,
      update() {
        const { cards, describer } = pub();
        if (n === cards.length) return;
        n = cards.length;
        const last = cards[n - 1];
        if (last) fill(el, mark(last), h('span', h('b', last.word), ` ${whatHappened(state, describer, last)}`));
      },
    };
  }

  /** How the turn before went. Whoever had the card can change what became of it. */
  function lastTurn() {
    if (!hasLast()) return null;
    const { last } = pub();
    const canFix = [last.describer, ...last.listeners].includes(state.you);
    const row = (card) => [mark(card), h('div', h('b', card.word), h('small', whatHappened(state, last.describer, card)))];
    return h('section',
      h('h2', `How ${last.describer === state.you ? 'you' : player(last.describer).name} did`),
      h('p.tt-tally', tally(last.cards)),
      canFix && !hasFixed && h('p.tt-hint', 'Something wrong? Tap a card to change it.'),
      h(`ul.tt-recap${canFix ? '.fix' : ''}`, last.cards.map((card, n) => h('li',
        canFix ? h('button', { 'aria-haspopup': 'dialog', onclick: tap(() => openFix(last, n)) }, row(card)) : row(card)))));
  }

  /** What really happened to a card. */
  function openFix({ describer, listeners, cards }, n) {
    const { sides, players } = pub();
    const { word, how: was, by } = cards[n];
    const guessers = players.map((p) => p.id).filter((id) => id !== describer && !listeners.includes(id));
    const choice = (how, label, id, short) => {
      const on = how === 'unsolved' ? was === how || was === 'passed' : was === how && (!id || by === id);
      return h('button.tt-choice', {
        'aria-pressed': `${on}`,
        'aria-label': label,
        onclick: tap(() => {
          hasFixed = true;
          api.closeSheet();
          api.send({ type: 'fix', n, word, how, player: id });
        }),
      }, mark({ how }), h('span.name', short || label));
    };
    // A row each for a lot of people would push the rest off a small phone.
    const many = guessers.length > 2;
    const names = guessers.map((id) => choice('got', `${player(id).name} got it`, id, many && player(id).name));
    api.sheet(`What happened with ${word}?`,
      h('h2', word),
      // In teams the point is the team's, as it is when they're describing.
      sides ? choice('got', guessers.length === 1 ? `${player(guessers[0]).name} got it` : 'They got it')
        : many ? h('div.tt-names', names) : names,
      choice('buzzed', `${nameFor(state, describer)} slipped up`),
      choice('unsolved', 'Nobody got it'));
  }

  /** A page that's drawn again whenever something changes. */
  function page(draw) {
    const box = h('div.tt-page');
    main.append(box);
    return { update: () => fill(box, draw()) };
  }

  /**
   * Between turns. How the last one went is the page, and what's next is in a drawer under it, the same as the
   * room's, so nobody takes one for the other. Before anyone's had a turn there's only what's next.
   * `next` is the heading, `lines` what to know, and `instead` what else to show when there's no last turn.
   */
  function between({ next, lines, instead, button }) {
    if (!hasLast()) {
      const screen = page(() => [...lines(), instead?.()]);
      if (button) main.append(button);
      return screen;
    }
    const how = page(lastTurn);
    const words = h('div');
    main.append(h('div.step.new.tt-next', words, button));
    return {
      update() {
        how.update();
        fill(words, h('div.tt-up', next()), lines());
      },
      destroy: api.closeSheet,
    };
  }

  const BUILDERS = {
    /** The describer, before the clock starts. */
    start: () => between({
      next: () => h(`b.seat-${player(state.you).colour}`, 'Your turn to describe'),
      lines() {
        const { sides, guessers, listeners } = pub();
        // With a lot of them it's shorter to say who isn't.
        const guessing = !sides && guessers.length > 2 ? `Everyone but ${people(listeners)} is guessing`
          : `${people(guessers)} ${guessers.length > 1 ? 'are' : 'is'} guessing`;
        return [
          hasLast() ? h('p.tt-hint', guessing) : h('h2', guessing),
          !hasDescribed && h('p.tt-hint', 'Describe the word on each card. If you say it, or any of the four under it, you lose a point.'),
          !hasDescribed && h('p.tt-hint', together() ? "Nobody else can see your card, so own up if you do." : `${people(listeners)} will be listening for slips.`),
        ];
      },
      button: h('button.primary.tt-big', { onclick: tap(() => api.send({ type: 'start' })) }, 'Start'),
    }),

    waiting: () => between({
      next() {
        const { describer, turn, turns } = pub();
        const { name, colour } = player(describer);
        return [h('b', h(`span.seat-${colour}`, name), ' is up next'), h('small', `Turn ${turn + 1} of ${turns}`)];
      },
      lines: () => [!hasLast() && h('h2', `${player(pub().describer).name} is up next`), h('p.tt-hint', myPart())],
      instead: () => scoreList(state, standings(pub())),
    }),

    describe() {
      hasDescribed = true;
      const { sides, guessers } = pub();
      // Rows of names leave the card less room.
      const card = createCard({ short: !sides && guessers.length > 2 });
      const news = createNews();
      const pass = h('button', { onclick: tap(() => api.send({ type: 'pass', n: cardNumber() })) });
      const got = (id, label) => h('button.primary.tt-got', { onclick: tap(() => api.send({ type: 'got', n: cardNumber(), player: id })) },
        icon('check'), h('span.name', label));
      // In teams the point is the team's. Otherwise it matters who, so the names are the buttons.
      const right = guessers.length === 1 ? got(sides ? null : guessers[0], `${player(guessers[0]).name} got it`)
        : sides ? got(null, 'They got it')
        : [h('p.tt-label', 'Who got it?'), h('div.tt-names', guessers.map((id) => got(id, player(id).name)))];

      // On your own word: which one is asked after, so that no word on the card is ever there to be tapped
      // by somebody whose friend has just got it.
      const which = together() && createCard({ tapping: true });
      const asking = h('p.tt-label', 'Tap the word you said');
      const never = h('button', { onclick: tap(() => owning(false)) }, "I didn't say one");
      const own = which && h('button', { onclick: tap(() => owning(true)) }, 'I said one');
      let slip = false;
      function owning(on) {
        slip = on;
        for (const el of [card.el, buttons]) el.hidden = on;
        if (which) for (const el of [which.el, asking, never]) el.hidden = !on;
      }

      const buttons = h('div.tt-buttons', right, h('div.tt-row', pass, own));
      fill(main, news.el, card.el, buttons, which && [which.el, asking, never]);
      owning(false);
      let n = cardNumber();
      return {
        update() {
          card.update();
          if (which) which.update();
          news.update();
          if (n !== cardNumber() && slip) owning(false);
          n = cardNumber();
          const { passes } = pub();
          pass.disabled = !passes;
          pass.textContent = passes ? `Pass (${passes} left)` : 'No passes left';
        },
      };
    },

    listen() {
      const card = createCard({ tapping: true, twice: true });
      const news = createNews();
      // Not for when it's guessed, which is the describer's to say.
      const hint = h('p.tt-label', `Tap a word only if ${player(pub().describer).name} says it`);
      main.append(news.el, card.el, hint);
      return {
        update() {
          card.update();
          news.update();
          // Keeps its height, so the card doesn't grow under a thumb.
          hint.style.visibility = hasBuzzed ? 'hidden' : '';
        },
        destroy: card.destroy,
      };
    },

    /** Guessing, or only watching. */
    guess: () => page(() => [
      ...(pub().guessers.includes(state.you) ? [
        h('h2', 'Shout out your guesses!'),
        // They might be looking for something to press. Not once they've seen it happen.
        !pub().cards.some((c) => c.how === 'got') && h('p.tt-hint', `${player(pub().describer).name} taps when you get one right`),
      ] : [h('p.tt-hint', watchingLine(state))]),
      scoreList(state, standings(pub())),
    ]),

    /** After the last turn, until the host's seen enough. */
    recap() {
      const screen = page(lastTurn);
      main.append(isHost(state) ? h('button.primary.tt-big', { onclick: tap(() => api.room({ t: 'skip' })) }, 'Show final scores') : waitingForHost(state));
      return { ...screen, destroy: api.closeSheet };
    },

    over: () => ({ update: () => fill(main, finalScores(state, standings(pub()))) }),
  };
  const screens = createScreens(main, BUILDERS, {
    mode, tick,
    part: () => pub().turn,
    each: renderTop,
    began(name, was) {
      changed = performance.now();
      if (name === 'start') api.nudge();
      else if (name !== 'over' && (was === 'describe' || was === 'listen')) feel('end');
    },
  });

  return {
    update,
    unmount() {
      screens.stop();
      state = null;
      root.replaceChildren();
    },
  };
}
