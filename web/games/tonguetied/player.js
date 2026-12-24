// Tongue Tied on a phone. The describer gets the card, with buttons for how it went. The listeners get the
// same card, and tap the word they heard. Whoever's guessing has nothing to look at: they should be
// looking at the describer. With two people there are no listeners, so the describer owns up to their own slips.
//
// On the describer's, blue is always for a right answer and sits just under the card, whoever's playing, so
// it can be found without reading.

import { fill, h, secondsLeft } from '../../shared/client.js';
import { icon } from '../../shared/icons.js';
import {
  createScreens, createStatusBar, createWarning, finalScores, isHost, joinNames, namesFor, playerOf, replay, scoreList, standings, watchingLine,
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
  const people = (ids) => joinNames(namesFor(state, ids));
  const tap = (act) => () => {
    if (performance.now() - changed < SETTLE_MS) return;
    changed = performance.now();
    act();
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
    screens.update(pub());
  }

  function tick() {
    if (pub().phase === 'describe' && describing()) warn(state, pub().turn);
  }

  function renderTop() {
    const p = pub();
    // The result says it all.
    bar.el.hidden = p.over;
    if (p.over) return;
    const who = player(p.describer);
    if (p.phase === 'ready' && describing()) bar.say('Your turn to describe', who.colour);
    else if (p.phase === 'describe') bar.say(describing() ? "You're describing" : `${who.name} is describing`, who.colour);
    else if (p.phase === 'recap') bar.say(p.deadline ? `Final scores in ${secondsLeft(p.deadline, state.clockOffset)}` : '');
    else bar.say(`Turn ${p.turn + 1} of ${p.turns}`);
    bar.time(state, { timed: p.phase === 'describe' });
  }

  /** What the person holding this phone is there for. */
  function myPart() {
    const { describer, guessers } = pub();
    if (listening()) return `You're listening. Their card will be on your phone, so tap a word if ${player(describer).name} says it.`;
    return guessers.includes(state.you) ? "You're guessing. Shout out whatever comes to mind." : watchingLine(state);
  }

  /** The card, to read or with words to tap. It stays where it is, and only the words on it change. */
  function createCard({ short, tapping } = {}) {
    const words = Array.from({ length: 5 }, () => h('span.tt-text'));
    const [word, ...off] = words;
    const el = tapping
      ? h('div.tt-card.tap', words.map((it, i) => h(`button${i ? '' : '.tt-word'}`, { onclick: tap(() => buzz(i)) }, it)))
      : h(`div.tt-card${short ? '.short' : ''}`, h('div.tt-word', word), h('div.tt-off', off));
    let n = -1;
    return {
      el,
      update() {
        const card = state.private?.card;
        const now = pub().cards.length;
        if (!card || n === now) return;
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

  /** How the turn before went. Whoever buzzed can think better of it. */
  function lastTurn() {
    const { last } = pub();
    if (!last?.cards.length) return null;
    return h('section',
      h('h3', `${people([last.describer])}: ${tally(last.cards)}`),
      h('ul.tt-recap', last.cards.map((card, n) => h('li',
        mark(card),
        h('div', h('b', card.word), h('small', whatHappened(state, last.describer, card))),
        card.how === 'buzzed' && card.by === state.you
          && h('button', { onclick: tap(() => api.send({ type: 'unbuzz', n })) }, 'Take it back')))));
  }

  /** A page that's drawn again whenever something changes. */
  function page(draw) {
    const box = h('div.tt-page');
    main.append(box);
    return { update: () => fill(box, draw()) };
  }

  const BUILDERS = {
    /** The describer, before the clock starts. */
    start() {
      const screen = page(() => {
        const { guessers, listeners } = pub();
        return [
          h('h2', `${people(guessers)} ${guessers.length > 1 ? 'are' : 'is'} guessing`),
          !hasDescribed && h('p.tt-hint', 'Describe the word on each card. If you say it, or any of the four under it, you lose a point.'),
          !hasDescribed && h('p.tt-hint', together() ? "Nobody else can see your card, so own up if you do." : `${people(listeners)} will be listening for slips.`),
          lastTurn(),
        ];
      });
      main.append(h('button.primary.tt-big', { onclick: tap(() => api.send({ type: 'start' })) }, 'Start'));
      return screen;
    },

    waiting: () => page(() => [
      h('h2', `${player(pub().describer).name} is up next`),
      h('p.tt-hint', myPart()),
      lastTurn() || scoreList(state, standings(pub())),
    ]),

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
      const card = createCard({ tapping: true });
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

    /** After the last turn. It moves on by itself, or when the host's seen enough. */
    recap() {
      const screen = page(lastTurn);
      if (isHost(state)) main.append(h('button.primary.tt-big', { onclick: tap(() => api.room({ t: 'skip' })) }, 'Show final scores'));
      return screen;
    },

    over: () => ({ update: () => fill(main, finalScores(state, standings(pub()))) }),
  };
  const screens = createScreens(main, BUILDERS, {
    mode, tick,
    part: () => pub().turn,
    each: renderTop,
    began(name) {
      changed = performance.now();
      if (name === 'start') api.nudge();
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
