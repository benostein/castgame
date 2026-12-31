// A room to test in: a dev server of its own, and its page with the TV and every phone on it, in Chrome.

import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = fileURLToPath(new URL('../../', import.meta.url));
const shots = fileURLToPath(new URL('./shots/', import.meta.url));
const SERVER = join(root, 'server/build/install/server/bin/server');

/**
 * Starts a server with an empty room and gives back the address of its dev page. The port is a random one:
 * a dev page left open on a usual one would bring its own guests to the room. If something else takes it
 * first, it has another go.
 */
async function serve(tries = 5) {
  const dir = mkdtempSync(join(tmpdir(), 'castgame-'));
  const port = 20_000 + Math.floor(Math.random() * 20_000);
  const server = spawn(SERVER, { cwd: root, env: { ...process.env, CASTGAME_DEV_DIR: dir, CASTGAME_DEV_PORT: port } });
  const stop = () => { server.kill(); rmSync(dir, { recursive: true, force: true }); };
  const starts = new Promise((done, fail) => {
    let out = '';
    const read = (chunk) => {
      out += chunk;
      const address = out.match(/All:\s+(\S+)/)?.[1];
      if (address) done(address);
    };
    server.stdout.on('data', read);
    server.stderr.on('data', read);
    server.on('error', fail);
    server.on('close', () => fail(new Error(`The dev server stopped. Has it been built?\n${out}`)));
  });
  let url;
  try {
    url = await starts;
  } catch (e) {
    stop();
    if (tries > 1 && /Address already in use/.test(e.message)) return serve(tries - 1);
    throw e;
  }
  return { url, stop };
}

/** Runs in every frame before its page does. The app is only around the host's. */
function standInForApp(status) {
  if (window.frameElement?.title !== 'Host') return;
  const asked = [];
  const ask = (what) => () => { asked.push(what); };
  window.castgameApp = {
    status: () => JSON.stringify(status),
    ready: ask('ready'), cast: ask('cast'), sound: ask('sound'), stopCasting: ask('stopCasting'), invite: ask('invite'), about: ask('about'), stop: ask('stop'),
  };
  /** What the page has asked the app for, and a way to change what the app says. */
  window.standIn = { asked, set(change) { Object.assign(status, change); window.castgameAppChanged(); } };
}

/**
 * Runs in every frame before its page does. Keeps a note of the music that's heard: when it starts, whether that's
 * part-way in, and when it's cut short. The desk only says so once the player's going. And says so if there's ever
 * more than one player, or one that's left with something in it: it makes no odds here, but it spoils the sound on a
 * Chromecast, or silences it.
 */
function listenIn() {
  window.heard = [];
  window.Worker = class extends window.Worker {
    constructor(...args) {
      super(...args);
      this.addEventListener('message', ({ data }) => {
        if (data.t === 'began') window.heard.push({ from: Date.now(), joined: data.joined });
        if (data.t === 'cut') window.heard.push({ cut: true });
      });
    }
  };
  const players = [];
  window.Audio = class extends window.Audio {
    constructor(...args) {
      super(...args);
      players.push(this);
      if (players.length > 1) console.error('There should only be one player, as a Chromecast stops for each of the others');
    }
  };
  let told = false;
  setInterval(() => {
    const held = players.find((el) => el.paused && el.hasAttribute('src'));
    if (held && !told) console.error("A player is paused with something in it, which silences a Chromecast");
    told = Boolean(held);
  }, 50);
}

/**
 * Runs in every frame before its page does. `felt` is every touch a phone has had. Guest 2's is an iPhone, as far as
 * feel.js can tell, so every game gets played with switches over its buttons and under what's dragged.
 */
function feelIt() {
  window.felt = [];
  if (window.frameElement?.title !== 'Guest 2') {
    Navigator.prototype.vibrate = (pattern) => { window.felt.push([pattern].flat().join(' ')); return true; };
    return;
  }
  delete Navigator.prototype.vibrate;
  Object.defineProperty(navigator, 'platform', { value: 'MacIntel' });
  Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 });
  Object.defineProperty(HTMLInputElement.prototype, 'switch', { get() { return this.hasAttribute('switch'); } });
}

