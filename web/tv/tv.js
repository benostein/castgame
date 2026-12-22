// CastGame receiver: the page the Chromecast loads. It only ever shows what the host's phone
// tells it to; nothing here decides anything about a game.
//
// Messages arrive on NS (JSON). One every time something changes:
//   {t:"state", rev, now, joinUrl, room, public}
//     room    who's here, which game if one's picked, and the phase (see Room.kt)
//     public  the game's shared view, or null before a game
//     joinUrl the address for the QR code, or null if the phone doesn't know its address yet
//     now     the host's clock in ms, so countdowns agree with the phones
//     sounds  false if the host has turned game sounds off
// and {t:"idle"} when the host stops hosting.
//
// To try it without a Chromecast, run ./gradlew :server:run and open the TV address it prints
// (…/tv/?debug&r=<room>). It then follows the dev server over a WebSocket. With plain ?debug
// you can feed it by hand from the console: castgame.handle({t: "state", ...}).

import { h } from '../shared/client.js';
import { createSounds } from '../shared/sound.js';

const NS = 'urn:x-cast:com.castgame.tv';
const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug') || typeof cast === 'undefined';

const splash = document.getElementById('splash');
const lobby = document.getElementById('lobby');
const stage = document.getElementById('game');
const qr = document.getElementById('qr');
const qrCard = document.querySelector('.qr-card');
const lobbyTitle = document.getElementById('lobby-title');
const lobbyHint = document.getElementById('lobby-hint');
const lobbyPlayers = document.getElementById('lobby-players');
const lobbyNext = document.getElementById('lobby-next');
const chips = new Map();   // player id -> chip element

let state = null;
let lastRev = -1;
let game = null;      // { id, view, module } for the mounted game module
let loading = null;
let shownUrl = null;
let heard = null;     // the state the last sounds were about
let ticks = [];       // timers for the last few seconds of a countdown
let ticked = '';      // the tick last played, so an update arriving just after it can't repeat it

const TICKS = 5;
const LATE_MS = 150;
const sounds = createSounds();
sounds.wake();
sounds.prepare();

function show(screen) {
  splash.classList.toggle('hidden', screen !== 'splash');
  lobby.classList.toggle('hidden', screen !== 'lobby');
  stage.classList.toggle('hidden', screen !== 'game');
}

function handle(msg) {
  if (typeof msg === 'string') msg = JSON.parse(msg);
  if (msg.t === 'idle') {
    // The host stopped hosting: back to the splash, ready for the next room.
    state = null;
    heard = null;
    lastRev = -1;
    ticks.forEach(clearTimeout);
    unmountGame();
    return show('splash');
  }
  if (msg.t !== 'state') return;
  // A new room starts its revisions again, so only ignore older ones from the same room.
  if (state && msg.rev < lastRev && msg.joinUrl === state.joinUrl) return;
  lastRev = msg.rev;
  msg.clockOffset = msg.now - Date.now();
  state = msg;
  sounds.enable(msg.sounds !== false);
  if (state.room.phase === 'game') {
    renderGame();
  } else {
    // Someone new, unless this page has only just opened and everyone is.
    if (heard && state.room.players.some((p) => !heard.room.players.some((q) => q.id === p.id))) sounds.play('join');
    heard = state;
    ticks.forEach(clearTimeout);
    renderRoom();
  }
}

/** Plays whatever the game says the latest change deserves, and lines up the ticks. */
function gameSounds() {
  const { public: now } = state;
  const { module } = game;
  // The first look at a game that was already going isn't news.
  if (heard && now) {
    const was = heard.room.phase === 'game' ? heard.public : null;
    for (const [name, after] of module.sounds?.(was, now) || []) sounds.play(name, after);
  }
  heard = state;

  ticks.forEach(clearTimeout);
  ticks = [];
  const deadline = now && module.tickTo?.(now);
  if (!deadline) return;
  for (let left = TICKS; left > 0; left--) {
    const wait = deadline - left * 1000 - (Date.now() + state.clockOffset);
    const key = `${deadline}:${left}`;
    // One that's only just due may have been cleared by this very update, so it still gets to play.
    if (wait < -LATE_MS || ticked === key) continue;
    ticks.push(setTimeout(() => { ticked = key; sounds.play('tick'); }, wait));
  }
}

function unmountGame() {
  game?.view.unmount?.();
  game = null;
  stage.replaceChildren();
}

/** Chips are kept between updates, so only someone new animates in. */
function renderChips(players, choosing) {
  const seen = new Set();
  for (const p of players) {
    seen.add(p.id);
    let chip = chips.get(p.id);
    if (!chip) {
      chip = h('div.chip', h('span.dot'), h('span'));
      chips.set(p.id, chip);
    }
    chip.className = `chip seat-${p.colour}${p.connected ? '' : ' away'}${choosing && p.playing === false ? ' watching' : ''}`;
    chip.lastChild.textContent = p.name;
    lobbyPlayers.append(chip);   // also puts them in seat order
  }
  for (const [id, chip] of chips) {
    if (!seen.has(id)) { chip.remove(); chips.delete(id); }
  }
}

/** Before a game: the join code, who's here, and what's coming up once the host picks. */
function renderRoom() {
  unmountGame();
  const { room, joinUrl } = state;
  if (joinUrl !== shownUrl) {
    shownUrl = joinUrl;
    if (joinUrl) {
      const code = qrcode(0, 'M');
      code.addData(joinUrl);
      code.make();
      qr.innerHTML = code.createSvgTag({ cellSize: 8, margin: 0, scalable: true });
    } else {
      qr.replaceChildren();
    }
  }
  qrCard.classList.toggle('empty', !joinUrl);
  const picked = room.games.find((g) => g.id === room.game);
  const host = room.players.find((p) => p.host);
  lobbyTitle.textContent = joinUrl ? 'Scan to join' : 'Nearly there';
  lobbyHint.textContent = joinUrl
    ? "Point your phone's camera at the code. No app needed, just the same Wi-Fi."
    : "Connect the host's phone to Wi-Fi so others can join.";
  const next = picked
    ? `Up next: ${picked.name}`
    : room.players.length ? `${host ? host.name : 'The host'} is choosing a game` : '';
  // Only redrawn when it changes, so the icon doesn't blink each time someone joins.
  if (lobbyNext.textContent !== next) {
    lobbyNext.replaceChildren(...(picked ? [h('img', { src: `../games/${picked.id}/icon.svg`, alt: '' })] : []), h('span', next));
  }
  // Who's in and who's sitting out only means something once a game is picked.
  renderChips(room.players, room.phase === 'setup');
  show('lobby');
}

function renderGame() {
  const id = state.room.game;
  if (game && game.id === id) {
    show('game');
    game.view.update(state);
    return gameSounds();
  }
  if (loading === id) return;
  unmountGame();
  loading = id;
  import(`../games/${id}/tv.js`).then((module) => {
    loading = null;
    if (!state || state.room.phase !== 'game' || state.room.game !== id) return;
    game = { id, view: module.mount(stage), module };
    show('game');
    game.view.update(state);
    gameSounds();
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
