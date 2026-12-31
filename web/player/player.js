// The page every player's phone shows. People join the room, not a game: the room is there
// before, between and after games. The host picks a game from the shelf, chooses who's in,
// and starts it. The host's phone shows this same page inside the app.
//
// Screens follow room.phase (see Room.kt): join -> room (shelf) -> setup -> game.
//
// Around a game, every phone has the same bar along the top and, once it's over, the same strip
// along the bottom saying what happens next. Only what the host can do in them differs.

import { connect, fill, h, hostNow } from '../shared/client.js';
import { feel, feelButtons } from '../shared/feel.js';
import { icon } from '../shared/icons.js';
import { createSounds } from '../shared/sound.js';
import * as host from './app.js';
import { fetchRules } from '../shared/example.js';
import { choices, getReady, lastGameLine, optionRow, reducedMotion, teamLine, twoTap, waitingForHost, winsTag } from '../shared/ui.js';

const app = document.getElementById('app');
const banner = document.getElementById('banner');
const toastEl = document.getElementById('toast');
const sheet = document.getElementById('sheet');

let state = null;
let game = null;       // { key, view, resultAt } for the mounted game module
let gameLoading = null;  // key of the game being loaded
let toastTimer = 0;
let afterwards = 0;      // the timer for a result the TV hasn't got to yet
let unfinished = null;   // the game that's been seen going on, so only the end of one is felt, not a page opened after it
let screen = '';         // the screen showing now, so only a change of screen animates
let renaming = false;    // the name form is up; updates mustn't redraw over what's being typed
let blocked = false;     // it's been told this browser can't connect, which "Reconnecting" would contradict
let seen = null;         // ids of players already drawn, so only someone new slides in

const sounds = createSounds();
feelButtons();

const client = connect({
  onState(next) {
    state = next;
    sounds.enable(next.sounds !== false);
    render();
  },
  onStatus(status) {
    banner.hidden = status !== 'offline' || blocked;
    if (status === 'online') blocked = false;
  },
  // A game can show these itself, where they won't cover anything.
  onError(message) {
    // Somebody was part-way through something when the host paused. What's over the game says why it didn't count.
    if (!game?.view.showError?.(message) && !state?.room.paused) toast(message);
  },
  onRefused: leaveRoom,
  // Same screen, but the client keeps trying: the next state redraws the room.
  onStopped: leaveRoom,
  // It keeps trying here too, so this goes by itself if it gets through.
  onBlocked() {
    if (state) return;
    blocked = true;
    banner.hidden = true;
    showMessage("This browser can't connect to the game. Try opening this page in another one, like Chrome.");
  },
});

function leaveRoom(reason) {
  unmountGame();
  closeSheet();
  state = null;
  renaming = false;
  banner.hidden = true;
  showMessage(reason);
}

function toast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('visible'), 3200);
}

function show(name, ...children) {
  const changed = screen && screen !== name;
  screen = name;
  app.className = `screen-${name}`;
  app.replaceChildren(...children.flat().filter(Boolean));
  // The room redraws on every update, so the entrance only plays when the screen itself changes.
  // Not on the first screen either: that one is just the page loading.
  if (changed) {
    void app.offsetWidth;
    app.classList.add('enter');
  }
  tellApp();
}

/**
 * Inside the app there's a cover over this page until it has something to show (GamePage in
 * MainActivity.kt). Fonts and pictures come first, so they don't pop in once it lifts.
 */
let appTold = false;
function tellApp() {
  if (appTold || !host.inApp || screen === 'joining') return;
  appTold = true;
  const pictures = [...app.querySelectorAll('img')].map((img) => img.decode());
  // One that can't be had isn't worth waiting for.
  Promise.all([document.fonts.load('16px "CastGame Sans"'), ...pictures].map((p) => p.catch(() => {})))
    .then(() => requestAnimationFrame(() => host.ready()));
}

// Joining usually takes no time at all, and then a word about it is only a flash.
const JOINING_MS = 400;
function join(name) {
  client.start(name);
  setTimeout(() => {
    if (!screen || screen === 'join') show('joining', h('div.message', h('p', 'Joining…')));
  }, JOINING_MS);
}

function showMessage(text) {
  show('message', h('div.message', h('img.logo', { src: '../shared/logo.svg', alt: '' }), h('p', text)));
}

