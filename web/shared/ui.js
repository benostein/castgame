// Small pieces the room screens and the games share, so the same thing looks the same everywhere.

import { fill, formatTime, h, hostNow, secondsLeft } from './client.js';
import { feel } from './feel.js';
import { icon } from './icons.js';

/** Adds a stylesheet, once. `onLoad` is for measuring again: sizes taken before it arrives are wrong. */
export function addStyle({ href }, onLoad) {
  let link = [...document.querySelectorAll('link[rel="stylesheet"]')].find((el) => el.href === href);
  if (link?.sheet) return;
  if (!link) {
    link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    // Out of the way, so the next to ask for it has another go.
    link.addEventListener('error', () => link.remove());
    document.head.append(link);
  }
  if (onLoad) link.addEventListener('load', onLoad);
}

/**
 * Fetches a game while the host is still setting it up, so it's there the moment it starts. `page` is
 * 'player' or 'tv'. If it can't be had, starting the game will say so.
 */
export function getReady(id, page) {
  import(`../games/${id}/${page}.js`).catch(() => {});
  import(`../games/${id}/rules.js`).catch(() => {});
  addStyle(new URL(`../games/${id}/${id}.css`, import.meta.url));
}

export const reducedMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

const pictures = new Map();     // address -> its <img>, so one that's been shown before is there at once
const drawings = new WeakMap(); // canvas -> draws it again, if it's a new size
let sizes = null;               // what says when one is

/**
 * An SVG file with smooth edges, on a canvas the size it's shown at. In an <img> the graphics chip draws
 * it, and that leaves steps along anything at an angle. It doesn't draw a canvas that's to be read from.
 * `from` is the file's address, or an <img> that has loaded.
 */
export function picture(spec, from) {
  const canvas = h(spec, { width: 120, height: 120, 'aria-hidden': 'true' });
  let img = from;
  if (typeof from === 'string') {
    img = pictures.get(from);
    // One that couldn't be had is asked for again next time.
    if (!img) pictures.set(from, img = h('img', { src: from, alt: '', onerror: () => pictures.delete(from) }));
  }
  let drawn = 0;
  const draw = () => {
    const size = Math.round(parseFloat(getComputedStyle(canvas).width) * (window.devicePixelRatio || 1)) || 0;
    if (!size || size === drawn || !img.naturalWidth) return;
    drawn = canvas.width = canvas.height = size;
    canvas.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0, size, size);
  };
  drawings.set(canvas, draw);
  if (!img.complete) img.addEventListener('load', draw, { once: true });
  // Heard before the page is painted, so it's never seen empty or the wrong size.
  if (!sizes) sizes = new ResizeObserver((all) => { for (const { target } of all) drawings.get(target)?.(); });
  sizes.observe(canvas);
  return canvas;
}

/** Changes a message only when it's different, so a screen reader isn't told the same thing again and again. */
export function say(el, ...content) {
  const text = content.map((c) => (typeof c === 'string' ? c : c.textContent)).join('');
  if (el.textContent !== text) fill(el, ...content);
}

