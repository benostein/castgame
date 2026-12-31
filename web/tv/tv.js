// CastGame receiver: the page the Chromecast loads. It only ever shows what the host's phone
// tells it to; nothing here decides anything about a game.
//
// Messages arrive on NS (JSON). One every time something changes:
//   {t:"state", v, rev, now, sounds, music, joinUrl, showCode, room, public}
//     v       which messages the app sends, see VERSION
//     room    who's here, which game if one's picked, and the phase (see Room.kt)
//     public  the game's shared view, or null before a game
//     joinUrl the address for the QR code, or null if the phone doesn't know its address yet
//     now     the host's clock in ms, so countdowns agree with the phones
//     showCode  true while the host wants the code beside the game, for people who turn up late
//     sounds  false if the host has turned the sound effects off
//     music   the same for the music. Apps from before there was any don't say, and have one switch for both
// and {t:"idle"} when the host stops hosting.
//
// To try it without a Chromecast, run ./gradlew :server:run and open the TV address it prints
// (…/tv/?debug&r=<room>). It then follows the dev server over a WebSocket. With plain ?debug
// you can feed it by hand from the console: castgame.handle({t: "state", ...}).

import { fill, h, hostNow } from '../shared/client.js';
import { fetchRules, rulesPage } from '../shared/example.js';
import { createMusic, createSounds } from '../shared/speaker.js';
import { getReady, lastGameLine, picture, winsTag } from '../shared/ui.js';
import lobbyTune from './tune.js';

const NS = 'urn:x-cast:com.castgame.tv';
/**
 * This page updates by itself and the app doesn't, so they can be from different times. Goes up with
 * TV_VERSION in GameServer.kt, which says when. Apps from before there was one count as 1.
 */
const VERSION = 1;
const APP_IS_OLD = "Update CastGame on the host's phone to keep playing";
const TV_IS_OLD = 'The TV is behind the app. Stop casting, then connect again.';
const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug') || typeof cast === 'undefined';

const splash = document.getElementById('splash');
const splashHint = splash.querySelector('.hint');
const WELCOME = splashHint.textContent;
// The page starts with the logo as an <img>, so it's there before any of this has loaded.
for (const img of document.querySelectorAll('img.logo')) {
  const swap = () => img.replaceWith(picture('canvas.logo', img));
  if (img.complete && img.naturalWidth) swap(); else img.addEventListener('load', swap, { once: true });
}
const lobby = document.getElementById('lobby');
const stage = document.getElementById('game');
const held = document.getElementById('held');
const qr = document.getElementById('qr');
const qrCard = lobby.querySelector('.qr-card');
const invite = document.getElementById('invite');
const [inviteCode, , inviteNote, inviteArrived] = invite.children;
const lobbyTitle = document.getElementById('lobby-title');
const lobbyHint = document.getElementById('lobby-hint');
const lobbyPlayers = document.getElementById('lobby-players');
const lobbyLast = document.getElementById('lobby-last');
const lobbyNext = document.getElementById('lobby-next');
const chips = new Map();   // player id -> chip element

let state = null;
let lastRev = -1;
let game = null;      // { key, view, module } for the mounted game module
let loading = null;
let explained = null; // what the rules on screen are for, as rulesKey
let fetched = null;   // the last game picked, once its files have been asked for
let invited = null;   // who was already here when the code went up beside the game. Null while it's down
let heard = null;     // the state the last sounds were about
let due = [];         // timers for what's coming up: ticks, and whatever a game shows as time passes
const played = new Set();   // which of those have been, so an update arriving just after one can't repeat it

const TICKS = 5;
const LATE_MS = 150;
/** How long it takes to get ahead with the sound. */
const BRACE_MS = 250;
/** A tune that goes round and round stops this long before time's up, as the ticks would get lost in it. */
const MAKE_WAY_MS = (TICKS + 1) * 1000;
/** The join screen goes quiet once nothing has happened there for this long. Someone may have just left it on. */
const LOBBY_MUSIC_MS = 5 * 60_000;
/** So does a game with no clock. Longer, as someone may be having a good think. */
const GAME_MUSIC_MS = 10 * 60_000;
/** It's back this long after a game ends, once the winner has had their moment. */
const RESULT_MS = 5000;
const sounds = createSounds();
sounds.prepare();
const music = createMusic();
let lobbyWas = '';      // who was on the join screen or the result, and what was picked. Empty during a game
let lobbyStart = 0;     // timers
let lobbyQuiet = 0;