/** Asks for a name, to join with or to change to. onSubmit gets it trimmed, and maybe empty. */
function showNameForm(name, { value = '', submit, onSubmit, onCancel }) {
  const input = h('input', {
    type: 'text', maxlength: 16, placeholder: 'Your name', 'aria-label': 'Your name',
    autocomplete: 'off', autocapitalize: 'words', enterkeyhint: 'go',
  });
  input.value = value;
  show(name,
    h('form.join', { onsubmit: (e) => { e.preventDefault(); onSubmit(input.value.trim()); } },
      h('img.logo', { src: '../shared/logo.svg', alt: '' }),
      h('h1', 'CastGame'),
      h('p.hint', 'What should we call you?'),
      input,
      h('button.primary', { type: 'submit' }, submit),
      onCancel && h('button.quiet', { type: 'button', onclick: onCancel }, 'Cancel'),
    ));
  input.focus();
}

/** Remembered for the next room this phone joins. */
function rememberName(name) {
  try { localStorage.setItem('castgame:name', name); } catch { /* private mode */ }
}

function rememberedName() {
  try { return localStorage.getItem('castgame:name') || ''; } catch { return ''; }
}

function showJoin() {
  let joining = false; // the form stays up for a moment, and a second tap mustn't take a second seat
  showNameForm('join', {
    value: rememberedName(),
    submit: 'Join',
    onSubmit: (name) => {
      if (joining) return;
      joining = true;
      rememberName(name);
      join(name);
    },
  });
}

/** Tells the room this player's new name. False if it didn't go, and they've been told why: the form stays up to try again. */
function sendName(name) {
  if (!name) toast('Type a name first');
  if (!name || !client.send({ t: 'rename', name })) return false;
  rememberName(name);
  return true;
}

const closeRename = () => { renaming = false; render(); };

function showRename() {
  renaming = true;
  showNameForm('rename', {
    value: unnamed() ? '' : me().name,
    submit: 'Save',
    onSubmit: (name) => {
      if (name === me().name) return closeRename();
      // The next state has the new name, and draws the room with it.
      if (sendName(name)) renaming = false;
    },
    onCancel: closeRename,
  });
}

/**
 * The host goes straight in, so the first thing they see is the games. They're asked for a name
 * once it matters, which is when they pick one.
 */
function pickGame(id) {
  if (!host.inApp || rememberedName()) return client.send({ t: 'pick', game: id });
  renaming = 'picking'; // over once the game's picked, not before: the shelf would flash by
  showNameForm('rename', {
    submit: 'Next',
    onSubmit: (name) => { if (sendName(name)) client.send({ t: 'pick', game: id }); },
    onCancel: closeRename,
  });
}

const me = () => state.room.players.find((p) => p.id === state.you);
/** The host hasn't said who they are yet. Others see "The host", which is odd to read about yourself. */
const unnamed = () => host.inApp && !rememberedName();
const hostPlayer = () => state.room.players.find((p) => p.host);
const picked = () => state.room.games.find((g) => g.id === state.room.game);
/** How many can play, as on a board game's box: a people icon and "2-4". Read out in full. */
function playerCount(g) {
  const range = g.min === g.max ? [g.min] : [g.min, g.max];
  return h('span.count', { role: 'img', 'aria-label': `${range.join(' to ')} players` }, icon('people'), range.join('-'));
}

/**
 * Who's in the room. `row(p)` can add classes and attributes to a row, `extra(p)` whatever a
 * screen wants at the end of it.
 */
function playerList(extra, row) {
  const first = !seen;
  seen = seen || new Set();
  return h('ul.players', state.room.players.map((p) => {
    const fresh = !first && !seen.has(p.id);
    seen.add(p.id);
    const custom = row?.(p) || {};
    return h(`li.seat-${p.colour}${p.connected ? '' : '.away'}${fresh ? '.new' : ''}${custom.cls || ''}`, custom.attrs,
      h('span.dot'),
      h('span.name', p.id === state.you && unnamed() ? 'You' : p.name),
      winsTag(p),
      p.host && h('span.host', { title: 'Host', 'aria-label': 'Host', role: 'img' }, icon('crown')),
      p.id === state.you && h('button.rename', {
        'aria-label': 'Change your name',
        // In setup the host's row is a button too.
        onclick: (e) => { e.stopPropagation(); showRename(); },
      }, icon('pencil')),
      !p.connected && h('span.tag', 'Away'),
      h('span.end', extra?.(p)),
    );
  }), host.inApp && h('li.add', h('button', { onclick: host.invite }, icon('plus'), 'Invite players')));
}

