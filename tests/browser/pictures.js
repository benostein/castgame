// Takes the picture of each game on the TV that the app shows before anyone's playing
// (web/games/<id>/tv.png). Run `npm run pictures` in this folder after changing how a game looks
// on the TV. The moments are made up, so they show a game in full swing, but the page is the real one.

import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { encode } from '../../web/shared/sketch/sketch.js';

const web = fileURLToPath(new URL('../../web/', import.meta.url));
const people = ['Leo', 'Ana', 'Sam'];
const [LEO, ANA, SAM] = ['p0', 'p1', 'p2'];
/** Timers start this long before the picture, while everything slides in. */
const inSeconds = (s) => Date.now() + (s + 10) * 1000;

function crosstiles() {
  const board = Array.from({ length: 15 }, () => Array(15).fill('.'));
  const lay = (word, r, c, down) => [...word].forEach((l, i) => { board[r + (down ? i : 0)][c + (down ? 0 : i)] = l; });
  lay('PLANET', 7, 5);
  lay('CASTLE', 6, 7, true);
  lay('RIVER', 4, 9, true);
  lay('STORM', 4, 6);
  lay('FILM', 1, 10, true);
  lay('FOX', 1, 10);
  lay('MINT', 9, 4);
  lay('EIGHT', 11, 7);
  lay('TIME', 11, 11, true);
  return {
    size: 15,
    layout: ['t..T...d...T..t', '.....D...D.....', '..D..d...d..D..', 'T..d..t.t..d..T', '....D.....D....', '.Dd....d....dD.', '...t..d.d..t...', 'd....d.*.d....d', '...t..d.d..t...', '.Dd....d....dD.', '....D.....D....', 'T..d..t.t..d..T', '..D..d...d..D..', '.....D...D.....', 't..T...d...T..t'],
    values: { A: 2, B: 4, C: 3, D: 3, E: 1, F: 5, G: 3, H: 4, I: 1, J: 10, K: 7, L: 2, M: 3, N: 2, O: 2, P: 3, Q: 10, R: 2, S: 1, T: 2, U: 3, V: 6, W: 7, X: 10, Y: 5, Z: 10 },
    board: board.map((row) => row.join('')),
    players: [{ id: LEO, score: 64, tiles: 7 }, { id: ANA, score: 71, tiles: 7 }, { id: SAM, score: 48, tiles: 7 }],
    turn: SAM, move: 9, bag: 41, pending: [], timer: 0, time: 0, deadline: null, paused: false, over: false,
    lastMove: { player: ANA, type: 'play', score: 34, words: [{ word: 'FOX', score: 34 }], cells: [25, 26, 27] },
  };
}

function tileheist() {
  const leo = [0, 1, 2, 3, 4, 5];
  const ana = [12, 13, 14, 15, 16, 30, 31, 32, 33, 34];
  const sam = [24, 25, 26, 27, 28];
  const owner = Array(36).fill(-1);
  const strength = Array(36).fill(0);
  for (const [side, cells, length] of [[0, leo, 6], [1, ana, 5], [2, sam, 5]]) for (const i of cells) { owner[i] = side; strength[i] = length; }
  return {
    phase: 'play', size: 6, letters: 'PLANETSIORDURIVERCAKMOUTGHOSTELEMONY', owner, strength,
    time: 180000, deadline: inSeconds(74), paused: false, count: 9,
    sides: [{ players: [LEO], tiles: 6 }, { players: [ANA], tiles: 10 }, { players: [SAM], tiles: 5 }],
    feed: [{ id: SAM, word: 'GHOST', path: [], taken: 5, stolen: 0 }, { id: ANA, word: 'LEMON', path: [], taken: 5, stolen: 0 }, { id: LEO, word: 'PLANET', path: [], taken: 6, stolen: 4 }],
    over: false,
  };
}

function sketchit() {
  const line = (colour, size, ...points) => encode(points, colour, size, 400);
  const circle = (colour, size, x, y, r) => line(colour, size, ...Array.from({ length: 41 }, (_, i) => [x + r * Math.cos(i * Math.PI / 20), y + r * Math.sin(i * Math.PI / 20)]));
  const rays = Array.from({ length: 8 }, (_, i) => [Math.cos(i * Math.PI / 4), Math.sin(i * Math.PI / 4)]);
  return {
    phase: 'draw', turn: 1, turns: 6, drawer: ANA, aloud: false, time: 80000, deadline: inSeconds(46), paused: false,
    blanks: '_____', correct: [{ id: SAM, points: 85 }], feed: [{ id: LEO, text: 'barn' }], drawerPoints: 25, skipped: false,
    strokes: [
      line(4, 2, [40, 850], [280, 838], [520, 852], [760, 836], [960, 848]),
      line(0, 1, [280, 820], [278, 480], [690, 476], [694, 822], [280, 820]),
      line(1, 1, [225, 500], [486, 262], [750, 496], [225, 500]),
      line(7, 1, [440, 816], [442, 640], [540, 638], [542, 816]),
      line(5, 1, [330, 540], [410, 538], [412, 610], [332, 612], [330, 540]),
      line(5, 1, [580, 540], [656, 538], [658, 610], [582, 612], [580, 540]),
      circle(3, 1, 830, 180, 70),
      ...rays.map(([x, y]) => line(3, 1, [830 + x * 95, 180 + y * 95], [830 + x * 132, 180 + y * 132])),
    ],
    players: [{ id: LEO, score: 120 }, { id: ANA, score: 95 }, { id: SAM, score: 60 }], over: false,
  };
}

const countdown = () => ({
  phase: 'think', round: 'letters', index: 2, rounds: 7, picker: SAM, time: 30000, deadline: inSeconds(16), paused: false,
  letters: 'GARDENITS', canVowel: false, canConsonant: false, kept: [LEO, SAM],
  players: [{ id: LEO, score: 18, gain: 0 }, { id: ANA, score: 24, gain: 0 }, { id: SAM, score: 13, gain: 0 }], over: false,
});

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.ttf': 'font/ttf' };
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname.replace(/\/$/, '/index.html');
  try {
    const body = readFileSync(web + path.slice(1));
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));

const browser = await chromium.launch({ channel: 'chrome' });
// Laid out as on a TV, then taken at three quarters: sharp on a phone without a big file.
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 0.75 });
for (const [id, view] of Object.entries({ crosstiles, tileheist, sketchit, countdown })) {
  await page.goto(`http://127.0.0.1:${server.address().port}/tv/?debug`);
  await page.waitForFunction(() => window.castgame);
  const room = {
    phase: 'game', game: id, options: {}, round: 1, waitingOn: null, hasScores: true, last: null, games: [], canStart: true,
    players: people.map((name, i) => ({ id: `p${i}`, name, colour: i, host: !i, connected: true, playing: true, wins: 0, next: false })),
  };
  await page.evaluate((msg) => window.castgame.handle(msg), { t: 'state', v: 1, rev: 1, now: Date.now(), sounds: false, joinUrl: null, room, public: view() });
  await page.waitForTimeout(2500); // for everything to slide in, and the drawing to be drawn
  await page.screenshot({ path: `${web}games/${id}/tv.png` });
}
await browser.close();
server.close();
