// The page every player's phone shows. People join the room, not a game: the room is there
// before, between and after games. The host picks a game from the shelf, chooses who's in,
// and starts it. The host's phone shows this same page inside the app.
//
// Screens follow room.phase (see Room.kt): join -> room (shelf) -> setup -> game.
//
// Around a game, every phone has the same bar along the top and, once it's over, the same strip
// along the bottom saying what happens next. Only what the host can do in them differs.

import { connect, h } from '../shared/client.js';
import { icon } from '../shared/icons.js';
import { createSounds } from '../shared/sound.js';
import { lastGameLine, optionRow, reducedMotion, twoTap, winsTag } from '../shared/ui.js';

const app = document.getElementById('app');
const banner = document.getElementById('banner');
const toastEl = document.getElementById('toast');
const sheet = document.getElementById('sheet');

let state = null;
let game = null;       // { key, view } for the mounted game module
let gameLoading = null;  // key of the game being loaded
let toastTimer = 0;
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
}

function showMessage(text) {
  show('message', h('div.message', h('img.logo', { src: '../shared/logo.svg', alt: '' }), h('p', text)));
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

  const heading = self.host
    ? [h('h1', 'Pick a game'), h('div.shelf', room.games.map((g) => {
      const short = count < g.min;
      return h('button.game-card', { disabled: short, onclick: () => client.send({ t: 'pick', game: g.id }) },
        gameIcon(g.id),
        h('span.title', g.name),
        short ? h('span.count', icon('people'), `Needs ${g.min - count} more`) : playerCount(g));
    }))]
    : [h('h1', hostPlayer() ? `${hostPlayer().name} is choosing a game` : 'Waiting for the host')];

  const last = lastGameLine(room, state.you);
  const alone = self.host && count < 2;

  show('room',
    brand(),
    ...heading,
    h('h2', "Who's here"),
    playerList((p) => self.host && !p.host && twoTap(`kick:${p.id}`, {
      label: icon('x'), name: `Remove ${p.name}`, armed: 'Remove', spec: 'button.kick',
      act: () => client.send({ t: 'kick', id: p.id }),
    })),
    last && h('p.hint.last-game', last),
    alone && h('div.footer', h('p.hint', 'Others join by scanning the code on the TV.')),
  );
}

/** A game is picked: the host sets it up and says who's playing. */
function renderSetup() {
  const { room } = state;
  const self = me();
  const g = picked();

  // The game says what can be chosen, so there's nothing about any one game here.
  const options = h('div.options',
    room.setup.map(({ key, label, choices }) => optionRow(label, choices, room.options[key], self.host,
      (value) => client.send({ t: 'options', options: { [key]: value } }))),
    room.teams && teamPicker(room, self.host));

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
    h('h2.who', "Who's playing", playerCount(g)),
    players,
    options,
    footer,
  );
  slidePills(options, g.id);
  // Fetched now so the game's there the moment it starts. If it can't be, starting it will say so.
  loadGame(g.id).catch(() => {});
}

