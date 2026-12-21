// CastGame receiver: the page the Chromecast loads. It only ever shows what the host's phone
// tells it to; nothing here decides anything about a game.
//
// One message arrives on NS (JSON), every time something changes:
//   {t:"state", rev, now, joinUrl, room, public}
//     room    who's here, which game, lobby or game (see Room.kt)
//     public  the game's shared view, or null in the lobby
//     joinUrl the address for the QR code, or null if the phone doesn't know its address yet
//     now     the host's clock in ms, so countdowns agree with the phones
//
// To try it without a Chromecast, run ./gradlew :server:run and open the TV address it prints
// (…/tv/?debug&r=<room>). It then follows the dev server over a WebSocket. With plain ?debug
// you can feed it by hand from the console: castgame.handle({t: "state", ...}).

import { h } from '../shared/client.js';

const NS = 'urn:x-cast:com.castgame.tv';
const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug') || typeof cast === 'undefined';

const splash = document.getElementById('splash');
const lobby = document.getElementById('lobby');
const stage = document.getElementById('game');
const qr = document.getElementById('qr');
const url = document.getElementById('url');
const lobbyTitle = document.getElementById('lobby-title');
const lobbyHint = document.getElementById('lobby-hint');
const lobbyPlayers = document.getElementById('lobby-players');

let state = null;
let lastRev = -1;
let game = null;      // { id, view } for the mounted game module
let loading = null;
let shownUrl = null;

function show(screen) {
  splash.classList.toggle('hidden', screen !== 'splash');
  lobby.classList.toggle('hidden', screen !== 'lobby');
  stage.classList.toggle('hidden', screen !== 'game');
}

function handle(msg) {
  if (typeof msg === 'string') msg = JSON.parse(msg);
  if (msg.t !== 'state') return;
  // A new room starts its revisions again, so only ignore older ones from the same room.
  if (state && msg.rev < lastRev && msg.joinUrl === state.joinUrl) return;
  lastRev = msg.rev;
  msg.clockOffset = msg.now - Date.now();
  state = msg;
  if (state.room.phase === 'game') renderGame(); else renderLobby();
}

function unmountGame() {
  game?.view.unmount?.();
  game = null;
  stage.replaceChildren();
}

function renderLobby() {
  unmountGame();
  const { room, joinUrl } = state;
  if (joinUrl !== shownUrl) {
    shownUrl = joinUrl;
    if (joinUrl) {
      const code = qrcode(0, 'M');
      code.addData(joinUrl);
      code.make();
      qr.innerHTML = code.createSvgTag({ cellSize: 8, margin: 0, scalable: true });
      url.textContent = joinUrl.replace(/^https?:\/\//, '').replace(/\/\?r=.*/, '');
    } else {
      qr.replaceChildren();
      url.textContent = '';
    }
  }
  const picked = room.games.find((g) => g.id === room.game);
  lobbyTitle.textContent = joinUrl ? `Scan to join ${picked.name}` : picked.name;
  lobbyHint.textContent = joinUrl
    ? "Point your phone's camera at the code. No app needed, just the same Wi-Fi."
    : 'Connect the host phone to Wi-Fi so others can join.';
  lobbyPlayers.replaceChildren(...room.players.map((p) =>
    h(`div.chip.seat-${p.colour}${p.connected ? '' : '.away'}`, h('span.dot'), p.name)));
  show('lobby');
}

function renderGame() {
  const id = state.room.game;
  if (game && game.id === id) {
    show('game');
    return game.view.update(state);
  }
  if (loading === id) return;
  unmountGame();
  loading = id;
  import(`../games/${id}/tv.js`).then((module) => {
    loading = null;
    if (!state || state.room.phase !== 'game' || state.room.game !== id) return;
    game = { id, view: module.mount(stage) };
    show('game');
    game.view.update(state);
  }).catch((e) => {
    loading = null;
    console.error(e);
  });
}

window.castgame = { handle };

if (DEBUG) {
  const room = params.get('r');
  if (room) {
    // Follow the dev server.
    const follow = () => {
      const socket = new WebSocket(`ws://${location.host}/ws-tv?r=${encodeURIComponent(room)}`);
      socket.onmessage = (event) => handle(event.data);
      socket.onclose = () => setTimeout(follow, 1000);
    };
    follow();
  } else {
    console.log('CastGame receiver in debug mode. Use castgame.handle({...}).');
  }
} else {
  const context = cast.framework.CastReceiverContext.getInstance();
  const options = new cast.framework.CastReceiverOptions();
  // Nothing plays media here, so without this the Chromecast would close the app after a few minutes.
  options.disableIdleTimeout = true;
  options.skipPlayersLoad = true;
  options.customNamespaces = { [NS]: cast.framework.system.MessageType.JSON };
  context.addCustomMessageListener(NS, (event) => {
    try {
      handle(event.data);
    } catch (e) {
      console.error(e);
    }
  });
  context.start(options);
}