/** Restarts a one-shot CSS animation on an element that's already on screen. */
export function replay(el, cls) {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

/**
 * Like `fill`, except that whatever's there already and hasn't changed stays where it is. A game
 * can update many times a second, and an element put back in the page plays its entrance again.
 */
export function refill(el, ...children) {
  let at = el.firstChild;
  const dropUntil = (end) => { while (at !== end) { const gone = at; at = at.nextSibling; gone.remove(); } };
  for (const child of children.flat().filter(Boolean)) {
    let same = at;
    while (same && !same.isEqualNode(child)) same = same.nextSibling;
    if (same) {
      dropUntil(same);
      at = same.nextSibling;
    } else {
      el.insertBefore(child, at);
    }
  }
  dropUntil(null);
}

const SLIDE = { duration: 320, easing: 'cubic-bezier(0.65, 0, 0.35, 1)' };
const sliding = new WeakMap();   // element -> its slide, so another one can take over part-way

/** Quicker, for making way for something that's being dragged. */
export const MAKE_WAY = { duration: 160, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' };

/** Makes a `change` that moves `els` about, like sorting a hand, and slides each from where it was to where it is now. */
export function slide(els, change, how = SLIDE) {
  const before = [...els].map((el) => [el, el.getBoundingClientRect()]);
  for (const [el] of before) sliding.get(el)?.cancel();
  change();
  if (reducedMotion()) return;
  for (const [el, was] of before) {
    const is = el.getBoundingClientRect();
    const [x, y] = [was.left - is.left, was.top - is.top];
    if ((!x && !y) || !el.animate) continue;
    // One that's lifted, because it's picked, stays lifted all the way.
    const own = getComputedStyle(el).transform;
    sliding.set(el, el.animate([{ transform: `translate(${x}px, ${y}px) ${own === 'none' ? '' : own}` }, { transform: own }], how));
  }
}

// ---------- People and scores ----------

export const playerOf = (state, id) => state.room.players.find((p) => p.id === id) || { name: 'Someone', colour: 0 };

/** Whether whoever's reading is in this game, rather than watching it. For games with a list of `players`. */
export const isPlaying = (state) => state.public.players.some((p) => p.id === state.you);

/** Whether whoever's reading is the host. */
export const isHost = (state) => Boolean(state.room.players.find((p) => p.id === state.you)?.host);

/** Their name, or "You" for whoever's reading. The TV isn't anyone, so it always gets the name. */
export const nameFor = (state, id) => (id === state.you ? 'You' : playerOf(state, id).name);

/** Names to go in a sentence, with "You" first: "You and Bob tie" reads better than "Bob and You tie". */
export const namesFor = (state, ids) =>
  [...ids].sort((a, b) => (b === state.you) - (a === state.you)).map((id) => nameFor(state, id));

/** "Ann, Bob & Cy". Not "and", so a tie between teams still makes sense: "Ann & Bob and Cy tie". */
export const joinNames = (names) =>
  (names.length > 1 ? `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}` : names[0]);

/** A team by its people, "You & Bob", and the colour it plays in: the first person's. One person works too. */
export const teamName = (state, ids) => joinNames(namesFor(state, ids));
export const teamColour = (state, ids) => playerOf(state, ids[0]).colour;

/** Best first, each with `i`, its place in the list it came from. Ties stay in that order. */
export const ranked = (list, score = (it) => it.score) =>
  list.map((it, i) => ({ ...it, i })).sort((a, b) => score(b) - score(a) || a.i - b.i);

/** Everyone playing with `id`: the rest of their team or, if there aren't any, everyone else. */
export function playingWith(pub, id) {
  const team = pub.sides?.find((side) => side.players.includes(id));
  return (team ? team.players : pub.players.map((p) => p.id)).filter((other) => other !== id);
}

/** Everyone's scores, or the teams' if there are any, best first. */
export const standings = (pub) => ranked(pub.sides || pub.players);

/**
 * The same, for a game whose scores have what a round made (`gain`) in them from the start of its reveal.
 * They're as they were until it's been `shown`, and once the game's over it's old news.
 */
export const standingsWhen = (shown, pub) => ranked((pub.sides || pub.players).map((entry) => (
  { ...entry, gain: shown && !pub.over ? entry.gain : 0, score: shown ? entry.score : entry.score - entry.gain })));

/** A score for display. They can go below zero, so this has a proper minus sign. */
export const points = (n) => (n < 0 ? `−${-n}` : String(n));

/** What a score has just gone up or down by: "+5", "−3", or '' if it hasn't. */
export const signed = (n) => (n ? `${n > 0 ? '+' : ''}${points(n)}` : '');

/** A trophy and how many games they've won in this room, or null if none yet. */
export function winsTag(player) {
  if (!player?.wins) return null;
  return h('span.wins', { role: 'img', 'aria-label': `${player.wins} ${player.wins === 1 ? 'win' : 'wins'}` },
    icon('trophy'), String(player.wins));
}

/** "Ann", "Ann and Bob", "Ann, Bob and Cy" */
export function listNames(names) {
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] || '';
}

/**
 * Who won, as a heading. `names` in the order to show them, with "You" for whoever's reading.
 * `several` is true if the one name is more than one person: "Ann & Bob win".
 */
export function resultTitle(names, several = names[0] === 'You') {
  if (!names.length) return 'Nobody scored';
  if (names.length > 1) return `${listNames(names)} tie`;
  return `${names[0]} ${several ? 'win' : 'wins'}`;
}

/** The same for teams, or a mix of teams and people: `winners` has a list of ids for each. */
export function winnersTitle(state, winners) {
  const sorted = [...winners].sort((a, b) => b.includes(state.you) - a.includes(state.you));
  const names = sorted.map((ids) => teamName(state, ids));
  return resultTitle(names, names[0] === 'You' || sorted[0]?.length > 1);
}

/**
 * What a get ready screen opens with: who you're with and who you're up against, if there are teams.
 * `colour` is your side's, or missing if there's nobody to be with. Needs `sides` in the public view.
 */
export function lineUp(state) {
  const { sides } = state.public;
  const mine = sides.find((side) => side.players.includes(state.you));
  if (!mine || !sides.some((side) => side.players.length > 1)) return { title: 'Get ready', against: '' };
  const mates = mine.players.filter((id) => id !== state.you).map((id) => playerOf(state, id).name);
  return {
    title: mates.length ? `You're with ${joinNames(mates)}` : "You're on your own",
    against: `against ${teamName(state, sides.find((side) => side !== mine).players)}`,
    colour: teamColour(state, mine.players),
  };
}

/** What a screen before the game opens with: lineUp's title in your side's colour, and who you're against. */
export function teamLine(state) {
  const { title, against, colour } = lineUp(state);
  return h(`div.team-line${colour == null ? '' : `.seat-${colour}`}`, h('b', title), against && h('span', against));
}

/** Counting down to a game that everyone has to start at once. */
export function createReady() {
  const who = h('div');
  const count = h('div.count');
  return {
    el: h('div.get-ready', who, count),
    update(state) {
      const { paused, deadline } = state.public;
      fill(who, teamLine(state));
      count.textContent = paused ? 'Paused' : String(deadline ? secondsLeft(deadline, state.clockOffset) : '');
    },
  };
}

/** "Last game: Ann won Crosstiles", or '' if there hasn't been one. `you` is who's reading. */
export function lastGameLine(room, you) {
  if (!room.last) return '';
  const names = [...room.last.winners]
    .sort((a, b) => (b === you) - (a === you))
    .map((id) => (id === you ? 'you' : room.players.find((p) => p.id === id)?.name || 'Someone'));
  return `Last game: ${listNames(names)} won ${room.last.game}`;
}

/** Who an entry in a list of scores is for: one person, or a team. */
const peopleIn = (entry) => entry.players || [entry.id];

/**
 * Everyone's scores on a phone, one to a row. `entries` are {id, score}, or {players: [ids], score} for
 * a team, in the order to show them. `extra(entry)` can add something between the name and the score,
 * and `text(score)` say it differently. If any of them has a `gain`, there's a column for it.
 */
export function scoreList(state, entries, { extra, text = points } = {}) {
  const gains = entries.some((entry) => entry.gain);
  return h('ul.scores', entries.map((entry) => {
    const ids = peopleIn(entry);
    return h(`li.seat-${teamColour(state, ids)}${ids.includes(state.you) ? '.you' : ''}`,
      h('span.dot'), h('span.name', teamName(state, ids)),
      // A team is one row for several people, so there's no one count to show.
      state.public.over && ids.length === 1 && winsTag(playerOf(state, ids[0])),
      extra?.(entry),
      gains && h('span.gain', signed(entry.gain)),
      h('span.points', text(entry.score)));
  }));
}

const wonBy = (state, entry) => peopleIn(entry).some((id) => state.public.winners.includes(id));

const pointsWord = (n) => (n === 1 ? 'point' : 'points');

/** Everyone was on the same side, so there's a score but nobody won. */
const isTogether = (entries) => entries.length === 1;

/**
 * Who won a game that's over, as a heading, or how they did if they all played together: against a `target`
 * in the public view, or only for what they got. `entries` as in scoreList.
 */
export function whoWon(state, entries) {
  if (!isTogether(entries)) return winnersTitle(state, entries.filter((entry) => wonBy(state, entry)).map(peopleIn));
  const [{ score, ...side }] = entries;
  const ids = peopleIn(side);
  if (!state.public.target) return `${teamName(state, ids)} got ${points(score)} ${pointsWord(score)}`;
  if (!state.public.winners.length) return 'Not this time';
  return ids.length > 2 ? 'Everyone wins' : 'You both win';
}

const needed = ({ target }) => `You needed ${target}`;

/**
 * The last screen on a phone: who won and everyone's scores. `entries` and `options` as in scoreList, and a
 * `title` for a game that has its own way of saying who won. A game with a board to look back over keeps it
 * underneath.
 */
export function finalScores(state, entries, { title = whoWon(state, entries), ...options } = {}) {
  return h('div.result', h('h2', title),
    !isTogether(entries) ? scoreList(state, entries, options)
      : state.public.target && h('p', h('b', points(entries[0].score)), needed(state.public)));
}

/** Who won and everyone's scores, filling the TV, or the one score if they played together. `entries` as in scoreList. */
export function podium(state, entries) {
  if (isTogether(entries)) {
    const [{ score, ...side }] = entries;
    const total = h('div.total', points(score));
    return state.public.target
      ? [h('div.title', whoWon(state, entries)), total, h('div.needed', needed(state.public))]
      : [total, h('div.title', `${pointsWord(score)} for ${teamName(state, peopleIn(side))}`)];
  }
  const won = (entry) => wonBy(state, entry);
  return [
    h('div.title', whoWon(state, entries)),
    h('div.podium', entries.map((entry, i) => {
      const ids = peopleIn(entry);
      return h(`div.seat-${teamColour(state, ids)}${won(entry) ? '.won' : ''}`, { style: `animation-delay: ${i * 120}ms` },
        h('span.dot'), h('span.name', teamName(state, ids)),
        ids.length === 1 && winsTag(playerOf(state, ids[0])),
        h('span.points', points(entry.score)));
    })),
  ];
}

// The rows beside a board, in vh. Eight people take up a bit over half the screen, which leaves a game
// the rest. Up to five get as much room as they'd want.
const SCORES_MOST = 46;
const SCORE_ROW_MOST = 8.4;

/**
 * Everyone's scores on the TV, beside a board. Rows are built once per line-up and then moved, so they
 * slide when someone overtakes. `update` takes them in the order to show them:
 *   ids     whose row it is: one person, or a team
 *   score   left out if it isn't theirs alone
 *   gain    what they've just made, after the name
 *   note    something else short to go there
 *   active  it's their turn
 *   got     a tick where the dot was
 *   won     they've won the game
 * With `gains`, what a score goes up by floats off it. For games where that's one big moment at a time.
 */
export function createScoreRows({ gains = false } = {}) {
  const el = h('div.tv-scores');
  const rows = new Map();   // the people in it -> its element
  const shown = new Map();  // the same -> the score it last had
  const keyOf = (ids) => ids.join('+');
  let lineUp = '';

  function gained(row, by) {
    replay(row.querySelector('.points'), 'pop');
    const gain = h('span.gain', signed(by));
    row.append(gain);
    setTimeout(() => gain.remove(), 1700);
  }

  return {
    el,
    /** The row for `ids`, to send something to. */
    row: (ids) => rows.get(keyOf(ids)),
    update(state, entries) {
      const key = entries.map((entry) => keyOf(entry.ids)).sort().join();
      if (key !== lineUp) {
        lineUp = key;
        rows.clear();
        for (const { ids } of entries) {
          rows.set(keyOf(ids), h('div', h('span.dot'), icon('check'), h('span.name'), h('span.won'), h('span.note'), h('span.points')));
        }
        fill(el, [...rows.values()]);
      }
      const pitch = Math.min(SCORE_ROW_MOST, SCORES_MOST / entries.length);
      el.style.height = `${pitch * entries.length}vh`;
      entries.forEach(({ ids, score, gain, note = '', active, got, won }, place) => {
        const row = rows.get(keyOf(ids));
        const away = ids.every((id) => playerOf(state, id).connected === false);
        row.className = `tv-score seat-${teamColour(state, ids)}${active ? ' active' : ''}${got ? ' got' : ''}${won ? ' won' : ''}${away ? ' away' : ''}`;
        row.style.height = `${pitch * 0.88}vh`;
        row.style.transform = `translateY(${place * pitch}vh)`;
        const [, , name, wins, extra, total] = row.children;
        name.textContent = teamName(state, ids);
        // A team is one row for several people, so there's no one count to show.
        fill(wins, state.public.over && ids.length === 1 && winsTag(playerOf(state, ids[0])));
        extra.className = `note${gain > 0 ? ' up' : ''}`;
        extra.textContent = signed(gain) || note;
        total.textContent = score == null ? '' : points(score);
        const was = shown.get(keyOf(ids));
        shown.set(keyOf(ids), score);
        if (gains && was != null && score > was) gained(row, score - was);
      });
    },
  };
}

/**
 * What `createScoreRows` takes, best first, with what each of them has just gained or lost. `gained` is
 * id -> points, and `more(ids)` adds anything else to a row.
 */
export function scoreEntries(pub, gained, more) {
  return standings(pub).map((entry) => {
    const ids = peopleIn(entry);
    const gain = ids.reduce((sum, id) => sum + (gained.get(id) || 0), 0);
    return { ids, score: entry.score, gain, ...more(ids) };
  });
}

// About how wide a capital is, in em, on the generous side.
const CAPITAL = 0.7;

/** A font size, in vh, that keeps a word on one line `width` vh long. No bigger than `most`. */
export const wordSize = (word, width, most) => `${Math.min(most, width / (word.length * CAPITAL))}vh`;

/** What someone who isn't in this game is told. */
export function watchingLine(state) {
  const self = state.room.players.find((p) => p.id === state.you);
  return self?.next ? "You're watching this one. You'll be in the next." : "You're watching this one.";
}

/** Any more than this and they go over two lines. */
const IN_A_ROW = 4;

/** Buttons for picking one of `list`, each [value, text] and a name for a screen reader if the text won't do. */
export function choices(list, value, onPick, attrs) {
  return h(`div.choices${list.length > IN_A_ROW ? '.many' : ''}`, attrs, list.map(([choice, text, name]) =>
    h(`button${choice === value ? '.on' : ''}`, { 'aria-pressed': String(choice === value), 'aria-label': name, onclick: () => onPick(choice) }, text)));
}

/**
 * One setting on the setup screen. The host gets the choices as buttons. Everyone else gets the
 * answer as plain text, so nothing looks like it could be tapped.
 */
export function optionRow(label, list, value, canEdit, onPick) {
  return h(`div.row${canEdit && list.length > IN_A_ROW ? '.tall' : ''}`,
    h('span', label),
    canEdit
      ? choices(list, value, onPick)
      : h('span.value', list.find(([choice]) => choice === value)?.[1] ?? ''));
}

// ---------- Screens ----------

/**
 * A game's screens on a phone, when it goes in turns or rounds. Each is built once and then updated in place:
 * rebuilding would swap a button under someone's thumb, or close the keyboard.
 *
 * `builders` has a function for each, which adds to `el` and returns {update(), tick()?, destroy()?}. Then:
 *   mode()            which one it should be now
 *   part()            which turn or round it's for: a new one is built afresh
 *   each()            after every update, and as time passes: the line along the top
 *   began(name, was)  a new one's up. `was` is the name of the one before, or undefined for the first
 *   tick()            while a clock's running
 * Time passing can be enough for a new screen, as when the TV gets to the end of a reveal.
 */
export function createScreens(el, builders, { mode, part, each, began, tick }) {
  let screen = null;
  let ticker = 0;
  function stopClock() {
    clearInterval(ticker);
    ticker = 0;
  }
  const isNew = () => screen?.key !== `${mode()}:${part()}`;
  function draw() {
    if (isNew()) {
      const [name, was] = [mode(), screen?.name];
      screen?.destroy?.();
      el.replaceChildren();
      el.scrollTop = 0;
      screen = { key: `${name}:${part()}`, name, ...builders[name]() };
      began?.(name, was);
    }
    screen.update();
    settle();
  }
  function settle() {
    // A drawer along the bottom goes past the edges, which something that scrolls would cut off.
    el.classList.toggle('has-next', [...el.children].some((child) => child.classList.contains('next')));
    each();
  }
  function pass() {
    if (isNew()) return draw();
    screen.tick?.();
    settle();
    tick?.();
  }
  return {
    update({ deadline }) {
      draw();
      // Left running between updates. Starting again on each would hold up whatever's sent at zero, just when
      // everyone else's are arriving.
      if (!deadline) stopClock();
      else if (!ticker) ticker = setInterval(pass, 200);
    },
    /** What the builder of the one that's up gave back. */
    now: () => screen,
    stop() {
      stopClock();
      screen?.destroy?.();
    },
  };
}

// ---------- Time ----------

/** When to start worrying. */
export const LOW_SECONDS = 10;

/** What's left on the game's clock. 0 if it isn't running. */
export const msLeft = (state) =>
  (state.public.deadline ? Math.max(0, state.public.deadline - hostNow(state)) : 0);

/**
 * How long this phase has been going, in ms, to show things one after another. It stays where it was while it's
 * paused. Once the clock has gone there's nothing left to wait for.
 */
export function phaseAge(state) {
  const { deadline, time, left } = state.public;
  return deadline ? time - msLeft(state) : left != null ? time - left : Infinity;
}

/**
 * The line along the top of a game on a phone: what's going on, and the time left. `say` can take a
 * colour index, when it's about someone. `time` hides the clock if it's not `timed`, and turns it red
 * near the end if running out matters.
 */
export function createStatusBar() {
  const status = h('div.status');
  const timer = h('div.timer');
  return {
    el: h('div.status-bar', status, timer),
    say(text, colour) {
      status.className = `status${colour == null ? '' : ` seat-${colour}`}`;
      status.textContent = text;
    },
    time(state, { timed = true, matters = true } = {}) {
      const { deadline, paused } = state.public;
      const left = timed && deadline ? secondsLeft(deadline, state.clockOffset) : null;
      timer.textContent = paused ? 'Paused' : left == null ? '' : formatTime(left);
      timer.classList.toggle('low', matters && left != null && left <= LOW_SECONDS);
    },
  };
}

/** A phone's buzz for the last ten seconds. Call it as time passes; it goes off once for each `key`. */
export function createWarning() {
  let warned = null;
  return (state, key) => {
    const { deadline } = state.public;
    if (!deadline || warned === key || secondsLeft(deadline, state.clockOffset) > LOW_SECONDS) return;
    warned = key;
    feel('low');
  };
}

/**
 * The time left on the TV, over a bar that empties. `note` goes at the other end of the line, for how
 * far through the game is. It's on its own when nothing's `timed`.
 */
export function createClockBar() {
  const time = h('div.time');
  const aside = h('div.note');
  const left = h('div.left');
  const el = h('div.clock-bar', h('div.line', time, aside), h('div.bar', left));
  return {
    el,
    show(state, { matters = true, timed = true, note = '' } = {}) {
      const p = state.public;
      el.classList.toggle('untimed', !timed);
      aside.textContent = note;
      if (!timed) return;
      if (p.paused) time.textContent = 'Paused';
      if (!p.deadline) return;
      const seconds = secondsLeft(p.deadline, state.clockOffset);
      time.textContent = formatTime(seconds);
      el.classList.toggle('low', matters && seconds <= LOW_SECONDS);
      left.style.transform = `scaleX(${Math.min(1, msLeft(state) / p.time)})`;
    },
  };
}

/**
 * A reveal the TV goes through by itself: a beat, then one thing at a time, then another beat before the
 * points go up. The game's Kotlin leaves the same time for each. `count` is how many things there are.
 */
export function timedReveal({ lead, each, settle }) {
  return {
    /** How many the TV has got to. */
    shown: (state, count) => Math.max(0, Math.min(count, Math.floor((phaseAge(state) - lead) / each) + 1)),
    /** True once it's been through them all. Until then nobody's phone or score should give it away. */
    done: (state, count) => phaseAge(state) >= lead + count * each + settle,
    /** When it gets to each one and then to the result, by the host's clock. */
    times(p, count) {
      const first = p.deadline - p.time + lead;
      return { each: Array.from({ length: count }, (_, i) => first + i * each), result: first + count * each + settle };
    },
  };
}

// ---------- Typing and buttons ----------

/**
 * A box to type an answer in, with a button. `act(text)` gets what's in it, tidied, and never nothing.
 * With `rows`, there's room for that many lines of it, though it's still only one.
 * createAnswerBox(...) -> { el, input }
 */
export function createAnswerBox({ label, placeholder, button, most, rows, attrs, act }) {
  const submit = () => {
    const text = input.value.trim();
    if (text) act(text);
  };
  const input = h(rows ? 'textarea' : 'input', {
    ...(rows ? { rows, onkeydown(e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); submit(); } } } : { type: 'text' }), maxlength: most, placeholder, 'aria-label': label,
    autocomplete: 'off', autocorrect: 'off', autocapitalize: 'none', spellcheck: 'false', enterkeyhint: 'send', ...attrs,
  });
  const el = h(`form.answer-box${rows ? '.tall' : ''}`, { onsubmit(e) { e.preventDefault(); submit(); } }, input, h('button.primary', { type: 'submit' }, button));
  return { el, input };
}

