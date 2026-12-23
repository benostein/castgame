// Plays every game on the real pages: set up, play a little, see the result. The rules are tested in the
// engine, so this is for what only shows up in a browser: a page that breaks, a button that isn't there.
//
// Build the server first (./gradlew :server:installDist), then npm ci && npm test in this folder.

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { openRoom } from './room.js';

const resources = new URL('../../engine/src/main/resources/', import.meta.url);
const words = new Set(gunzipSync(readFileSync(new URL('words/words.txt.gz', resources))).toString().split('\n'));

/** Two of these letters that make a word, as places in the list. */
const pairs = (letters) => letters.flatMap((a, i) => letters.flatMap((b, j) => (i !== j && words.has(a + b) ? [[i, j]] : [])));

/** Each in a room and a server of its own, a few at once. */
const tests = {
  async crosstiles(room) {
    const { phones, now, names } = room;
    const turn = () => names[now().public.turn];
    // Dealt again until whoever's first has a blank to try, and a word to play.
    for (;;) {
      await room.pick('crosstiles');
      await room.start();
      const rack = room.secret(turn()).rack;
      if (rack.includes('?') && pairs(rack).length) break;
      await room.send('Host', { t: 'end' });
    }
    const first = turn();
    const phone = phones[first];
    const sheet = phone.locator('#sheet');

    // A blank asks which letter it is, and changing your mind leaves nothing behind.
    await phone.locator('.ct-rack-tile.blank').first().click();
    await sheet.getByRole('button', { name: 'Cancel' }).click();
    assert.equal(await phone.locator('.tile.pending').count(), 0);
    await phone.locator('.ct-rack-tile.blank').first().click();
    await sheet.getByRole('button', { name: 'E', exact: true }).click();
    await phone.locator('.tile.pending').waitFor();
    assert.equal(await sheet.isVisible(), false);
    await phone.getByRole('button', { name: 'Recall' }).click();
    await zoomsTheBoard(room, phone);

    const rack = room.secret(first).rack;
    const [word] = pairs(rack);
    await room.act(first, { type: 'play', tiles: word.map((i, n) => ({ r: 7, c: 7 + n, letter: rack[i], blank: false })) });
    await room.shot('crosstiles-play');

    // It's someone else's go now, and trying anyway says whose.
    const toast = phone.locator('#toast.visible');
    const { move: played } = now().public;
    const tries = {
      'a rack tile': () => phone.locator('.ct-rack-tile').first().click(),
      'a square': () => phone.locator('.board .cell').first().click(),
      Play: () => phone.getByRole('button', { name: 'Play', exact: true }).click({ force: true }),
      'dragging a tile': () => phone.locator('.ct-rack-tile').first().dragTo(phone.locator('.board .cell').nth(20)),
    };
    for (const [what, attempt] of Object.entries(tries)) {
      await phone.locator('#toast').evaluate((el) => { el.classList.remove('visible'); el.textContent = ''; });
      await attempt();
      await toast.waitFor();
      assert.equal(await toast.textContent(), `It's ${turn()}'s turn`, what);
      if (what === 'Play') await room.shot('crosstiles-not-yet');
    }
    assert.equal(await phone.locator('.tile.pending').count(), 0);
    assert.equal(now().public.move, played);

    // Passing takes two taps.
    const second = turn();
    const { move } = now().public;
    await phones[second].getByRole('button', { name: 'Pass' }).click();
    assert.equal(now().public.move, move);
    await phones[second].getByRole('button', { name: 'Tap again' }).click();
    await room.until(() => now().public.move === move + 1, 'the pass');

    await skipWhoeverDrops(room, turn, () => now().public.move);
    await endGame(room, 'crosstiles', `${first} wins`);
    assert.match(await phone.locator('.ct-sheet h2').textContent(), /^You win/);
  },

  async sketchit(room) {
    const { phones, now, names } = room;
    await room.pick('sketchit');
    await room.start();
    const drawer = names[now().public.drawer];
    const [a, b] = Object.keys(phones).filter((n) => n !== drawer);
    await phones[drawer].locator('.si-word').first().click();
    await room.until(() => now().public.phase === 'draw', 'the drawing to start');

    // A line with a finger, or a mouse here, turns up on the TV.
    const pad = await phones[drawer].locator('.sk-pad').boundingBox();
    const drawLine = async (y) => {
      const before = now().public.strokes.length;
      await room.page.mouse.move(pad.x + 60, pad.y + y);
      await room.page.mouse.down();
      await room.page.mouse.move(pad.x + 200, pad.y + y + 120, { steps: 6 });
      await room.page.mouse.up();
      await room.until(() => now().public.strokes.length === before + 1, 'the line');
    };
    await drawLine(60);

    const word = room.secret(drawer).word;
    const guess = async (name, text) => {
      await phones[name].getByLabel('Your guess').fill(text);
      await phones[name].getByRole('button', { name: 'Guess' }).click();
    };
    await guess(a, 'nonsense');
    await room.tv.getByText('nonsense').waitFor();
    await guess(a, word);
    await phones[a].getByText('You got it!').waitFor();
    await room.shot('sketchit-draw');

    // Guesses already up stay as they are while the drawing goes on and more come in: one that's
    // taken out and put back plays its entrance again.
    // The phone has the right one too, with the latest last. The TV has a tick by their score for that.
    const up = '.si-chip, .si-guess-line';
    const screens = [[room.tv, [false, true]], [phones[b], [true, true, false]]];
    for (const [page, after] of screens) assert.equal(await page.locator(up).evaluateAll((els) => els.map((el) => { el.marked = true; }).length), after.length - 1);
    assert.equal(await room.tv.locator('.tv-score.got .name').textContent(), a);
    await drawLine(30);
    await guess(b, 'rubbish');
    for (const [page, after] of screens) {
      await page.getByText('rubbish').waitFor();
      assert.deepEqual(await page.locator(up).evaluateAll((els) => els.map((el) => Boolean(el.marked))), after);
    }
    await guess(b, word);
    await phones[b].getByText('The word was').waitFor();
    await room.shot('sketchit-reveal');
    await endGame(room, 'sketchit', / tie$/);
  },

  async 'sketchit in teams'(room) {
    const { phones, now, names } = room;
    await room.pick('sketchit', { guessing: 'aloud' });
    await phones.Host.getByRole('button', { name: 'Two teams' }).click();
    // The host puts Gus with them, which leaves one on the other team until Gwen has gone across.
    const start = phones.Host.getByRole('button', { name: /^Start / });
    await phones.Host.getByRole('button', { name: 'Gus on team 1' }).click();
    await phones.Host.getByText('Put at least 2 people on each team').waitFor();
    assert.equal(await start.isDisabled(), true);
    await phones.Host.getByRole('button', { name: 'Gwen on team 2' }).click();
    await room.until(() => now().room.canStart, 'even teams');
    assert.equal(await phones.Gus.locator('.players .tag', { hasText: 'Team' }).count(), 4);
    assert.equal(now().room.players.every((p) => p.playing), true, 'the switch is inside a row that sits people out');
    await room.shot('teams-setup');
    await room.start();

    const team = () => now().public.sides.find((side) => side.players.includes(now().public.drawer)).players;
    const drawer = names[now().public.drawer];
    const mate = names[team().find((id) => names[id] !== drawer)];
    const rivals = Object.keys(phones).filter((n) => n !== drawer && n !== mate);
    await phones[rivals[0]].getByText(`Only ${mate} can guess this one`).waitFor();
    await phones[drawer].locator('.si-word').first().click();
    await phones[mate].getByText('Shout out your guesses!').waitFor();
    await phones[rivals[0]].getByText(`Only ${mate} can guess this one`).waitFor();
    await room.tv.getByText(`${mate} guessing`).waitFor();
    await room.shot('sketchit-teams-draw');
    await phones[drawer].getByRole('button', { name: `${mate} got it` }).click();
    await phones[drawer].getByRole('button', { name: 'Tap again to confirm' }).click();
    await room.until(() => now().public.phase === 'reveal', 'the reveal');
    await endGame(room, 'sketchit-teams', / & .* win$/);
    assert.match(await phones[mate].locator('.si-over h2').textContent(), /^You & .* win$/);
    assert.equal(await phones[mate].locator('.scores li').count(), 2, 'a row for each team');
  },

  async tileheist(room) {
    const { phones, now } = room;
    await room.pick('tileheist');
    await phones.Host.getByRole('button', { name: 'Two teams' }).click();
    await phones.Host.getByRole('button', { name: 'Gwen on team 2' }).click();
    await room.until(() => now().room.teams[1].length === 2, 'Gwen to move across');
    await room.start();
    await room.shot('tileheist-ready');
    await room.until(() => now().public.phase === 'play', 'the letters');

    // Traces a word with a finger, or a mouse here.
    const { letters, size } = now().public;
    const cells = [...letters].map((_, i) => i);
    const near = (a, b) => a !== b && Math.abs(Math.floor(a / size) - Math.floor(b / size)) <= 1 && Math.abs((a % size) - (b % size)) <= 1;
    const path = cells.flatMap((a) => cells.filter((b) => near(a, b)).flatMap((b) => cells.filter((c) => near(b, c) && c !== a).map((c) => [a, b, c])))
      .find((p) => words.has(p.map((i) => letters[i]).join('')));
    for (const [n, i] of path.entries()) {
      const box = await phones.Host.locator('.th-cell').nth(i).boundingBox();
      await room.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
      if (!n) await room.page.mouse.down();
    }
    await room.page.mouse.up();
    await room.until(() => now().public.count === 1, 'the word');
    await room.shot('tileheist-play');
    await endGame(room, 'tileheist', 'Host wins');
  },

  async highfive(room) {
    const { phones, now, names } = room;
    await room.pick('highfive');
    await room.start();
    const roller = () => names[now().public.player];
    const button = (who, name) => phones[who].getByRole('button', { name });
    const first = roller();
    const other = Object.keys(phones).find((n) => n !== first);
    await room.shot('highfive-start');

    // Two quick taps are one roll, and the numbers wait for the dice to land.
    await phones[first].getByRole('button', { name: 'Roll', exact: true }).dblclick();
    await room.until(() => now().public.rolls === 1, 'the roll');
    const die = (i) => phones[first].locator('.die').nth(i);
    await phones[first].getByText('Tap dice to keep, or a box to score').waitFor();
    assert.equal(now().public.rolls, 1);
    assert.equal(await phones[other].locator('.die:not(:disabled), .hf-box.open').count(), 0, "it isn't their turn");
    assert.equal(await button(other, 'Roll again').isVisible(), false);
    await phones[other].locator('.hf-theirs').getByText(/You're next|2 turns until yours/).waitFor();
    assert.equal(await phones[other].locator('.die').first().isVisible(), false, "the dice aren't theirs");

    const before = now().public.dice;
    await die(0).click();
    await die(3).click();
    await room.until(() => now().public.kept.length === 2, 'the dice to be kept');
    assert.equal(await room.tv.locator('.die.kept').count(), 2);
    await room.shot('highfive-keep', { tv: room.tv, roller: phones[first], other: phones[other] });
    await button(first, /^Roll again/).click();
    await room.until(() => now().public.rolls === 2, 'the second roll');
    for (const i of [0, 3]) assert.equal(now().public.dice[i], before[i]);

    // A box can be changed until it's scored.
    const box = (name) => button(first, name);
    await phones[first].locator('.hf-box.open:enabled').first().waitFor();
    await box(/^Ones/).click();
    await box(/^Chance/).click();
    const total = now().public.dice.reduce((a, b) => a + b);
    await room.shot('highfive-picked', { roller: phones[first] });
    await button(first, `Score ${total}`).click();
    await room.until(() => now().public.turn === 1, 'the turn to pass');
    await room.tv.getByText(`scored ${total}`).waitFor();
    await room.shot('highfive-scored');
    await room.tv.getByText("'s turn").waitFor();
    assert.equal(await room.tv.locator('.tv-heading .name').textContent(), roller());
    await room.shot('highfive-next');

    await skipWhoeverDrops(room, roller, () => now().public.turn);
    await endGame(room, 'highfive', `${first} wins`);
    assert.match(await phones[first].locator('.hf-over h2').textContent(), /^You win/);
  },

  async 'highfive in teams'(room) {
    const { phones, now, names } = room;
    await room.pick('highfive', { teams: 'two', timer: 45 });
    await room.start();
    const roller = () => names[now().public.player];
    const seen = [];
    for (let turn = 0; turn < 4; turn++) {
      const who = roller();
      seen.push(who);
      await phones[who].getByRole('button', { name: 'Roll', exact: true }).click();
      await phones[who].locator('.hf-box.open:enabled').first().waitFor();
      if (turn === 1) await room.shot('highfive-teams', { tv: room.tv, roller: phones[who] });
      await phones[who].getByRole('button', { name: /^Chance|^Sixes/ }).and(phones[who].locator('.open')).first().click();
      await phones[who].getByRole('button', { name: /^Score/ }).click();
      await room.until(() => now().public.turn === turn + 1, 'the turn to pass');
    }
    assert.equal(new Set(seen).size, 4, 'everyone on both teams has rolled');
    assert.deepEqual(now().public.sides.map((side) => Object.keys(side.card).length), [2, 2]);
    assert.ok(await room.tv.evaluate(() => window.heard.some((h) => h.from)), 'timed turns have music');

    // To the end, where the phones don't say who won until the TV has shown the last box.
    for (let turn = 4; turn < 26; turn++) {
      const who = roller();
      await room.act(who, { type: 'roll', keep: [], rolls: 0 });
      await room.act(who, { type: 'score', box: Object.keys(room.secret(who).choices)[0] });
    }
    assert.equal(now().public.over, true);
    const again = phones.Host.getByRole('button', { name: 'Play again' });
    assert.equal(await again.isVisible() || await phones.Host.locator('.hf-over').isVisible(), false, 'not yet');
    await room.shot('highfive-last');
    await again.waitFor();
    assert.ok(await phones.Host.locator('.hf-over').isVisible());
    await room.tv.getByText(/( & .* wins?| tie)$/).first().waitFor();
    await room.shot('highfive-teams-over');
    assert.equal(await phones.Host.locator('.scores li').count(), 2, 'a row for each team');
  },

  async countdown(room) {
    const { phones, now, names } = room;
    await room.pick('countdown', { time: 30 });
    await room.start();
    const picker = () => names[now().public.picker];
    if (picker() !== 'Host') {
      // It ignores a skip in the first moment of a turn, as that was meant for the one before.
      await room.sleep(2500);
      await skipWhoeverDrops(room, picker, () => now().public.phase);
      await room.send('Host', { t: 'end' });
      await room.pick('countdown');
      await room.start();
    }
    while (now().public.phase === 'pick') {
      const { letters } = now().public;
      const vowel = now().public.canVowel && letters.length % 2 === 0;
      await phones[picker()].getByRole('button', { name: vowel ? 'Vowel' : 'Consonant' }).click();
      await room.until(() => now().public.letters.length > letters.length, 'a letter');
    }
    const found = pairs([...now().public.letters]);
    for (const [i, name] of Object.keys(phones).entries()) if (found[i]) await room.act(name, { type: 'word', tiles: found[i] });
    await room.shot('countdown-think');
    await turnsTheMusicOff(room);
    await phones.Host.getByRole('button', { name: /^Next round/ }).waitFor({ timeout: 60_000 });
    await room.shot('countdown-result');
    await room.tv.evaluate(() => { window.heard = []; });
    await endGame(room, 'countdown', / tie$/);
    await room.until(() => room.tv.evaluate(() => window.heard.some((h) => h.from)), "the join screen's tune, over the result");
  },

  async 'joining late'(room) {
    const { page, phones, now, tv } = room;
    const code = tv.locator('#invite');
    await room.pick('crosstiles');
    await room.start();
    await tv.locator('#game > *').first().waitFor();
    assert.equal(await code.isVisible(), false);

    await page.getByRole('button', { name: 'Show the code' }).click();
    await code.locator('svg').waitFor();
    await code.getByText('Watch this game, then play in the next').waitFor();
    await page.getByRole('button', { name: 'Add a guest' }).click();
    await code.getByText('Gil is in').waitFor();
    // That was the last place, for the next person to scan it.
    await code.getByText('Crosstiles is full, but you can watch').waitFor();
    await room.shot('joining-late');

    await page.getByRole('button', { name: 'Hide the code' }).click();
    await code.waitFor({ state: 'hidden' });
    await room.send('Host', { t: 'end' });
    await tv.locator('#lobby .qr-card svg').waitFor();
    assert.equal(now().room.phase, 'room');
    await phones.Host.getByRole('button', { name: /Crosstiles/ }).waitFor();
  },

  async 'removing someone'(room) {
    const { phones, now } = room;
    await phones.Host.getByRole('button', { name: 'Remove Gus' }).click();
    assert.equal(now().room.players.length, 3, 'the first tap only asks');
    await phones.Host.getByRole('button', { name: 'Remove', exact: true }).click();
    await room.until(() => now().room.players.length === 2, 'Gus to go');
  },
};

/** Crosstiles on a touch screen: two fingers, one finger, the button and a tap. */
async function zoomsTheBoard(room, phone) {
  const cdp = await room.page.context().newCDPSession(room.page);
  const touch = async (type, ...points) => {
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
    // Pages hear about moves once a frame, and a busy computer can take a while over those.
    await phone.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  };
  const board = phone.locator('.board');
  const middle = async (what) => {
    const b = await what.boundingBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2, width: b.width };
  };
  const near = (a, b, what) => assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 4, `${what}: ${JSON.stringify([a, b])}`);
  const button = (name) => phone.getByRole('button', { name });
  const out = async () => { await button('Zoom out').click(); await room.sleep(400); };
  await room.sleep(400);   // for the zoom out after taking the blank back
  const cursor = () => phone.locator('.board .cell').evaluateAll((cells) => cells.findIndex((c) => c.classList.contains('cursor')));
  const next = await cursor();   // still where the blank left it
  const { width } = await middle(board);

  // Two fingers zoom about the spot between them, then carry it along with them.
  const square = phone.locator('.board .cell').nth(4 * 15 + 4);
  const at = await middle(square);
  const spread = (by, dx = 0) => [[at.x - by + dx, at.y], [at.x + by + dx, at.y]];
  await touch('touchStart', spread(20)[0]);
  await touch('touchStart', ...spread(20));
  for (const by of [30, 40, 50]) await touch('touchMove', ...spread(by));
  const zoom = (await middle(board)).width / width;
  assert.ok(Math.abs(zoom - 2.5) < 0.05, `zoomed by as much as the fingers spread, not ${zoom}`);
  near(await middle(square), at, 'the square between the fingers');
  for (const dx of [10, 20, 30]) await touch('touchMove', ...spread(50, dx));
  near(await middle(square), { x: at.x + 30, y: at.y }, 'the square moved with the fingers');
  await touch('touchEnd');

  // One finger moves it, and that isn't a tap.
  const before = await middle(square);
  await touch('touchStart', [at.x, at.y]);
  for (const by of [10, 20, 30, 40]) await touch('touchMove', [at.x - by, at.y - by]);
  await room.sleep(100);
  await touch('touchEnd');
  const after = await middle(square);
  assert.ok(after.x < before.x - 20 && after.y < before.y - 20, 'moved with one finger');
  assert.equal(await cursor(), next);
  await out();
  assert.equal(Math.round((await middle(board)).width), Math.round(width));

  // The button puts where the next tile goes in the middle.
  await button('Zoom in').click();
  await room.sleep(400);
  near(await middle(phone.locator('.cell.cursor')), await middle(phone.locator('.ct-board-wrap')), 'the cursor');
  await out();

  // A tap zooms in too, and the square stays under your finger.
  const tapped = phone.locator('.board .cell').nth(3 * 15 + 10);
  const spot = await middle(tapped);
  await tapped.click();
  await room.sleep(400);
  assert.ok((await middle(board)).width > width * 1.9);
  near(await middle(tapped), spot, 'the square that was tapped');
  assert.equal(await cursor(), 3 * 15 + 10);
  await room.shot('crosstiles-zoomed');
  await out();
}