/** Both teams side by side. The host taps someone to move them across. */
function teamPicker(room, canEdit) {
  return h('div.teams',
    h('div.sides', room.teams.map((team, i) => h('div.team',
      h('h3', `Team ${i + 1}`),
      team.map((id) => {
        const p = room.players.find((q) => q.id === id);
        const who = [h('span.dot'), h('span.name', p.name)];
        // A team can't be left empty, so its last member stays put.
        return canEdit && team.length > 1
          ? h(`button.member.seat-${p.colour}`, { onclick: () => client.send({ t: 'team', id }) }, who)
          : h(`div.member.seat-${p.colour}`, who);
      })))),
    canEdit && h('p.hint', 'Tap someone to switch their team.'));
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

const loadGame = (id) => import(`../games/${id}/player.js`);

function unmountGame() {
  game?.view.unmount?.();
  game = null;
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
  loadGame(id).then((module) => {
    // Another game may have been started while this one was loading.
    if (gameLoading !== key) return;
    gameLoading = null;
    if (!state || state.room.phase !== 'game' || gameKey() !== key) return;
    const stage = h('div.stage');
    show('game', h('div.chrome'), stage, h('div.after', { hidden: true }));
    const view = module.mount(stage, {
      /** A move in the game. */
      send: (action) => client.send({ t: 'act', a: action }),
      /** Something the room handles for the host: {t:"skip", id}. */
      room: (msg) => client.send(msg),
      toast,
      /** Something to choose, sliding up over the game. Tapping outside it is changing your mind. */
      sheet: (label, ...content) => openSheet(() => fillSheet(label, ...content)),
      closeSheet() { if (menuShows === null) closeSheet(); },
      /** People watch the TV and chat; this says "look down, it's you". iPhones can only do the sound. */
      nudge() {
        navigator.vibrate?.(60);
        sounds.play('nudge');
      },
    });
    game = { key, view };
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
  if (!chrome || !after) return;
  const over = Boolean(state.public?.over);
  const host = me().host;
  if (!chrome.firstChild) {
    chrome.append(h('span.title', picked().name),
      h('button.skip', { hidden: true, onclick: () => client.send({ t: 'skip', id: state.room.waitingOn }) }),
      h('button.more', { 'aria-label': 'Skip or end', 'aria-haspopup': 'dialog', onclick: openMenu }, icon('more')));
  }
  const [, skip, more] = chrome.children;
  // Their phone has dropped and the game's stuck on them, so this is out here rather than in the menu.
  const gone = !over && host && heldUpBy();
  skip.hidden = !gone || gone.connected;
  if (!skip.hidden) skip.textContent = `Skip ${gone.name}`;
  more.hidden = !host || over;
  if (over) closeSheet(); else if (menuShows !== null) renderMenu();
  renderAfter(after, over, host);
}

/** What's next: up to the host, so everyone else is told they're waiting for that. */
function renderAfter(after, over, host) {
  after.hidden = !over;
  if (!over) return;
  after.replaceChildren(...(host
    ? [h('button.primary', { onclick: () => client.send({ t: 'start' }) }, 'Play again'),
      h('button.quiet', { onclick: () => client.send({ t: 'unpick' }) }, 'Choose another game')]
    : [h('p.hint', `${hostPlayer()?.name || 'The host'} is choosing what's next`)]));
}

/** Who the game is waiting for, unless it's this player: the game itself has a way for them to move on. */
const heldUpBy = () => state.room.players.find((p) => p.id === state.room.waitingOn && p.id !== state.you);

// One sheet slides up over a game: the host's menu, or something the game is asking.
let menuShows = null;    // what the host's menu says, so an update doesn't rebuild it under a finger. Null if it isn't up
let sheetOpener = null;  // gets the focus back

function openSheet(draw, opener = document.activeElement) {
  sheetOpener = opener;
  sheet.hidden = false;
  draw();
  sheet.querySelector('button')?.focus({ preventScroll: true });
}

const fillSheet = (label, ...content) =>
  sheet.replaceChildren(h('div.panel', { role: 'dialog', 'aria-modal': 'true', 'aria-label': label }, ...content));

function closeSheet() {
  menuShows = null;
  if (sheet.hidden) return;
  sheet.hidden = true;
  sheet.replaceChildren();
  if (sheetOpener?.isConnected) sheetOpener.focus({ preventScroll: true });
  sheetOpener = null;
}

/** The host's menu: move on without whoever it's waiting for, or stop here. */
function openMenu(e) {
  menuShows = '';
  openSheet(renderMenu, e.currentTarget);
}

function renderMenu() {
  const { room } = state;
  const stuck = heldUpBy();
  const key = `${stuck ? `${stuck.id}:${stuck.name}` : ''}/${room.hasScores}`;
  if (key === menuShows) return;
  menuShows = key;
  const act = (msg) => () => { closeSheet(); client.send(msg); };
  fillSheet(picked().name,
    stuck && h('button', { onclick: act({ t: 'skip', id: stuck.id }) }, `Skip ${stuck.name}'s turn`),
    h('button.danger', { onclick: act({ t: 'end' }) }, room.hasScores ? 'End and show scores' : 'End game'),
    h('p.hint', room.hasScores
      ? 'Ending now makes the scores so far final.'
      : 'Nobody has scored yet, so ending now goes back to the games.'),
    h('button.quiet', { onclick: closeSheet }, 'Keep playing'));
}

sheet.addEventListener('click', (e) => { if (e.target === sheet) closeSheet(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });

function render() {
  if (!state || !me()) return;
  const { phase } = state.room;
  if (phase === 'game') {
    renaming = false; // the game won't wait
    return renderGame();
  }
  closeSheet();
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