/** Nothing can be shown, so say why and what to do about it. */
function showProblem(text) {
  hush();
  unmountGame();
  splashHint.textContent = text;
  show('splash');
}

function show(screen) {
  splash.classList.toggle('hidden', screen !== 'splash');
  lobby.classList.toggle('hidden', screen !== 'lobby');
  stage.classList.toggle('hidden', screen !== 'game');
  held.classList.toggle('hidden', screen !== 'game' || !state.room.paused);
  renderInvite(screen === 'game' && state.showCode && state.joinUrl);
}

function handle(msg) {
  if (typeof msg === 'string') msg = JSON.parse(msg);
  if (msg.t === 'idle') {
    // The host stopped hosting: back to the splash, ready for the next room.
    state = null;
    heard = null;
    lastRev = -1;
    hush();
    unmountGame();
    splashHint.textContent = WELCOME;
    return show('splash');
  }
  if (msg.t !== 'state') return;
  const theirs = msg.v ?? 1;
  if (theirs !== VERSION) {
    state = null;
    heard = null;
    loading = null;
    return showProblem(theirs < VERSION ? APP_IS_OLD : TV_IS_OLD);
  }
  // A new room starts its revisions again, so only ignore older ones from the same room.
  if (state && msg.rev < lastRev && msg.joinUrl === state.joinUrl) return;
  lastRev = msg.rev;
  msg.clockOffset = msg.now - Date.now();
  state = msg;
  sounds.enable(msg.sounds !== false);
  music.enable((msg.music ?? msg.sounds) !== false);
  if (state.room.phase === 'game') {
    renderGame();
  } else if (state.room.phase === 'rules') {
    renderRules();
  } else {
    // Someone new, unless this page has only just opened and everyone is.
    if (heard && someoneNew()) sounds.play('join');
    if (heard && state.room.phase === 'setup' && heard.room.game !== state.room.game) {
      sounds.play('pick');
      if (state.sounds !== false) music.dip();
    }
    heard = state;
    due.forEach(clearTimeout);
    lobbyMusic();
    if (state.room.phase === 'setup') fetchAhead(state.room); else fetched = null;
    renderRoom();
  }
}

/** Nothing more to hear until there's something to show. */
function hush() {
  due.forEach(clearTimeout);
  leaveLobbyMusic();
  music.play(null);
}

/** Something else decides what plays from here. */
function leaveLobbyMusic() {
  clearTimeout(lobbyStart);
  clearTimeout(lobbyQuiet);
  lobbyWas = '';
}

/** Plays while people are turning up, and while they talk over a result. Anything they do there keeps it going. */
function lobbyMusic(after = 0) {
  const { room } = state;
  const is = JSON.stringify([state.music, room.phase, room.game, room.round, room.players.map((p) => [p.id, p.connected, p.playing])]);
  if (is === lobbyWas) return;
  leaveLobbyMusic();
  lobbyWas = is;
  lobbyQuiet = setTimeout(() => music.play(null), LOBBY_MUSIC_MS);
  if (!after) return music.play({ tune: lobbyTune });
  music.prepare({ tune: lobbyTune });
  lobbyStart = setTimeout(() => music.play({ tune: lobbyTune, fade: 2 }), after);
}

/**
 * What the player gets has to come through this page, so if it's too busy to pass any on there's a gap in the music.
 * Wait for this before anything big. Play what goes with that first, or it'll be late.
 */
function brace() {
  sounds.brace();
  return new Promise((done) => setTimeout(done, BRACE_MS));
}

const beforeGame = () => ['setup', 'rules'].includes(state?.room.phase);

/** Gets everything the picked game needs, while the host's still setting it up. */
async function fetchAhead({ game: id }) {
  if (fetched !== id) {
    fetched = id;
    await brace();
    if (!beforeGame() || state.room.game !== id) return;
    getReady(id, 'tv');
  }
  makeAhead(state.room);
}

/** An old Chromecast takes ten seconds or more to make a tune, so it starts as soon as it's known which one. */
async function makeAhead({ game: id, options }) {
  const tune = await import(`../games/${id}/tune.js`).catch(() => null);
  if (tune && beforeGame() && state.room.game === id) music.prepare({ tune: tune.default, time: options?.time * 1000 });
}