/** Less of the page than this gone from the bottom isn't a keyboard. */
const KEYBOARD_LEAST = 120;
/** With less height than this to fit in, a screen with a box to type in needs to be closer together. */
const SHORT = 420;

/**
 * Keeps a game's page, `el`, to what a keyboard has left of it. On an iPhone it covers the page rather than shrinking
 * it, and whatever's along the top would go off it. `field()` is what to keep in view, if anything. While there isn't
 * much room `el` has the class `short`. Gives back a function to stop.
 */
export function keepClear(el, field) {
  const view = window.visualViewport;
  function fit() {
    const open = view && window.innerHeight - view.height > KEYBOARD_LEAST;
    el.style.maxHeight = open ? `${view.height - el.offsetTop}px` : '';
    el.classList.toggle('short', (open ? view.height : window.innerHeight) < SHORT);
    if (!open) return;
    window.scrollTo(0, 0);
    const at = field();
    if (at) at.scrollIntoView({ block: 'nearest' });
  }
  view?.addEventListener('resize', fit);
  fit();
  return () => {
    view?.removeEventListener('resize', fit);
    el.style.maxHeight = '';
    el.classList.remove('short');
  };
}

/** The host's button for moving everyone on, when `skip` in the game's Kotlin takes it without a name. */
export function moveOnButton(api, label) {
  const made = performance.now();
  // A tap this soon was meant for whatever was there before.
  return h('button.primary', { onclick: () => { if (performance.now() - made > SETTLE_MS) api.room({ t: 'skip' }); } }, label);
}
const SETTLE_MS = 400;