// Kept between redraws: the room redraws on every update, and a new <img> each time can blink.
// With a size, so its place is kept until it arrives.
const icons = new Map(); // game id -> its <img>
function gameIcon(id) {
  if (!icons.has(id)) icons.set(id, h('img.game-icon', { src: `../games/${id}/icon.svg`, alt: '', width: 120, height: 120 }));
  return icons.get(id);
}

const canCast = () => host.inApp && host.status().tv !== 'none';

const brand = () => h('header.brand', h('img.logo', { src: '../shared/logo.svg', alt: '' }), h('span', 'CastGame'), castButton());

/** In the corner of every screen the host sees, as in any app that casts. During a game it's in the menu. */
function castButton() {
  const { tv } = host.status();
  if (!canCast()) return null;
  const label = { off: 'Cast to a TV', connecting: 'Connecting to the TV', on: 'Casting' }[tv];
  return h(`button.cast.${tv}`, { 'aria-label': label, onclick: host.cast }, icon('cast'));
}

/**
 * In the bar over a game while the join code is beside it on the TV, lit up, as that's where to take
 * it down. Also once it's over, when there's no menu to invite people from.
 */
function inviteButton(over) {
  const { code } = host.status();
  if (!host.inApp || !(code || over)) return null;
  return h(`button.cast${code ? '.on' : ''}`, {
    'aria-label': code ? 'Invite players. The code is on the TV' : 'Invite players', onclick: host.invite,
  }, icon('qr'));
}

/**
 * What the host needs to do before there's a game to play: a TV, then people. It sits over the
 * games, which can be looked at all the while. Someone who's away still counts as here, or it
 * would come back whenever a phone went to sleep.
 */
function nextStep() {
  const { tv, wifi } = host.status();
  const alone = state.room.players.length < 2;
  const castTo = (label, busy) => h('button.primary', { disabled: tv === 'connecting', onclick: host.cast },
    icon('cast'), tv === 'connecting' ? busy : label);
  const noTv = tv === 'off' || tv === 'connecting';
  if (!alone) return noTv && h('div.step.slim', h('b', 'Play on your TV'), castTo('Cast', 'Connecting'));
  if (!wifi) return h('div.step', h('b', 'Connect to Wi-Fi to play'), h('p.hint', 'Everyone else joins on their phone, over the same Wi-Fi.'));
  if (noTv) {
    return h('div.step', h('b', 'Play on your TV'), h('p.hint', 'Everyone else joins on their phone, no app needed.'),
      castTo('Cast to a TV', 'Connecting to the TV'), h('button.quiet', { onclick: host.invite }, 'Invite players'));
  }
  if (tv === 'none') {
    return h('div.step', h('b', 'Play together'), h('p.hint', 'Everyone else joins on their phone, no app needed.'),
      h('button.primary', { onclick: host.invite }, icon('qr'), 'Invite players'));
  }
  return h('div.step', h('b', 'Get everyone to scan the code'), h('p.hint', "It's on the TV. They need to be on the same Wi-Fi as you."),
    host.inApp && h('button', { onclick: host.invite }, icon('qr'), 'Show it on this phone'));
}

let stepShows = null;   // which step that was, so only a new one slides in
let stepLeft = 0;       // when it went, as a tap meant for it mustn't pick the game underneath

/** Who's here and not away. Someone who's away can't play, and may have gone home. */
const here = () => state.room.players.filter((p) => p.connected).length;

/** A game up close: what it looks like, and what's missing before it can be played. */
let looking = null;     // { id, shows, picture }: the game, what the sheet says about it, and its <img>, kept as gameIcon's are

function lookAt(id) {
  const { name } = state.room.games.find((g) => g.id === id);
  const picture = h('img.tv-picture', { src: `../games/${id}/tv.png`, alt: `${name} on a TV`, width: 960, height: 540 });
  looking = { id, shows: '', picture };
  openSheet(renderLook);
}