/** What the game wants playing. Returns the sounds it makes a second time over: it starts and ends with the clock. */
function gameMusic(now) {
  const { module } = game;
  const finished = music.finished();
  if (now?.over) {
    // Only the first time: after that it's the join screen's tune that's playing.
    if (!lobbyWas) music.play(null);
    lobbyMusic(RESULT_MS);
    return [finished && 'end'];
  }
  leaveLobbyMusic();
  let wants = now && module.music?.(now);
  if (wants?.on && !wants.until) {
    const deadline = module.tickTo?.(now);
    const clear = deadline ? deadline - MAKE_WAY_MS - hostNow(state) : Infinity;
    if (clear <= 0) wants = { ...wants, on: false };
    else due.push(setTimeout(() => music.play(null), deadline ? clear : GAME_MUSIC_MS));
  }
  if (wants && !wants.on) music.prepare(wants);
  // Times come from the host's clock, and it plays by this one.
  music.play(wants?.on ? { ...wants, until: wants.until && wants.until - state.clockOffset } : null);
  return [music.counting() && 'start', finished && 'end'];
}

/** True if somebody has joined since the last sounds. */
const someoneNew = () => state.room.players.some((p) => !heard.room.players.some((q) => q.id === p.id));

/** Plays whatever the game says the latest change deserves, and lines up what comes with time. */
function gameSounds() {
  const { public: now } = state;
  const { module } = game;
  due.forEach(clearTimeout);
  due = [];
  const covered = gameMusic(now);
  // The first look at a game that was already going isn't news.
  if (heard && now) {
    // Going again straight from the result is a new game, not the next move in the old one.
    const same = heard.room.phase === 'game' && heard.room.round === state.room.round;
    const was = same ? heard.public : null;
    const news = module.sounds?.(was, now) || [];
    // The clock's going again, unless it was only something to watch.
    if (same && Boolean(heard.room.paused) !== Boolean(state.room.paused) && !now.over) {
      news.push([!state.room.paused && module.tickTo?.(now) ? 'start' : 'play']);
    }
    for (const [name, after] of news) {
      if (covered.includes(name)) continue;
      sounds.play(name, after);
      // It means stop, so it has to be heard.
      if (name === 'wrong' && state.sounds !== false) music.dip();
    }
    // Joining only shows during a game while the code is up.
    if (invited && someoneNew()) sounds.play('join');
  }
  heard = state;

  if (!now) return;
  const deadline = module.tickTo?.(now);
  const cues = [...(module.cues?.(now) || [])];
  for (let left = TICKS; deadline && left > 0; left--) cues.push(['tick', deadline - left * 1000]);
  for (const [name, at] of cues) {
    const wait = at - hostNow(state);
    const key = `${name}:${at}`;
    // One that's only just due may have been cleared by this very update, so it still gets to play.
    if (wait < -LATE_MS || played.has(key)) continue;
    // Handed over a little early, or it'd be heard late.
    due.push(setTimeout(() => {
      played.add(key);
      // Music that ends with the clock ticks already, in its own time.
      if (name !== 'tick' || !music.counting()) sounds.play(name, Math.max(0, at - hostNow(state)) / 1000);
    }, wait - sounds.ahead * 1000));
  }
}

function unmountGame() {
  explained = null;
  game?.view?.unmount?.();
  game = null;
  played.clear();
  stage.replaceChildren();
}

/** Only redrawn when the address changes. */
function drawCode(el, url) {
  if ((el.dataset.url || '') === (url || '')) return;
  el.dataset.url = url || '';
  if (!url) return el.replaceChildren();
  const code = qrcode(0, 'M');
  code.addData(url);
  code.make();
  el.innerHTML = code.createSvgTag({ cellSize: 8, margin: 0, scalable: true });
}

/**
 * The join code beside a game, for people who turn up late, and who has used it. On its way out
 * it keeps what it said.
 */
function renderInvite(up) {
  invite.classList.toggle('up', Boolean(up));
  if (!up) {
    invited = null;
    return;
  }
  const { room } = state;
  if (!invited) {
    invited = new Set(room.players.map((p) => p.id));
    inviteArrived.replaceChildren();
  }
  drawCode(inviteCode, state.joinUrl);
  inviteNote.textContent = `${lateNote()}\nMake sure you're on the same Wi-Fi`;
  for (const p of room.players) {
    if (invited.has(p.id)) continue;
    invited.add(p.id);
    inviteArrived.prepend(h(`div.chip.seat-${p.colour}`, h('span.dot'), h('span', `${p.name} is in`)));
  }
}

/** What someone gets for joining now. */
function lateNote() {
  const { room } = state;
  const { name, max } = room.games.find((g) => g.id === room.game);
  if (room.players.filter((p) => p.playing || p.next).length >= max) return `${name} is full, but you can watch`;
  return state.public?.over ? 'You can play in the next game' : 'Watch this game, then play in the next';
}

