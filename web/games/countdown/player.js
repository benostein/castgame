// Countdown on a phone. Whoever's picking gets the buttons for it; then everyone gets the letters or
// numbers and the clock. Words can be kept as they're found, and one chosen once the clock has
// stopped. Answers stay hidden here until the TV has shown them. People who aren't in
// the game see what's in play without being able to answer.
//
// Each screen is built once per round and then updated in place: rebuilding would lose the word
// someone is half-way through whenever anyone else keeps theirs.

import { fill, formatTime, h, secondsLeft } from '../../shared/client.js';
import { icon } from '../../shared/icons.js';
import { listNames, optionRow, watchingLine, winsTag } from '../../shared/ui.js';
import { describeAway, loadStyle, msLeft, playerOf, resultTitle, revealed, roundResult, ROUND_NAMES, standings, tile } from './common.js';
import { actionButton, iconButton, say, setEnabled } from './controls.js';
import { createSpeller } from './letters.js';
import { createSums } from './sums.js';

const TIME_CHOICES = [[30, '30s'], [45, '45s'], [60, '60s']];
const LENGTH_CHOICES = [['short', '3'], ['normal', '7'], ['long', '10']];
// The same as in Countdown.kt, as is the conundrum's five seconds below.
const MIN_WORD = 2;
const MOST_AWAY = 10;
const RESEND_MS = 700;
const MOST_TRIES = 3;

/** Game setup. Everyone sees the settings; only the host can change them. */
export function renderOptions(el, { options, canEdit, set }) {
  const row = (label, key, choices) => optionRow(label, choices, options[key], canEdit, (value) => set({ [key]: value }));
  el.replaceChildren(
    row('Rounds', 'length', LENGTH_CHOICES),
    row('Time to think', 'time', TIME_CHOICES),
  );
}