const waitingFor = (state) => `Waiting for ${state.room.players.find((p) => p.host)?.name || 'the host'}`;

export const waitingForHost = (state) => h('p.hint.whats-next', waitingFor(state));

/**
 * The drawer under a result, which stays up until the host goes on. The page is what's happened, and this is what
 * happens next: `what`, with `about` in smaller letters, and the host's button (`label`), or who everyone else is
 * waiting for. Put it after a `.outcome`, straight in the game's main part. Make it once for each result, as a
 * button that's replaced under a finger never hears the tap.
 */
export function nextUp(state, api, { what, about = '', label }) {
  const host = isHost(state);
  const small = host ? about : [about, waitingFor(state)].filter(Boolean).join(' \u00b7 ');
  return h('div.step.slim.new.next', h('div', h('b', what), small && h('small', small)), host && moveOnButton(api, label));
}

/** Somebody and what they do next, for nextUp: "Ann draws next", or `you` for whoever's reading. */
export function whoNext(state, id, them, you) {
  const { name, colour } = playerOf(state, id);
  return id === state.you ? you : [h(`span.seat-${colour}`, name), them];
}

/** The last one's button. With everyone on one side there's nobody to have won. */
export const lastLabel = ({ public: p }) => (p.sides?.length === 1 ? 'See how you did' : 'See who won');