function renderLook() {
  const g = state.room.games.find((x) => x.id === looking.id);
  const { tv, wifi } = host.status();
  const enough = here() >= g.min;
  const shows = `${enough}/${tv}/${wifi}`;
  if (shows === looking.shows) return;
  looking.shows = shows;
  fillSheet(g.name, looking.picture, h('div.about-game', h('h2', g.name), playerCount(g), h('p', g.blurb)), ...whatsMissing());

  function whatsMissing() {
    if (enough) return [h('button.primary', { onclick: instead(() => pickGame(g.id)) }, `Play ${g.name}`)];
    if (!host.inApp) return [h('p.hint', 'Others join by scanning the code on the TV.')];
    const invite = { onclick: instead(host.invite) };
    if (tv !== 'off' || !wifi) return [h('button.primary', invite, icon('qr'), 'Invite players')];
    return [h('button.primary', { onclick: instead(host.cast) }, icon('cast'), 'Cast to a TV'), h('button.quiet', invite, 'Invite players')];
  }
}

/** Nothing picked yet: everyone gathers. The host gets the shelf of games, above who's here. */
function renderRoom() {
  const { room } = state;
  const self = me();
  const heading = self.host
    ? [h('h1', 'Pick a game'), h('div.shelf', room.games.map((g) => h('button.game-card', {
      onclick: () => {
        if (performance.now() - stepLeft < 500) return;
        if (here() < g.min) lookAt(g.id); else pickGame(g.id);
      },
    }, gameIcon(g.id), h('span.title', g.name), playerCount(g))))]
    : [h('h1', hostPlayer() ? `${hostPlayer().name} is choosing a game` : 'Waiting for the host')];

  const last = lastGameLine(room, state.you);
  const step = self.host && nextStep();
  const stepNow = step ? step.firstChild.textContent + step.className : '';
  if (step && stepShows !== null && stepNow !== stepShows) step.classList.add('new');
  if (!step && stepShows) stepLeft = performance.now();
  stepShows = stepNow;

  show('room',
    brand(),
    ...heading,
    h('h2', "Who's here"),
    playerList((p) => self.host && !p.host && twoTap(`kick:${p.id}`, {
      label: icon('x'), name: `Remove ${p.name}`, armed: 'Remove', spec: 'button.kick',
      act: () => client.send({ t: 'kick', id: p.id }),
    })),
    last && h('p.hint.last-game', last),
    host.inApp && h('div.small-print',
      hasSomethingToStop() && h('button.quiet', { onclick: host.stopHosting }, 'Stop hosting'),
      h('button.quiet', { onclick: host.about }, 'About CastGame')),
    step,
  );
}

/** Stopping lets the TV go and clears the room, so it's only there when there's one or the other to do. */
const hasSomethingToStop = () => state.room.players.length > 1 || me().wins > 0 || ['connecting', 'on'].includes(host.status().tv);

/** A game is picked: the host sets it up and says who's playing. */
function renderSetup() {
  const { room } = state;
  const self = me();
  const g = picked();

  // The game says what can be chosen, so there's nothing about any one game here.
  const options = h('div.options',
    room.setup.map(({ key, label, choices }) => optionRow(label, choices, room.options[key], self.host,
      (value) => client.send({ t: 'options', options: { [key]: value } }))),
    // Only while there's someone it's new to, and only the host needs to know. It's for every game, and stays as it's left.
    self.host && room.explain != null && optionRow('Explain the rules', [[false, 'Off'], [true, 'On']], room.explain, true,
      (on) => client.send({ t: 'explain', on })));

  // The host taps anywhere on a row to deal someone in or sit them out. Everyone else only
  // needs to know who's sitting out. In teams there's a switch for which one, inside the row.
  const toggle = (p) => client.send({ t: 'seat', id: p.id, playing: !p.playing });
  const teamOf = (p) => (room.teams && p.playing ? room.teams.findIndex((team) => team.includes(p.id)) : -1);
  const teamSwitch = (p) => h('span.team', { onclick: (e) => e.stopPropagation() },
    choices([0, 1].map((i) => [i, String(i + 1), `${p.name} on team ${i + 1}`]), teamOf(p),
      (team) => client.send({ t: 'team', id: p.id, team }), { 'data-slide': p.id }));
  const players = playerList(
    (p) => (self.host
      ? [teamOf(p) >= 0 && teamSwitch(p),
        h('button.check', { 'aria-pressed': String(p.playing), 'aria-label': `${p.name} is playing` }, icon('check'))]
      : teamOf(p) >= 0 ? h('span.tag', `Team ${teamOf(p) + 1}`) : !p.playing && h('span.tag', 'Watching')),
    (p) => ({
      cls: `${p.playing ? '' : '.out'}${self.host ? '.pick' : ''}`,
      attrs: self.host ? { onclick: () => toggle(p) } : null,
    }));

  const footer = self.host
    ? h('div.footer',
      !room.canStart && h('p.hint', room.startRequirement),
      h('button.primary', { disabled: !room.canStart, onclick: () => client.send({ t: 'start' }) }, `Start ${g.name}`))
    : h('div.footer', h('p.hint', `Waiting for ${hostPlayer()?.name || 'the host'} to start`));

  show('setup',
    self.host
      ? h('header.brand', h('button.back', { onclick: () => client.send({ t: 'unpick' }) }, icon('back'), 'Games'), castButton())
      : brand(),
    h('div.picked', gameIcon(g.id), h('div', h('h1', g.name), h('p.hint', g.blurb))),
    h('h2.who', "Who's playing", playerCount(g)),
    players,
    options,
    footer,
  );
  slidePills(options, g.id);
  slidePills(players, 'team');
  getReady(g.id, 'player');
}