/**
 * Chips are kept between updates, and only moved if they're out of place: putting one back in the
 * page, even where it already was, would play its entrance again.
 */
function renderChips(players, choosing) {
  for (const [id, chip] of chips) {
    if (!players.some((p) => p.id === id)) { chip.remove(); chips.delete(id); }
  }
  players.forEach((p, i) => {
    let chip = chips.get(p.id);
    if (!chip) {
      chip = h('div.chip', h('span.dot'), h('span.name'), h('span.won'));
      chips.set(p.id, chip);
    }
    chip.className = `chip seat-${p.colour}${p.connected ? '' : ' away'}${choosing && p.playing === false ? ' watching' : ''}`;
    chip.children[1].textContent = p.name;
    fill(chip.lastChild, winsTag(p));
    if (lobbyPlayers.children[i] !== chip) lobbyPlayers.insertBefore(chip, lobbyPlayers.children[i] || null);
  });
}

/** Before a game: the join code, who's here, and what's coming up once the host picks. */
function renderRoom() {
  unmountGame();
  const { room, joinUrl } = state;
  drawCode(qr, joinUrl);
  qrCard.classList.toggle('empty', !joinUrl);
  const picked = room.games.find((g) => g.id === room.game);
  const host = room.players.find((p) => p.host);
  lobbyTitle.textContent = joinUrl ? 'Scan to join' : 'Waiting for Wi-Fi';
  lobbyHint.textContent = joinUrl
    ? "Make sure you're on the same Wi-Fi"
    : "Connect the host's phone to Wi-Fi so others can join";
  lobbyLast.textContent = lastGameLine(room);
  const next = picked
    ? `Up next: ${picked.name}`
    : room.players.length ? `${host ? host.name : 'The host'} is choosing a game` : '';
  // Only redrawn when it changes, so the icon doesn't blink each time someone joins.
  if (lobbyNext.textContent !== next) {
    lobbyNext.replaceChildren(...(picked ? [picture('canvas', `../games/${picked.id}/icon.svg`)] : []), h('span', next));
  }
  // Who's in and who's sitting out only means something once a game is picked.
  renderChips(room.players, room.phase === 'setup');
  show('lobby');
}

/** What the rules depend on, so they aren't drawn again whenever somebody's phone drops. */
const rulesKey = ({ room }) => JSON.stringify([room.game, room.options, room.teams, room.players.filter((p) => p.playing).map((p) => [p.name, p.colour])]);

/** How the game goes, for anyone it's new to. It's quiet, as people are reading, and stays until the host says. */
async function renderRules() {
  const key = rulesKey(state);
  const arriving = heard?.room.phase !== 'rules';
  if (heard && arriving) sounds.play('play');
  if (heard && invited && someoneNew()) sounds.play('join');
  heard = state;
  if (arriving) hush();
  // Whoever opened the TV page just now hasn't had the setup screen to fetch things on.
  fetchAhead(state.room);
  if (explained === key) return show('game');
  unmountGame();
  loading = null;
  explained = key;
  const { room } = state;
  const about = await fetchRules(room.game);
  await brace();
  if (explained !== key || state?.room.phase !== 'rules') return;
  if (!about) return showProblem(TV_IS_OLD);
  stage.replaceChildren(rulesPage(about.rules(room), about.example(room.players.filter((p) => p.playing))));
  show('game');
}

/** The game on now. Changes when the same game is played again, so each one starts clean. */
const gameKey = () => `${state.room.game}:${state.room.round}`;

function renderGame() {
  const id = state.room.game;
  const key = gameKey();
  if (loading === key) return;
  if (game && game.key === key) {
    show('game');
    game.view.update(state);
    return gameSounds();
  }
  unmountGame();
  loading = key;
  /** Another game may have been started since, or this one stopped. */
  const wanted = () => {
    if (loading !== key) return false;
    if (state?.room.phase === 'game' && gameKey() === key) return true;
    loading = null;
    return false;
  };
  import(`../games/${id}/tv.js`).then(async (module) => {
    if (!wanted()) return;
    game = { key, view: null, module };
    gameSounds();
    await brace();
    if (!wanted()) return;
    loading = null;
    game.view = module.mount(stage);
    show('game');
    game.view.update(state);
    if (heard !== state) gameSounds();
  }).catch((e) => {
    console.error(e);
    if (game?.key === key && !game.view) game = null;
    if (loading !== key) return;
    loading = null;
    // Most likely a game this page doesn't have yet, from an app that's newer than it.
    if (state?.room.phase === 'game' && gameKey() === key) showProblem(TV_IS_OLD);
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
