// Everything on one page, for trying a feature out: the TV, the host's phone and some guests,
// all in the same room, with every message between them and the server underneath.
//
//   /dev/?seats=2,3,4&size=small     which guests to open (as in the guest address's &p=) and
//                                    how big the phones are
//
// The screens are the real pages in frames. The log comes from the server (DevTools.kt), so
// real phones in the room show up in it too.

import { fill, h } from '../shared/client.js';

/** What a page gets on a phone, without the browser's own bars. */
const SIZES = {
  small: { label: 'Small', w: 360, h: 560 },
  usual: { label: 'Usual', w: 390, h: 700 },
  tall: { label: 'Tall', w: 412, h: 840 },
};
const TV = { w: 1280, h: 720 };
const GUEST_NAMES = ['Gus', 'Gwen', 'Gil', 'Greta', 'Gabe', 'Gina', 'Glen'];
const CAST_LIMIT = 64 * 1024; // the most one Cast message can hold
const MAX_ROWS = 400;
const GAP = 16;
const BAR = 34;

const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const phonesEl = $('phones');
const rowsEl = $('rows');

let size = SIZES[params.get('size')] ? params.get('size') : 'usual';
let seats = (params.get('seats') ?? '2,3').split(',').map(Number)
  .filter((p, i, all) => p >= 2 && p <= GUEST_NAMES.length + 1 && all.indexOf(p) === i);

let socket = null;
let hello = null;      // the addresses for this room
let tv = null;
let phones = [];       // { p, el, frame, view, offline }, the host first with p 1
let queue = [];        // guests to open once whoever's before them is in
let players = [];      // as the TV last heard
let codeUp = false;    // whether the join code is over the game
let kept = {};         // { room, seats: { p: secret } }, which the server holds on to

// --- Screens ---

function makeScreen(title, url, { w, h: height }, ...controls) {
  const frame = h('iframe', { src: url, title });
  const view = h('div.view', frame);
  const dot = h('span.dot');
  const name = h('span.name', title);
  const el = h('section.screen', { 'aria-label': title },
    h('div.bar', dot, name, ...controls, h('a', { href: url, target: '_blank', title: 'Open in its own tab' }, 'Open')),
    view);
  return { el, frame, view, dot, name, title, w, h: height };
}

function openPhone(p) {
  const host = p === 1;
  const url = host ? `${hello.host}&name=Host` : `${hello.join}&p=${p}&name=${GUEST_NAMES[p - 2]}`;
  const cut = h('button', { type: 'button', onclick: () => setOffline(phone, !phone.offline) }, 'Go offline');
  const phone = {
    p,
    offline: false,
    cut,
    ...makeScreen(host ? 'Host' : `Guest ${p}`, url, SIZES[size], cut,
      !host && h('button', { type: 'button', onclick: () => removeGuest(phone) }, 'Remove')),
  };
  phones.push(phone);
  phonesEl.append(phone.el);
}

const hooks = (phone) => phone.frame.contentWindow?.castgameDev;

function setOffline(phone, offline) {
  if (!hooks(phone)) return;
  phone.offline = offline;
  hooks(phone).setOffline(offline);
  phone.cut.textContent = offline ? 'Go online' : 'Go offline';
  phone.el.classList.toggle('offline', offline);
}

/** Leaves the room properly. In a game the room says no, and that phone shows why. */
function removeGuest(phone) {
  if (phone.offline) setOffline(phone, false);
  const id = hooks(phone)?.id;
  if (id && players.some((p) => p.id === id)) hooks(phone).send({ t: 'leave' });
  else closePhone(phone);
}

const roomToken = () => new URL(hello.join, location.href).searchParams.get('r');
const seatKey = (p) => `castgame:${roomToken()}:${p}`;

/**
 * Gives each guest their old seat back. Their page looks for it in localStorage, which is empty
 * in another browser or on another port, and they'd join a second time as someone new.
 */
function restoreSeats() {
  kept = hello.seats?.room === roomToken() ? hello.seats : { room: roomToken(), seats: {} };
  for (const [p, secret] of Object.entries(kept.seats)) {
    localStorage.setItem(seatKey(p), JSON.stringify({ secret }));
  }
}

function keepSeats() {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ t: 'keep', seats: kept }));
}

/** Called by a phone's page (hooks.js) when it gets its seat. The host has no p, and has the host key. */
window.castgameSeated = (p, secret) => {
  if (!p || kept.seats[p] === secret) return;
  kept.seats[p] = secret;
  keepSeats();
};

function closePhone(phone) {
  phones = phones.filter((other) => other !== phone);
  phone.el.remove();
  // Or the next guest in this seat would try to come back as the one who left.
  localStorage.removeItem(seatKey(phone.p));
  delete kept.seats[phone.p];
  keepSeats();
  seats = seats.filter((p) => p !== phone.p);
  remember();
  layout();
}