// The picked option in a .choices row sits on a pill that slides over when the pick changes.
// The setup screen is rebuilt on every update, so each row's last slide is kept here and
// picked up again in the new screen, mid-slide if it hasn't finished.
const pills = new Map(); // `${game}/${row}`, or `team/${player id}` -> { from, to, started }, from and to being { x, y, w }
const PILL_MS = 260;

function slidePills(root, scope) {
  root.querySelectorAll('.choices').forEach((row, i) => {
    const key = `${scope}/${row.dataset.slide ?? i}`;
    const on = row.querySelector('button.on');
    if (!on) return void pills.delete(key);
    const pill = h('span.pill');
    row.prepend(pill);
    const to = { x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth };
    setPill(pill, to);

    const last = pills.get(key);
    if (!last || reducedMotion() || !pill.animate) return void pills.set(key, { from: to, to, started: 0 });
    const now = performance.now();
    let from = last.to;
    if (now - last.started < PILL_MS) {
      const running = movePill(pill, last.from, last.to);
      running.currentTime = now - last.started;
      if (samePill(last.to, to)) return;
      // Picked again before it arrived: turn round from wherever it is now.
      const a = pill.getBoundingClientRect();
      const b = row.getBoundingClientRect();
      from = { x: a.left - b.left, y: a.top - b.top, w: a.width };
      running.cancel();
    }
    if (samePill(from, to)) return;
    movePill(pill, from, to);
    pills.set(key, { from, to, started: now });
  });
}

const pillFrame = ({ x, y, w }) => ({ transform: `translate(${x}px, ${y}px)`, width: `${w}px` });
const setPill = (pill, at) => Object.assign(pill.style, pillFrame(at));
const movePill = (pill, from, to) =>
  pill.animate([pillFrame(from), pillFrame(to)], { duration: PILL_MS, easing: 'cubic-bezier(0.65, 0, 0.35, 1)' });
const samePill = (a, b) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5;

function unmountGame() {
  clearTimeout(afterwards);
  game?.view.unmount?.();
  game = null;
}

/**
 * How the picked game goes, for anyone it's new to. It isn't a game yet, so there's no hurry. It has the bar over a
 * game, as that's where the host's menu is.
 */
async function renderRules() {
  const { room } = state;
  const key = `${room.game}:${JSON.stringify([room.teams, room.players.map((p) => [p.id, p.name, p.playing])])}`;
  if (app.dataset.rules === key && app.querySelector('.rules')) return renderAroundGame();
  app.dataset.rules = key;
  unmountGame();
  const about = await fetchRules(room.game);
  if (state.room.phase !== 'rules' || app.dataset.rules !== key) return;
  if (!about) return showMessage("Couldn't load the game. Try reloading the page.");
  const inTeams = room.teams && me().playing;
  show('game', h('div.chrome'), h('div.rules',
    inTeams && teamLine({ ...state, public: { sides: room.teams.map((players) => ({ players })) } }),
    ...about.rules(room).map((line) => h('p.big', line)),
    me().host
      ? h('button.primary', { onclick: () => client.send({ t: 'start' }) }, 'Start')
      : waitingForHost(state)));
  renderAroundGame();
}

/** The game on now. Changes when the same game is played again, so each one starts clean. */
const gameKey = () => `${state.room.game}:${state.room.round}`;

