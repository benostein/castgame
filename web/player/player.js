// The page every player's phone shows. People join the room, not a game: the room is there
// before, between and after games. The host picks a game from the shelf, chooses who's in,
// and starts it. The host's phone shows this same page inside the app.
//
// Screens follow room.phase (see Room.kt): join -> room (shelf) -> setup -> game.

import { connect, h } from '../shared/client.js';
import { icon } from '../shared/icons.js';
import { createSounds } from '../shared/sound.js';

const app = document.getElementById('app');
const banner = document.getElementById('banner');
const toastEl = document.getElementById('toast');

let state = null;
let game = null;       // { id, view } for the mounted game module
let gameLoading = null;
let toastTimer = 0;
const armed = new Map(); // two-tap buttons waiting for their second tap: key -> expiry time
let screen = '';         // the screen showing now, so only a change of screen animates
let renaming = false;    // the name form is up; updates mustn't redraw over what's being typed
let seen = null;         // ids of players already drawn, so only someone new slides in

const sounds = createSounds({ ambient: true });

const client = connect({
  onState(next) {
    state = next;
    sounds.enable(next.sounds !== false);
    render();
  },
  onStatus(status) {
    banner.hidden = status !== 'offline';
  },
  // A game can show these itself, where they won't cover anything.
  onError(message) {
    if (!game?.view.showError?.(message)) toast(message);
  },
  onRefused: leaveRoom,
  // Same screen, but the client keeps trying: the next state redraws the room.
  onStopped: leaveRoom,
});

function leaveRoom(reason) {
  unmountGame();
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
}

function showMessage(text) {
  show('message', h('div.message', h('img.logo', { src: '../shared/logo.svg', alt: '' }), h('p', text)));
}

/**
 * A button for things that are annoying to do by accident: the first tap arms it, the second
 * does it. The armed state lives outside the DOM, so it survives the screen being redrawn.
 */
function twoTap(key, label, armedLabel, action, spec = 'button.quiet', attrs = {}) {
  const isArmed = Date.now() < (armed.get(key) || 0);
  return h(`${spec}${isArmed ? '.armed' : ''}`, isArmed ? {} : attrs, {
    onclick: () => {
      if (Date.now() < (armed.get(key) || 0)) {
        armed.delete(key);
        return action();
      }
      armed.set(key, Date.now() + 3000);
      render();
      setTimeout(() => { if (state) render(); }, 3100);
    },
  }, isArmed ? armedLabel : label);
}

/** Asks for a name, to join with or to change to. onSubmit gets it trimmed, and maybe empty. */
function showNameForm(name, { value, submit, onSubmit, onCancel }) {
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

function showJoin() {
  let value = '';
  try { value = localStorage.getItem('castgame:name') || ''; } catch { /* private mode */ }
  showNameForm('join', {
    value,
    submit: 'Join',
    onSubmit: (name) => {
      rememberName(name);
      show('message', h('div.message', h('p', 'Joining…')));
      client.start(name);
    },
  });
}

function showRename() {
  renaming = true;
  const close = () => { renaming = false; render(); };
  showNameForm('rename', {
    value: me().name,
    submit: 'Save',
    onSubmit: (name) => {
      if (!name) return toast('Type a name first');
      if (name === me().name) return close();
      // Not connected: the client has said so. Leave the form up to try again.
      if (!client.send({ t: 'rename', name })) return;
      rememberName(name);
      // The next state has the new name, and draws the room with it.
      renaming = false;
    },
    onCancel: close,
  });
}

const me = () => state.room.players.find((p) => p.id === state.you);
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
      h('span.name', p.name),
      p.host && h('span.host', { title: 'Host', 'aria-label': 'Host', role: 'img' }, icon('crown')),
      p.id === state.you && h('button.rename', {
        'aria-label': 'Change your name',
        // In setup the host's row is a button too.
        onclick: (e) => { e.stopPropagation(); showRename(); },
      }, icon('pencil')),
      !p.connected && h('span.tag', 'Away'),
      h('span.end', extra?.(p)),
    );
  }));
}

// Kept between redraws: the room redraws on every update, and a new <img> each time can blink.
const icons = new Map(); // game id -> its <img>
function gameIcon(id) {
  if (!icons.has(id)) icons.set(id, h('img.game-icon', { src: `../games/${id}/icon.svg`, alt: '' }));
  return icons.get(id);
}

const brand = () => h('header.brand', h('img.logo', { src: '../shared/logo.svg', alt: '' }), h('span', 'CastGame'));

/** Nothing picked yet: everyone gathers. The host gets the shelf of games, above who's here. */
function renderRoom() {
  const { room } = state;
  const self = me();
  // Someone who's away can't play, and may have gone home.
  const count = room.players.filter((p) => p.connected).length;

  const here = count === 1 ? 'Just you so far' : `${count} of you here`;

  const heading = self.host
    ? [h('h1', 'Pick a game'), h('div.shelf', room.games.map((g) => {
      const short = count < g.min;
      return h('button.game-card', { disabled: short, onclick: () => client.send({ t: 'pick', game: g.id }) },
        gameIcon(g.id),
        h('span.title', g.name),
        short ? h('span.count', icon('people'), `Needs ${g.min - count} more`) : playerCount(g));
    })), h('h2', here)]
    : h('h1', here);

  const footer = self.host
    ? (count < 2 && h('div.footer', h('p.hint', 'Others join by scanning the code on the TV.')))
    : h('div.footer', h('p.hint', hostPlayer() ? `${hostPlayer().name} is choosing a game` : 'Waiting for the host'));

  show('room',
    brand(),
    heading,
    playerList((p) => self.host && !p.host && twoTap(`kick:${p.id}`, icon('x'), 'Remove',
      () => client.send({ t: 'kick', id: p.id }), 'button.kick', { 'aria-label': `Remove ${p.name}` })),
    footer,
  );
}