function openRoom() {
  phones = [];
  players = [];
  restoreSeats();
  tv = makeScreen('TV', hello.tv, TV);
  $('tv').replaceChildren(tv.el);
  phonesEl.replaceChildren();
  // One at a time, so seats and colours come out the same every time.
  queue = [...seats];
  openPhone(1);
  layout();
}

/** Names and colours come from the room, which is what everyone else sees. */
function label() {
  for (const phone of phones) {
    const player = players.find((p) => p.id === hooks(phone)?.id);
    phone.dot.className = `dot${player ? ` seat-${player.colour}` : ''}`;
    fill(phone.name, player ? player.name : phone.title, player && player.name !== phone.title && h('small', ` ${phone.title}`));
  }
  $('add').disabled = phones.length > GUEST_NAMES.length || players.length >= GUEST_NAMES.length + 1;
}

function remember() {
  params.set('seats', seats.join(','));
  params.set('size', size);
  history.replaceState(null, '', `?${params.toString().replace(/%2C/g, ',')}`);
}

/** Phones as big as they'll go in at most 62% of the width; the TV and the log get the rest. */
function layout() {
  if (!tv) return;
  const main = document.querySelector('main');
  const W = main.clientWidth - 32;
  const H = main.clientHeight - 28;
  const phone = SIZES[size];
  const n = phones.length + queue.length;
  let best = { scale: 0 };
  for (let rows = 1; rows <= n; rows++) {
    const cols = Math.ceil(n / rows);
    const scale = Math.min(1,
      ((H - (rows - 1) * GAP) / rows - BAR) / phone.h,
      (W * 0.62 - (cols - 1) * GAP) / cols / phone.w);
    if (scale > best.scale) best = { scale, cols };
  }
  const phonesWidth = best.cols * Math.floor(phone.w * best.scale) + (best.cols - 1) * GAP;
  phonesEl.style.flex = `0 0 ${phonesWidth + 1}px`;
  phones.forEach((p) => fit(p, phone, best.scale));
  const tvWidth = Math.min(W - phonesWidth - 21, ((H * 0.6) * TV.w) / TV.h);
  $('left').style.flex = '1';
  fit(tv, TV, tvWidth / TV.w);
}

function fit(screen, { w, h: height }, scale) {
  Object.assign(screen.frame.style, { width: `${w}px`, height: `${height}px`, transform: `scale(${scale})` });
  const width = Math.floor(w * scale);
  Object.assign(screen.view.style, { width: `${width}px`, height: `${Math.floor(height * scale)}px` });
  screen.el.style.width = `${width}px`;
}

// --- Messages ---

const last = new Map();  // who -> the last state they were sent, to say what changed
let lastUpdate = null;

const nameOf = (who) => (who === 'tv' ? 'TV' : players.find((p) => p.id === who)?.name || 'Someone new');
const colourOf = (who) => players.find((p) => p.id === who)?.colour;

function onMessage({ at, in: inbound, who, text }) {
  const msg = JSON.parse(text);
  if (msg.t === 'state') return onState(at, who, msg, text);
  if (inbound) {
    const { t, name, ...rest } = msg;
    if (t === 'join') return addRow({ at, who: name || nameOf(who), what: 'joins', msg });
    return addRow({ at, who: nameOf(who), colour: colourOf(who), what: describe(t, msg, rest), msg });
  }
  if (msg.t === 'refused') {
    const phone = who && phones.find((p) => hooks(p)?.id === who);
    if (phone) closePhone(phone);
  }
  if (msg.t === 'joined') {
    if (queue.length) {
      openPhone(queue.shift());
      layout();
    }
    return;   // the join above it, and the update that follows, already say so
  }
  const what = { error: msg.message, refused: msg.reason, stopped: msg.reason }[msg.t] || msg.t;
  addRow({ at, who: nameOf(who), colour: colourOf(who), what: `← ${what}`, msg, problem: msg.t === 'error' || msg.t === 'refused' });
}

/** {t:"act", a:{...}} -> act {"type":"pass"}. */
function describe(t, msg, rest) {
  const body = t === 'act' ? msg.a : rest;
  return `→ ${t}${Object.keys(body || {}).length ? ` ${JSON.stringify(body)}` : ''}`;
}

/** Everyone hears about each change, so one change is one row however many it went to. */
function onState(at, who, msg, text) {
  if (who === 'tv') {
    players = msg.room.players;
    codeUp = msg.showCode;
    $('code').textContent = codeUp ? 'Hide the code' : 'Show the code';
    $('code').disabled = !['rules', 'game'].includes(msg.room.phase);
    label();
  }
  const changes = changed(last.get(who), msg, who);
  last.set(who, msg);
  if (lastUpdate?.rev !== msg.rev || lastUpdate.sent.has(who)) {
    lastUpdate = addRow({ at, who: 'Update', what: '', update: true });
    Object.assign(lastUpdate, { rev: msg.rev, sent: new Map(), changes: new Set() });
  }
  const row = lastUpdate;
  row.sent.set(who, msg);
  changes.forEach((c) => row.changes.add(c));
  row.what.textContent = `${msg.rev}: ${[...row.changes].join(', ') || 'nothing new'}`;
  row.what.title = row.what.textContent;
  if (who === 'tv') {
    const bytes = new Blob([text]).size;
    row.size.textContent = `TV ${(bytes / 1024).toFixed(1)} KB`;
    row.size.classList.toggle('over', bytes > CAST_LIMIT);
    row.size.title = bytes > CAST_LIMIT ? 'Too big for a Cast message' : '';
  }
  if (row.open) row.draw();
}