function renderGame() {
  const id = state.room.game;
  const key = gameKey();
  if (game && game.key === key) {
    renderAroundGame();
    game.view.update(state);
    return;
  }
  if (gameLoading === key) return;
  unmountGame();
  gameLoading = key;
  import(`../games/${id}/player.js`).then((module) => {
    // Another game may have been started while this one was loading.
    if (gameLoading !== key) return;
    gameLoading = null;
    if (!state || state.room.phase !== 'game' || gameKey() !== key) return;
    const stage = h('div.stage');
    show('game', h('div.chrome'), h('div.table', stage, h('div.cover', { hidden: true })), h('div.after', { hidden: true }));
    const view = module.mount(stage, {
      /** A move in the game. */
      send: (action) => client.send({ t: 'act', a: action }),
      /** Something the room handles for the host: {t:"skip", id}. */
      room: (msg) => client.send(msg),
      toast,
      /** Something to choose, sliding up over the game. Tapping outside it is changing your mind. */
      sheet: (label, ...content) => openSheet(() => fillSheet(label, ...content)),
      closeSheet() { if (menuShows === null) closeSheet(); },
      /** People watch the TV and chat; this says "look down, it's you". iPhones can only do the sound (feel.js). */
      nudge() {
        feel('start');
        sounds.play('nudge');
      },
    });
    game = { key, view, resultAt: module.resultAt };
    renderAroundGame();
    view.update(state);
  }).catch((e) => {
    if (gameLoading === key) gameLoading = null;
    console.error(e);
    showMessage("Couldn't load the game. Try reloading the page.");
  });
}

/** The bar over the game, and the strip under it once it's over. */
function renderAroundGame() {
  const chrome = app.querySelector('.chrome');
  const after = app.querySelector('.after');
  if (!chrome) return;
  const over = Boolean(state.public?.over);
  const isHost = me().host;
  if (!chrome.firstChild) {
    chrome.append(h('span.title', picked().name),
      h('span.corner'),
      h('button.more', { 'aria-label': 'Game menu', 'aria-haspopup': 'dialog', onclick: openMenu }, icon('more')));
  }
  const [, corner, more] = chrome.children;
  // Only when they'd be different: a game can update many times a second, and a button that's
  // replaced under a finger never hears the tap.
  const { tv, code } = host.status();
  // Their phone has dropped and the game's stuck on them. Skipping anyone else is in the menu, as they're only thinking.
  const stuck = isHost && !over ? heldUpBy() : [];
  const gone = stuck.length && stuck.every((p) => !p.connected) ? stuck : null;
  const away = gone && (gone.length === 1 ? `${gone[0].name} is away` : `${gone.length} people are away`);
  const shows = `${tv}/${code}/${over}/${gone ? `${idsOf(gone)}:${away}` : ''}`;
  if (corner.dataset.shows !== shows) {
    corner.dataset.shows = shows;
    // During a game casting is in the menu, which goes once it's over.
    fill(corner, gone && twoTap(`gone:${idsOf(gone)}`, {
      label: [h('span', away), h('b', 'Skip')], armed: [h('span', away), h('b', 'Tap again')],
      spec: 'button.gone', act: () => client.send(goOnWithout(gone)),
    }), inviteButton(over), over && castButton());
  }
  more.hidden = !isHost || over;
  if (!after) {
    if (menuShows !== null) renderMenu();
    return;
  }
  renderPaused(Boolean(state.room.paused), isHost);
  if (over) closeSheet(); else if (menuShows !== null) renderMenu();
  // Some games let the TV finish first, so what's next doesn't say it's over before the result does.
  clearTimeout(afterwards);
  const wait = over && game ? (game.resultAt?.(state.public) ?? 0) - hostNow(state) : 0;
  if (wait > 0) afterwards = setTimeout(renderAroundGame, wait);
  const done = over && wait <= 0;
  if (!done) unfinished = gameKey();
  else if (unfinished === gameKey()) {
    unfinished = null;
    if (state.room.last?.winners.includes(state.you)) feel('win');
  }
  renderAfter(after, done, isHost);
}

/**
 * While the host has it paused, there's nothing of the game to see: more time to look would be more time to think.
 * It's all still there underneath, as it was.
 */
