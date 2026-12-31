// Connection to the room server on the host's phone.
//
// Out: {t:"join", name, secret, host} first, then room messages ({t:"start"}, {t:"act", a}, ...),
//      and {t:"ping"} now and then, which gets {t:"pong"}.
// In:  {t:"joined", id, secret}, {t:"state", rev, now, you, room, public, private},
//      {t:"error", message}, {t:"refused", reason},
//      {t:"stopped", reason}.
// See GameServer.kt for the full list.

const RETRY_MS = [300, 700, 1500, 3000];
const WAITING_RETRY_MS = 5000; // the app has closed, and may be a while
const CONNECT_MS = 5000;       // to a phone on the same Wi-Fi it's usually instant
const QUIET_MS = 4000;         // with nothing from the host for this long, it asks if they're still there
const ANSWER_MS = 5000;        // and this is how long they get to answer

/**
 * Joins the room in this page's URL (?r=<token>, plus &h=<key> on the host's own device) and
 * keeps the connection alive. The seat's secret lives in localStorage, so a reload or a
 * dropped connection gets the same seat back.
 *
 * handlers: onState(state), onStatus('connecting' | 'online' | 'offline'), onError(message),
 *           onRefused(reason) for good, onStopped(reason) until the host comes back,
 *           onBlocked() when pages load but the connection won't open, even after a reload. It keeps trying
 */