/** The host moves the game on when it's stuck on someone whose phone has dropped. Nobody else can. */
async function skipWhoeverDrops(room, waitingOn, progress) {
  const { phones } = room;
  if (waitingOn() === 'Host') return;   // it'd be the host's own turn, and they can just play
  const gone = waitingOn();
  const before = progress();
  const skip = phones.Host.getByRole('button', { name: `Skip ${gone}`, exact: true });
  assert.equal(await skip.isVisible(), false);
  await room.goOffline(gone);
  await skip.waitFor();
  for (const name of Object.keys(phones)) if (name !== 'Host') assert.equal(await phones[name].locator('.chrome .skip').isVisible(), false);
  await skip.click();
  await room.until(() => progress() !== before, 'the skip');
  await room.goOffline(gone, false);
}

/** The host turns the music off and on again part-way through a round. It comes back in where it would have been. */
async function turnsTheMusicOff({ phones, tv, now, until, shot }) {
  const heard = () => tv.evaluate(() => window.heard);
  await tv.evaluate(() => { window.heard = window.heard.slice(window.heard.map((h) => Boolean(h.cut)).lastIndexOf(true) + 1); });
  await until(async () => (await heard()).length, 'the music');
  const [first, ...rest] = await heard();
  assert.ok(rest.every((h) => !h.cut && h.from > first.from), 'answers coming in leave it be');

  await phones.Host.getByRole('button', { name: 'Game menu' }).click();
  const music = phones.Host.getByRole('switch', { name: 'Music' });
  assert.equal(await music.getAttribute('aria-checked'), 'true');
  await music.click();
  await until(async () => (await heard()).some((h) => h.cut), 'the music to stop');
  await until(async () => await music.getAttribute('aria-checked') === 'false', 'the switch');
  assert.equal(now().sounds, true, 'the sound effects have their own');
  await shot('music-off');

  await tv.evaluate(() => { window.heard = []; });
  await music.click();
  await until(async () => (await heard()).length, 'the music to come back');
  assert.equal((await heard())[0].joined, true, 'part-way in, not from the top');
  await phones.Host.getByRole('button', { name: 'Keep playing' }).click();
}