/** Which parts of a state differ from the one before, like "public.turn". */
function changed(before, after, who) {
  if (!before) return ['first state'];
  const found = [];
  for (const part of ['room', 'public', 'private', 'showCode', 'music', 'sounds']) {
    const a = before[part];
    const b = after[part];
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    const prefix = part === 'private' ? `${nameOf(who)}'s private` : part;
    if (!a || !b) { found.push(prefix); continue; }
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) found.push(`${prefix}.${key}`);
    }
  }
  return found;
}

function addRow({ at, who, colour, what, msg, problem, update }) {
  const atEnd = rowsEl.scrollHeight - rowsEl.scrollTop - rowsEl.clientHeight < 30;
  const row = {
    open: false,
    what: h('span.what', { title: what }, what),
    size: h('span.size'),
    detail: h('div.detail', { hidden: true }),
    shown: null,   // whose copy of an update is open
  };
  row.draw = () => {
    const to = row.sent && [...row.sent.keys()];
    if (to && !row.shown) row.shown = to.includes('tv') ? 'tv' : to[0];
    fill(row.detail,
      to && h('div.to', to.map((id) => h('button', {
        type: 'button', 'aria-pressed': String(id === row.shown),
        onclick: () => { row.shown = id; row.draw(); },
      }, nameOf(id)))),
      h('pre', JSON.stringify(to ? row.sent.get(row.shown) : msg, null, 2)));
  };
  const button = h('button.row', {
    type: 'button',
    'aria-expanded': 'false',
    onclick: () => {
      row.open = !row.open;
      button.setAttribute('aria-expanded', String(row.open));
      row.detail.hidden = !row.open;
      if (!row.open) return;
      row.draw();
      button.scrollIntoView({ block: 'start' });
    },
  },
  h('time', new Date(at).toLocaleTimeString('en-GB')),
  h(`span.dot${colour == null ? '' : `.seat-${colour}`}`),
  h('span.who', who), row.what, row.size);
  rowsEl.append(h(`li${problem ? '.problem' : ''}${update ? '.update' : ''}`, button, row.detail));
  while (rowsEl.children.length > MAX_ROWS) rowsEl.firstChild.remove();
  // Follow along, unless someone has scrolled up to read.
  if (atEnd) rowsEl.scrollTop = rowsEl.scrollHeight;
  return row;
}

// --- Connection ---

function say(text, old = false) {
  $('status').textContent = text;
  $('status').classList.toggle('old', old);
}

function follow() {
  socket = new WebSocket(`ws://${location.host}/ws-dev`);
  let answered = false;
  socket.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.t === 'msg') return onMessage(msg);
    if (msg.t === 'old') {
      say('The code has changed since this server started. Restart it, or things may not work.', true);
      return;
    }
    answered = true;
    say('');
    $('fresh').disabled = false;
    // Same room after a restart: the screens find their own way back.
    const same = hello?.join === msg.join;
    hello = msg;
    if (!same) {
      last.clear();
      lastUpdate = null;
      openRoom();
    }
  };
  socket.onclose = (event) => {
    if (event.code === 1008) {
      say('This page only works on the computer running the server.');
      return;
    }
    if (answered || !hello) say('Waiting for the server…');
    setTimeout(follow, 500);
  };
}

$('size').append(...Object.entries(SIZES).map(([key, s]) =>
  h('option', { value: key, selected: key === size }, `${s.label} (${s.w} × ${s.h})`)));
$('size').onchange = (e) => { size = e.target.value; remember(); layout(); };
$('add').onclick = () => {
  const p = GUEST_NAMES.map((_, i) => i + 2).find((n) => !phones.some((phone) => phone.p === n));
  if (!p || !hello) return;
  seats.push(p);
  remember();
  openPhone(p);
  layout();
};
$('fresh').onclick = () => {
  if (socket?.readyState !== WebSocket.OPEN) return;
  $('fresh').disabled = true;
  socket.send('{"t":"fresh"}');
};
// The app's invite sheet does this on a real host's phone.
$('code').onclick = () => {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ t: 'code', on: !codeUp }));
};
$('updates').onchange = (e) => {
  rowsEl.classList.toggle('no-updates', !e.target.checked);
  rowsEl.scrollTop = rowsEl.scrollHeight;
};
$('clear').onclick = () => { rowsEl.replaceChildren(); lastUpdate = null; };
window.addEventListener('resize', layout);
follow();