/**
 * Runs in the TV's page. Says what somebody on the sofa couldn't read: text that's too small, cut through
 * the middle or too near the edge. It doesn't mind how a game looks otherwise. `data-printed` lets
 * what's part of a board be small, like the points on a tile.
 */
function hardToRead() {
  const vh = window.innerHeight / 100;
  const vw = window.innerWidth / 100;
  const smallest = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tv-small'));
  const problems = new Set();
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node; (node = texts.nextNode());) {
    const text = node.data.trim();
    const el = node.parentElement;
    if (!text || el.closest('script, style')) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const box = range.getBoundingClientRect();
    if (!box.height || getComputedStyle(el).visibility === 'hidden') continue;
    // What's left of it once everything around it has cut off what doesn't fit.
    let [top, bottom, left, right] = [box.top, box.bottom, box.left, box.right];
    let faded = false;
    for (let at = el; at; at = at.parentElement) {
      const style = getComputedStyle(at);
      if (Number(style.opacity) < 0.1) faded = true;
      if (style.overflowY === 'visible' || at === document.body || at === document.documentElement) continue;
      const edge = at.getBoundingClientRect();
      [top, bottom] = [Math.max(top, edge.top), Math.min(bottom, edge.bottom)];
      [left, right] = [Math.max(left, edge.left), Math.min(right, edge.right)];
    }
    // Not there at all is fine: there wasn't room, and nobody can tell.
    if (faded || bottom - top < 1 || right - left < 1) continue;
    const size = parseFloat(getComputedStyle(el).fontSize) / vh;
    if (size < smallest - 0.05 && !el.closest('[data-printed]')) problems.add(`"${text}" is ${size.toFixed(1)}vh, under --tv-small`);
    if (bottom - top < box.height * 0.75) problems.add(`"${text}" is cut through`);
    // A letter doesn't fill the height of its line, so the line can go a little over.
    const spare = box.height * 0.2;
    if (left < 5 * vw - 1 || right > 95 * vw + 1 || top < 5 * vh - spare || bottom > 95 * vh + spare) problems.add(`"${text}" is too near the edge`);
  }
  return [...problems];
}

/**
 * Opens a room with the host and `guests` others. Everyone is known by their name: Host, Gus, Gwen...
 * Closes itself when the test ends, which fails if any page had an error.
 *
 * With `app`, the host's page is as it is inside the app, where nobody has typed a name yet, so the
 * host is "The host". It's a stand-in for PageBridge in MainActivity.kt, starting with that status.
 */