export function connect(handlers) {
  const params = new URLSearchParams(location.search);
  const token = params.get('r');
  // ?p=2 gives a second seat in the same browser, for trying things out on one machine.
  const storageKey = `castgame:${token}:${params.get('p') || ''}`;
  let socket = null;
  let attempts = 0;
  let stopped = false;
  let waiting = false; // the app has closed; quietly keep trying in case the host carries on
  let lastRev = -1;
  let name = '';
  let retryTimer = 0;
  let connectTimer = 0;
  let checkTimer = 0;
  // Set when the page reloads itself to get connected, until it is.
  const reloadKey = `${storageKey}:reloaded`;

  const saved = () => {
    try { return JSON.parse(localStorage.getItem(storageKey)) || {}; } catch { return {}; }
  };

  const reloaded = () => {
    try { return Boolean(sessionStorage.getItem(reloadKey)); } catch { return false; }
  };

  /**
   * Safari on an iPhone can leave a socket connecting for good, without an error, and every one after it
   * (bugs.webkit.org/show_bug.cgi?id=308073). Only loading the page again clears it. A host who's out of
   * reach looks the same from here, and then a reload would lose the page, so it checks the host still answers.
   */
  async function unstick() {
    try {
      if (!(await fetch(location.href, { cache: 'no-store' })).ok) return;
    } catch { return; }
    if (stopped || socket?.readyState === WebSocket.OPEN) return;
    if (reloaded()) return handlers.onBlocked?.();
    // Without a note of it, it could go round for ever.
    try { sessionStorage.setItem(reloadKey, '1'); } catch { return handlers.onBlocked?.(); }
    location.reload();
  }

  function lost() {
    if (waiting) {
      retryTimer = setTimeout(open, WAITING_RETRY_MS);
      return;
    }
    const wait = RETRY_MS[Math.min(attempts, RETRY_MS.length - 1)];
    attempts++;
    handlers.onStatus?.('offline');
    retryTimer = setTimeout(open, wait);
  }

  /** Lets go of a socket that isn't getting anywhere, and starts another. Its own word that it's closed may never come. */
  function giveUp(mine) {
    socket = null;
    mine.close();
    lost();
  }

  /**
   * A phone that drops off the Wi-Fi for a moment can come back with a socket that says it's open and goes nowhere:
   * the clock still runs down, and every tap is lost without a word. So the host always has to answer.
   */
  function expectAnswer(mine) {
    clearTimeout(checkTimer);
    checkTimer = setTimeout(() => { if (socket === mine) giveUp(mine); }, ANSWER_MS);
  }

  function check(mine) {
    if (socket !== mine) return;
    mine.send(JSON.stringify({ t: 'ping' }));
    expectAnswer(mine);
  }

  function open() {
    if (stopped) return;
    clearTimeout(retryTimer);
    clearTimeout(connectTimer);
    clearTimeout(checkTimer);
    handlers.onStatus?.(attempts === 0 || waiting ? 'connecting' : 'offline');
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    const mine = new WebSocket(`${scheme}://${location.host}/ws?r=${encodeURIComponent(token || '')}`);
    socket = mine;
    // Only the newest socket counts. An old one that's slow to die mustn't start a second
    // reconnect loop or draw stale state.
    const current = () => socket === mine;
    connectTimer = setTimeout(() => {
      if (!current() || mine.readyState !== WebSocket.CONNECTING) return;
      giveUp(mine);
      unstick();
    }, CONNECT_MS);
    mine.onopen = () => {
      if (!current()) return mine.close();
      clearTimeout(connectTimer);
      mine.send(JSON.stringify({ t: 'join', name, secret: saved().secret || null, host: params.get('h') }));
      expectAnswer(mine);
    };
    mine.onmessage = (event) => {
      if (!current()) return;
      // Whatever it is, they're there.
      clearTimeout(checkTimer);
      checkTimer = setTimeout(() => check(mine), QUIET_MS);
      const msg = JSON.parse(event.data);
      switch (msg.t) {
        case 'joined':
          attempts = 0;
          waiting = false;
          lastRev = -1;
          try { localStorage.setItem(storageKey, JSON.stringify({ secret: msg.secret })); } catch { /* private mode */ }
          try { sessionStorage.removeItem(reloadKey); } catch { /* private mode */ }
          handlers.onStatus?.('online');
          break;
        case 'state':
          if (msg.rev < lastRev) break;
          lastRev = msg.rev;
          // How far this device's clock is from the host's, for countdowns.
          msg.clockOffset = msg.now - Date.now();
          handlers.onState?.(msg);
          break;
        case 'error':
          handlers.onError?.(msg.message);
          break;
        case 'stopped':
          waiting = true;
          handlers.onStopped?.(msg.reason);
          break;
        case 'refused':
          stopped = true;
          handlers.onRefused?.(msg.reason);
          break;
      }
    };
    mine.onclose = () => {
      if (!current()) return;
      clearTimeout(checkTimer);
      if (stopped) return;
      clearTimeout(connectTimer);
      lost();
    };
  }

  // Phones suspend sockets in the background; come straight back when the page is shown again. One that says it's
  // still open may not be.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !socket || stopped) return;
    if (socket.readyState === WebSocket.OPEN) return check(socket);
    if (socket.readyState !== WebSocket.CONNECTING) {
      attempts = 0;
      open();
    }
  });

  return {
    /** True if this browser already has a seat in this room. */
    hasSeat: () => Boolean(saved().secret),
    hasRoom: () => Boolean(token),
    /** True if the page reloaded itself part-way through joining, so nobody should have to tap Join again. */
    wasJoining: reloaded,
    /** Starts connecting. playerName is only used the first time a seat is taken. */
    start(playerName) {
      name = playerName || '';
      open();
    },
    /** False if it couldn't be sent; onError has been told why. */
    send(msg) {
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(msg));
        return true;
      }
      handlers.onError?.('Not connected. Trying again…');
      return false;
    },
  };
}

/** Tiny DOM helper: h('div.card', {onclick}, child, 'text'). */
export function h(spec, ...rest) {
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const item of rest.flat()) {
    if (item == null || item === false) continue;
    if (typeof item === 'object' && !(item instanceof Node)) {
      for (const [key, value] of Object.entries(item)) {
        if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
        else if (value === true) el.setAttribute(key, '');
        else if (value !== false && value != null) el.setAttribute(key, value);
      }
    } else {
      el.append(item);
    }
  }
  return el;
}

/** The time by the host's clock, which is what everything in a game goes by. */
export const hostNow = (state) => Date.now() + state.clockOffset;

/** Seconds left until a host-clock deadline, never negative. */
export function secondsLeft(deadline, clockOffset) {
  return Math.max(0, Math.ceil((deadline - (Date.now() + clockOffset)) / 1000));
}

/** 75 -> "1:15". */
export function formatTime(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Replaces el's children, skipping empty ones. replaceChildren would print null as "null". */
export function fill(el, ...children) {
  el.replaceChildren(...children.flat().filter((c) => c != null && c !== false && c !== ''));
}