function renderPaused(paused, isHost) {
  const [stage, cover] = app.querySelector('.table').children;
  if (cover.hidden === !paused) return;
  cover.hidden = !paused;
  stage.classList.toggle('under', paused);
  if (!paused) return cover.replaceChildren();
  // Something the game was asking. The host's menu can stay.
  if (menuShows === null) closeSheet();
  const go = isHost ? h('button.primary', { onclick: () => client.send({ t: 'pause', on: false }) }, 'Carry on') : waitingForHost(state);
  fill(cover, h('h1', { role: 'status' }, 'Paused'), go);
  if (isHost && sheet.hidden) go.focus({ preventScroll: true });
}

/** What's next: up to the host, so everyone else is told they're waiting for that. */
function renderAfter(after, over, isHost) {
  after.hidden = !over;
  if (!over) return;
  after.replaceChildren(...(isHost
    ? [h('button.primary', { onclick: () => client.send({ t: 'start' }) }, 'Play again'),
      h('button.quiet', { onclick: () => client.send({ t: 'unpick' }) }, 'Choose another game')]
    : [h('p.hint', `${hostPlayer()?.name || 'The host'} is choosing what's next`)]));
}

/** Everyone the game is waiting for, which can be the host too: whoever's turn it is, or who's left when they're all at it. */
function heldUpBy() {
  const { paused, waitingOn, stillToGo = [], players } = state.room;
  return paused ? [] : players.filter((p) => p.id === waitingOn || stillToGo.includes(p.id));
}

const idsOf = (people) => people.map((p) => p.id).join();

/** True if they're all doing something at once, rather than it being someone's turn. */
const allAtOnce = () => state.room.stillToGo?.length > 0;

const goOnWithout = (people) => ({ t: 'skip', ...(allAtOnce() ? { without: people.map((p) => p.id) } : { id: people[0].id }) });

/** What the host's menu calls going on without them. */
function goOnLabel(people) {
  const you = people.some((p) => p.id === state.you);
  if (!allAtOnce()) return you ? 'Skip your turn' : `Skip ${people[0].name}`;
  if (you) return 'Go on without waiting';
  return `Go on without ${people.length === 1 ? people[0].name : `${people.length} people`}`;
}

// One sheet slides up over the page: the host's menu, a game up close, or something a game is asking.
let menuShows = null;    // what the host's menu says, so an update doesn't rebuild it under a finger. Null if it isn't up
let sheetOpener = null;  // gets the focus back

function openSheet(draw, opener = document.activeElement) {
  sheetOpener = opener;
  sheet.hidden = false;
  sheet.classList.remove('going');
  draw();
  sheet.querySelector('button')?.focus({ preventScroll: true });
}

const fillSheet = (label, ...content) =>
  sheet.replaceChildren(h('div.panel', { role: 'dialog', 'aria-modal': 'true', 'aria-label': label }, h('span.handle'), ...content));

function closeSheet() {
  menuShows = null;
  looking = null;
  if (sheet.hidden) return;
  sheet.hidden = true;
  sheet.classList.remove('going');
  sheet.replaceChildren();
  if (sheetOpener?.isConnected) sheetOpener.focus({ preventScroll: true });
  sheetOpener = null;
}

/** For a button that leads somewhere else. The app's own sheets come up from the same place, so this one makes way. */
const instead = (act) => () => { closeSheet(); act(); };

/** Closes it when nothing was picked: it slides away first, as the app's own do. */
function putAway() {
  const panel = sheet.firstChild;
  if (sheet.hidden || sheet.classList.contains('going')) return;
  if (!panel || reducedMotion()) return closeSheet();
  sheet.classList.add('going');
  Object.assign(panel.style, { transition: 'transform 200ms ease-out', transform: 'translateY(100%)' });
  // Unless another has come up in its place since.
  setTimeout(() => { if (panel.isConnected) closeSheet(); }, 200);
}