export async function openRoom(t, guests = 2, app = null) {
  const { url, stop } = await serve();
  t.after(stop);
  const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1700, height: 1250 } });
  page.setDefaultTimeout(10_000);
  await page.addInitScript(listenIn);
  await page.addInitScript(feelIt);
  if (app) await page.addInitScript(standInForApp, app);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    // The second is about Google's own Cast script, which the TV page loads.
    if (m.type() === 'error' && !/favicon/.test(m.location().url) && !/unload is not allowed/.test(m.text())) errors.push(m.text());
  });

  // Everything the server sends out, as the dev page's own log hears it.
  const latest = new Map();
  const heard = [];    // every message the server got
  page.on('websocket', (ws) => {
    if (!ws.url().endsWith('/ws-dev')) return;
    ws.on('framereceived', ({ payload }) => {
      const msg = JSON.parse(payload);
      if (msg.t !== 'msg') return;
      if (msg.in) return void heard.push(msg.text);
      const body = JSON.parse(msg.text);
      if (body.t === 'state') latest.set(msg.who, body);
    });
  });

  const seats = Array.from({ length: guests }, (_, i) => i + 2);
  await page.goto(`${url}?seats=${seats.join()}`);
  const frames = {};
  for (const title of ['TV', 'Host', ...seats.map((p) => `Guest ${p}`)]) {
    const el = await page.waitForSelector(`iframe[title="${title}"]`);
    frames[title] = await el.contentFrame();
    if (title !== 'TV') await frames[title].waitForFunction(() => window.castgameDev?.id);
  }

  const names = {};    // id -> name
  const phones = {};   // name -> their page
  await until(() => latest.get('tv')?.room.players.length === guests + 1, 'everyone to join');
  for (const [title, frame] of Object.entries(frames)) {
    if (title === 'TV') continue;
    const id = await frame.evaluate(() => window.castgameDev.id);
    names[id] = latest.get('tv').room.players.find((p) => p.id === id).name;
    phones[names[id]] = frame;
  }
  const idOf = (name) => Object.keys(names).find((id) => names[id] === name);

  /** Waits for something the host's phone or a page is about to do. */
  async function until(ready, what, ms = 10_000) {
    for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(50)) if (await ready()) return;
    throw new Error(`Waited ${ms / 1000}s for ${what}`);
  }

  return {
    page, phones, names, idOf, until,
    tv: frames.TV,
    sleep: (ms) => page.waitForTimeout(ms),
    /** What the TV was last told: { room, public }. */
    now: () => latest.get('tv'),
    /** Every touch this person's phone has had, as "30 40 30". Not Gus's, as his is an iPhone. */
    felt: (name) => phones[name].evaluate(() => window.felt),
    /** Buttons on Gus's phone that wouldn't tick. None once he's gone. */
    dead: async () => (phones.Gus?.isDetached() !== false ? [] : phones.Gus.evaluate(() => [...document.querySelectorAll('button:not([type="submit"])')]
      .filter((el) => el.querySelectorAll(':scope > .feel').length !== 1).map((el) => el.outerHTML))),
    /** What only this person was last told. */
    secret: (name) => latest.get(idOf(name)).private,
    /** Sends a message to the room as someone, then waits for word of what it changed, if anything. */
    async send(name, msg) {
      const newest = () => Math.max(...[...latest.values()].map((state) => state.rev));
      const rev = newest();
      const text = JSON.stringify(msg);
      const before = heard.length;
      await phones[name].evaluate((m) => window.castgameDev.send(m), msg);
      await until(() => heard.includes(text, before), `the server to get ${text}`);
      // Only the people who'd see a difference are told, the TV last, and there may not be one. A busy machine can
      // take a while over it, so where a test needs what's changed it's best to wait for that.
      for (let i = 0; i < 40 && newest() === rev; i++) await page.waitForTimeout(50);
      await page.waitForTimeout(50);
    },
    act(name, a) { return this.send(name, { t: 'act', a }); },
    /** The host moves everyone on. A skip in a phase's first second is taken to be for the last one. */
    async skip() {
      const { time, deadline } = this.now().public;
      if (deadline) await page.waitForTimeout(Math.max(0, deadline - time + 1100 - Date.now()));
      await this.send('Host', { t: 'skip' });
    },
    async pick(game, options) {
      await this.send('Host', { t: 'pick', game });
      if (options) await this.send('Host', { t: 'options', options });
    },
    /** Starts what's been picked, by way of how it goes if that's new to anyone. */
    async start(host = phones.Host) {
      await host.getByRole('button', { name: /^Start / }).click();
      await until(() => latest.get('tv').room.phase !== 'setup', 'the game to start');
      if (latest.get('tv').room.phase === 'rules') {
        await page.waitForTimeout(1100);   // any sooner and it's taken for a second tap on the last one
        await host.getByRole('button', { name: 'Start', exact: true }).click();
      }
      await until(() => latest.get('tv').room.phase === 'game', 'the game to start');
    },
    async goOffline(name, yes = true) {
      const [title] = Object.entries(frames).find(([, frame]) => frame === phones[name]);
      await page.getByRole('region', { name: title }).getByRole('button', { name: yes ? 'Go offline' : 'Go online' }).click();
      await until(() => latest.get('tv').room.players.find((p) => names[p.id] === name).connected === !yes, `${name} to drop`);
    },
    /**
     * Pictures of the TV and two phones, or of the pages in `who`, to look at if something fails. Anything
     * on the TV that's hard to read counts as an error.
     */
    async shot(name, who = { tv: frames.TV, host: phones.Host, guest: phones.Gus }) {
      await page.waitForTimeout(600);   // for whatever's sliding in
      mkdirSync(shots, { recursive: true });
      for (const [title, frame] of Object.entries(who)) {
        await (await frame.frameElement()).screenshot({ path: join(shots, `${name}-${title}.png`) });
        if (frame === frames.TV) errors.push(...(await frame.evaluate(hardToRead)).map((problem) => `On the TV, ${name}: ${problem}`));
      }
    },
    errors,
  };
}