export function mount(root, api) {
  let state = null;
  let screen = null;   // { key, update(), tick?() }
  let ticker = 0;
  let warned = -1;     // the round we've already buzzed the ten-second warning for

  loadStyle();
  const status = h('div.cd-status');
  const timer = h('div.cd-timer');
  const main = h('div.cd-main');
  const top = h('div.cd-top', status, timer);
  root.append(h('div.cd.cd-player', top, main));

  const pub = () => state.public;
  const priv = () => state.private || {};
  const inGame = () => pub().players.some((p) => p.id === state.you);
  const isHost = () => Boolean(state.room.players.find((p) => p.id === state.you)?.host);
  const nameOf = (id) => (id === state.you ? 'You' : playerOf(state, id).name);

  function mode() {
    const p = pub();
    if (p.over) return 'over';
    if (p.phase === 'reveal') return revealed(state) ? 'result' : 'hush';
    if (p.phase === 'deal') return 'deal';
    if (p.phase === 'pick') return p.round === 'conundrum' ? 'ready' : p.picker === state.you ? 'pick' : 'waiting';
    if (!inGame()) return 'watch';
    if (p.phase === 'choose') return priv().choosing ? 'choose' : 'chosen';
    return p.round;
  }

  function update(next) {
    state = next;
    if (!pub()) return;
    draw();
    // Left running between updates: starting it again on each one would hold up the word that's sent
    // at zero, just when everyone else's are arriving.
    if (!pub().deadline) {
      clearInterval(ticker);
      ticker = 0;
    } else if (!ticker) {
      ticker = setInterval(tick, 200);
    }
  }

  function draw() {
    const key = `${mode()}:${pub().index}`;
    if (screen?.key !== key) {
      const changed = Boolean(screen);
      main.replaceChildren();
      main.scrollTop = 0;
      screen = { key, ...SCREENS[mode()]() };
      if (mode() === 'pick') api.nudge();
      // Everyone starts together, and the TV has a sound for that, so phones only buzz.
      else if (changed && (mode() === pub().round || mode() === 'choose')) navigator.vibrate?.(60);
    }
    screen.update();
    renderTop();
  }

  function tick() {
    // The reveal opens up part-way through, with nothing new from the host.
    if (screen.key !== `${mode()}:${pub().index}`) return draw();
    screen.tick?.();
    renderTop();
    const p = pub();
    if (p.phase === 'think' && inGame() && warned !== p.index && secondsLeft(p.deadline, state.clockOffset) <= 10) {
      warned = p.index;
      navigator.vibrate?.(30);
    }
  }

  function renderTop() {
    const p = pub();
    // The result says it all.
    top.hidden = p.over;
    status.textContent = `${ROUND_NAMES[p.round]} \u00b7 ${p.index + 1} of ${p.rounds}`;
    const timed = p.deadline && p.phase !== 'reveal' && p.phase !== 'deal';
    const left = timed ? secondsLeft(p.deadline, state.clockOffset) : null;
    timer.textContent = p.paused ? 'Paused' : timed ? formatTime(left) : '';
    timer.classList.toggle('low', p.phase === 'think' && timed && left <= 10);
  }

  /** The scores. After a round, what each person came up with sits beside their name. */
  function scoreboard(answers) {
    const p = pub();
    const said = (id) => {
      const a = answers.find((it) => it.id === id);
      if (!a || p.round === 'conundrum') return h('span.said');
      const cls = a.points ? '.won' : '';
      if (p.round === 'numbers') return h(`span.said${cls}`, `${a.value} \u00b7 ${describeAway(a.away)}`);
      return a.valid ? h(`span.said${cls}`, a.word) : h('span.said', h('s', a.word), h('span.cd-unseen', ' not a word'));
    };
    return h('ul.cd-scores', standings(state).map((entry) =>
      h(`li.seat-${playerOf(state, entry.id).colour}${entry.id === state.you ? '.you' : ''}`,
        h('span.dot'), h('span.name', nameOf(entry.id)),
        p.over && winsTag(playerOf(state, entry.id)),
        answers && [said(entry.id), h('span.gain', entry.gain ? `+${entry.gain}` : '')],
        h('span.points', String(entry.score)))));
  }

  /** What a screen is about, in the middle of whatever room the controls leave. */
  const hero = (...content) => h('div.cd-hero', ...content);
  const watching = () => !inGame() && h('p.cd-hint', watchingLine(state));
  const dealt = () => h('div.cd-dealt', [...pub().letters.padEnd(9)].map((ch) => tile(ch.trim())));

  /** The letters round and the conundrum: the same letters to tap, with something different to do with the word. */
  function speller({ above, action, change }) {
    const letters = createSpeller(pub().letters, change);
    main.append(
      hero(above),
      letters.el,
      h('div.cd-actions',
        iconButton('shuffle', 'Shuffle the letters', () => letters.shuffle()),
        iconButton('x', 'Clear', () => letters.clear()),
        iconButton('undo', 'Take back the last letter', () => letters.back()),
        action),
    );
    return letters;
  }

  /** For the host, when someone's taking ages over their word or has wandered off. */
  const hurry = () => h('div.cd-next', h('button.primary', { onclick: () => api.room({ t: 'skip' }) }, 'Show the answers'));

  const SCREENS = {
    /** Your turn to choose the letters or numbers. */
    pick() {
      if (pub().round === 'numbers') {
        main.append(h('div.cd-screen.cd-pick',
          hero(h('p.cd-big', 'How many big numbers?'), h('p.cd-hint', 'From 25, 50, 75 and 100. The rest are 1 to 10.')),
          h('div.cd-large', [0, 1, 2, 3, 4].map((n) => h('button', { onclick: () => api.send({ type: 'large', n }) }, String(n))))));
        return { update() {} };
      }
      const letter = (vowel, text) => h('button.primary', { onclick: () => api.send({ type: 'letter', vowel }) }, text);
      const vowel = letter(true, 'Vowel');
      const consonant = letter(false, 'Consonant');
      const row = h('div.cd-row');
      main.append(h('div.cd-screen.cd-pick', hero(h('p.cd-big', 'Pick nine letters'), row), h('div.cd-pair', vowel, consonant)));
      return {
        update() {
          fill(row, dealt());
          vowel.disabled = !pub().canVowel;
          consonant.disabled = !pub().canConsonant;
        },
      };
    },

    /** Someone else is choosing. */
    waiting() {
      const box = h('div.cd-screen');
      // The host can pick for someone whose phone has dropped.
      const skip = h('button.primary', { onclick: () => api.room({ t: 'skip', id: pub().picker }) });
      const foot = h('div.cd-next', { hidden: true }, skip);
      main.append(box, foot);
      return {
        update() {
          const p = pub();
          const picker = playerOf(state, p.picker);
          foot.hidden = !isHost() || picker.connected !== false;
          skip.textContent = `Pick for ${picker.name}`;
          fill(box,
            hero(h('p.cd-big', `${picker.name} is picking the ${p.round}`), p.round === 'letters' && dealt(), watching()),
            scoreboard());
        },
      };
    },

    /** The TV is turning over the numbers. The clock starts when it's done. */
    deal() {
      main.append(h('div.cd-screen', hero(h('p.cd-big', 'Get ready'), watching() || h('p.cd-hint', `Get within ${MOST_AWAY} of the target to score`)), scoreboard()));
      return { update() {} };
    },

    ready() {
      main.append(h('div.cd-screen',
        hero(h('p.cd-big', 'Last round: the conundrum'), h('p.cd-hint', 'One nine-letter word, all mixed up. A wrong go costs you 5 seconds.'), watching()),
        scoreboard()));
      return { update() {} };
    },

    letters() {
      const found = h('div.cd-found');
      const spoken = h('p.cd-unseen', { role: 'status' });
      const keep = actionButton('button.primary', 'Keep', keepWord);
      let order = [];     // the host's list, newest first, so the one just kept is always in sight
      let waiting = [];   // kept here, but the host hasn't said it has them
      let sent = false;
      let failed = false;
      const word = speller({ above: [found, spoken], action: keep, change: () => render() });
      const words = () => priv().words || [];

      function keepWord() {
        const tiles = word.tiles();
        // Still offline: leave it in the tray to try again.
        if (api.send({ type: 'word', tiles }) === false) return;
        waiting.push({ text: word.word(), tiles, at: Date.now(), tries: 1 });
        word.clear();
      }
      /** Words sent as the Wi-Fi dropped would otherwise be gone for good. Give them time to arrive first. */
      function checkWaiting() {
        const arrived = waiting.filter((it) => words().includes(it.text));
        if (arrived.length) say(spoken, `Kept ${listNames(arrived.map((it) => it.text))}`);
        waiting = waiting.filter((it) => !arrived.includes(it) && it.tries < MOST_TRIES);
        for (const it of waiting) {
          if (Date.now() - it.at < RESEND_MS) continue;
          it.at = Date.now();
          it.tries++;
          api.send({ type: 'word', tiles: it.tiles });
        }
      }
      function render() {
        const n = word.tiles().length;
        const fresh = words().filter((text) => !order.includes(text));
        if (fresh.length) {
          order = [...fresh, ...order];
          fill(found, order.map((text) => h('span', text)));
        }
        const already = words().includes(word.word());
        keep.textContent = already ? 'Kept' : n ? `Keep ${n}` : 'Keep';
        setEnabled(keep, !pub().paused && n >= MIN_WORD && !already);
      }
      return {
        update() {
          // Hearing from the host means the connection's back, so one that couldn't go can try again.
          // The clock can also start again, if everyone dropped out just after it stopped.
          if (failed || msLeft(state) > 0) sent = failed = false;
          checkWaiting();
          render();
        },
        tick() {
          // Out of time with a word in the tray. If it could beat the ones they've kept, it can be chosen too.
          if (sent || pub().paused || msLeft(state) > 0) return;
          sent = true;
          const tiles = word.tiles();
          if (tiles.length < Math.max(MIN_WORD, words()[0]?.length || 0) || words().includes(word.word())) return;
          failed = api.send({ type: 'word', tiles, late: true }) === false;
        },
      };
    },

    /** Time's up, and there's more than one word to pick from. */
    choose() {
      let marked = priv().word;
      let decided = false;
      let sentAt = 0;
      const choose = (done) => {
        decided = done;
        sentAt = Date.now();
        api.send({ type: 'choose', word: marked, done });
      };
      const mark = (text) => {
        marked = text;
        // Sent straight away, so running out of time plays the one that's marked.
        choose(false);
        render();
      };
      // The same rows as the players in setup, so the whole row can be tapped.
      const checks = priv().words.map((text) => h('button.check', { 'aria-label': `${text}, ${text.length} letters` }, icon('check')));
      const rows = checks.map((check, i) => {
        const text = priv().words[i];
        return h('li.pick', { onclick: () => mark(text) }, h('span.name', text), h('span.end', h('span.cd-length', String(text.length)), check));
      });
      const play = h('button.primary', { onclick: () => choose(true) });
      main.append(h('div.cd-screen',
        hero(h('p.cd-big', 'Which word?')),
        h('ul.players', { 'aria-label': 'Your words' }, rows),
        h('div.cd-next', play)));
      function render() {
        checks.forEach((check, i) => check.setAttribute('aria-pressed', String(priv().words?.[i] === marked)));
        play.textContent = `Play ${marked}`;
        play.disabled = pub().paused;
      }
      return {
        update() {
          // The host has something else marked, so it never heard. What's on the screen is what should be played.
          if ((decided || marked !== priv().word) && Date.now() - sentAt > RESEND_MS) choose(decided);
          render();
        },
      };
    },

    /** The same, for anyone who's decided or had nothing to decide. */
    chosen() {
      const { word } = priv();
      main.append(h('div.cd-screen', hero(
        h('p.cd-big', word ? `You're playing ${word}` : "Time's up"),
        h('p.cd-hint', 'Waiting for everyone to choose')), isHost() && hurry()));
      return { update() {} };
    },

    conundrum() {
      const note = h('p.cd-kept');
      // The note counts down, which nobody wants read out every second. This says it once.
      const spoken = h('p.cd-unseen', { role: 'status' });
      const go = actionButton('button.primary', 'Go', () => api.send({ type: 'word', tiles: word.tiles() }));
      const word = speller({ above: [note, spoken], action: go, change: () => render() });
      const wait = () => Math.max(0, Math.ceil(((priv().lockedUntil || 0) - (Date.now() + state.clockOffset)) / 1000));

      function render() {
        const left = wait();
        note.classList.toggle('bad', left > 0);
        say(note, left ? `Not that. Try again in ${left}` : '');
        say(spoken, left ? 'Not that. Try again in 5 seconds.' : '');
        setEnabled(go, !pub().paused && !left && word.tiles().length === pub().letters.length);
      }
      return { update: render, tick: render };
    },

    numbers() {
      const target = hero(h('div.cd-target', String(pub().target)));
      const note = h('p.cd-kept', { role: 'status' });
      let problem = '';
      let best = null;   // the closest made here, kept until the host says it has it
      let sentAt = 0;
      const undo = actionButton('button', 'Undo', () => { sums.undo(); render(); });
      const reset = actionButton('button', 'Start again', () => { sums.reset(); render(); });
      const sums = createSums(pub().numbers, {
        onNumber({ steps, pick, value }) {
          // There's never a reason to want a worse one, so the closest is kept without asking.
          const away = Math.abs(value - pub().target);
          if (away <= MOST_AWAY && away < Math.min(best?.away ?? Infinity, priv().away ?? Infinity)) {
            best = { away, steps, pick };
            send();
            if (!away) navigator.vibrate?.([30, 40, 30]);
          }
          render();
        },
        onNote(text) {
          problem = text;
          render();
        },
      });
      main.append(target, note, sums.el, h('div.cd-actions', undo, reset));

      function send() {
        sentAt = Date.now();
        api.send({ type: 'sum', steps: best.steps, pick: best.pick });
      }
      function render() {
        const mine = priv();
        note.classList.toggle('bad', Boolean(problem));
        note.classList.toggle('good', !problem && mine.away === 0);
        if (problem) say(note, problem);
        else if (mine.value != null) say(note, mine.away ? 'Closest so far ' : 'You got ', h('b', String(mine.value)), mine.away ? ` \u00b7 ${describeAway(mine.away)}` : '');
        else say(note, '');
        setEnabled(undo, sums.canUndo());
        setEnabled(reset, sums.canReset());
      }
      return {
        update() {
          // One lost as the Wi-Fi dropped would otherwise be gone for good. Give the last one time to arrive first.
          if (best && best.away < (priv().away ?? Infinity) && Date.now() - sentAt > RESEND_MS) send();
          render();
        },
      };
    },

    /** Not playing: just what's in play. */
    watch() {
      const p = pub();
      const foot = hurry();
      main.append(h('div.cd-screen',
        hero(
          p.round === 'numbers'
            ? [h('div.cd-target', String(p.target)), h('div.cd-dealt.few', p.numbers.map((n) => tile(n)))]
            : dealt(),
          watching()),
        scoreboard(), foot));
      return { update() { foot.hidden = !isHost() || pub().phase !== 'choose'; } };
    },

    /** The TV is going through the answers. */
    hush() {
      main.append(h('div.cd-screen', hero(h('p.cd-big', "Time's up"), h('p.cd-hint', 'See how everyone did on the TV.'))));
      return { update() {} };
    },

    result() {
      const box = h('div.cd-screen.cd-result');
      const next = h('button.primary', { onclick: () => api.room({ t: 'skip' }) });
      main.append(box);
      // It goes on by itself in the end, so the host can see how long there is.
      function tick() {
        const p = pub();
        const left = p.deadline ? ` (${secondsLeft(p.deadline, state.clockOffset)})` : '';
        next.textContent = (p.index + 1 < p.rounds ? 'Next round' : 'See who won') + left;
      }
      return {
        tick,
        update() {
          const p = pub();
          tick();
          fill(box,
            hero(h('p.cd-big', roundResult(state))),
            scoreboard(p.answers),
            isHost() && h('div.cd-next', next));
        },
      };
    },

    /** What happens next is up to the room, in the strip under this. */
    over() {
      const box = h('div.cd-screen');
      main.append(box);
      return { update() { fill(box, hero(h('p.cd-big.cd-won', resultTitle(state))), scoreboard()); } };
    },
  };

  return {
    update,
    unmount() {
      clearInterval(ticker);
      state = null;
      root.replaceChildren();
    },
  };
}