/** The host stops the game from the menu, and everyone sees who won. */
async function endGame(room, name, title) {
  const { phones, tv } = room;
  await phones.Host.getByRole('button', { name: 'Game menu' }).click();
  await phones.Host.getByRole('button', { name: 'End and show scores' }).click();
  await phones.Host.getByRole('button', { name: 'Play again' }).waitFor();
  await tv.getByText(title).first().waitFor();
  await room.shot(`${name}-over`);
}

/** The host inside the app: from the first time they open it to picking a game. */
async function hostInTheApp(room) {
  const { phones, now, page } = room;
  const host = phones['Player 1'];
  const step = host.locator('.step');
  const sheet = host.locator('#sheet');
  const button = (name, inside = host) => inside.getByRole('button', { name, exact: true });
  const asked = () => host.evaluate(() => window.standIn.asked.splice(0));
  const app = (change) => host.evaluate((c) => window.standIn.set(c), change);
  const picture = (name) => room.shot(`app-${name}`, { host });

  // Straight to the games, with nothing to fill in, and the app told to lift its cover.
  await host.getByRole('heading', { name: 'Pick a game' }).waitFor();
  await host.waitForFunction(() => window.standIn.asked.includes('ready'));
  await asked();
  await step.getByText('Play on your TV').waitFor();
  const gap = await step.evaluate((el) => innerHeight - el.getBoundingClientRect().bottom);
  assert.ok(Math.abs(gap) < 1, `the drawer goes to the bottom edge, under the phone's own bar: ${gap}`);
  await picture('opened');
  await button('Cast to a TV', step).click();
  await button('Invite players', step).click();
  await button('About CastGame').click();
  assert.deepEqual(await asked(), ['cast', 'invite', 'about']);
  assert.equal(await button('Stop hosting').count(), 0, 'nobody else is here');

  // A game can be looked at before there's a TV or anyone to play with. Back only closes that.
  const back = () => host.evaluate(() => window.castgameBack());
  await host.getByRole('button', { name: /^Tile Heist/ }).click();
  const tv = sheet.getByRole('img', { name: 'Tile Heist on a TV' });
  await tv.waitFor();
  assert.ok(await tv.evaluate((img) => img.decode().then(() => img.naturalWidth)));
  await picture('look');
  assert.equal(await back(), true);
  await sheet.waitFor({ state: 'hidden' });
  assert.equal(await back(), false, 'nothing left to close, so the app hides');

  // The drawer keeps up with the TV and the Wi-Fi.
  await app({ tv: 'connecting' });
  assert.equal(await button('Connecting to the TV', step).isDisabled(), true);
  await app({ tv: 'on' });
  await step.getByText('Get everyone to scan the code').waitFor();
  await picture('on-tv');
  await app({ tv: 'none' });
  await step.getByText('Play together').waitFor();
  assert.equal(await host.locator('.cast').count(), 0, 'this phone has nothing to cast with');
  await app({ tv: 'off', wifi: false });
  await step.getByText('Connect to Wi-Fi to play').waitFor();
  await picture('no-wifi');
  await app({ wifi: true });

  // Someone joins while the host is looking at a game: now it can be played.
  await host.getByRole('button', { name: /^Tile Heist/ }).click();
  await page.getByRole('button', { name: 'Add a guest' }).click();
  await button('Play Tile Heist', sheet).waitFor();
  assert.equal(await step.evaluate((el) => el.classList.contains('slim')), true);
  await picture('company');
  const guest = await (await page.waitForSelector('iframe[title="Guest 2"]')).contentFrame();
  await guest.getByRole('heading', { name: 'Player 1 is choosing a game' }).waitFor();
  assert.equal(await guest.locator('.cast, .step, .small-print, .players .add').count(), 0, "a guest has none of the host's controls");

  // Picking the first game is when the host is asked who they are. Every frame here shares one
  // browser's memory, which has just remembered the guest's name.
  await host.evaluate(() => localStorage.removeItem('castgame:name'));
  await button('Play Tile Heist', sheet).click();
  await host.getByRole('textbox', { name: 'Your name' }).fill('Maya');
  await button('Next').click();
  await button('Start Tile Heist').waitFor();
  assert.equal(now().room.players[0].name, 'Maya');
  assert.equal(await back(), true);
  await host.getByRole('heading', { name: 'Pick a game' }).waitFor();
  await picture('slim');
  await host.getByRole('button', { name: /^Tile Heist/ }).click();
  await button('Start Tile Heist').waitFor();     // and only the first
  await picture('setup');
  assert.equal(await button('Cast to a TV').isVisible(), true);

  // Inviting people from a game is in its menu, and in the bar while the code is up on the TV.
  await room.start(host);
  await app({ tv: 'on' });
  await button('Casting').waitFor();
  await asked();
  await button('Game menu').click();
  await button('Invite players', sheet).click();
  await sheet.waitFor({ state: 'hidden' });
  const onTv = button('Invite players. The code is on the TV');
  assert.equal(await onTv.isVisible(), false);
  await app({ code: true });
  await onTv.click();
  await picture('code-up');
  assert.deepEqual(await asked(), ['invite', 'invite']);
  await app({ code: false });
  assert.equal(await onTv.isVisible(), false);
}

