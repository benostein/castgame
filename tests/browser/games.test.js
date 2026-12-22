// Plays every game on the real pages: set up, play a little, see the result. The rules are tested in the
// engine, so this is for what only shows up in a browser: a page that breaks, a button that isn't there.
//
// Build the server first (./gradlew :server:installDist), then npm ci && npm test in this folder.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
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

    const rack = room.secret(first).rack;
    const [word] = pairs(rack);
    await room.act(first, { type: 'play', tiles: word.map((i, n) => ({ r: 7, c: 7 + n, letter: rack[i], blank: false })) });
    await room.shot('crosstiles-play');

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
    await room.page.mouse.move(pad.x + 60, pad.y + 60);
    await room.page.mouse.down();
    await room.page.mouse.move(pad.x + 200, pad.y + 180, { steps: 6 });
    await room.page.mouse.up();
    await room.until(() => now().public.strokes.length === 1, 'the line');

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
    await phones.Host.getByRole('button', { name: /^Next round/ }).waitFor({ timeout: 60_000 });
    await room.shot('countdown-result');
    await endGame(room, 'countdown', / tie$/);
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

/** The host stops the game from the menu, and everyone sees who won. */
async function endGame(room, name, title) {
  const { phones, tv } = room;
  await phones.Host.getByRole('button', { name: 'Skip or end' }).click();
  await phones.Host.getByRole('button', { name: 'End and show scores' }).click();
  await phones.Host.getByRole('button', { name: 'Play again' }).waitFor();
  await tv.getByText(title).first().waitFor();
  await room.shot(`${name}-over`);
}

describe('on the real pages', { concurrency: 3 }, () => {
  test('every game is played here', () => {
    const games = readdirSync(new URL('../../web/games/', import.meta.url), { withFileTypes: true }).filter((f) => f.isDirectory());
    for (const { name } of games) assert.ok(tests[name], name);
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