export const ARMED_MS = 3000;
const armedUntil = new Map();   // two-tap buttons waiting for their second tap: key -> when that lapses

/**
 * A button for things that are annoying to do by accident: the first tap arms it, the second does it.
 * What's armed is kept by `key` rather than on the button, so it survives the screen being redrawn.
 * `name` is for a screen reader, if the label is a picture.
 */
export function twoTap(key, { label, armed = 'Tap again', name, spec = 'button.quiet', attrs = {}, act }) {
  let timer = 0;
  const left = () => (armedUntil.get(key) || 0) - Date.now();
  const el = h(spec, attrs, {
    onclick() {
      if (left() > 0) {
        armedUntil.delete(key);
        draw();
        return act();
      }
      armedUntil.set(key, Date.now() + ARMED_MS);
      draw();
    },
  });
  function draw() {
    const on = left() > 0;
    el.classList.toggle('armed', on);
    if (name && !on) el.setAttribute('aria-label', name); else el.removeAttribute('aria-label');
    fill(el, on ? armed : label);
    clearTimeout(timer);
    if (on) timer = setTimeout(draw, left() + 20);
  }
  draw();
  return el;
}

/**
 * Who everyone's waiting for, when they're all doing something at once. It's for somebody who's done their part or
 * hasn't got one. The host's way to go on without them is in the menu over the game. `left` is who's still to go,
 * without whoever's reading, and `instead` is something to say that's worth more than who that is.
 */
export function createWaitingNote() {
  const text = h('p.hint', { role: 'status' });
  return {
    el: h('div.waiting-note', text),
    update(state, left, instead = '') {
      const who = left.length === 1 ? nameFor(state, left[0]) : `${left.length} people`;
      text.textContent = instead || (left.length ? `Waiting for ${who}` : '');
    },
  };
}