describe('on the real pages', { concurrency: 3 }, () => {
  test('every game is played here', () => {
    const games = readdirSync(new URL('../../web/games/', import.meta.url), { withFileTypes: true }).filter((f) => f.isDirectory());
    for (const { name } of games) {
      assert.ok(tests[name], name);
      assert.ok(existsSync(new URL(`../../web/games/${name}/tv.png`, import.meta.url)), `${name} has no tv.png: see tv in store/config.js`);
    }
  });

  test('hosting from the app', { timeout: 120_000 }, async (t) => {
    const room = await openRoom(t, 0, { tv: 'off', wifi: true, bottom: 24 });
    await hostInTheApp(room);
    assert.deepEqual(room.errors, []);
  });

  // Any game in the list, with no need to add it here.
  test('a full room of long names can be read from the sofa', { timeout: 120_000 }, async (t) => {
    const room = await openRoom(t, 7);
    for (const [i, name] of Object.keys(room.phones).entries()) await room.send(name, { t: 'rename', name: `Wilhelmina Moor${i}` });
    for (const { id } of room.now().room.games) {
      await room.pick(id);
      await room.start();
      await room.tv.locator('#game > *').first().waitFor();
      await room.shot(`full-${id}`, { tv: room.tv });
      if (id === 'tileheist') assert.ok(await room.tv.locator('.tv-latest').evaluate((el) => el.scrollHeight <= el.clientHeight), 'room for both rules');
      await room.send('Host', { t: 'end' });
      if (room.now().room.phase !== 'room') await room.send('Host', { t: 'unpick' });
    }
    assert.deepEqual(room.errors, []);
  });

  for (const [name, play] of Object.entries(tests)) {
    test(name, { timeout: 120_000 }, async (t) => {
      const room = await openRoom(t, name.includes('teams') ? 3 : 2);
      try {
        await play(room);
      } catch (e) {
        await room.shot(`${name.replaceAll(' ', '-')}-failed`).catch(() => {});
        throw e;
      }
      assert.deepEqual(room.errors, []);
    });
  }
});