/** A game is picked: the host sets it up and says who's playing. */
function renderSetup() {
  const { room } = state;
  const self = me();
  const g = picked();

  const options = h('div.options');
  const fillOptions = (module) => {
    // A newer update may already have replaced this screen. Measuring a detached row gives zeros.
    if (!options.isConnected) return;
    module.renderOptions?.(options, {
      options: room.options,
      canEdit: self.host,
      players: room.players.filter((p) => p.playing),
      set: (changes) => client.send({ t: 'options', options: changes }),
    });
    slidePills(options, g.id);
  };

  // The host taps anywhere on a row to deal someone in or sit them out. Everyone else only
  // needs to know who's sitting out.
  const toggle = (p) => client.send({ t: 'seat', id: p.id, playing: !p.playing });
  const players = playerList(
    (p) => (self.host
      ? h('button.check', { 'aria-pressed': String(p.playing), 'aria-label': `${p.name} is playing` }, icon('check'))
      : !p.playing && h('span.tag', 'Watching')),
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
      ? h('header.brand', h('button.back', { onclick: () => client.send({ t: 'unpick' }) }, icon('back'), 'Games'))
      : brand(),
    h('div.picked', gameIcon(g.id), h('div', h('h1', g.name), h('p.hint', g.blurb))),
    h('h2.who', "Who's playing", self.host && playerCount(g)),
    players,
    options,
    footer,
  );
  // Once the game's module is in, fill its options in the same frame, so the row doesn't
  // blink out on every update while an import resolves.
  const module = loadedGames.get(g.id);
  if (module) fillOptions(module); else loadGame(g.id).then(fillOptions);
}

// The picked option in a .choices row sits on a pill that slides over when the pick changes.
// The setup screen is rebuilt on every update, so each row's last slide is kept here and
// picked up again in the new screen, mid-slide if it hasn't finished.
const pills = new Map(); // `${game}/${row}` -> { from, to, started }, from and to being { x, w }
const PILL_MS = 260;

function slidePills(root, scope) {
  root.querySelectorAll('.choices').forEach((row, i) => {
    const key = `${scope}/${i}`;
    const on = row.querySelector('button.on');
    if (!on) return void pills.delete(key);
    const pill = h('span.pill');
    row.prepend(pill);
    const to = { x: on.offsetLeft, w: on.offsetWidth };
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
      from = { x: a.left - row.getBoundingClientRect().left, w: a.width };
      running.cancel();
    }
    if (samePill(from, to)) return;
    movePill(pill, from, to);
    pills.set(key, { from, to, started: now });
  });
}

const pillFrame = ({ x, w }) => ({ transform: `translateX(${x}px)`, width: `${w}px` });
const setPill = (pill, at) => Object.assign(pill.style, pillFrame(at));
const movePill = (pill, from, to) =>
  pill.animate([pillFrame(from), pillFrame(to)], { duration: PILL_MS, easing: 'cubic-bezier(0.65, 0, 0.35, 1)' });
const samePill = (a, b) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.w - b.w) < 0.5;
const reducedMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

const loadedGames = new Map(); // game id -> its player module, once imported

function loadGame(id) {
  return import(`../games/${id}/player.js`).then((module) => {
    loadedGames.set(id, module);
    return module;
  });
}

function unmountGame() {
  game?.view.unmount?.();
  game = null;
}

function renderGame() {
  const id = state.room.game;
  if (game && game.id === id) {
    updateGameChrome();
    game.view.update(state);
    return;
  }
  if (gameLoading === id) return;
  unmountGame();
  gameLoading = id;
  loadGame(id).then((module) => {
    gameLoading = null;
    if (!state || state.room.phase !== 'game' || state.room.game !== id) return;
    const stage = h('div.stage');
    show('game', h('div.chrome'), stage);
    const view = module.mount(stage, {
      /** A move in the game. */
      send: (action) => client.send({ t: 'act', a: action }),
      /** Something the room handles for the host: {t:"end"} or {t:"skip"}. */
      room: (msg) => client.send(msg),
      toast,
      /** People watch the TV and chat; this says "look down, it's you". iPhones can only do the sound. */
      nudge() {
        navigator.vibrate?.(60);
        sounds.play('nudge');
      },
    });
    game = { id, view };
    updateGameChrome();
    view.update(state);
  }).catch((e) => {
    gameLoading = null;
    console.error(e);
    showMessage("Couldn't load the game. Try reloading the page.");
  });
}

/** For the host only: a way to end the game. Guests get that height back for the game. */
function updateGameChrome() {
  const chrome = app.querySelector('.chrome');
  if (!chrome) return;
  const host = me()?.host;
  chrome.hidden = !host;
  if (!host) return;
  chrome.replaceChildren(state.public?.over
    ? h('button.quiet', { onclick: () => client.send({ t: 'end' }) }, 'Play again')
    : twoTap('end', 'End game', 'Tap again to end', () => client.send({ t: 'end' })));
}

function render() {
  if (!state || !me()) return;
  const { phase } = state.room;
  if (phase === 'game') {
    renaming = false; // the game won't wait
    return renderGame();
  }
  if (renaming) return;
  unmountGame();
  if (phase === 'setup') renderSetup(); else renderRoom();
}

if (!client.hasRoom()) {
  showMessage('Scan the code on the TV to join.');
} else if (client.hasSeat()) {
  show('message', h('div.message', h('p', 'Joining…')));
  client.start('');
} else {
  showJoin();
}
