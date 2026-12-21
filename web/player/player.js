// The page every player's phone shows: join, lobby, then whichever game is being played.
// The host's phone shows this same page inside the app.

import { connect, h } from '../shared/client.js';

const app = document.getElementById('app');
const banner = document.getElementById('banner');
const toastEl = document.getElementById('toast');

let state = null;
let screen = null;     // 'join' | 'lobby' | 'game' | 'message'
let game = null;       // { id, view } for the mounted game module
let gameLoading = null;
let toastTimer = 0;

const client = connect({
  onState(next) {
    state = next;
    render();
  },
  onStatus(status) {
    banner.hidden = status !== 'offline';
  },
  onError: toast,
  onRefused(reason) {
    unmountGame();
    showMessage(reason);
  },
});

function toast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('visible'), 3200);
}

function show(name, ...children) {
  screen = name;
  app.className = `screen-${name}`;
  app.replaceChildren(...children.filter(Boolean));
}

function showMessage(text) {
  show('message', h('div.message', h('img.logo', { src: '../shared/logo.svg', alt: '' }), h('p', text)));
}

function showJoin() {
  const input = h('input', { type: 'text', maxlength: 16, placeholder: 'Your name', autocomplete: 'off', enterkeyhint: 'go' });
  try { input.value = localStorage.getItem('castgame:name') || ''; } catch { /* private mode */ }
  const join = () => {
    const name = input.value.trim();
    try { localStorage.setItem('castgame:name', name); } catch { /* private mode */ }
    show('message', h('div.message', h('p', 'Joining…')));
    client.start(name);
  };
  show('join',
    h('form.join', { onsubmit: (e) => { e.preventDefault(); join(); } },
      h('img.logo', { src: '../shared/logo.svg', alt: '' }),
      h('h1', 'CastGame'),
      h('p.hint', 'What should we call you?'),
      input,
      h('button.primary', { type: 'submit' }, 'Join'),
    ));
  input.focus();
}

function me() {
  return state.room.players.find((p) => p.id === state.you);
}

function renderLobby() {
  const { room } = state;
  const self = me();
  const host = room.players.find((p) => p.host);
  const picked = room.games.find((g) => g.id === room.game);

  const players = h('ul.players', room.players.map((p) =>
    h(`li.seat-${p.colour}${p.connected ? '' : '.away'}`,
      h('span.dot'),
      h('span.name', p.name),
      p.host && h('span.tag', 'Host'),
      p.id === state.you && h('span.tag', 'You'),
      !p.connected && h('span.tag', 'Away'),
      self.host && !p.host && h('button.quiet', { onclick: () => client.send({ t: 'kick', id: p.id }) }, 'Remove'),
    )));

  const games = room.games.length > 1 && self.host
    ? h('div.games', room.games.map((g) =>
      h(`button.game${g.id === room.game ? '.picked' : ''}`, { onclick: () => client.send({ t: 'pick', game: g.id }) }, g.name)))
    : null;

  const options = h('div.options');
  loadGame(room.game).then((module) => {
    module.renderOptions?.(options, {
      options: room.options,
      canEdit: self.host,
      set: (changes) => client.send({ t: 'options', options: changes }),
    });
  });

  const footer = self.host
    ? h('div.footer',
      !room.canStart && h('p.hint', room.startRequirement),
      h('button.primary', { disabled: !room.canStart, onclick: () => client.send({ t: 'start' }) }, `Start ${picked.name}`))
    : h('div.footer', h('p.hint', host ? `Waiting for ${host.name} to start` : 'Waiting for the host'));

  show('lobby',
    h('header', h('img.logo', { src: '../shared/logo.svg', alt: '' }), h('h1', picked.name),
      h('p.hint', `${picked.min} to ${picked.max} players`)),
    games,
    h('h2', `Players (${room.players.length})`),
    players,
    options,
    footer,
  );
}

function loadGame(id) {
  return import(`../games/${id}/player.js`);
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
      send: (action) => client.send({ t: 'act', a: action }),
      toast,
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

/** The thin bar above the game: its name, and for the host a way to end it. */
function updateGameChrome() {
  const chrome = app.querySelector('.chrome');
  if (!chrome) return;
  const picked = state.room.games.find((g) => g.id === state.room.game);
  const over = state.public?.over;
  let end = null;
  if (me()?.host) {
    end = h('button.quiet', over ? 'Back to lobby' : 'End game');
    end.addEventListener('click', () => {
      // Ending mid-game needs a second tap.
      if (over || end.dataset.armed) return client.send({ t: 'end' });
      end.dataset.armed = '1';
      end.textContent = 'Tap again to end';
      setTimeout(() => { delete end.dataset.armed; end.textContent = 'End game'; }, 3000);
    });
  }
  chrome.replaceChildren(...[h('span.title', picked.name), end].filter(Boolean));
}

function render() {
  if (!me()) return;
  if (state.room.phase === 'game') {
    renderGame();
  } else {
    unmountGame();
    renderLobby();
  }
}

if (!client.hasRoom()) {
  showMessage('Scan the code on the TV to join a game.');
} else if (client.hasSeat()) {
  show('message', h('div.message', h('p', 'Joining…')));
  client.start('');
} else {
  showJoin();
}