/** Pulled down with a finger, it follows, and goes if it was pulled far or fast enough. */
let pull = null;        // { panel, from, at, by }
sheet.addEventListener('touchstart', (e) => {
  const panel = sheet.firstChild;
  // One that's scrolled down is being scrolled back up, not pulled.
  pull = e.touches.length === 1 && panel?.contains(e.target) && panel.scrollTop <= 0 && !sheet.classList.contains('going')
    ? { panel, from: e.touches[0].clientY, at: performance.now(), by: 0 } : null;
}, { passive: true });
sheet.addEventListener('touchmove', (e) => {
  if (!pull) return;
  const by = e.touches[0].clientY - pull.from;
  if (!pull.by && by < 6) {
    if (by < -6) pull = null; // scrolling down
    return;
  }
  if (e.cancelable) e.preventDefault();
  pull.by = Math.max(1, by);
  Object.assign(pull.panel.style, { animation: 'none', transition: 'none', transform: `translateY(${pull.by}px)` });
}, { passive: false });
for (const type of ['touchend', 'touchcancel']) {
  sheet.addEventListener(type, () => {
    if (!pull?.by) return void (pull = null);
    const { panel, by, at } = pull;
    pull = null;
    const flung = by > 30 && by / (performance.now() - at) > 0.5;
    if (type === 'touchend' && (flung || by > panel.offsetHeight / 3)) putAway();
    else Object.assign(panel.style, { transition: 'transform 200ms ease-out', transform: '' });
  });
}

/** The host's menu: pausing, moving on without whoever it's waiting for, inviting people, the TV and how it sounds, or stopping here. */
function openMenu(e) {
  menuShows = '';
  openSheet(renderMenu, e.currentTarget);
}

function renderMenu() {
  const { room } = state;
  const stuck = heldUpBy();
  const { tv } = host.status();
  // With no clock running, the game's waiting for people anyway.
  const canPause = !room.paused && Boolean(state.public?.deadline);
  const key = `${canPause}/${idsOf(stuck)}:${stuck.length ? goOnLabel(stuck) : ''}/${room.hasScores}/${tv}`;
  // These slide over where they are, and keep the focus.
  for (const el of sheet.querySelectorAll('.switch')) el.setAttribute('aria-checked', String(state[el.dataset.plays] !== false));
  if (key === menuShows) return;
  menuShows = key;
  const act = (msg) => instead(() => client.send(msg));
  // In the app these are in its own sheet, with the TV's volume. A browser can't have that, so they're here.
  // The menu stays up: they'll hear whether it's what they wanted.
  const toggle = (plays, label) => h('button.switch', {
    role: 'switch', 'aria-checked': String(state[plays] !== false), 'data-plays': plays,
    onclick: () => client.send({ t: 'audio', [plays]: state[plays] === false }),
  }, label, h('span.track'));
  fillSheet(picked().name,
    !host.inApp && h('div.switches', toggle('music', 'Music'), toggle('sounds', 'Sound effects')),
    canPause && h('button', { onclick: act({ t: 'pause', on: true }) }, 'Pause'),
    // Opening the menu was the first tap.
    stuck.length > 0 && h('button', { onclick: act(goOnWithout(stuck)) }, goOnLabel(stuck)),
    host.inApp && h('button', { onclick: instead(host.invite) }, 'Invite players'),
    ...(!canCast() ? []
      : tv === 'on' ? [
        h('button', { onclick: instead(host.sound) }, 'Sound'),
        h('button', { onclick: instead(host.stopCasting) }, 'Stop casting'),
      ] : [h('button', { onclick: instead(host.cast) }, tv === 'off' ? 'Cast to a TV' : 'Connecting to the TV')]),
    // There's no going back from this one, so it takes two.
    twoTap('end', { label: room.hasScores ? 'End and show scores' : 'End game', spec: 'button.danger', act: act({ t: 'end' }) }));
}

sheet.addEventListener('click', (e) => { if (e.target === sheet) putAway(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') putAway(); });

function render() {
  if (!state || !me()) return;
  const { phase } = state.room;
  if (phase === 'game') {
    renaming = false; // the game won't wait
    return renderGame();
  }
  if (phase === 'rules') {
    renaming = false;
    return renderRules();
  }
  // A look at a game stays up as people come and go, and says when there are enough.
  if (looking && phase === 'room') renderLook(); else closeSheet();
  if (renaming === 'picking' && phase === 'setup') renaming = false;
  if (renaming) return;
  unmountGame();
  if (phase === 'setup') renderSetup(); else renderRoom();
}

host.listen({
  changed: () => render(),
  back() {
    if (!sheet.hidden) putAway();
    else if (renaming) closeRename();
    else if (state?.room.phase === 'setup') client.send({ t: 'unpick' });
    else return false;
    return true;
  },
});

if (!client.hasRoom()) {
  showMessage('Scan the code on the TV to join.');
} else if (client.hasSeat()) {
  join('');
} else if (host.inApp || client.wasJoining()) {
  join(rememberedName());
} else {
  showJoin();
}
