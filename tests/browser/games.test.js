// Plays every game on the real pages: set up, play a little, see the result. The rules are tested in the
// engine, so this is for what only shows up in a browser: a page that breaks, a button that isn't there.
//
// Build the server first (./gradlew :server:installDist), then npm ci && npm test in this folder.

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { describe, test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { addTo, meldOf, rankOf, suitOf } from '../../web/games/rummy/melds.js';
import { countryBox } from '../../web/shared/map/draw.js';
import { COUNTRIES } from '../../web/shared/map/world.js';
import { placeAt } from '../../web/shared/map/projection.js';
import { openRoom } from './room.js';

const resources = new URL('../../engine/src/main/resources/', import.meta.url);
const words = new Set(gunzipSync(readFileSync(new URL('words/words.txt.gz', resources))).toString().split('\n'));

/** Three of these cards that make a set or a run, or undefined. */
const threeOf = (hand) => hand.flatMap((a, i) => hand.slice(i + 1).flatMap((b, j) => hand.slice(i + j + 2).map((c) => [a, b, c]))).find(meldOf);

/** Two of these letters that make a word, as places in the list. */
const pairs = (letters) => letters.flatMap((a, i) => letters.flatMap((b, j) => (i !== j && words.has(a + b) ? [[i, j]] : [])));

/** The card with the least to do with the others here, so a round doesn't go on for long. */
const worst = (hand) => {
  const near = (a, b) => a !== b && (a[0] === '?' || rankOf(a) === rankOf(b) || (suitOf(a) === suitOf(b) && Math.abs(rankOf(a) - rankOf(b)) <= 2));
  const use = (card) => hand.filter((other) => near(card, other)).length;
  return [...hand].sort((a, b) => use(a) - use(b))[0];
};

/** Where the quiz's spots are, as [longitude, latitude]. A whole country isn't in here. */
const quizSpots = new Map(readFileSync(new URL('quiz/places.txt', resources)).toString().split('\n')
  .map((line) => line.split('|').map((part) => part.trim())).filter((parts) => parts.length === 3)
  .map(([name, , at]) => [name, at.split(',').map(Number).reverse()]));

/** What each tune's called, by its notes. */
const quizTunes = new Map(['quiz/tunes.txt', 'quiz/songs.txt'].map((file) => new URL(file, resources)).filter(existsSync)
  .flatMap((file) => readFileSync(file).toString().split('\n'))
  .map((line) => line.replace(/#.*/, '').split('|').map((part) => part.trim())).filter((parts) => parts.length === 5)
  .map(([name, , , , notes]) => [notes.replace(/s/g, '#').split(/\s+/).join(' '), name]));

/** Whose flag each code is. */
const quizFlags = new Map(readFileSync(new URL('quiz/flags.txt', resources)).toString().split('\n')
  .map((line) => line.split('|').map((part) => part.trim())).filter((parts) => parts.length === 2).map(([name, code]) => [code, name]));

/** The capital of each country, and where it is. */
const quizCapitals = new Map(readFileSync(new URL('quiz/capitals.txt', resources)).toString().split('\n')
  .filter((line) => !line.startsWith('#')).map((line) => line.split('|').map((part) => part.trim())).filter((parts) => parts.length === 4)
  .map(([country, name, at]) => [country, [name, at.split(',').map(Number).reverse()]]));

/** What the quiz asks about in history, by name and by question. */
const quizEvents = readFileSync(new URL('quiz/events.txt', resources)).toString().split('\n')
  .filter((line) => !line.startsWith('#')).map((line) => line.split('|').map((part) => part.trim())).filter((parts) => parts.length === 3)
  .map(([at, ask, name]) => ({ at, ask, name, year: Number(at.match(/\d+/)[0]) * (at.endsWith('BC') ? -1 : 1) }));

const kmBetween = (a, b) => {
  const [lonA, latA, lonB, latB] = [...a, ...b].map((n) => (n * Math.PI) / 180);
  return 2 * 6371 * Math.asin(Math.sqrt(Math.sin((latB - latA) / 2) ** 2 + Math.cos(latA) * Math.cos(latB) * Math.sin((lonB - lonA) / 2) ** 2));
};

/** Every three-letter word on a square of letters, as places on it. No word comes up twice. */
function threeLetters({ letters, size }) {
  const cells = [...letters].map((_, i) => i);
  const near = (a, b) => a !== b && Math.abs(Math.floor(a / size) - Math.floor(b / size)) <= 1 && Math.abs((a % size) - (b % size)) <= 1;
  const spelt = (path) => path.map((i) => letters[i]).join('');
  const all = cells.flatMap((a) => cells.filter((b) => near(a, b)).flatMap((b) => cells.filter((c) => near(b, c) && c !== a).map((c) => [a, b, c])));
  return [...new Map(all.filter((path) => words.has(spelt(path))).map((path) => [spelt(path), path])).values()];
}

/** Drags through these cells with a finger, or a mouse here. */
async function trace(room, cells, path) {
  for (const [n, i] of path.entries()) {
    const box = await cells.nth(i).boundingBox();
    await room.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
    if (!n) await room.page.mouse.down();
  }
  await room.page.mouse.up();
}

/** Each in a room and a server of its own, a few at once. */
const tests = {
  // First, as it waits for a real clock to run out. Started last, everything else would be done long before it.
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
    // Gus has two to choose between, so everyone else has to wait for that.
    const spelt = (tiles) => tiles.map((i) => now().public.letters[i]).join('');
    const mine = found[Object.keys(phones).indexOf('Gus')];
    const another = mine && found.find((tiles) => spelt(tiles) !== spelt(mine));
    if (another) await room.act('Gus', { type: 'word', tiles: another });
    await room.shot('countdown-think');
    await turnsTheMusicOff(room);
    if (another) {
      await phones.Gus.getByText('Which word?').waitFor({ timeout: 60_000 });
      await phones.Host.getByText('Waiting for Gus').waitFor();
      await phones.Gwen.getByText('Waiting for Gus').waitFor();
      await room.shot('countdown-choose');
      await goOnWithout(room, 'Gus', 'go-on-without');
      await phones.Host.getByText('Look at the TV').waitFor();
    }
    await phones.Host.getByRole('button', { name: /^Next round/ }).waitFor({ timeout: 60_000 });
    await room.shot('countdown-result');
    await room.tv.evaluate(() => { window.heard = []; });
    await endGame(room, 'countdown', / tie$/);
    await room.until(() => room.tv.evaluate(() => window.heard.some((h) => h.from)), "the join screen's tune, over the result");
  },

  // Early for the same reason.
  async 'running out of time in Crosstiles'(room) {
    const { phones, now, names, tv } = room;
    const turn = () => names[now().public.turn];
    // Dealt again until whoever's first has a word to put down.
    for (;;) {
      await room.pick('crosstiles', { timer: 60 });
      await room.start();
      if (pairs(room.secret(turn()).rack).length) break;
      await room.send('Host', { t: 'end' });
    }
    const first = turn();
    const phone = phones[first];
    const other = phones[Object.keys(phones).find((name) => name !== first)];
    const { rack } = room.secret(first);
    // By letter, as the phone keeps its tiles in an order of its own.
    for (const i of pairs(rack)[0]) await phone.locator('.ct-rack').getByRole('button', { name: rack[i], exact: true }).first().click();
    await room.until(() => room.secret(first).preview?.playable, 'a word to go down');
    // Nobody else sees it until it's played.
    for (const page of [tv, other]) assert.equal(await page.locator('.board .tile').count(), 0);
    // Theirs is still there if their page reloads.
    await phone.evaluate(() => window.location.reload());
    await room.until(async () => await phone.locator('.tile.pending').count() === 2, 'the tiles to come back');
    const hurry = phone.locator('.ct-hurry');
    assert.equal(await hurry.isVisible(), false);

    await hurry.filter({ hasText: /^\d+ seconds left$/ }).waitFor({ timeout: 60_000 });
    assert.equal(await phone.locator('.ct-meta .timer').isVisible(), false, "it's only said once");
    assert.equal(await other.locator('.ct-hurry').isVisible(), false);
    await room.shot('crosstiles-hurry', { tv, player: phone, other });

    await room.until(() => now().public.move === 1, 'time to run out', 15_000);
    assert.equal(now().public.lastMove.type, 'play');
    for (const page of [tv, other]) assert.equal(await page.locator('.board .tile').count(), 2);
    assert.ok(now().public.players.find((p) => names[p.id] === first).score > 0);
    await hurry.waitFor({ state: 'hidden' });
    await room.shot('crosstiles-time-up', { tv, player: phone, other });
  },

  async crosstiles(room) {
    const { phones, now, names } = room;
    const turn = () => names[now().public.turn];
    // Or a good hand first time starts the game before there's a tune to cut short.
    await room.until(() => room.tv.evaluate(() => window.heard.some((h) => h.from)), "the join screen's tune");
    // Dealt again until whoever's first has a blank to try, and a word to play.
    for (;;) {
      await room.pick('crosstiles');
      await room.start();
      const rack = room.secret(turn()).rack;
      if (rack.includes('?') && pairs(rack).length) break;
      await room.send('Host', { t: 'end' });
    }
    // The join screen's tune is cut short, and the game's own comes in after it.
    await room.until(() => room.tv.evaluate(() => window.heard.slice(window.heard.map((h) => Boolean(h.cut)).lastIndexOf(true) + 1).some((h) => h.from) && window.heard.some((h) => h.cut)), 'music, with no turn timer');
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
    assert.match(await phone.locator('.result h2').textContent(), /^You win/);
    await boardUnderTheResult(phone, '.board');
  },

  async rummy(room) {
    const { phones, now, names, tv } = room;
    const turn = () => names[now().public.turn];
    // Dealt again until whoever's first has something to lay.
    for (;;) {
      await room.pick('rummy', { timer: 120, jokers: 'on' });
      await room.start();
      if (threeOf(room.secret(turn()).hand)) break;
      await room.send('Host', { t: 'end' });
    }
    const first = turn();
    const phone = phones[first];
    const other = phones[Object.keys(phones).find((name) => name !== first)];
    const card = (code, page = phone) => page.locator(`.rm-hand [data-card="${code}"]`);
    const button = (name, page = phone) => page.getByRole('button', { name, exact: true });
    const says = async (page, text) => {
      await page.locator('#toast.visible').filter({ hasText: text }).waitFor();
      await page.locator('#toast').evaluate((el) => { el.classList.remove('visible'); el.textContent = ''; });
    };
    await room.shot('rummy-take', { tv, host: phone, guest: other });

    // The pack and the pile say whose turn it is, and nothing above the hand moves when a card comes.
    await other.locator('.rm-pile').click({ force: true });
    await says(other, `It's ${first}'s turn`);
    const handBox = () => phone.locator('.rm-hand').boundingBox();
    const before = [await handBox(), (await phone.locator('.rm-hand .rm-card').first().boundingBox()).width];

    // The second of two quick taps is on Lay down by then, and it's ignored.
    await button('Take the top card of the pack').evaluate((el) => el.click());
    await button('Lay down').waitFor();
    await button('Lay down').evaluate((el) => el.click());
    assert.equal(await phone.locator('#toast.visible').count(), 0);
    await phone.locator('.rm-hand .rm-card').nth(7).waitFor();
    await room.sleep(450);
    assert.deepEqual([await handBox(), (await phone.locator('.rm-hand .rm-card').first().boundingBox()).width], before);
    assert.match(await phone.locator('.rm-hand .new').getAttribute('aria-label'), /, just taken$/);
    const meld = threeOf(room.secret(first).hand);
    await card(meld[0]).click();
    await button('Lay down').click({ force: true });
    await says(phone, 'You need 3 or 4 of a kind');
    for (const code of meld.slice(1)) await card(code).click();
    await room.shot('rummy-picked', { host: phone });
    await button('Lay down').click();
    await room.until(() => now().public.melds.length === 1, 'the meld');
    assert.equal(await phone.locator('.rm-hand .rm-card').count(), 5);

    // Dragging along the hand moves a card, and onto the pile discards it.
    const [left, second] = await phone.locator('.rm-hand .rm-card').evaluateAll((els) => els.map((el) => el.dataset.card));
    const drag = async (code, to) => {
      const from = await card(code).boundingBox();
      const end = await to.boundingBox();
      await room.page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await room.page.mouse.down();
      await room.page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 8 });
    };
    await drag(left, phone.locator('.rm-hand .rm-card').last());
    await room.page.mouse.up();
    assert.equal(await phone.locator('.rm-hand .rm-card').last().getAttribute('data-card'), left);
    await room.sleep(450);

    // Let go of between the hand and the table, or with others picked, it stays where it was.
    await card(left).click();
    await card(second).click();
    await drag(left, phone.locator('.rm-pile'));
    await room.page.mouse.up();
    await says(phone, 'You can only discard one card');
    await room.sleep(450);
    await card(second).click();
    const { x, y, height } = await phone.locator('.rm-actions').boundingBox();
    const from = await card(left).boundingBox();
    await room.page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await room.page.mouse.down();
    await room.page.mouse.move(x + 20, y + height / 2, { steps: 8 });
    await room.page.mouse.up();
    await room.sleep(450);
    assert.equal(turn(), first, 'nothing was discarded');
    assert.equal(await phone.locator('.drag-holder').count(), 0);
    assert.equal(await card(left).evaluate((el) => getComputedStyle(el).opacity), '1', "it's back in the hand");

    // Sorting slides the cards, and a picked one stays lifted all the way.
    // The new card goes in with the others first, without changing how they're sorted.
    const ranks = () => phone.locator('.rm-hand .rm-card').evaluateAll((els) => els.map((el) => el.dataset.card));
    const ends = await phone.locator('.rm-hand').evaluate((hand) => {
      hand.parentElement.querySelector('.tool').click();
      return hand.querySelector('.picked').getAnimations().map((a) => a.effect.getKeyframes().slice(-1)[0].transform);
    });
    assert.ok(ends.every((to) => to !== 'none'), `a picked card ends up at ${ends}`);
    const suits = (await ranks()).filter((c) => c[0] !== '?').map((c) => 'SHCD'.indexOf(c[1]));
    assert.deepEqual(suits, [...suits].sort(), 'back in their suits');
    await room.sleep(400);
    await card(left).click();

    await drag(left, phone.locator('.rm-pile'));
    await room.shot('rummy-dragging', { host: phone });
    await room.page.mouse.up();
    await room.until(() => now().public.pile === left && turn() !== first, 'the discard');
    await room.shot('rummy-laid', { tv, host: phone, guest: phones[turn()] });

    // On to the end of the round. Laying and discarding go straight to the host's phone, adding by tapping.
    // The next person does it from a keyboard, and doesn't lose their place.
    const next = phones[turn()];
    await next.locator('.rm-pile').focus();
    await next.locator('.rm-pile').press('Enter');
    await room.until(() => now().public.drawn, 'the card off the pile');
    assert.ok(await next.evaluate(() => document.activeElement.classList.contains('rm-pile')), 'still on the pile');

    let added = false;
    while (now().public.phase === 'play') {
      const name = turn();
      if (!now().public.drawn) { await room.act(name, { type: 'draw', from: 'pack' }); continue; }
      const { hand, stuckWith } = room.secret(name);
      const three = threeOf(hand);
      if (three) { await room.act(name, { type: 'lay', cards: three }); continue; }
      const { melds } = now().public;
      const at = melds.findIndex((m) => hand.some((c) => addTo(m, [c])));
      if (at < 0) { await room.act(name, { type: 'discard', card: worst(hand.filter((c) => c !== stuckWith || hand.length === 1)) }); continue; }
      const fits = hand.find((c) => addTo(melds[at], [c]));
      if (added) { await room.act(name, { type: 'add', meld: at, cards: [fits] }); continue; }
      await card(fits, phones[name]).click();
      await phones[name].locator('.rm-meld.fits').first().waitFor();
      await room.shot('rummy-fits', { host: phones[name] });
      await phones[name].locator('.rm-table .rm-meld').nth(at).click();
      const both = button('Add it to the set', phones[name]);
      await room.until(async () => now().public.melds[at].length > melds[at].length || await both.isVisible(), 'the card to go down');
      if (await both.isVisible()) await both.click();
      await room.until(() => now().public.melds[at].length > melds[at].length, 'the card to go down');
      added = true;
    }
    await room.shot('rummy-reveal');
    const { out } = now().public;
    if (out) await tv.locator('.tv-heading').getByText(names[out]).waitFor();

    await fullTable(room);
    await phones.Host.getByRole('button', { name: /^Next round/ }).click();
    await room.until(() => now().public.index === 1 && now().public.phase === 'play', 'the next round');
    await room.sleep(1200);   // a skip in the first moment is taken for one meant for the round before
    for (const [name, page] of Object.entries(phones)) assert.equal(await page.locator('.rm-hand .rm-card').count(), 7, `${name} is dealt in again`);
    await skipWhoeverDrops(room, turn, () => now().public.move);
    await endGame(room, 'rummy', out ? `${names[out]} wins` : 'Nobody scored');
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
    await phones[b].locator('.outcome h2').getByText(`It was ${word}`).waitFor();
    // Everyone's scores, with what the drawing was worth to each.
    assert.equal(await phones[b].locator('.scores li .gain').count(), 3);
    await room.shot('sketchit-reveal');
    await endGame(room, 'sketchit', / tie$/);
  },

  async pausing(room) {
    const { phones, now, names, tv } = room;
    const button = (name, label) => phones[name].getByRole('button', { name: label, exact: true });
    await room.pick('sketchit');
    await room.start();
    const drawer = names[now().public.drawer];
    const [guesser] = Object.keys(phones).filter((name) => name !== drawer);
    await phones[drawer].locator('.si-word').first().click();
    await phones[guesser].getByLabel('Your guess').fill('half a gue');
    const pad = await phones[drawer].locator('.sk-pad').boundingBox();
    const line = async () => {
      await room.page.mouse.move(pad.x + 60, pad.y + 60);
      await room.page.mouse.down();
      await room.page.mouse.move(pad.x + 200, pad.y + 160, { steps: 6 });
    };
    await line();
    await room.page.mouse.up();
    await room.until(() => now().public.strokes.length === 1, 'the line');

    await button('Host', 'Game menu').click();
    await room.shot('pause-menu', { host: phones.Host });
    await phones.Host.locator('#sheet').press('Escape');
    await phones.Host.locator('#sheet').waitFor({ state: 'hidden' });

    // Half-way through another, so that one's lost, and nobody's told off for it.
    await line();
    // By hand would let go of the line.
    for (const label of ['Game menu', 'Pause']) await button('Host', label).evaluate((el) => el.click());
    await tv.locator('#held:not(.hidden)').waitFor();
    for (const phone of Object.values(phones)) {
      await phone.getByRole('status').getByText('Paused').waitFor();
      assert.equal(await phone.locator('.stage').evaluate((el) => getComputedStyle(el).visibility), 'hidden');
    }
    await room.page.mouse.up();
    const { left } = now().public;
    await phones.Gus.getByText('Waiting for Host').waitFor();
    for (const name of Object.keys(phones)) assert.equal(await button(name, 'Carry on').count(), name === 'Host' ? 1 : 0, 'only the host can');
    await room.shot('paused', { tv, host: phones.Host, guest: phones.Gus });
    assert.equal(await phones[drawer].locator('#toast.visible').count(), 0);
    await room.sleep(1500);
    assert.equal(now().public.left, left, 'the clock has stopped');

    await button('Host', 'Carry on').click();
    await room.until(() => now().public.deadline, 'the clock to start again');
    assert.ok(Math.abs(now().public.deadline - now().now - left) < 200, 'with what it had');
    await tv.locator('#held.hidden').waitFor({ state: 'attached' });
    assert.equal(await phones[guesser].getByLabel('Your guess').inputValue(), 'half a gue');
    assert.equal(now().public.strokes.length, 1);
    await line();
    await room.page.mouse.up();
    await room.until(() => now().public.strokes.length === 2, 'another line');

    // The word stays up until the host goes on, so there's nothing to pause.
    await room.act(drawer, { type: 'giveUp' });
    await phones.Gus.getByText('Waiting for Host').waitFor();
    await room.shot('sketchit-given-up');
    await button('Host', 'Game menu').click();
    assert.equal(await button('Host', 'Pause').count(), 0);
    await phones.Host.locator('#sheet').press('Escape');
    await phones.Host.locator('#sheet').waitFor({ state: 'hidden' });
    await room.sleep(500);   // a tap any sooner was meant for what was there before
    await button('Host', 'Next drawing').click();
    await room.until(() => now().public.turn === 1 && now().public.phase === 'choose', 'the next drawing');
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
    await room.tv.getByText(`${mate} is guessing`).waitFor();
    await room.shot('sketchit-teams-draw');
    // Here, as out loud a guess is worth the same however long this takes.
    await zoomsTheDrawing(room, phones[drawer]);
    await phones[drawer].getByRole('button', { name: `${mate} got it` }).click();
    await phones[drawer].getByRole('button', { name: 'Tap again to confirm' }).click();
    await room.until(() => now().public.phase === 'reveal', 'the reveal');
    await endGame(room, 'sketchit-teams', / & .* win$/);
    assert.match(await phones[mate].locator('.result h2').textContent(), /^You & .* win$/);
    assert.equal(await phones[mate].locator('.scores li').count(), 2, 'a row for each team');
  },

  async oddoneout(room) {
    const { phones, now, names, tv } = room;
    await room.pick('oddoneout', { rounds: 3 });
    await room.start();
    await room.until(() => now().public.phase === 'look', 'the first word');
    const button = (name, label) => phones[name].getByRole('button', { name: label });
    const people = Object.keys(phones);
    const speaker = () => names[now().public.speaker];

    // Nothing's showing until they turn it over, and then there's no telling them apart from the next seat.
    const bluffer = people.find((name) => room.secret(name).bluffing);
    const others = people.filter((name) => name !== bluffer);
    const secret = now().public.words[room.secret(others[0]).word];
    await room.shot('oddoneout-cover', { tv, phone: phones[others[0]] });
    const looks = [];
    for (const name of people) {
      const card = phones[name].locator('.na-card:visible');
      assert.match(await card.textContent(), /Tap to look/);
      assert.equal(await button(name, "I'm ready").count(), 0);
      await card.click();
      assert.equal(await card.locator('b').textContent(), name === bluffer ? "You're the bluffer" : secret);
      looks.push(await card.evaluate((el) => `${el.offsetHeight} ${el.nextElementSibling.offsetHeight} ${getComputedStyle(el.querySelector('b')).color}`));
    }
    assert.equal(new Set(looks).size, 1, looks.join());
    await room.shot('oddoneout-look', { tv, knows: phones[others[0]], bluffer: phones[bluffer] });
    // On a narrow phone it goes over two lines, and so do some of the words.
    const heights = await Promise.all([bluffer, others[0]].map((name) => phones[name].locator('.na-main').evaluate((el) => {
      el.style.width = '320px';
      const all = [...el.querySelectorAll('.na-card, .na-what')].map((part) => part.offsetHeight).join();
      el.style.width = '';
      return all;
    })));
    assert.equal(heights[0], heights[1]);
    // It turns itself back, and what's under it goes too.
    for (const name of [bluffer, others[0]]) {
      await phones[name].locator('.na-card').getByText('Tap to look').waitFor();
      assert.equal(await phones[name].locator('.na-what').isVisible(), false);
    }
    await button(people[0], "I'm ready").click();
    await tv.locator('.na-tv-person.got').waitFor();
    await phones[people[0]].getByText('Waiting for 2 people').waitFor();
    for (const name of people.slice(1)) await button(name, "I'm ready").click();

    // One go each, out loud.
    const goRound = async (shot) => {
      for (let n = 0; n < 3; n++) {
        await room.until(() => now().public.said === n, `go ${n}`);
        const name = speaker();
        await tv.locator('.na-tv-line').getByText(`${name}'s go`).waitFor();
        await button(name, "I've said it").waitFor();
        assert.equal(await phones[people.find((other) => other !== name)].getByRole('button', { name: "I've said it" }).count(), 0);
        if (shot && n === 1) await room.shot('oddoneout-go', { tv, speaker: phones[name], other: phones[people.find((other) => other !== name)] });
        await room.sleep(450);   // a tap any sooner was meant for the button before
        await button(name, "I've said it").click();
      }
      await room.until(() => now().public.phase === 'vote', 'the vote');
    };
    await goRound(true);

    // Everyone argues for as long as they like, and can change their mind.
    assert.equal(now().public.deadline, null);
    await tv.getByText('Talk it over, then vote').waitFor();
    const suspect = (name, who) => phones[name].locator('.na-suspect').filter({ hasText: who });
    assert.equal(await phones[bluffer].locator('.na-suspect').count(), 2, "nobody's asked about themselves");
    await suspect(others[0], others[1]).click();
    await suspect(others[0], bluffer).click();
    await phones[others[0]].locator('.na-suspect.on').filter({ hasText: bluffer }).waitFor();
    await suspect(bluffer, others[0]).click();
    await tv.locator('.na-tv-person.got').nth(1).waitFor();
    assert.equal(await tv.locator('.na-tv-for').count(), 0, 'only that they have voted');
    await room.shot('oddoneout-vote', { tv, voted: phones[others[0]], other: phones[others[1]] });
    await suspect(others[1], bluffer).click();

    await phones[bluffer].getByText('Look at the TV').waitFor();
    await tv.locator('.na-tv-name.up').getByText(bluffer).waitFor();
    assert.equal(await tv.locator('.na-tv-is.up').count(), 0, 'the votes come first');
    await tv.locator('.na-tv-person').filter({ hasText: new RegExp(`^${others[0]}for ${bluffer}$`) }).waitFor();
    await room.shot('oddoneout-votes', { tv });
    await tv.locator('.na-tv-is.up').getByText('The bluffer!').waitFor();
    await room.shot('oddoneout-caught', { tv, phone: phones[bluffer] });
    await room.until(() => now().public.phase === 'guess', 'their guess');
    assert.equal(await button(bluffer, "That's the word").isDisabled(), true);
    await phones[bluffer].getByRole('button', { name: secret, exact: true }).click();
    await room.shot('oddoneout-guess', { tv, bluffer: phones[bluffer], other: phones[others[0]] });
    await button(bluffer, "That's the word").click();
    await tv.locator('.na-tv-board > .secret').getByText(secret, { exact: true }).waitFor();
    await phones[bluffer].getByText('Caught, but you knew the word').waitFor();
    assert.deepEqual(now().public.players.filter(({ score }) => score).map(({ id, score }) => [names[id], score]), [[bluffer, 1]]);
    await room.shot('oddoneout-named', { tv, bluffer: phones[bluffer], host: phones.Host });

    // Nobody can agree the next time.
    await room.sleep(500);
    await phones.Host.getByRole('button', { name: 'Next round' }).click();
    await room.until(() => now().public.index === 1, 'round two');
    for (const name of people) {
      await phones[name].getByText('Tap to look').click();
      await room.sleep(150);
      await button(name, "I'm ready").click();
    }
    await goRound();
    for (const [i, name] of people.entries()) await suspect(name, people[(i + 1) % 3]).click();
    await tv.locator('.na-tv-name.up').getByText("It's a tie").waitFor();
    await tv.locator('p.up').getByText('It was').waitFor();
    await room.shot('oddoneout-tie', { tv });
    await phones.Host.getByText('got away with it').waitFor({ timeout: 15_000 });
    await room.shot('oddoneout-away');
    await endGame(room, 'oddoneout', /wins|tie$/);
  },

  async headstart(room) {
    const { phones, now, names, tv } = room;
    await room.pick('headstart', { rounds: 2 });
    await room.start();
    await phones.Gus.getByText('Look at the TV').waitFor();
    // The letter's big and in the middle, then it's in the corner with the categories coming up beside it.
    const { x: edge, width: across } = await tv.locator('.hs-tv').boundingBox();
    const place = async () => { const { x, width } = await tv.locator('.hs-tv-glide').boundingBox(); return { middle: (x - edge + width / 2) / across, width: width / across }; };
    await room.sleep(1300);
    const big = await place();
    assert.ok(Math.abs(big.middle - 0.5) < 0.01, `the letter's middle is ${big.middle} of the way across`);
    await room.shot('headstart-deal');
    await tv.locator('.hs-tv-categories > .up').nth(2).waitFor();
    assert.equal(await tv.locator('.hs-tv-categories > .up').count(), 3);
    assert.equal(await tv.locator('.hs-tv-write .time').textContent(), '1:30', "the clock's waiting");
    const small = await place();
    assert.ok(small.middle < 0.2 && Math.abs(small.width - big.width / 2) < 0.01, 'the letter has moved aside');
    await room.shot('headstart-categories');
    await room.until(() => now().public.phase === 'write', 'the clock to start');
    const { letter, categories } = now().public;
    const [a, b, c] = Object.keys(phones);
    const boxes = (name) => phones[name].locator('.hs-field input');
    const button = (name, label) => phones[name].getByRole('button', { name: label, exact: true });
    const type = async (name, i, text) => { await boxes(name).nth(i).fill(text); await boxes(name).nth(i).press('Enter'); };

    // Enter goes on to the next, and one that doesn't begin with the letter says so.
    await type(a, 0, `${letter}ananas`);
    assert.equal(await boxes(a).nth(1).evaluate((el) => el === document.activeElement), true);
    await type(a, 1, 'xylophone');   // X never comes up
    await phones[a].locator('.hs-field.wrong').waitFor();
    assert.equal(await phones[a].locator('.hs-wrong:visible').count(), 1);
    await room.until(() => room.secret(a).sheet[0] === `${letter}ananas`, 'the first answer to get there');
    assert.ok(!JSON.stringify(now().public).includes('ananas'), 'nobody sees it yet');
    await room.shot('headstart-wrong', { tv, a: phones[a] });
    await type(a, 1, `the ${letter}ig one`);
    assert.equal(await phones[a].locator('.hs-field.wrong').count(), 0);

    // What's in a box gets there without leaving it, and is still there after a reload.
    await boxes(b).nth(0).fill(`${letter}anana`);
    await room.until(() => room.secret(b).sheet[0] === `${letter}anana`, 'it to be sent by itself');
    await phones[b].evaluate(() => window.location.reload());
    await phones[b].locator('.hs-field').first().waitFor();
    assert.equal(await boxes(b).nth(0).inputValue(), `${letter}anana`);
    await type(b, 1, `${letter}onsense`);
    await type(c, 0, `${letter}read`);
    await type(c, 1, `${letter}utter`);

    // Being done can be taken back.
    await button(a, 'Done').click();
    await tv.locator('.tv-score.got').waitFor();
    assert.equal(await boxes(a).first().isDisabled(), true);
    await room.shot('headstart-write', { tv, a: phones[a], b: phones[b] });
    await button(a, 'Change it').click();
    await button(a, 'Done').waitFor();
    for (const name of [a, b, c]) await button(name, 'Done').click();

    // Two had the same, so there's only the other one to argue about.
    await room.until(() => now().public.phase === 'check', 'the first category');
    assert.equal(now().public.category, categories[0]);
    assert.deepEqual(now().public.answers.map((answer) => answer.verdict).sort(), ['counts', 'shared']);
    await phones[a].locator('.hs-answer').first().waitFor();
    assert.equal(await button(a, 'Challenge').count(), 1);
    assert.equal(await button(c, 'Challenge').count(), 0, 'nobody challenges their own');
    await room.shot('headstart-shared', { tv, a: phones[a], c: phones[c] });
    await room.sleep(500);
    await phones.Host.getByRole('button', { name: 'Next category' }).click();
    await room.until(() => now().public.category === categories[1], 'the next category');
    assert.equal(now().public.answers.length, 3);

    // One's voted out, and one stands.
    const challenge = async (from, by) => {
      const row = phones[from].locator('.hs-answer').filter({ hasText: by });
      await row.getByRole('button', { name: 'Challenge' }).click();
      assert.equal(now().public.phase, 'check', 'the first tap only asks');
      await row.getByRole('button', { name: 'Tap again' }).click();
      await room.until(() => now().public.phase === 'vote', 'the vote');
    };
    await challenge(a, b);
    assert.equal(names[now().public.challenge.by], b);
    await phones[c].getByText('Does it count?').waitFor();
    await tv.locator('.hs-tv-vote').waitFor();
    await room.shot('headstart-vote', { tv, a: phones[a], b: phones[b], c: phones[c] });
    await button(c, 'No').click();
    await tv.locator('.hs-tv-answer.out').waitFor();
    assert.equal(await phones[c].locator('.hs-answer').filter({ hasText: b }).getByRole('button').count(), 0, "it's settled");
    await room.shot('headstart-out', { tv, a: phones[a], c: phones[c] });
    await challenge(b, c);
    await button(a, 'Yes').click();
    await room.until(() => now().public.phase === 'check', 'a tie');
    assert.equal(await tv.locator('.hs-tv-answer.out').count(), 1, 'a tie lets it stand');

    // The rest had nothing in them, so it's on to the scores.
    await phones[b].getByText('Waiting for Host').waitFor();
    await room.sleep(1000);   // a tap any sooner was meant for the vote
    await phones.Host.getByRole('button', { name: 'See the scores' }).click();
    await room.until(() => now().public.phase === 'result', 'the scores');
    assert.deepEqual(Object.fromEntries(now().public.players.map((p) => [names[p.id], p.gain])), { [a]: 1, [b]: 0, [c]: 2 });
    await room.shot('headstart-result');
    await phones.Host.getByRole('button', { name: 'Next round' }).click();
    await room.until(() => now().public.index === 1, 'another letter');
    assert.notEqual(now().public.letter, letter);
    await endGame(room, 'headstart', `${c} wins`);
  },

  async bitsus(room) {
    const { phones, now, names, tv } = room;
    await room.pick('bitsus');
    await phones.Host.getByRole('button', { name: '2 each', pressed: true }).waitFor();
    // Somebody to watch, for what they shouldn't be told.
    const [watcher] = Object.keys(phones).slice(-1);
    await room.send('Host', { t: 'seat', id: room.idOf(watcher), playing: false });
    await room.start();
    const button = (name, label) => phones[name].getByRole('button', { name: label, exact: true });
    const cast = () => {
      const speakers = now().public.speakers.map((id) => names[id]);
      return { guesser: names[now().public.guesser], honest: speakers.find((name) => !room.secret(name).lie), liars: speakers.filter((name) => room.secret(name).lie) };
    };

    // The guesser knows this one.
    let { guesser, honest, liars } = cast();
    const { question } = now().public;
    await tv.getByText(question).waitFor();
    await phones[guesser].getByText(question).waitFor();
    await button(guesser, 'I know this one').click();
    await button(guesser, 'Tap again for another').click();
    await room.until(() => now().public.n === 2, 'another question');
    assert.notEqual(now().public.question, question);
    ({ guesser, honest, liars } = cast());
    assert.equal(liars.length, 2);

    // Nobody but the people with something to say is told the answer.
    const { real } = room.secret(honest);
    await phones[honest].getByText('Say the real answer').waitFor();
    for (const name of liars) await phones[name].getByText('Make something up').waitFor();
    for (const page of [tv, phones[guesser], phones[watcher]]) assert.ok(!(await page.locator('body').textContent()).includes(real), 'the answer is out');
    // The honest one's phone looks like everyone else's from where the guesser's sitting.
    const shape = (name) => phones[name].locator('.bs-screen').evaluate((el) => [...el.querySelectorAll('*:not(.feel):not(.feel *)')].map((it) => [it.className, getComputedStyle(it).color, Math.round(it.getBoundingClientRect().top)].join()));
    assert.deepEqual(await shape(honest), await shape(liars[0]));
    await button(liars[0], "I'm ready").click();
    await room.until(() => now().public.ready.length === 1, 'the first to be ready');
    await room.shot('bitsus-think', { tv, guesser: phones[guesser], honest: phones[honest], ready: phones[liars[0]], liar: phones[liars[1]], watcher: phones[watcher] });
    assert.equal(await tv.locator('.bs-tv-row > .asleep').count(), 3, "the TV doesn't say who's ready");
    assert.equal(now().room.stillToGo.length, 3, "and nor does the host's menu");
    const top = async () => Math.round((await tv.locator('.bs-tv-question').boundingBox()).y);
    const before = await top();
    for (const name of [liars[1], honest]) await button(name, "I'm ready").click();

    // They give their answers, and one's caught.
    await room.until(() => now().public.phase === 'ask', 'the answers');
    await tv.getByText(/^Say your answers, starting with/).waitFor();
    assert.equal(await top(), before, 'the question stays where it is');
    await button(guesser, "Don't pick anyone").waitFor();
    await room.shot('bitsus-ask', { tv, guesser: phones[guesser], honest: phones[honest], liar: phones[liars[0]], watcher: phones[watcher] });
    const pick = async (name) => {
      await button(guesser, name).click();
      assert.equal(now().public.phase, 'ask', 'the first tap only asks');
      await button(guesser, `${name}? Tap again`).click();
      await room.until(() => now().public.phase === 'turn', 'the pause');
    };
    const listTop = async () => Math.round((await phones[guesser].locator('.bs-people').boundingBox()).y);
    const list = await listTop();
    await pick(liars[0]);
    await tv.getByText(`Is ${liars[0]} lying?`).waitFor();
    await room.shot('bitsus-turn', { tv, guesser: phones[guesser], picked: phones[liars[0]] });
    await tv.getByText(`Who else is lying, ${guesser}?`).waitFor();
    await phones[liars[0]].getByText(`${guesser} caught you`).waitFor();
    assert.equal(await listTop(), list, 'the names stay where they are');
    // Gus's phone is an iPhone, so there's nothing to feel on it.
    const feels = async (name, touch) => name === 'Gus' || (await room.felt(name)).includes(touch);
    assert.ok(await feels(liars[0], '120'), 'whoever is caught feels it');
    assert.ok(await feels(guesser, '30 40 30'), 'and so does whoever caught them');
    assert.ok(liars[1] === 'Gus' || !(await room.felt(liars[1])).includes('120'));
    await room.shot('bitsus-caught', { tv, guesser: phones[guesser], caught: phones[liars[0]], liar: phones[liars[1]] });

    // They stop while they're ahead.
    await button(guesser, 'Stop there and keep 1').click();
    await button(guesser, 'Tap again').click();
    await room.until(() => now().public.phase === 'result', 'the result');
    await tv.getByText(real, { exact: true }).waitFor();
    assert.deepEqual(now().public.players.filter((p) => p.gain).map((p) => [names[p.id], p.gain]).sort(), [[guesser, 1], [liars[1], 1]].sort());
    await room.sleep(1000);   // for the answer, after the cards
    await room.shot('bitsus-stopped', { tv, guesser: phones[guesser], honest: phones[honest], watcher: phones[watcher] });

    // The next guesser falls for the honest one.
    await room.sleep(1000);   // a tap any sooner was meant for the last screen
    await button('Host', 'Next question').click();
    await room.until(() => now().public.turn === 1, 'the next question');
    ({ guesser, honest, liars } = cast());
    for (const name of [honest, ...liars]) await button(name, "I'm ready").click();
    await room.until(() => now().public.phase === 'ask', 'the answers');
    await pick(honest);
    await room.until(() => now().public.phase === 'result', 'the result');
    await tv.getByText('Fooled').waitFor();
    assert.equal(now().public.players.find((p) => names[p.id] === honest).gain, 2);
    await room.sleep(1000);
    await room.shot('bitsus-fooled', { tv, guesser: phones[guesser], honest: phones[honest] });

    // The next catches everyone.
    await room.sleep(1000);
    await button('Host', 'Next question').click();
    await room.until(() => now().public.turn === 2, 'the next question');
    ({ guesser, honest, liars } = cast());
    for (const name of [honest, ...liars]) await button(name, "I'm ready").click();
    await room.until(() => now().public.phase === 'ask', 'the answers');
    await pick(liars[0]);
    await tv.getByText(`Who else is lying, ${guesser}?`).waitFor();
    await pick(liars[1]);
    await room.until(() => now().public.phase === 'result', 'the result');
    assert.equal(now().public.players.find((p) => names[p.id] === guesser).gain, 3);
    await tv.getByText('Got them all').waitFor();
    await room.sleep(1000);
    await room.shot('bitsus-all', { tv, guesser: phones[guesser] });
    await endGame(room, 'bitsus', /wins?$|tie$/);
  },

  async mistitled(room) {
    const { phones, now, names, tv } = room;
    await room.pick('mistitled');
    await room.start();
    const everyone = Object.keys(phones);
    const button = (name, label) => phones[name].getByRole('button', { name: label, exact: true });

    // Everyone draws at once. What one person draws is nobody else's business yet.
    const drawLine = async (name, y) => {
      const lines = () => room.secret(name).page.length;
      const before = lines();
      const pad = await phones[name].locator('.sk-pad').boundingBox();
      await room.page.mouse.move(pad.x + 60, pad.y + y);
      await room.page.mouse.down();
      await room.page.mouse.move(pad.x + 200, pad.y + y + 100, { steps: 6 });
      await room.page.mouse.up();
      await room.until(() => lines() === before + 1, `${name}'s line`);
    };
    assert.equal(await button('Host', 'Done').isDisabled(), true, 'nothing drawn yet');
    for (const name of everyone) await drawLine(name, 40);
    assert.equal(new Set(everyone.map((name) => room.secret(name).prompt)).size, 3);
    assert.equal(now().public.strokes, undefined);

    // Being done can be taken back, and the drawing doesn't move for either.
    const top = async () => Math.round((await phones.Host.locator('.sk-pad').boundingBox()).y);
    const drawingTop = async (name) => Math.round((await phones[name].locator('.sk-page').boundingBox()).y);
    const before = await top();
    const prompts = Object.fromEntries(everyone.map((name) => [name, room.secret(name).prompt]));
    await button('Host', 'Done').click();
    await tv.locator('.mt-tv-pages .ready').waitFor();
    await room.shot('mistitled-draw');
    assert.equal(await top(), before);
    await button('Host', 'Change it').click();
    await button('Host', 'Done').waitFor();
    await drawLine('Host', 90);
    for (const name of everyone) await button(name, 'Done').click();
    await room.until(() => now().public.phase === 'title', 'the first drawing to go up');

    const artist = names[now().public.artist];
    const [a, b] = everyone.filter((name) => name !== artist);
    const title = async (name, text) => {
      await phones[name].getByLabel('Your title').fill(text);
      await button(name, 'Send').click();
    };
    await phones[artist].getByText('making up a title for it').waitFor();
    await title(a, 'my first idea');
    await button(a, 'Change it').click();
    const typing = await drawingTop(a);
    await title(a, 'a fish with a plan');
    await phones[a].getByText('a fish with a plan').waitFor();
    assert.equal(await drawingTop(a), typing, 'the drawing stays put once a title is in');
    await tv.locator('.tv-score.got').waitFor();
    assert.equal(await tv.getByText('a fish with a plan').count(), 0, 'nobody sees it yet');
    await room.shot('mistitled-title', { tv, artist: phones[artist], a: phones[a], b: phones[b] });
    await title(b, 'The Saddest Trumpet');

    // Four titles, all set out alike, and nobody's offered their own.
    await room.until(() => now().public.phase === 'vote', 'the vote');
    const texts = now().public.titles.map((t) => t.text);
    assert.equal(texts.length, 4);
    assert.equal(await phones[a].locator('.bluff-pick').count(), 3);
    assert.equal(await phones[a].getByRole('button', { name: 'A fish with a plan' }).count(), 0);
    assert.equal(await phones[artist].locator('.bluff-pick').count(), 2, 'the ones that were made up');
    await phones[a].getByRole('button', { name: 'The saddest trumpet' }).click();
    await phones[artist].getByRole('button', { name: 'A fish with a plan' }).click();
    await room.shot('mistitled-vote', { tv, artist: phones[artist], a: phones[a], b: phones[b] });
    const real = texts.find((text) => text.toLowerCase() === prompts[artist]);
    await phones[b].getByRole('button', { name: real, exact: true }).click();

    // The TV goes through it first: who was fooled, then the real one on the label.
    await phones[a].getByText('Look at the TV').waitFor();
    await tv.getByText('Made up by').waitFor();
    await room.shot('mistitled-fooled', { tv });
    await tv.getByText('Found by').waitFor();
    assert.equal(await tv.getByText(real).count(), 1, 'said once');
    await room.shot('mistitled-real', { tv });
    await tv.locator('.mt-tv-label.on').waitFor();
    assert.equal(await tv.locator('.mt-tv-label').textContent(), real);
    await phones[b].getByText(`You fooled ${a}`).waitFor();
    await phones[a].getByText(`${artist} liked yours best`).waitFor();
    assert.deepEqual(Object.fromEntries(now().public.players.map((p) => [names[p.id], p.score])), { [a]: 50, [b]: 150, [artist]: 25 });
    await room.shot('mistitled-result', { tv, artist: phones[artist], a: phones[a], host: phones.Host });
    await phones.Host.getByRole('button', { name: /^Next drawing/ }).click();
    await room.until(() => now().public.at === 1, 'the next drawing');
    await endGame(room, 'mistitled', `${b} wins`);
  },

  async looselydefined(room) {
    const { phones, now, names, tv } = room;
    await room.pick('looselydefined');
    await room.start();
    const [a, b, c] = Object.keys(phones);
    const { word } = now().public;
    const box = (name) => phones[name].getByLabel('Your meaning');
    const write = async (name, text) => {
      await box(name).fill(text);
      await phones[name].getByRole('button', { name: 'Send', exact: true }).click();
    };
    await tv.getByText(word, { exact: true }).waitFor();

    // Enter sends it, it can be changed, and nobody else sees it. None of these gives away any word there is.
    await box(a).fill('A xylophone for a walrus.');
    // Light on dark, not whatever colour the browser has for a box.
    const [text, back] = await box(a).evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor].map((c) => Number(c.match(/\d+/)[0])));
    assert.ok(text - back > 150, `${text} on ${back} can't be read`);
    await box(a).press('Enter');
    await phones[a].getByText('A xylophone for a walrus.').waitFor();
    await room.until(() => now().public.ready.length === 1, 'the first one in');
    await phones[a].getByRole('button', { name: 'Change it' }).click();
    await room.until(() => now().public.ready.length === 0, 'everyone to know it is being changed');
    // It says when there's not much room left.
    await box(a).fill('x'.repeat(60));
    await phones[a].getByText('Room for 10 more letters').waitFor();
    await write(a, 'a xylophone for a very shy walrus');
    await phones[a].getByText('a xylophone for a very shy walrus').waitFor();
    await tv.locator('.tv-score.got').waitFor();
    assert.equal(await tv.getByText('walrus').count(), 0, 'nobody sees it yet');
    await room.shot('looselydefined-write', { tv, a: phones[a], b: phones[b] });
    await write(b, 'the queue at a yoghurt museum');
    // The host goes on without the last of them, and what's in their box still counts.
    await box(c).fill('zip that only opens on thursdays');
    await room.sleep(1000);
    await room.send('Host', { t: 'skip' });

    // All set out alike, and nobody's offered their own.
    await room.until(() => now().public.phase === 'vote', 'the vote');
    const texts = now().public.answers.map(({ text }) => text);
    assert.equal(texts.length, 4);
    assert.ok(texts.includes('Xylophone for a very shy walrus') && texts.includes('Queue at a yoghurt museum'), texts.join());
    assert.equal(await phones[a].locator('.bluff-pick').count(), 3);
    assert.equal(await phones[a].getByRole('button', { name: 'Xylophone for a very shy walrus' }).count(), 0);
    const made = ['Xylophone for a very shy walrus', 'Queue at a yoghurt museum', 'Zip that only opens on thursdays'];
    const real = texts.find((text) => !made.includes(text));
    const pick = (name, text) => phones[name].getByRole('button', { name: text, exact: true }).click();
    await pick(b, made[0]);
    await pick(c, made[0]);
    await room.shot('looselydefined-vote', { tv, a: phones[a], b: phones[b] });
    await pick(a, real);

    // The TV goes through it first, and writes the real one in as it says who found it. The scores come after.
    await phones[a].getByText('Look at the TV').waitFor();
    await tv.getByText('Made up by').waitFor();
    await room.shot('looselydefined-fooled', { tv });
    await tv.getByText('Found by').waitFor();
    assert.equal(await tv.locator('.ld-tv-meaning.written').textContent(), real);
    assert.equal(await tv.locator('.tv-split').getByText(real).count(), 1, 'said once');
    await room.shot('looselydefined-real', { tv });
    assert.equal(await tv.locator('.tv-score').count(), 0, 'not yet');
    await tv.locator('.tv-score').first().waitFor();
    await phones[a].getByText('You found it').waitFor();
    assert.deepEqual(Object.fromEntries(now().public.players.map((p) => [names[p.id], p.score])), { [a]: 200, [b]: 0, [c]: 0 });
    assert.ok((await room.felt('Host')).includes('30 40 30'), 'whoever got something feels it');
    assert.ok(!(await room.felt('Gwen')).includes('30 40 30'));
    await room.shot('looselydefined-result', { tv, a: phones[a], b: phones[b] });
    await phones.Host.getByRole('button', { name: 'Next word' }).click();
    await room.until(() => now().public.index === 1, 'the next word');
    assert.notEqual(now().public.word, word);
    await endGame(room, 'looselydefined', `${a} wins`);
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

    await trace(room, phones.Host.locator('.th-cell'), threeLetters(now().public)[0]);
    await room.until(() => now().public.count === 1, 'the word');
    await room.shot('tileheist-play');
    await endGame(room, 'tileheist', 'Host wins');
    await boardUnderTheResult(phones.Host, '.th-board');
  },

  async threads(room) {
    const { phones, now, tv } = room;
    await room.pick('threads', { time: 60, rounds: 3 });
    await room.start();
    await room.shot('threads-ready');
    await room.until(() => now().public.phase === 'play', 'the letters', 15_000);
    const [shared, mine, his] = threeLetters(now().public);
    const cells = phones.Host.locator('.lt-cell');
    // The end of the thread goes with the finger, and comes away with it.
    const loose = phones.Host.locator('.lt-thread path').nth(1);
    const from = await cells.nth(shared[0]).boundingBox();
    await room.page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await room.page.mouse.down();
    await room.page.mouse.move(from.x + from.width * 0.8, from.y + from.height / 2, { steps: 3 });
    assert.match(await loose.getAttribute('d'), /^M.+L/);
    await room.page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await room.page.mouse.up();
    assert.equal(await loose.getAttribute('d'), '');
    await phones.Host.getByRole('button', { name: 'Clear' }).click();
    await trace(room, cells, shared);
    await room.until(() => now().public.sides.some((side) => side.count === 1), 'the first word');
    // A tap at a time works too.
    for (const i of mine) await cells.nth(i).click();
    await room.shot('threads-tapping');
    await phones.Host.getByRole('button', { name: 'Add' }).click();
    await room.until(() => now().public.sides.some((side) => side.count === 2), 'the second');
    await trace(room, cells, mine);
    await phones.Host.getByRole('alert').getByText(/^You've got/).waitFor();
    for (const path of [shared, his]) await room.act('Gus', { type: 'word', round: 0, path });
    await room.shot('threads-play');
    await room.until(() => now().public.phase === 'reveal', 'the end of the clock', 70_000);
    await phones.Host.getByText('Look at the TV').waitFor();
    await tv.locator('.lt-tv-worth').waitFor();
    await room.shot('threads-best');
    await tv.getByText('Nobody found').waitFor();
    await tv.locator('.lt-tv-word').evaluate((el) => { el.dataset.kept = ''; });
    await phones.Host.locator('.lt-found .shared').waitFor();
    await room.until(() => now().public.deadline == null, 'the reveal to be over');
    await room.sleep(300);
    assert.equal(await tv.locator('.lt-tv-word[data-kept]').count(), 1, "the last word doesn't sew itself again");
    assert.equal(await phones.Host.locator('.lt-found li').count(), 2);
    await phones.Host.locator('.outcome h2').getByText('1 word nobody else found').waitFor();
    await phones.Gwen.locator('.outcome h2').getByText('No words this time').waitFor();
    assert.equal(await phones.Host.locator('.lt-found .shared i').count(), 1, 'a dot for who else had it');
    await phones.Gus.locator('.next', { hasText: 'Round 2 of 3' }).waitFor();
    const felt = await room.felt('Host');
    assert.ok(felt.includes('8') && felt.includes('30') && felt.includes('120'), 'each letter, a word that counts and one that does not');
    await room.shot('threads-result', { tv, host: phones.Host, guest: phones.Gus, none: phones.Gwen });
    await phones.Host.getByRole('button', { name: 'Next round' }).click();
    await room.until(() => now().public.index === 1, 'the next round');
    await room.shot('threads-again');
    await endGame(room, 'threads', 'tie');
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
    assert.match(await phones[first].locator('.result h2').textContent(), /^You win/);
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
      await room.until(() => room.secret(who).choices, 'the boxes to choose from');
      await room.act(who, { type: 'score', box: Object.keys(room.secret(who).choices)[0] });
      await room.until(() => now().public.over || now().public.turn > turn, 'the turn to pass');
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

  /** Everyone together, with one dial between them. */
  async harmony(room) {
    const { phones, now, names, page, tv } = room;
    await room.pick('harmony', { laps: 1 });
    await phones.Host.getByRole('button', { name: 'Together' }).waitFor();
    await room.shot('harmony-setup', { host: phones.Host, guest: phones.Gus });
    await room.start();
    await tv.getByText('Write your clues').waitFor();
    await tv.getByText('6 to win').waitFor();

    // One dial, which can be swapped once, for one pointing somewhere else. A clue that gives it away says why.
    const write = async (name, text) => {
      await phones[name].getByLabel('Your clue').fill(text);
      await phones[name].getByRole('button', { name: 'Done' }).click();
    };
    await room.shot('harmony-write');
    // The keyboard takes most of the room, and the dial makes do with what's left.
    const dialSize = () => phones.Gus.locator('.dial-ticks').evaluate((el) => el.getBoundingClientRect().height);
    const roomy = await dialSize();
    const squeeze = (height) => phones.Gus.locator('.hm-player').evaluate((el, h) => { el.style.flex = h && 'none'; el.style.height = h; }, height);
    await squeeze('380px');
    await room.until(async () => await dialSize() < roomy * 0.8, 'a smaller dial');
    await squeeze('');
    await room.until(async () => await dialSize() === roomy, 'the dial as it was');
    const knobAt = async (where) => Number((await where.locator('.dial-knob').getAttribute('transform')).match(/[\d.]+/)[0]);
    const points = (where, at) => room.until(async () => Math.abs(await knobAt(where) - (135 + at * 2.7)) < 1, `the knob to point to ${at}`);
    assert.equal(await phones.Gus.locator('.dial [class*="zone-"]').count(), 0, 'what a guess is worth can wait');
    const { top, spot } = room.secret('Gus');
    await points(phones.Gus, spot);
    await phones.Gus.getByLabel('Your clue').fill('Half a clue');
    await phones.Gus.getByRole('button', { name: 'Swap for another' }).click();
    await room.until(() => room.secret('Gus').top !== top, 'the other dial');
    assert.notEqual(room.secret('Gus').spot, spot);
    await points(phones.Gus, room.secret('Gus').spot);
    await phones.Gus.getByText(room.secret('Gus').top, { exact: true }).waitFor();
    assert.equal(await phones.Gus.getByRole('button', { name: 'Swap for another' }).isVisible(), false);
    assert.equal(await phones.Gus.getByLabel('Your clue').inputValue(), '');
    await write('Host', '50 of them');
    await phones.Host.getByText('No numbers in a clue').waitFor();
    await write('Host', 'Karaoke');
    await phones.Host.getByText('Waiting for 2 people').waitFor();
    await tv.locator('.tv-score.got', { hasText: 'Host' }).waitFor();
    await write('Gus', 'Zigzagging across a hill');
    await phones.Host.getByText('Waiting for Gwen').waitFor();
    assert.equal(await phones.Gus.getByRole('button', { name: 'Game menu' }).count(), 0, 'only the host can go on without them');
    await room.shot('harmony-waiting', { host: phones.Host });
    await write('Gwen', 'Zoos');

    await room.until(() => now().public.phase === 'guess', 'the first clue');
    const giver = names[now().public.giver];
    const [a, b] = Object.keys(phones).filter((n) => n !== giver);
    await tv.getByText(now().public.clue).waitFor();
    // Nothing to give away on a dial nobody has turned. Only the clue giver sees the zones.
    for (const page of [tv, phones[a], phones[b], phones[giver]]) await points(page, 50);
    const zones = (where) => where.locator('.dial-ticks .zone-0').count();
    assert.deepEqual([await zones(phones[giver]), await zones(phones[a]), await zones(tv)], [3, 0, 0]);
    assert.equal(await phones[a].getByRole('button', { name: 'Turn the dial' }).isDisabled(), true);

    // A finger, or a mouse here, turns it. Everyone sees it move, and nobody else can take hold of it.
    const wheel = await phones[a].locator('.dial-knob').boundingBox();
    const [x, y] = [wheel.x + wheel.width / 2, wheel.y + wheel.height / 2];
    await page.mouse.move(x - 90, y);
    await page.mouse.down();
    await phones[b].getByRole('button', { name: `${a} is turning it` }).waitFor();
    assert.equal(await phones[b].locator('.dial.free').count(), 0);
    await page.mouse.move(x, y - 90, { steps: 6 });
    await room.until(async () => Math.abs(await knobAt(tv) - 270) < 3, 'the TV to follow');
    await page.mouse.move(x + 90, y, { steps: 6 });
    await room.until(async () => Math.abs(await knobAt(phones[b]) - 360) < 3, 'the other phone to follow');
    await page.mouse.up();
    await room.until(() => !now().public.holder, 'them to let go');
    const turned = now().public.dial;
    assert.ok(Math.abs(turned - 83) <= 2, `it's where the finger left it, not ${turned}`);
    // Round past the end, it stays there instead of jumping to the other.
    await page.mouse.down();
    await page.mouse.move(x + 70, y + 75, { steps: 4 });
    await page.mouse.move(x - 70, y + 75, { steps: 8 });
    await page.mouse.up();
    await room.until(() => now().public.dial === 100, 'the end of the dial');
    await page.mouse.click(x + 90, y);
    await room.until(() => now().public.dial === turned, 'a tap');

    // Everyone has to agree, and moving it means asking again.
    await phones[a].getByRole('button', { name: 'Ready' }).click();
    for (const name of [a, giver]) await phones[name].getByText(`Waiting for ${b}`).waitFor();
    // It can be taken back without touching the dial.
    await room.sleep(500);
    await phones[a].getByRole('button', { name: 'Change it' }).click();
    await room.until(() => !now().public.ready.length, 'them to change their mind');
    await phones[a].getByRole('button', { name: 'Ready' }).click();
    await tv.locator('.tv-score.got', { hasText: a }).waitFor();
    await room.shot('harmony-guess', { tv, giver: phones[giver], ready: phones[a], other: phones[b] });
    await phones[b].getByRole('slider').focus();
    await phones[b].getByRole('slider').press('ArrowUp');
    await room.until(() => now().public.dial === turned + 1, 'the arrow key');
    await phones[a].getByRole('button', { name: 'Ready' }).click();
    // Five away is the second zone. They can say yes to it before the knob has caught up.
    await room.act(b, { type: 'pin', at: room.secret(giver).secret + 5 });
    for (const name of [a, b]) await phones[name].getByRole('button', { name: 'Ready' }).click();
    await room.until(() => now().public.phase === 'reveal', 'the reveal');
    await tv.locator('.dial.landed').waitFor();
    for (const page of [tv, phones[a], phones[giver]]) {
      await page.locator('.dial.landed').waitFor();
      await wordsUnderTheEnds(page);
      assert.ok(Math.abs(await knobAt(page) - (135 + now().public.dial * 2.7)) < 1, 'it stays where they left it');
    }
    await tv.locator('.hm-tv-total .note', { hasText: '+3' }).waitFor();
    for (const name of [a, giver]) await phones[name].locator('.hm-made', { hasText: '+3' }).waitFor();
    await room.sleep(600);
    await room.shot('harmony-reveal', { tv, giver: phones[giver], guesser: phones[a] });
    // The same dial goes on to the next clue: the zones go, and it turns back to the middle without moving.
    const middle = () => tv.locator('.dial-knob').evaluate((el) => { const { left, top, width, height } = el.getBoundingClientRect(); return [left + width / 2, top + height / 2].map(Math.round); });
    const was = await middle();
    await tv.locator('.dial').evaluate((el) => { el.wasHere = true; });
    await room.until(() => !now().public.deadline, 'the reveal to finish');
    await phones[a === 'Host' ? b : a].getByText('Waiting for Host').waitFor();
    await phones.Host.getByRole('button', { name: 'Next clue' }).click();
    await room.until(() => now().public.turn === 1 && now().public.phase === 'guess', 'the next clue');
    await points(tv, 50);
    assert.ok(await tv.locator('.dial').evaluate((el) => el.wasHere));
    assert.deepEqual(await middle(), was);
    await room.until(async () => await tv.locator('.dial [class*="zone-"]').count() === 0, 'the zones to go');
    await endGame(room, 'harmony', 'Not this time');
  },

  async 'harmony for two'(room) {
    const { phones, now, names, tv } = room;
    await room.pick('harmony', { laps: 1 });
    assert.equal(await phones.Host.getByText('How to play').count(), 0, 'there is only the one way');
    /** Both write, then the first clue is guessed exactly. */
    const first = async () => {
      await room.until(() => now().public?.phase === 'write', 'the writing');
      for (const name of Object.keys(phones)) await room.act(name, { type: 'clue', text: 'Marmalade', n: 0 });
      return guess();
    };
    const guess = async () => {
      const giver = names[now().public.giver];
      const other = Object.keys(phones).find((name) => name !== giver);
      await room.act(other, { type: 'pin', at: room.secret(giver).secret });
      await phones[other].getByRole('button', { name: 'Lock it in' }).click();
      await room.until(() => now().public.phase === 'reveal', 'the reveal');
      return [giver, other];
    };
    await room.start();
    await tv.getByText('4 to win').waitFor();
    const [giver, other] = await first();
    for (const name of [giver, other]) await phones[name].locator('.hm-made', { hasText: '+5' }).waitFor();
    await room.shot('harmony-two-reveal', { tv, giver: phones[giver], guesser: phones[other] });
    await room.skip();
    assert.deepEqual(await guess(), [other, giver], 'the other way round');
    await room.skip();
    await tv.getByText('You both win').waitFor();
    await phones.Gus.getByText('You both win').waitFor();
    await room.shot('harmony-two-won');

    // Stopped before they got there, neither of them has won.
    await phones.Host.getByRole('button', { name: 'Play again' }).click();
    await room.until(() => now().public?.phase === 'write', 'the writing');
    for (const name of Object.keys(phones)) await room.act(name, { type: 'clue', text: 'Marmalade', n: 0 });
    const giving = names[now().public.giver];
    const { secret } = room.secret(giving);
    await room.act(Object.keys(phones).find((name) => name !== giving), { type: 'pin', at: secret > 50 ? secret - 8 : secret + 8 });
    await room.skip();
    await endGame(room, 'harmony-two', 'Not this time');
    await phones.Gus.getByText('Not this time').waitFor();
    assert.deepEqual(now().room.players.map((p) => p.wins), [1, 1]);
  },

  async 'harmony in teams'(room) {
    const { phones, now, names, tv } = room;
    await room.pick('harmony', { laps: 1 });
    await phones.Host.getByRole('button', { name: 'Two teams' }).click();
    await room.shot('harmony-teams-setup', { host: phones.Host });
    await room.start();
    for (const name of Object.keys(phones)) await room.act(name, { type: 'clue', text: 'Marmalade', n: 0 });
    const team = now().public.sides.find((side) => side.players.includes(now().public.giver)).players.map((id) => names[id]);
    const giver = names[now().public.giver];
    const mate = team.find((name) => name !== giver);
    const rival = Object.keys(phones).find((name) => !team.includes(name));
    await phones[rival].getByText(`Only ${mate} can guess this one`).waitFor();
    assert.equal(await phones[rival].getByRole('slider').count(), 0);
    await room.act(mate, { type: 'pin', at: room.secret(giver).secret });
    await room.shot('harmony-teams-guess', { tv, giver: phones[giver], mate: phones[mate], rival: phones[rival] });
    await phones[mate].getByRole('button', { name: 'Lock it in' }).click();
    await tv.locator('.tv-score .note', { hasText: '+5' }).waitFor();
    await phones[mate].locator('.hm-made', { hasText: '+5' }).waitFor();
    assert.match(await phones[rival].locator('.hm-made').textContent(), /^\+5for .* & /);
    await room.shot('harmony-teams-reveal', { tv, mate: phones[mate], rival: phones[rival] });
    await endGame(room, 'harmony-teams', / & .* win$/);
  },

  /** Everyone for themselves, each with their own dial. */
  async 'harmony solo'(room) {
    const { phones, now, names, tv } = room;
    await room.pick('harmony', { laps: 1 });
    await phones.Host.getByRole('button', { name: 'Solo' }).click();
    await room.start();
    for (const name of Object.keys(phones)) await room.act(name, { type: 'clue', text: 'Marmalade', n: 0 });
    await room.until(() => now().public.phase === 'guess', 'the first clue');
    const giver = names[now().public.giver];
    const [a, b] = Object.keys(phones).filter((n) => n !== giver);
    const { secret } = room.secret(giver);
    const off = secret > 50 ? -1 : 1;
    await phones[a].getByRole('slider').focus();
    await phones[a].getByRole('slider').press('PageDown');
    await room.until(() => room.secret(a).at === 40, 'the pin');
    assert.equal(now().public.dial, undefined, 'nobody else hears about it');
    await room.act(a, { type: 'pin', at: secret + off });
    await room.act(b, { type: 'pin', at: secret + off * 12 });
    await phones[a].getByRole('button', { name: 'Lock it in' }).click();
    await phones[a].getByRole('button', { name: 'Change it' }).waitFor();
    assert.equal(await phones[a].locator('.dial.free').count(), 0);
    await tv.locator('.tv-score.got', { hasText: a }).waitFor();
    assert.equal(await tv.locator('.dial.blank').count(), 1, "the TV's dial points nowhere, as nobody's is up there");
    await room.shot('harmony-solo-guess', { tv, giver: phones[giver], locked: phones[a], other: phones[b] });
    await phones[b].getByRole('button', { name: 'Lock it in' }).click();
    await tv.locator('.dial-tags div', { hasText: a }).waitFor();
    assert.equal(await tv.locator('.dial-ticks .zone-0').count(), 0, 'the guesses first');
    assert.equal(await tv.locator('.tv-score .note', { hasText: '+' }).count(), 0);
    await tv.locator('.tv-score', { hasText: `${a}+5` }).waitFor();
    await tv.locator('.tv-score', { hasText: `${b}+1` }).waitFor();
    // An ordinary name is there in full.
    assert.ok(await tv.locator('.dial-tags div').evaluateAll((tags) => tags.every((tag) => tag.scrollWidth <= tag.clientWidth)));
    await wordsUnderTheEnds(tv);
    assert.equal(await tv.locator('.dial.blank').count(), 0, 'now it points to the spot');
    await phones[giver].getByText('for your clue').waitFor();
    assert.equal(await phones[giver].locator('.hm-made b').textContent(), '+5', 'as much as whoever was closest');
    await room.sleep(600);
    await room.shot('harmony-solo-reveal', { tv, giver: phones[giver], guesser: phones[b] });
    await endGame(room, 'harmony-solo', / tie$/);
  },

  async tonguetied(room) {
    const { phones, now, names } = room;
    await room.pick('tonguetied');
    await room.start();
    const describer = names[now().public.describer];
    const listener = names[now().public.listeners[0]];
    const guesser = names[now().public.guessers[0]];
    await phones[describer].getByText(`${listener} will be listening for slips`).waitFor();
    await room.shot('tonguetied-ready', everyone(room));
    await tapped(room, phones[describer], 'Start');
    await room.tv.getByText(`${listener} is listening for slips`).waitFor();

    // Two of them have the card, and it's nowhere else.
    const { word } = room.secret(describer).card;
    for (const name of [describer, listener]) await phones[name].locator('.tt-word', { hasText: word }).waitFor();
    await phones[guesser].getByText('Shout out your guesses!').waitFor();
    for (const page of [phones[guesser], room.tv]) assert.equal(await page.getByText(word, { exact: true }).count(), 0);
    await room.shot('tonguetied-describe', everyone(room));

    // A double tap only counts once: the second would be for a card they haven't read.
    await room.sleep(SETTLE_MS);
    await phones[describer].getByRole('button', { name: guesser }).dblclick();
    await room.tv.getByText(`${guesser} got it`).waitFor();
    await room.shot('tonguetied-got');
    assert.equal(now().public.cards.length, 1);
    // Whoever didn't tap is told why the card's changed.
    await phones[listener].locator('.tt-news', { hasText: `${word} ${guesser} got it` }).waitFor();
    await tapped(room, phones[describer], 'Pass (3 left)');
    await phones[describer].getByRole('button', { name: 'Pass (2 left)' }).waitFor();
    // One tap on a word only asks, and a tap on another asks about that one instead.
    const { off } = room.secret(listener).card;
    const asking = phones[listener].locator('.tt-card .armed');
    await tapped(room, phones[listener], off[0]);
    await asking.filter({ hasText: off[0] }).waitFor();
    await tapped(room, phones[listener], off[1]);
    await asking.filter({ hasText: `Tap again if ${describer} said it` }).filter({ hasText: off[1] }).waitFor();
    assert.equal(await asking.count(), 1);
    await room.shot('tonguetied-asking', { phone: phones[listener] });
    await asking.waitFor({ state: 'detached' });
    assert.equal(now().public.cards.length, 2, 'left alone, it was never a slip');
    await slip(room, phones[listener], off[1]);
    await room.tv.getByText(`${describer} said “${off[1]}”`).waitFor();
    await room.shot('tonguetied-slip', everyone(room));

    // The host cuts it short. How it went stays up until the next person starts, so there's time to put it right.
    await room.send('Host', { t: 'skip', id: now().public.describer });
    await room.tv.getByText(`${describer}: 1 right, 1 slip`).waitFor();
    const next = names[now().public.describer];
    await room.tv.getByText(`${next} is up next`).waitFor();
    // What's next is in the drawer, apart from how the last turn went.
    await phones[describer].locator('.tt-page').getByText('How you did').waitFor();
    for (const name of Object.keys(phones)) {
      await phones[name].locator('.step').getByText(name === next ? 'Your turn to describe' : `${next} is up next`).waitFor();
    }
    await room.shot('tonguetied-between', everyone(room));
    const cards = () => now().public.last.cards;
    const score = (name) => now().public.players.find((p) => names[p.id] === name).score;
    assert.deepEqual([score(describer), score(guesser)], [0, 1]);
    // Only the two who had the card can change it.
    assert.equal(await phones[guesser].locator('.tt-recap button').count(), 0);
    await fix(room, phones[listener], 2, 'Nobody got it', 'tonguetied-fix');
    await room.until(() => cards()[2].how === 'unsolved', 'the slip to go');
    assert.equal(score(describer), 1);
    await fix(room, phones[describer], 0, 'Nobody got it');
    await room.until(() => cards()[0].how === 'unsolved', 'the point to go');
    assert.deepEqual([score(describer), score(guesser)], [0, 0]);
    await fix(room, phones[listener], 0, `${guesser} got it`);
    await room.until(() => names[cards()[0].by] === guesser, 'the point to come back');
    await fix(room, phones[listener], 1, `${describer} slipped up`);
    await room.until(() => cards()[1].how === 'buzzed', 'a slip that was missed');
    await phones[guesser].getByText(`${describer} slipped up`).waitFor();
    await room.tv.getByText(`${describer}: 1 right, 1 slip`).waitFor();
    await room.shot('tonguetied-fixed', everyone(room));
    // One that's still open goes when the next turn starts.
    await room.sleep(SETTLE_MS);
    await phones[listener === next ? describer : listener].locator('.tt-recap button').first().click();
    await tapped(room, phones[next], 'Start');
    await room.until(() => now().public.phase === 'describe' && !now().public.last, 'the next turn');
    await phones[describer].locator('#sheet').waitFor({ state: 'hidden' });

    // The last one stays up until the host shows the scores.
    await room.send('Host', { t: 'skip', id: now().public.describer });
    await tapped(room, phones[names[now().public.describer]], 'Start');
    await room.until(() => now().public.phase === 'describe', 'the last turn');
    await room.send('Host', { t: 'skip', id: now().public.describer });
    await room.tv.getByText('That was the last turn').waitFor();
    await room.shot('tonguetied-last', everyone(room));
    await tapped(room, phones.Host, 'See who won');
    await room.tv.locator('.final .title', { hasText: `${guesser} wins` }).waitFor();
    await room.shot('tonguetied-over', everyone(room));
  },

  async 'tonguetied in teams'(room) {
    const { phones, now, names } = room;
    await room.pick('tonguetied');
    await phones.Host.getByRole('button', { name: 'Two teams', pressed: true }).waitFor();
    await room.start();
    const { describer, guessers, listeners } = now().public;
    const [speaker, mate, ...rivals] = [describer, ...guessers, ...listeners].map((id) => names[id]);
    assert.equal(rivals.length, 2);
    await tapped(room, phones[speaker], 'Start');
    await room.tv.getByText(`${mate} is guessing`).waitFor();
    await tapped(room, phones[speaker], `${mate} got it`);
    await room.until(() => now().public.cards.length === 1, 'the point');
    await tapped(room, phones[speaker], `${mate} got it`);
    await room.until(() => now().public.cards.length === 2, 'another');
    // Both of the others can catch a slip, and only the first counts.
    await slip(room, phones[rivals[1]], room.secret(rivals[1]).card.word);
    await room.until(() => now().public.cards.length === 3, 'the slip');
    await room.shot('tonguetied-teams', everyone(room));
    assert.deepEqual(now().public.sides.map((side) => side.score).sort(), [0, 1]);
    await endGame(room, 'tonguetied-teams', / & .* win$/);
  },

  async 'tonguetied for two'(room) {
    const { phones, now, names } = room;
    await room.pick('tonguetied');
    await room.start();
    const [first, second] = [now().public.describer, now().public.guessers[0]].map((id) => names[id]);
    await phones[first].getByText("own up").waitFor();
    await room.shot('tonguetied-two-ready', everyone(room));
    await tapped(room, phones[first], 'Start');
    await tapped(room, phones[first], `${second} got it`);
    await room.until(() => now().public.cards.length === 1, 'the point');
    await tapped(room, phones[first], `${second} got it`);
    await room.until(() => now().public.cards.length === 2, 'another');
    // A word on the card can only be tapped once they've said that they slipped.
    const said = room.secret(first).card.off[0];
    assert.equal(await phones[first].locator('.tt-card.tap').isVisible(), false);
    await tapped(room, phones[first], 'I said one');
    await tapped(room, phones[first], "I didn't say one");
    await tapped(room, phones[first], 'I said one');
    await room.shot('tonguetied-two-own', { phone: phones[first] });
    await tapped(room, phones[first], said);
    await room.until(() => now().public.cards.length === 3, 'owning up');
    await room.shot('tonguetied-two', everyone(room));
    assert.equal(await phones[second].locator('.tt-card').count(), 0);

    // The host can move their own turn on too.
    await room.send('Host', { t: 'skip', id: now().public.describer });
    await room.until(() => now().public.describer !== now().public.last?.describer, 'the other one to be up');
    if (names[now().public.describer] !== 'Host') {
      await endGame(room, 'tonguetied-two', /^point for .* & /);
      return;
    }
    await skipOwnTurn(room);
    await room.tv.locator('.final .title', { hasText: /^point for .* & / }).waitFor();
    await room.shot('tonguetied-two-over', everyone(room));
  },

  async "the host's own turn"(room) {
    const { now, names } = room;
    await room.pick('crosstiles');
    await room.start();
    while (names[now().room.waitingOn] !== 'Host') {
      const id = now().room.waitingOn;
      await room.send('Host', { t: 'skip', id });
      await room.until(() => now().room.waitingOn !== id, 'the next turn');
    }
    await skipOwnTurn(room, true);
    await room.until(() => names[now().room.waitingOn] !== 'Host', 'somebody else to be up');
  },

  async quiz(room) {
    const { phones, now, tv, page } = room;
    const lock = (name) => phones[name].getByRole('button', { name: 'Lock it in' });
    const pinned = (name) => room.secret(name).pin;
    /** Everyone picks something, to get past one that isn't about the map. */
    const pass = async (index) => {
      for (const name of Object.keys(phones)) await room.act(name, { type: 'pick', n: index, option: 0 });
      await room.until(() => now().public.phase === 'reveal', 'the answer');
      await room.sleep(1100);
      await room.skip();
    };
    await room.pick('quiz', { about: 'geography', count: 15, time: 45 });
    await room.start();
    await tv.locator('.qz-tv-place').waitFor();
    await phones.Gus.getByText('Tap the map to drop your pin').waitFor();
    assert.equal(await lock('Gus').isVisible(), false, 'nothing to lock in yet');
    await room.shot('quiz-ask');

    // A tap drops a pin and moves in on it. Another moves it, and so does dragging it.
    const on = phones.Gus.locator('.map');
    const { width, height } = await on.boundingBox();
    await on.click({ position: { x: width * 0.5, y: height * 0.5 } });
    await room.until(() => pinned('Gus'), 'the pin');
    const first = pinned('Gus');
    await phones.Gus.getByRole('button', { name: 'Zoom out' }).waitFor();
    await room.sleep(600);
    await on.click({ position: { x: width * 0.3, y: height * 0.4 } });
    await room.until(() => String(pinned('Gus')) !== String(first), 'the pin to move');
    const second = pinned('Gus');
    assert.ok(second[0] < first[0] && second[1] > first[1], `${first} then ${second}`);
    await room.shot('quiz-pin', { guest: phones.Gus });
    const head = await phones.Gus.locator('.map-pin .body').boundingBox();
    await page.mouse.move(head.x + head.width / 2, head.y + head.height / 3);
    await page.mouse.down();
    await page.mouse.move(head.x + head.width / 2 + 60, head.y + head.height / 3 + 40, { steps: 6 });
    await page.mouse.up();
    await room.until(() => String(pinned('Gus')) !== String(second), 'the pin to be dragged');
    assert.ok(pinned('Gus')[0] > second[0] && pinned('Gus')[1] < second[1]);
    await lock('Gus').click();
    await phones.Gus.getByRole('button', { name: 'Change it' }).waitFor();
    await tv.locator('.tv-score.got', { hasText: 'Gus' }).waitFor();
    // Locked in, a tap doesn't move it.
    const settled = String(pinned('Gus'));
    await on.click({ position: { x: width * 0.7, y: height * 0.7 } });
    await room.sleep(300);
    assert.equal(String(pinned('Gus')), settled);

    // One of each kind of place, however long that takes to come up. It stops short of the last, so there's a game to end.
    const seen = new Set();
    for (let i = 0; i < 14 && seen.size < 2; i++) {
      await room.until(() => ['pin', 'pick'].includes(now().public.phase) && now().public.index === i, `question ${i + 1}`);
      if (now().public.phase === 'pick') {
        await pass(i);
        continue;
      }
      const spot = quizSpots.get(now().public.name);
      const kind = spot ? 'spot' : 'country';
      const near = spot || [10, 48];
      for (const [name, at] of [['Gus', [near[0] - 6, near[1] - 3]], ['Gwen', [near[0] + 1, near[1] + 1]], ['Host', [near[0] > 0 ? -60 : 100, 40]]]) {
        if (name !== 'Gus' || i) await room.act(name, { type: 'lock', n: i, at });
      }
      await room.until(() => now().public.phase === 'reveal', 'the reveal');
      assert.equal(await tv.locator('.map-pin').count(), 3);
      if (!seen.has(kind)) {
        await room.sleep(1600);
        await room.shot(`quiz-${kind}-pins`, { tv });
        await room.sleep(1700);
        await room.shot(`quiz-${kind}-moving-in`, { tv });
        await room.until(async () => (await tv.locator('.tv-score .note.up').count()) > 0, 'the points');
        await room.shot(`quiz-${kind}`);
        if (spot) {
          await tv.getByText(/^Gwen was closest, \d+ km away$/).waitFor();
          await phones.Gwen.getByText(/^Closest, \d+ km away$/).waitFor();
          await phones.Gwen.locator('.scores .you .gain', { hasText: '+12' }).waitFor();
        }
        seen.add(kind);
      } else await room.sleep(2600);
      await room.skip();
    }
    await room.until(() => now().public.phase !== 'reveal', 'the next question');
    // The map comes up every third time, so there isn't another after the 13th.
    if (now().public.index > 12) {
      await room.send('Host', { t: 'end' });
      await room.pick('quiz', { about: 'geography', count: 15, time: 45 });
      await room.start();
      await room.until(() => now().public.phase === 'pin', 'the map in another game');
      // Only she drops a pin, so there's a winner to end on.
      await room.act('Gwen', { type: 'lock', n: 0, at: [10, 48] });
      await room.sleep(1100);
      await room.skip();
      await room.until(() => now().public.phase === 'reveal', 'the reveal');
      await room.sleep(1100);
      await room.skip();
      await room.until(() => now().public.index === 1, 'the next question');
    }
    while (now().public.phase === 'pick') {
      const { index } = now().public;
      await pass(index);
      await room.until(() => now().public.index > index, 'the next question');
    }
    await phones.Gus.getByText('Tap the map to drop your pin').waitFor();
    await room.sleep(1000);
    assert.equal(await tv.locator('.map-pin').count(), 0);
    await room.shot('quiz-next');
    await endGame(room, 'quiz', / wins$/);
  },

  async 'names to pick from in the quiz'(room) {
    const { phones, now, tv } = room;
    const everyone = Object.keys(phones);
    const at = (index, phase) => room.until(() => now().public.index === index && now().public.phase === phase, `question ${index + 1}`);
    /** Everyone puts a pin somewhere, to get past the map. */
    const past = async (index) => {
      await at(index, 'pin');
      for (const [i, name] of everyone.entries()) await room.act(name, { type: 'lock', n: index, at: [i * 20, 10] });
      await room.sleep(1100);
      await room.skip();
    };
    /** Which is right, worked out from what a phone's been sent and our own lists. */
    const rightOf = (p) => {
      if (p.kind === 'flag') return quizFlags.get(p.flag);
      if (p.kind === 'shape') return COUNTRIES[p.shape][0];
      if (p.kind === 'capital') return quizCapitals.get(p.where)[0];
      const spots = new Map([...quizSpots, ...quizCapitals.values()].map(([name, spot]) => [name.replace(/^the /, ''), spot]));
      const km = (name) => kmBetween(p.start, spots.get(name));
      return km(p.options[0]) < km(p.options[1]) ? p.options[0] : p.options[1];
    };
    await room.pick('quiz', { about: 'geography', count: 10, time: 20 });
    await room.shot('quiz-setup', { host: phones.Host, guest: phones.Gus });
    await room.start();
    await past(0);
    for (const [index, kind] of [[1, 'flag'], [2, 'nearer'], [4, 'capital'], [5, 'shape']]) {
      if (index === 4) await past(3);
      await at(index, 'pick');
      const p = now().public;
      assert.deepEqual([p.kind, p.name, p.answer, p.at, p.kms], [kind, undefined, undefined, undefined, undefined]);
      const right = rightOf(p);
      const wrong = p.options.find((name) => name !== right);
      assert.ok(p.options.includes(right), `${right} is one of ${p.options}`);
      const names = (who) => phones[who].locator('.choice button');
      const pick = (who, name) => phones[who].locator('.choice').getByRole('button', { name, exact: true });
      await pick('Gus', right).waitFor();
      assert.deepEqual(await names('Gus').allTextContents(), p.options);
      if (kind === 'flag') {
        // The longest there is fits, on whichever phone.
        const cut = await names('Host').evaluateAll((all) => all.some((button) => {
          const was = button.firstChild.textContent;
          button.firstChild.textContent = 'Saint Vincent and the Grenadines';
          const over = button.scrollHeight > button.clientHeight || button.scrollWidth > button.clientWidth;
          button.firstChild.textContent = was;
          return over;
        }));
        assert.equal(cut, false, 'a long name is cut off');
      }
      const covered = kind === 'flag' || kind === 'shape';
      const off = () => tv.locator('.qz-tv-picture .cover.off').count();
      if (covered) await room.until(async () => (await off()) >= 6, 'some of it to be uncovered');
      else if (kind === 'capital') await tv.locator('.map-wall.close').waitFor();
      else await tv.locator('.map-spot div').waitFor();
      if (!covered) await room.sleep(1100);
      await room.shot(`quiz-${kind}-ask`);
      await pick('Gus', right).click();
      await phones.Gus.locator('.choice .mine').waitFor();
      assert.equal(await names('Gus').and(phones.Gus.locator(':enabled')).count(), 0, 'one go');
      await pick('Gwen', wrong).click();
      await tv.locator('.tv-score.got', { hasText: 'Gwen' }).waitFor();
      if (covered) {
        const before = await off();
        await room.until(async () => (await off()) >= before + 8, 'more of it');
        await room.shot(`quiz-${kind}-picked`);
      }
      if (kind === 'nearer') assert.equal(await tv.getByText(/^Worth /).count(), 0, "it's worth the same all along");
      else assert.ok(await tv.getByText(/^Worth ([4-9]|10) points$/).isVisible());
      await pick('Host', wrong).click();
      await at(index, 'reveal');
      if (kind === 'nearer') {
        await tv.locator('.map-end.there').first().waitFor();
        assert.equal(await phones.Gwen.locator('.choice .right').count(), 0, "it's still on its way");
      }
      await phones.Gwen.locator('.choice .right', { hasText: right }).waitFor();
      await phones.Gwen.locator('.choice .wrong', { hasText: wrong }).waitFor();
      assert.equal(await tv.locator('.qz-tv-picture .cover:not(.off)').count(), 0);
      await tv.getByText('Gus got it').waitFor();
      await phones.Gus.locator('.scores .you .gain', { hasText: kind === 'nearer' ? '+5' : /^\+([5-9]|10)$/ }).waitFor();
      await phones.Gus.getByText('You got it').waitFor();
      await phones.Gwen.getByText('Not this time').waitFor();
      await room.sleep(700);
      await room.shot(`quiz-${kind}-answer`);
      if (kind === 'shape' || kind === 'capital') assert.ok(await tv.locator('.map-wall.close').count(), 'moved in on it');
      if (kind === 'capital') assert.ok(await tv.locator('.map-spot div').isVisible());
      if (kind === 'nearer') assert.equal(await tv.locator('.map-end.best').textContent(), `${right}${now().public.kms[now().public.answer].toLocaleString('en-GB')} km`);
      await room.skip();
    }
    // Back to the map, with nothing left over from last time.
    await at(6, 'pin');
    await phones.Gus.getByText('Tap the map to drop your pin').waitFor();
    await room.sleep(1000);
    assert.equal(await tv.locator('.map-end').count(), 0);
    assert.equal(await tv.locator('.map-spot div').isVisible(), false);
    await room.shot('quiz-back-to-the-map');
    await endGame(room, 'quiz', / wins$/);
  },

  async 'tunes to name in the quiz'(room) {
    const { phones, now, tv } = room;
    await room.send('Host', { t: 'audio', music: false, sounds: true });
    await room.pick('quiz', { about: 'music', count: 5, time: 30 });
    // The join screen's may have started, and been stopped, before that.
    const before = await tv.locator('body').evaluate(() => window.heard.length);
    await room.start();
    await tv.getByText("What's this tune?").waitFor();
    const heard = () => tv.locator('body').evaluate((_, from) => window.heard.slice(from), before);
    await room.until(async () => (await heard()).some((one) => one.from), 'the tune, with the music off');
    const cuts = async () => (await heard()).filter((one) => one.cut).length;
    const p = now().public;
    assert.deepEqual([p.kind, p.name, p.by, p.answer], ['tune', undefined, undefined, undefined]);
    const right = quizTunes.get(p.notes.join(' '));
    assert.ok(p.options.includes(right), `${right} is one of ${p.options}`);
    const wrong = p.options.find((name) => name !== right);
    assert.equal(await tv.locator('.qz-tv-picture.playing i').count(), 8);
    await room.shot('quiz-tune-ask');
    const pick = (who, name) => phones[who].locator('.choice').getByRole('button', { name, exact: true }).click();
    await pick('Gus', right);
    await tv.locator('.tv-score.got', { hasText: 'Gus' }).waitFor();
    assert.equal(await cuts(), 0, 'somebody answering starts it again');
    await pick('Gwen', wrong);
    await pick('Host', wrong);
    await tv.getByText('Gus got it').waitFor();
    assert.ok((await tv.locator('.qz-tv-place').textContent()).startsWith(right));
    assert.equal(await cuts(), 1, 'it stops for the answer');
    await room.sleep(700);
    await room.shot('quiz-tune-answer');
    // It stays up until the host goes on.
    await phones.Gus.locator('.next', { hasText: 'Waiting for Host' }).waitFor();
    await room.sleep(500);
    await phones.Host.getByRole('button', { name: 'Next question' }).click();
    await room.until(async () => (await heard()).filter((one) => one.from).length === 2, 'the next tune');
    await endGame(room, 'quiz', / wins$/);
  },

  async 'history in the quiz'(room) {
    const { phones, now, tv, page } = room;
    const lock = (name) => phones[name].getByRole('button', { name: 'Lock it in' });
    await room.pick('quiz', { about: 'history', count: 5, time: 45 });
    await room.start();
    await room.until(() => now().public.phase === 'year', 'a year to guess');
    const { ask, from, to, was } = now().public;
    assert.equal(was, undefined);
    const right = quizEvents.find((event) => event.ask === ask).year;
    await tv.getByText(ask).waitFor();
    await phones.Gus.getByText('Tap the line to guess a year').waitFor();
    assert.equal(await lock('Gus').isVisible(), false);
    await room.shot('quiz-year-ask');

    // A tap puts the pin there, dragging moves it, and the buttons go a year at a time.
    const guess = () => room.secret('Gus').year;
    const readout = phones.Gus.locator('.years .year');
    const box = await phones.Gus.locator('.years .scale').boundingBox();
    const at = (part) => [box.x + box.width * part, box.y + box.height * 0.6];
    await page.mouse.click(...at(0.25));
    await room.until(() => Math.abs(guess() - (from + 50)) <= 1, 'the pin');
    await page.mouse.move(...at(0.25));
    await page.mouse.down();
    await page.mouse.move(...at(0.6), { steps: 6 });
    await page.mouse.up();
    await room.until(() => Math.abs(guess() - (from + 120)) <= 1, 'the pin to be dragged');
    const dragged = guess();
    await phones.Gus.getByRole('button', { name: 'A year later' }).click();
    await phones.Gus.getByRole('button', { name: 'A year later' }).click();
    await room.until(() => guess() === dragged + 2, 'two years later');
    assert.equal(await readout.textContent(), String(dragged + 2));
    await phones.Gus.getByRole('slider').press('ArrowLeft');
    await room.until(() => guess() === dragged + 1, 'a year back');
    // It's still there if the page reloads.
    await phones.Gus.evaluate(() => window.location.reload());
    await room.until(async () => (await readout.textContent().catch(() => '')) === String(dragged + 1), 'the year to come back');
    await room.shot('quiz-year-guess', { guest: phones.Gus });
    // Exactly right, by going there from the far end of the line.
    const slider = phones.Gus.getByRole('slider');
    for (let year = guess(); year !== right;) {
      const by = Math.abs(right - year) >= 10 ? 10 : 1;
      await slider.press(right > year ? (by > 1 ? 'PageUp' : 'ArrowRight') : (by > 1 ? 'PageDown' : 'ArrowLeft'));
      year += right > year ? by : -by;
    }
    await lock('Gus').click();
    // It can be had back until everyone's in.
    await phones.Gus.getByText('Waiting for 2 people').waitFor();
    await tv.locator('.tv-score.got', { hasText: 'Gus' }).waitFor();
    await phones.Gus.getByRole('button', { name: 'Change it' }).click();
    await tv.locator('.tv-score.got').waitFor({ state: 'detached' });
    await lock('Gus').click();
    await tv.locator('.tv-score.got', { hasText: 'Gus' }).waitFor();
    await room.shot('quiz-year-locked', { guest: phones.Gus });
    await room.until(() => guess() === right, 'the year that was locked in');
    await room.act('Gwen', { type: 'lock', n: 0, year: Math.min(right + 3, to) });
    // Dragging along the line ticks past every ten years. Gus's would too, but only his hand could tell.
    const line = await phones.Host.locator('.years .scale').boundingBox();
    const ticks = async () => (await room.felt('Host')).filter((touch) => touch === '8').length;
    const along = (part) => page.mouse.move(line.x + line.width * part, line.y + line.height * 0.6);
    await along(0.21);
    await page.mouse.down();
    const before = await ticks();
    for (const part of [0.26, 0.31, 0.36, 0.41]) { await room.sleep(80); await along(part); }
    await page.mouse.up();
    assert.equal(await ticks() - before, 4);
    await room.act('Host', { type: 'lock', n: 0, year: from });
    await room.until(() => now().public.phase === 'reveal', 'the reveal');
    await room.sleep(1500);
    assert.equal(await tv.locator('.qz-tv-years .map-pin').count(), 3);
    assert.equal(await tv.locator('.qz-tv-years .was').count(), 0, 'not yet');
    assert.equal(await phones.Gwen.locator('.year.right').count(), 0, 'and not on a phone either');
    await room.shot('quiz-year-pins', { tv });
    await tv.locator('.qz-tv-years .was b', { hasText: String(right) }).waitFor();
    await phones.Gwen.locator('.year.right', { hasText: String(right) }).waitFor();
    await tv.getByText('Gus got it exactly').waitFor();
    await phones.Gus.getByText('Exactly right').waitFor();
    await phones.Gus.locator('.scores .you .gain', { hasText: '+12' }).waitFor();
    await phones.Gus.locator('.next', { hasText: 'Question 2 of 5' }).waitFor();
    await phones.Host.getByRole('button', { name: 'Next question' }).waitFor();
    await room.sleep(500);
    await room.shot('quiz-year');
    await room.skip();

    await room.until(() => now().public.phase === 'order', 'things to put in order');
    const { events } = now().public;
    const year = (name) => quizEvents.find((event) => event.name === name).year;
    const sorted = [...events].sort((a, b) => year(a) - year(b));
    const tap = (who, name) => phones[who].locator('.sorter button', { hasText: name }).click();
    await phones.Gus.getByText('Tap whichever came first').waitFor();
    await tv.locator('.qz-tv-sorted .row').first().waitFor();
    await room.sleep(500);
    await room.shot('quiz-order-ask');
    // The longest there are fit, on the TV and on a phone.
    const longest = (key) => quizEvents.map((event) => event[key]).sort((a, b) => b.length - a.length)[0];
    for (const [where, row, name, when] of [[tv, '.qz-tv-sorted .row', 'span', 'b'], [phones.Host, '.sorter button', '.name', '.when']]) {
      const over = await where.locator(row).first().evaluate((el, [name, when, texts]) => {
        const parts = [name, when].map((part) => el.querySelector(part));
        const was = parts.map((part) => part.textContent);
        parts.forEach((part, i) => { part.textContent = texts[i]; });
        const box = el.getBoundingClientRect();
        const bad = parts.some((part) => { const at = part.getBoundingClientRect(); return at.top < box.top || at.bottom > box.bottom || at.right > box.right; });
        parts.forEach((part, i) => { part.textContent = was[i]; });
        return bad;
      }, [name, when, [longest('name'), longest('at')]]);
      assert.equal(over, false, `a long name doesn't fit in ${row}`);
    }
    for (const name of sorted.slice(0, 2)) await tap('Gus', name);
    await room.until(() => room.secret('Gus').order?.length === 2, 'two of them');
    assert.equal(await lock('Gus').isVisible(), false, 'not until they all are');
    // Going back to before the second, then on. The last goes in by itself.
    await tap('Gus', sorted[1]);
    await room.until(() => room.secret('Gus').order.length === 1, 'the second to come out');
    for (const name of sorted.slice(1, 3)) await tap('Gus', name);
    await room.until(() => room.secret('Gus').order.length === 4, 'all of them');
    await room.shot('quiz-order-guess', { guest: phones.Gus });
    await lock('Gus').click();
    await tv.locator('.tv-score.got', { hasText: 'Gus' }).waitFor();
    const index = (name) => events.indexOf(name);
    await room.act('Gwen', { type: 'lock', n: 1, order: [sorted[0], sorted[1], sorted[3], sorted[2]].map(index) });
    await room.act('Host', { type: 'order', n: 1, order: [index(sorted[3])] });
    await room.skip();
    await room.until(() => now().public.phase === 'reveal', 'the reveal');
    await phones.Gwen.locator('.sorter .when', { hasText: /\d/ }).first().waitFor();
    assert.deepEqual(await phones.Gwen.locator('.sorter .name').allTextContents(), sorted);
    assert.equal(await phones.Gwen.locator('.sorter .right').count(), 2);
    await tv.getByText('Gus got them all').waitFor();
    await phones.Gus.locator('.scores .you .gain', { hasText: '+10' }).waitFor();
    await phones.Gwen.locator('.scores .you .gain', { hasText: '+4' }).waitFor();
    await phones.Gwen.getByText('2 in the right place').waitFor();
    // From top to bottom, whatever order they're in on the page.
    const rows = await tv.locator('.qz-tv-sorted .row').evaluateAll((all) => all.map((el) => [el.getBoundingClientRect().top, el.firstChild.textContent, el.lastChild.textContent]).sort((a, b) => a[0] - b[0]));
    assert.deepEqual(rows.map((row) => row.slice(1)), sorted.map((name) => [name, quizEvents.find((event) => event.name === name).at]));
    await room.sleep(500);
    await room.shot('quiz-order');
    await room.skip();
    // On to another year, with nothing left over from the first.
    await room.until(() => now().public.phase === 'year', 'the next year');
    await phones.Gus.getByText('Tap the line to guess a year').waitFor();
    assert.equal(await tv.locator('.qz-tv-years .map-pin, .qz-tv-years .was').count(), 0);
    assert.equal(await readout.textContent(), '');
    await endGame(room, 'quiz', / wins$/);
  },

  async doubletake(room) {
    const { phones, now, tv, idOf } = room;
    await room.pick('doubletake', { cards: 15 });
    await room.start();
    await room.shot('doubletake-ready');
    await room.until(() => now().public.phase === 'find', 'the first card');
    // Taps by the picture's name, like a finger would.
    const { PICTURES } = await import('../../web/games/doubletake/pictures.js');
    const picture = (name, id) => phones[name].getByRole('button', { name: PICTURES[id][0], exact: true });
    const card = () => room.secret('Gwen').card;
    const match = () => card().find((id) => now().public.up.includes(id));
    const misses = () => card().filter((id) => !now().public.up.includes(id));
    const scores = () => Object.fromEntries(now().public.sides.map((side) => [room.names[side.players[0]], side.score]));
    for (const name of ['Host', 'Gus']) assert.deepEqual(room.secret(name).card, card(), 'everyone has the same card');
    await room.shot('doubletake-find');

    // A wrong one puts them out until the next card, and nobody else. With two fingers down at once it's
    // the first that counts, so that's the one marked.
    const [first, second] = misses().map((id) => PICTURES[id][0]);
    await phones.Gwen.evaluate((names) => {
      for (const name of names) document.querySelector(`.dt-picture[aria-label="${name}"]`).dispatchEvent(new PointerEvent('pointerdown', { button: 0 }));
    }, [first, second]);
    await phones.Gwen.getByText('Not that one').waitFor();
    assert.deepEqual(await phones.Gwen.locator('.dt-picture.wrong').evaluateAll((all) => all.map((el) => el.getAttribute('aria-label'))), [first]);
    await room.shot('doubletake-wrong', { tv, host: phones.Host, guest: phones.Gwen });
    assert.ok((await room.felt('Gwen')).includes('120'), 'she feels it');
    await picture('Gwen', match()).click();
    assert.equal(now().public.phase, 'find', 'the right one is no use after that');

    const [last, answer] = [card(), match()];
    await picture('Gus', answer).click();
    await tv.getByText('got it').waitFor();
    assert.equal(now().public.taken.id, idOf('Gus'));
    await phones.Gwen.getByText('Gus got it').waitFor();
    await phones.Gus.getByText('You got it').waitFor();
    // The same one's pointed out to everyone, the TV included.
    for (const name of ['Host', 'Gus', 'Gwen']) assert.equal(await phones[name].locator('.dt-frame .match').getAttribute('aria-label'), PICTURES[answer][0]);
    assert.equal(await tv.locator('.dt-tv-board .match').count(), 1);
    await room.shot('doubletake-taken');
    await room.until(() => now().public.turned === 2, 'the next card');
    assert.notDeepEqual(card(), last, 'a new one on the phones too');
    assert.equal(await phones.Gwen.locator('.dt-card.out, .dt-picture.wrong').count(), 0, 'Gwen is back in');
    assert.deepEqual(scores(), { Host: 0, Gus: 1, Gwen: 0 });
    await picture('Gus', match()).waitFor();
    // It lands in his score, and leaves only the next one behind.
    await tv.locator('.tv-score .points.dt-landed').waitFor();
    assert.equal(await tv.locator('.tv-score').filter({ hasText: 'Gus' }).locator('.points').textContent(), '1');
    assert.equal(await tv.locator('.dt-tv-board .dt-card').count(), 1);

    // It's a race, so one that comes in just after someone else's is too late, and says nothing.
    const late = match();
    await room.act('Host', { type: 'spot', turned: 2, picture: late });
    await phones.Gwen.evaluate((a) => window.castgameDev.send({ t: 'act', a }), { type: 'spot', turned: 2, picture: late });
    await room.until(() => now().public.turned === 3, 'the card after');
    assert.deepEqual(scores(), { Host: 1, Gus: 1, Gwen: 0 });
    assert.equal(await phones.Gwen.locator('#toast.visible').count(), 0);
    assert.equal(await phones.Gwen.locator('.dt-card.out').count(), 0);
    await endGame(room, 'doubletake', /^(Host and Gus|Gus and Host) tie$/);
    const WIN = '40 50 40 50 90';
    assert.equal((await room.felt('Host')).filter((touch) => touch === WIN).length, 1, 'whoever won feels it');
    assert.ok(!(await room.felt('Gwen')).includes(WIN));
  },

  async 'doubletake in teams'(room) {
    const { phones, now, tv } = room;
    await room.pick('doubletake');
    await phones.Host.getByRole('button', { name: 'Two teams' }).click();
    await room.start();
    await phones.Gus.getByText(/^You're with /).waitFor();
    await room.shot('doubletake-teams-ready');
    await room.until(() => now().public.phase === 'find', 'the first card');
    await room.act('Gus', { type: 'spot', turned: 1, picture: room.secret('Gus').card.find((id) => now().public.up.includes(id)) });
    await tv.getByText('got it').waitFor();
    assert.equal(await tv.locator('.tv-score').count(), 2, 'a row for each team');
    await room.shot('doubletake-teams-taken');
    await endGame(room, 'doubletake-teams', / & .* win$/);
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

  // Three can only play together.
  async saynomore(room) {
    const { phones, now, names, tv } = room;
    await room.pick('saynomore');
    assert.equal(await phones.Host.getByText('How to play').count(), 0, "there's only one way with three");
    await room.shot('saynomore-setup', { host: phones.Host });
    await room.start();
    await phones.Gus.getByRole('button', { name: "I'll give the clues" }).waitFor();
    await room.shot('saynomore-givers');
    await phones.Gus.getByRole('button', { name: "I'll give the clues" }).click();
    await room.until(() => now().public.phase === 'clue', 'a clue to be wanted');
    await tv.getByText('5 clues left').waitFor();

    const { words } = now().public;
    const { key } = room.secret('Gus');
    const ours = key.flatMap((whose, i) => (whose === 0 ? [i] : []));
    const card = (name, i) => phones[name].locator('.sn-card').nth(i);
    assert.equal(await phones.Host.locator('.sn-card.known').count(), 0, 'nobody else can see whose they are');
    assert.equal(await card('Gus', key.indexOf(-2)).isDisabled(), true, 'a clue is only for their own');
    await phones.Gus.getByLabel('Your clue').fill('zyzzyva');
    await phones.Gus.getByRole('button', { name: 'Give it' }).click();
    await phones.Gus.getByText('Tap the words it goes with first').waitFor();
    for (const i of ours.slice(0, 3)) await card('Gus', i).click();
    await card('Gus', ours[2]).click();
    await phones.Gus.getByLabel('Your clue').fill(words[ours[0]]);
    await phones.Gus.getByRole('button', { name: 'Give it for 2' }).click();
    await phones.Gus.getByText('is on the board').waitFor();
    await room.shot('saynomore-clue');
    await phones.Gus.getByLabel('Your clue').fill('zyzzyva');
    await phones.Gus.getByRole('button', { name: 'Give it for 2' }).click();
    await tv.getByText('3 guesses left').waitFor();

    // Two people guessing: one suggests, and the other sees it but can only turn over their own.
    const turnOver = async (name, i) => {
      const before = now().public.turned.length;
      // A second tap takes a suggestion back.
      if (!(await card(name, i).getAttribute('class')).includes('mine')) await card(name, i).click();
      await phones[name].getByRole('button', { name: new RegExp(`^Turn over ${words[i]}$`, 'i') }).click();
      await room.until(() => now().public.turned.length > before, `${words[i]} to be turned over`);
    };
    await card('Gwen', ours[1]).click();
    await tv.locator('.sn-picks', { hasText: 'Gwen' }).waitFor();
    await phones.Host.locator('.sn-picks:visible').waitFor();
    assert.equal(await phones.Host.getByRole('button', { name: 'Tap a word to suggest it' }).isDisabled(), true);
    await room.shot('saynomore-suggested', everyone(room));
    await turnOver('Host', ours[0]);
    await turnOver('Gwen', ours[1]);
    await room.shot('saynomore-found', everyone(room));
    await phones.Host.getByRole('button', { name: 'Stop there' }).click();
    await phones.Host.getByRole('button', { name: 'Tap again to stop' }).click();
    await tv.getByText('4 clues left').waitFor();
    assert.equal(names[now().public.givers[0]], 'Gus', 'the same person gives them all');

    await phones.Gus.getByLabel('Your clue').fill('zyzzyva');
    assert.equal(await phones.Gus.locator('.sn-card.meant').count(), 0, 'a fresh start for each clue');
    await card('Gus', ours[2]).click();
    await phones.Gus.getByRole('button', { name: 'Give it for 1' }).click();
    await room.until(() => now().public.phase === 'guess', 'the clue');
    await turnOver('Host', key.indexOf(-2));
    await tv.getByText('That was the trap').waitFor();
    await phones.Gus.getByText('Not this time').waitFor();
    await room.sleep(500);
    await room.shot('saynomore-over', everyone(room));
  },

  async 'saynomore in teams'(room) {
    const { phones, now, names, tv, idOf } = room;
    await room.pick('saynomore');
    await phones.Host.getByRole('button', { name: 'Two teams', pressed: true }).waitFor();
    await room.start();
    const [first, second] = now().public.sides.map((side) => side.players.map((id) => names[id]));
    const offer = (name) => phones[name].getByRole('button', { name: "I'll give the clues" });
    await offer(first[0]).click();
    await phones[first[0]].getByRole('button', { name: "I'd rather guess" }).waitFor();
    await phones[first[1]].getByText(`${first[0]} is giving your clues`).waitFor();
    await room.shot('saynomore-teams-givers', everyone(room));
    await offer(second[0]).click();
    await room.until(() => now().public.phase === 'clue', 'a clue to be wanted');

    const { key } = room.secret(first[0]);
    assert.deepEqual(room.secret(second[0]).key, key);
    const mine = (side) => key.flatMap((whose, i) => (whose === side && !now().public.turned.includes(i) ? [i] : []));
    // The other one can be getting theirs ready, and what they've done so far stays put.
    const later = phones[second[0]];
    await later.locator('.sn-card').nth(mine(1)[0]).click();
    await later.getByLabel('Your clue').fill('quokka');
    assert.equal(await later.getByRole('button', { name: 'Give it for 1' }).isDisabled(), true);
    await room.shot('saynomore-teams-clue', everyone(room));
    const go = (name, a) => room.act(name, { ...a, go: now().public.go });
    const clue = async (name, count) => {
      await go(name, { type: 'clue', text: 'zyzzyva', count });
      await room.until(() => now().public.phase === 'guess', 'the clue');
    };
    const turnOver = async (name, i) => {
      await go(name, { type: 'pick', i });
      await go(name, { type: 'turn', i });
      await room.until(() => now().public.turned.includes(i), 'it to be turned over');
    };
    await clue(first[0], 3);
    await turnOver(first[1], mine(0)[0]);
    await turnOver(first[1], mine(0)[0]);
    await turnOver(first[1], key.indexOf(-1));
    await tv.locator('.sn-tv-who').getByText(second[0]).waitFor();
    assert.equal(await later.getByLabel('Your clue').inputValue(), 'quokka');
    await later.getByRole('button', { name: 'Give it for 1' }).click();
    await room.until(() => now().public.phase === 'guess', 'their clue');
    await tv.getByText('Quokka', { exact: false }).first().waitFor();
    await phones[second[1]].locator('.sn-card').nth(mine(1)[0]).click();
    await room.shot('saynomore-teams-guess', everyone(room));
    assert.equal(await phones[first[1]].locator('.sn-card:enabled').count(), 0, "it's not their turn");
    await turnOver(second[1], mine(1)[0]);
    await go(second[1], { type: 'stop' });
    await room.until(() => now().public.turn === 2, 'the next turn');

    // Somebody else's last word would do it too, but this is quicker.
    await clue(first[0], mine(0).length);
    while (mine(0).length > 1) await turnOver(first[1], mine(0)[0]);
    const last = mine(0)[0];
    await go(first[1], { type: 'pick', i: last });
    await go(first[1], { type: 'turn', i: last });
    await room.until(() => now().public.over, 'the end');
    assert.deepEqual(now().public.winners.map((id) => names[id]).sort(), [...first].sort());
    assert.ok(idOf(first[0]));
    await tv.getByText(/ & .* win$/).waitFor();
    await room.sleep(500);
    await room.shot('saynomore-teams-over', everyone(room));
  },

  async 'removing someone'(room) {
    const { phones, now } = room;
    await phones.Host.getByRole('button', { name: 'Remove Gus' }).click();
    assert.equal(now().room.players.length, 3, 'the first tap only asks');
    await phones.Host.getByRole('button', { name: 'Remove', exact: true }).click();
    await room.until(() => now().room.players.length === 2, 'Gus to go');
  },
};

/** What's at each end of Harmony's dial is right under that end, unless it's so long it has to go outwards. */
async function wordsUnderTheEnds(page) {
  const [first, last, ...words] = await page.locator('.dial').evaluate((dial) => {
    const ticks = dial.querySelectorAll('.dial-ticks path');
    return [ticks[0], ticks[ticks.length - 1], ...dial.querySelectorAll('.dial-end')].map((el) => {
      // The words themselves, as the box round them can be wider.
      const words = document.createRange();
      words.selectNodeContents(el);
      const { left, right, top, bottom, width } = (el.matches('.dial-end') ? words : el).getBoundingClientRect();
      return { left, right, top, bottom, width, middle: (left + right) / 2 };
    });
  });
  const centre = (first.middle + last.middle) / 2;
  [first, last].forEach((tick, i) => {
    const word = words[i];
    const off = Math.abs(word.middle - tick.middle);
    const long = Math.abs(centre - (i ? word.left : word.right)) < tick.width;
    assert.ok(off < tick.width || long, `under its end, not ${off} away: ${JSON.stringify([tick, word])}`);
    assert.ok(Math.abs(word.top - tick.bottom) < word.bottom - word.top, 'close under it');
  });
}

/** Tongue Tied ignores a tap that comes just after the card has changed. See SETTLE_MS in its player.js. */
const SETTLE_MS = 450;
async function tapped(room, phone, name) {
  await phone.getByRole('button', { name, exact: true }).waitFor();
  await room.sleep(SETTLE_MS);
  await phone.getByRole('button', { name, exact: true }).click();
}

/** A word a Tongue Tied listener heard: a tap to ask, and another to say so. */
async function slip(room, phone, word) {
  await tapped(room, phone, word);
  await phone.locator('.tt-card .armed', { hasText: word }).click();
}

/** Changes what became of a card in the last Tongue Tied turn. */
async function fix(room, phone, n, name, shot) {
  await room.sleep(SETTLE_MS);
  await phone.locator('.tt-recap button').nth(n).click();
  await phone.locator('#sheet').getByRole('button', { name, exact: true }).waitFor();
  if (shot) await room.shot(shot, { phone });
  await room.sleep(SETTLE_MS);
  await phone.locator('#sheet').getByRole('button', { name, exact: true }).click();
}

/** The host moves everyone on from whoever isn't done, which is in the menu in every game. */
async function goOnWithout({ phones, shot }, who, picture) {
  await phones.Host.getByRole('button', { name: 'Game menu' }).click();
  if (picture) await shot(picture, { host: phones.Host });
  await phones.Host.locator('#sheet').getByRole('button', { name: `Go on without ${who}`, exact: true }).click();
}

async function skipOwnTurn(room, shoot) {
  await room.phones.Host.getByRole('button', { name: 'Game menu' }).click();
  if (shoot) await room.shot('host-menu', { host: room.phones.Host });
  await room.phones.Host.getByRole('button', { name: 'Skip your turn' }).click();
}

/** For a game where everybody's phone shows something else. */
const everyone = ({ tv, phones }) => ({ tv, ...Object.fromEntries(Object.entries(phones).map(([name, page]) => [name.toLowerCase(), page])) });

/** touch(type, ...points) for a phone: every finger that's down, where it is on the page. */
async function fingersOn(room, phone) {
  const cdp = await room.page.context().newCDPSession(room.page);
  return async (type, ...points) => {
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
    // Pages hear about moves once a frame, and a busy computer can take a while over those.
    await phone.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  };
}

/** The drawing pad on a touch screen: two fingers zoom in, and one still draws, where it is on the page. */
async function zoomsTheDrawing(room, phone) {
  const touch = await fingersOn(room, phone);
  const strokes = () => room.now().public.strokes;
  const pad = await phone.locator('.sk-pad').boundingBox();
  const at = (x, y) => [pad.x + pad.width * x, pad.y + pad.height * y];
  const near = (stroke, x, y) => assert.ok(Math.hypot(stroke[3] - x, stroke[4] - y) < 12, `it starts at ${stroke.slice(3, 5)}, not ${[x, y]}`);
  const before = strokes().length;

  // From 0.2 apart to 0.4, about the middle: twice the size, so a quarter of the way in is 375.
  await touch('touchStart', at(0.4, 0.5));
  await touch('touchStart', at(0.4, 0.5), at(0.6, 0.5));
  await touch('touchMove', at(0.35, 0.5), at(0.65, 0.5));
  await touch('touchMove', at(0.3, 0.5), at(0.7, 0.5));
  await touch('touchEnd');
  assert.equal(strokes().length, before, 'a pinch draws nothing');
  await touch('touchStart', at(0.25, 0.25));
  await touch('touchMove', at(0.5, 0.25));
  // A palm, some way into the line.
  await room.sleep(400);
  await touch('touchStart', at(0.5, 0.25), at(0.8, 0.9));
  await touch('touchMove', at(0.75, 0.3), at(0.8, 0.9));
  await touch('touchEnd');
  await room.until(() => strokes().length === before + 1, 'the line, palm or not');
  near(strokes()[before], 375, 375);
  await room.shot('sketchit-zoomed', { phone, tv: room.tv });

  // Two fingers going the same way move the page.
  await touch('touchStart', at(0.4, 0.5));
  await touch('touchStart', at(0.4, 0.5), at(0.6, 0.5));
  await touch('touchMove', at(0.6, 0.5), at(0.8, 0.5));
  await touch('touchEnd');
  await touch('touchStart', at(0.25, 0.25));
  await touch('touchEnd');
  await room.until(() => strokes().length === before + 2, 'a dot');
  near(strokes()[before + 1], 275, 375);

  // Back out, which settles on the whole page if it stops just short.
  await touch('touchStart', at(0.29, 0.5));
  await touch('touchStart', at(0.29, 0.5), at(0.71, 0.5));
  await touch('touchMove', at(0.39, 0.5), at(0.61, 0.5));
  await touch('touchEnd');
  await room.sleep(400);
  await touch('touchStart', at(0.25, 0.25));
  await touch('touchEnd');
  await room.until(() => strokes().length === before + 3, 'another');
  near(strokes()[before + 2], 250, 250);
}

/** Crosstiles on a touch screen: two fingers, one finger, the button and a tap. */
async function zoomsTheBoard(room, phone) {
  const touch = await fingersOn(room, phone);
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

/** More on the table than there's ever likely to be, drawn on the TV without having to play it. It still has to be readable. */
async function fullTable({ tv, now, shot }) {
  const before = now().public;
  const melds = ['AS1 2S1 3S1 4S1 5S1 6S1 7S1', '9H1 TH1 JH1 QH1 KH1', '4H1 5H1 ?1 7H1 8H1', 'TC1 TD1 TS1 TH2', '2C1 3C1 4C1', 'KS1 KD1 KC1', '7D1 7C1 ?2',
    '8C1 8D1 8S1 8H2', 'AD1 AC1 AH1', '2D1 3D1 4D1 5D1 6D1', 'JS1 JC1 JD1', '9S1 9C1 9D1', 'QS1 QC1 QD1', '6C1 6H1 6S2'].map((m) => m.split(' '));
  const crowded = { ...before, phase: 'play', out: null, turn: before.players[0].id, drawn: true, pile: '5C1', melds };
  await tv.evaluate(async (state) => {
    const { mount } = await import(new URL('../games/rummy/tv.js', location.href));
    const el = document.createElement('div');
    el.id = 'crowded';
    el.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;background:#000;z-index:5';
    document.body.append(el);
    document.getElementById('game').hidden = true;
    mount(el).update({ ...state, clockOffset: 0 });
  }, { ...now(), public: crowded });
  await shot('rummy-full-table', { tv });
  assert.equal(await tv.locator('#crowded .rm-tv-board.bare').count(), 0);
  const cutOff = await tv.locator('#crowded .rm-tv-table').evaluate((el) => {
    const { bottom, right } = el.getBoundingClientRect();
    return [...el.querySelectorAll('.rm-card')].filter((c) => c.getBoundingClientRect().bottom > bottom + 1 || c.getBoundingClientRect().right > right + 1).length;
  });
  assert.equal(cutOff, 0, 'every card is on the table');
  await tv.evaluate(() => { document.getElementById('crowded').remove(); document.getElementById('game').hidden = false; });
}

/** The host moves the game on when it's stuck on someone whose phone has dropped. Nobody else can. */
async function skipWhoeverDrops(room, waitingOn, progress) {
  const { phones } = room;
  if (waitingOn() === 'Host') return;   // it'd be the host's own turn, and they can just play
  const gone = waitingOn();
  const before = progress();
  // It's in the menu for somebody who's only slow, and in the bar as well once they've dropped.
  const away = phones.Host.locator('.chrome .gone');
  assert.equal(await away.count(), 0);
  await phones.Host.getByRole('button', { name: 'Game menu' }).click();
  await phones.Host.getByRole('button', { name: `Skip ${gone}`, exact: true }).waitFor();
  await phones.Host.locator('#sheet').press('Escape');
  await phones.Host.locator('#sheet').waitFor({ state: 'hidden' });
  await room.goOffline(gone);
  await away.getByText(`${gone} is away`).waitFor();
  for (const name of Object.keys(phones)) if (name !== 'Host') assert.equal(await phones[name].locator('.chrome .gone, .chrome .more:not([hidden])').count(), 0);
  await room.shot('away', { host: phones.Host });
  await away.click();
  assert.equal(progress(), before, 'the first tap only asks');
  await away.click();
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
  await music.press('Escape');
  await phones.Host.locator('#sheet').waitFor({ state: 'hidden' });
}

/** Three guessing at once with long names, against the clock, with a clue as long as they come and others before it. */
async function crowdTheBoard(room) {
  const { now, names, tv } = room;
  const go = (id, a) => room.act(names[id], { ...a, go: now().public.go });
  for (const side of now().public.sides) await room.act(names[side.players[0]], { type: 'give', on: true });
  for (const text of ['quokka', 'zyzzyva', 'electroencephalogram']) {
    await room.until(() => now().public.phase === 'clue', 'a clue to be wanted');
    const { givers, side } = now().public;
    const giver = names[givers[side]];
    await go(givers[side], { type: 'clue', text, count: 2 });
    await room.until(() => now().public.phase === 'guess', 'the clue');
    const { guessers } = now().public;
    const mine = room.secret(giver).key.flatMap((whose, i) => (whose === side && !now().public.turned.includes(i) ? [i] : []));
    for (const id of guessers) await go(id, { type: 'pick', i: mine[0] });
    if (text.length < 20) {
      await go(guessers[0], { type: 'turn', i: mine[0] });
      await room.until(() => now().public.turned.includes(mine[0]), 'it to be turned over');
      await go(guessers[0], { type: 'stop' });
    } else await go(guessers[0], { type: 'pick', i: mine[1] });
  }
  await tv.locator('.sn-picks:visible').nth(1).waitFor();
  await room.shot('full-saynomore-guess', { tv });
}

/** Eight people together. Then everyone for themselves, with all their dials in the same place. The clue is as long as they come. */
async function crowdTheDial(room) {
  const { phones, now, tv } = room;
  const write = async () => {
    for (let clue = 0; clue < 2; clue++) for (const name of Object.keys(phones)) await room.act(name, { type: 'clue', text: 'Wombats wearing woolly mittens', n: clue });
  };
  await write();
  await tv.getByText('Wombats').waitFor();
  await room.shot('full-harmony-guess', { tv });
  await room.send('Host', { t: 'end' });
  await room.pick('harmony', { teams: 'solo' });
  await room.start();
  await room.until(() => now().public?.phase === 'write', 'the writing');
  await write();
  await room.until(() => now().public.giver, 'the first clue');
  const giver = room.names[now().public.giver];
  const { secret } = room.secret(giver);
  for (const name of Object.keys(phones)) {
    if (name === giver) continue;
    await room.act(name, { type: 'pin', at: secret });
    await room.act(name, { type: 'lock' });
  }
  await tv.locator('.dial.landed').waitFor();
  await room.sleep(1500);
  const boxes = await tv.locator('.dial-tags div').evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map(({ top, bottom }) => [top, bottom]));
  assert.equal(boxes.length, 7);
  boxes.sort((x, y) => x[0] - y[0]);
  assert.ok(boxes.every(([top], i) => !i || top >= boxes[i - 1][1] - 1), 'names on top of each other');
  await room.shot('full-harmony-reveal', { tv });
}

/** Everybody knows this one, so there are eight pins all but on top of each other. */
async function crowdTheMap(room) {
  const { phones, now, tv } = room;
  const { name } = now().public;
  let [lon, lat] = quizSpots.get(name) || [];
  if (lon == null) {
    const { left, right, top, bottom } = countryBox(name.replace(/^the /, ''));
    [lon, lat] = placeAt({ x: (left + right) / 2, y: (top + bottom) / 2 });
  }
  for (const [i, who] of Object.keys(phones).entries()) await room.act(who, { type: 'lock', n: 0, at: [lon + (i % 3) - 1, lat + (i % 2)] });
  await tv.locator('.qz-tv-line .name').waitFor();
  assert.equal(await tv.locator('.map-pin').count(), 8);
  assert.equal(await tv.locator('.map-pin.away').count(), 0);
  await room.shot('full-quiz-reveal', { tv });
}

/** Everybody has a rough idea when it was, so there are eight pins all within a few years. */
async function crowdTheYears(room) {
  const { phones, now, tv } = room;
  const { year } = quizEvents.find((event) => event.ask === now().public.ask);
  for (const [i, who] of Object.keys(phones).entries()) await room.act(who, { type: 'lock', n: 0, year: year + (i % 3) - 1 });
  await tv.locator('.qz-tv-line .name').waitFor();
  const heads = await tv.locator('.qz-tv-years .map-pin .head').evaluateAll((all) => all.map((el) => el.getBoundingClientRect()).map(({ x, y, width }) => [x, y, width]));
  assert.equal(heads.length, 8);
  for (const [i, a] of heads.entries()) for (const b of heads.slice(i + 1)) assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) > a[2] * 0.9, "one pin's hiding another");
  const top = await tv.locator('.qz-tv-years').evaluate((el) => el.getBoundingClientRect().top);
  assert.ok(heads.every(([, y]) => y >= top), 'a pin goes off the top');
  await room.shot('full-quiz-years', { tv });
}

/** With a lot of people or a phone on its side, the final scores have to scroll. */
async function scoresFitAShortPhone(phone) {
  const hidden = await phone.locator('.stage').evaluate((stage) => {
    const rows = stage.querySelectorAll('.result .scores > *, .result > *');
    if (!rows.length) return 0;
    const was = stage.style.cssText;
    stage.style.cssText = 'flex: none; height: 130px';
    const last = rows[rows.length - 1];
    last.scrollIntoView({ block: 'end' });
    const under = last.getBoundingClientRect().bottom - stage.getBoundingClientRect().bottom;
    stage.style.cssText = was;
    return under;
  });
  assert.ok(hidden <= 1, `the last of the final scores is ${hidden}px out of reach`);
}

/** A board that's left up at the end is there to look back over, so the result isn't on top of it. */
async function boardUnderTheResult(phone, board) {
  const result = await phone.locator('.result').boundingBox();
  const under = await phone.locator(board).boundingBox();
  assert.ok(under.y >= result.y + result.height, 'the result is over the board');
  assert.ok(under.width >= 200, `the board is only ${under.width}px wide`);
}

/** The host stops the game from the menu, and everyone sees who won. */
async function endGame(room, name, title) {
  const { phones, tv } = room;
  await phones.Host.getByRole('button', { name: 'Game menu' }).click();
  await phones.Host.getByRole('button', { name: 'End and show scores' }).click();
  assert.equal(await phones.Host.getByRole('button', { name: 'Play again' }).count(), 0, 'the first tap only asks');
  await phones.Host.locator('#sheet').getByRole('button', { name: 'Tap again' }).click();
  await phones.Host.getByRole('button', { name: 'Play again' }).waitFor();
  await tv.getByText(title).first().waitFor();
  await room.shot(`${name}-over`);
  await scoresFitAShortPhone(phones.Host);
}

/** The host inside the app: from the first time they open it to picking a game. */
async function hostInTheApp(room) {
  const { phones, now, page } = room;
  const host = phones['The host'];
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
  assert.equal(await button('Stop hosting').count(), 0, 'nobody else is here, and no TV');
  await host.locator('.players .name').getByText('You', { exact: true }).waitFor();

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
  assert.equal(await button('Stop hosting').count(), 1, "there's a TV to let go of");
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
  await guest.getByRole('heading', { name: 'The host is choosing a game' }).waitFor();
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
  await button('Stop hosting').click();
  assert.deepEqual((await asked()).slice(-1), ['stop']);
  await picture('slim');
  await host.getByRole('button', { name: /^Tile Heist/ }).click();
  await button('Start Tile Heist').waitFor();     // and only the first
  await picture('setup');
  assert.equal(await button('Cast to a TV').isVisible(), true);

  // During a game the TV and inviting people are in its menu, and the code's in the bar while it's up on the TV.
  await room.start(host);
  await button('Game menu').click();
  await button('Cast to a TV', sheet).waitFor();
  assert.equal(await host.locator('.chrome .cast').count(), 0);
  assert.equal(await button('Sound', sheet).count(), 0, "it's the TV's");
  await picture('menu-no-tv');
  await app({ tv: 'on' });
  await asked();
  await picture('menu');
  for (const name of ['Sound', 'Stop casting']) {
    await button(name, sheet).click();
    await sheet.waitFor({ state: 'hidden' });
    await button('Game menu').click();
  }
  await button('Invite players', sheet).click();
  await sheet.waitFor({ state: 'hidden' });
  const onTv = button('Invite players. The code is on the TV');
  assert.equal(await onTv.isVisible(), false);
  await app({ code: true });
  await onTv.click();
  await picture('code-up');
  assert.deepEqual(await asked(), ['sound', 'stopCasting', 'invite', 'invite']);
  await app({ code: false });
  assert.equal(await onTv.isVisible(), false);
}

/** Each has a Chrome and a server to itself, so it's as many as the machine has room for. */
const AT_ONCE = Math.max(3, availableParallelism() - 4);

describe('on the real pages', { concurrency: AT_ONCE }, () => {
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

  // Drawn by the graphics chip, slopes come out in steps, with about 20 shades along them instead of hundreds.
  test('the icons and the logo have smooth edges', { timeout: 60_000 }, async (t) => {
    const room = await openRoom(t, 1);
    const smooth = async (page, selector, count) => {
      await page.locator(selector).first().waitFor();
      const drawn = await page.locator(selector).evaluateAll((all) => all.map((canvas) => {
        const { width, height, data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
        const shown = parseFloat(getComputedStyle(canvas).width) * devicePixelRatio;
        return { shades: new Set(new Uint32Array(data.buffer)).size, sharp: width === height && Math.abs(width - shown) <= 1 };
      }));
      assert.equal(drawn.length, count, selector);
      for (const { shades, sharp } of drawn) assert.ok(sharp && shades > 100, `${selector}: ${shades} shades, ${sharp ? 'the right size' : 'stretched'}`);
    };
    const host = room.phones.Host;
    await smooth(host, '.shelf canvas.game-icon', room.now().room.games.length);
    await room.shot('icons', { host, tv: room.tv });
    await smooth(host, '.brand canvas.logo', 1);
    await smooth(room.tv, '#lobby canvas.logo', 1);
    await room.pick('quiz');
    await smooth(host, '.picked canvas.game-icon', 1);
    await smooth(room.tv, '#lobby-next canvas', 1);
    await room.shot('icons-setup', { host, tv: room.tv });
    assert.deepEqual(room.errors, []);
  });

  // Any game in the list, with no need to add it here.
  test('a full room of long names can be read from the sofa', { timeout: 180_000 }, async (t) => {
    const room = await openRoom(t, 7);
    for (const [i, name] of Object.keys(room.phones).entries()) await room.send(name, { t: 'rename', name: `Wilhelmina Moor${i}` });
    for (const { id } of room.now().room.games) {
      // The map's the one that gets crowded.
      await room.pick(id, { quiz: { about: 'geography' }, saynomore: { timer: 120 } }[id]);
      const sticksOut = await room.phones.Host.locator('.options .row').evaluateAll((rows) => rows.filter((row) => {
        const { left, right } = row.getBoundingClientRect();
        return [...row.children].some((el) => el.getBoundingClientRect().left < left - 1 || el.getBoundingClientRect().right > right + 1);
      }).map((row) => row.textContent));
      assert.deepEqual(sticksOut, [], `${id}'s options don't fit on a phone`);
      await room.start();
      await room.tv.locator('#game > *').first().waitFor();
      await room.shot(`full-${id}`, { tv: room.tv });
      if (id === 'harmony') await crowdTheDial(room);
      if (id === 'saynomore') await crowdTheBoard(room);
      if (id === 'quiz') {
        await crowdTheMap(room);
        await room.send('Host', { t: 'end' });
        await room.pick(id, { about: 'history' });
        await room.start();
        await room.until(() => room.now().public.phase === 'year', 'a year to guess');
        await crowdTheYears(room);
      }
      if (id === 'rummy') {
        const playing = room.now().public.players.map((p) => room.names[p.id]);
        const watcher = room.phones[Object.keys(room.phones).find((name) => !playing.includes(room.names[room.idOf(name)]))];
        await watcher.locator('.rm-pile .rm-card').waitFor();
        assert.equal(await watcher.locator('.rm-play button:visible').count(), 0, 'nothing for a watcher to tap');
      }
      await room.send('Host', { t: 'end' });
      if (room.now().room.phase !== 'room') await room.send('Host', { t: 'unpick' });
    }
    assert.deepEqual(room.errors, []);
  });

  // Five to a row, on the smallest phone anyone's likely to have, and on the TV.
  test('every word in Say No More fits its card', { timeout: 60_000 }, async (t) => {
    const all = readFileSync(new URL('saynomore/words.txt', resources)).toString().split('\n').filter((line) => /^[a-z]+$/.test(line));
    assert.ok(all.length >= 400);
    const room = await openRoom(t, 1);
    await room.pick('saynomore');
    await room.start();
    await room.act('Host', { type: 'give', on: true });
    await room.until(() => room.now().public.phase === 'clue', 'the board');
    for (const [where, page] of [['the TV', room.tv], ['a phone', room.phones.Gus]]) {
      if (page !== room.tv) await (await page.frameElement()).evaluate((el) => { el.style.cssText += 'width: 320px !important; height: 568px !important;'; });
      await page.locator('.sn-card').first().waitFor();
      const tooLong = await page.evaluate(async (words) => {
        const { capital, emsWide } = await import('/games/saynomore/common.js');
        const card = document.querySelector('.sn-card');
        const word = card.querySelector('.sn-word');
        return words.filter((it) => {
          word.textContent = capital(it);
          word.style.setProperty('--ems', emsWide(it).toFixed(2));
          return word.getBoundingClientRect().width > card.clientWidth - 2 || parseFloat(getComputedStyle(word).fontSize) < 10.5;
        });
      }, all);
      assert.deepEqual(tooLong, [], `on ${where}`);
    }
    await room.shot('saynomore-small', { phone: room.phones.Host });
    assert.deepEqual(room.errors, []);
  });

  // The most names there can be under the card, on the smallest phone anyone's likely to have.
  test("every Tongue Tied card fits a small phone", { timeout: 60_000 }, async (t) => {
    const cards = readFileSync(new URL('tonguetied/cards.txt', resources)).toString().split('\n')
      .filter((line) => /^[^#[].*:/.test(line)).map((line) => line.split(/[:,]/).map((word) => word.trim()));
    assert.ok(cards.length > 200);
    const room = await openRoom(t, 7);
    const { phones, now, names } = room;
    await room.pick('tonguetied', { teams: 'solo' });
    await room.start();
    const describer = phones[names[now().public.describer]];
    const listener = phones[names[now().public.listeners[0]]];
    await tapped(room, describer, 'Start');
    for (const phone of [describer, listener]) {
      await phone.locator('.tt-card').waitFor();
      await (await phone.frameElement()).evaluate((el) => { el.style.cssText += 'width: 320px !important; height: 568px !important;'; });
      await phone.waitForFunction(() => innerWidth === 320 && innerHeight === 568);
      const spilt = await phone.evaluate((all) => {
        const card = document.querySelector('.tt-card');
        const places = [card.querySelector('.tt-word'), ...card.querySelectorAll('.tt-off span, button:not(.tt-word)')];
        return all.filter((words) => {
          places.forEach((el, i) => { el.textContent = words[i]; });
          const box = card.getBoundingClientRect();
          return places.some((el) => {
            const range = document.createRange();
            range.selectNodeContents(el);
            const text = range.getBoundingClientRect();
            return text.top < box.top || text.bottom > box.bottom || text.left < box.left || text.right > box.right;
          });
        }).map(([word]) => word);
      }, cards);
      assert.deepEqual(spilt, []);
    }
    // Asking about a word doesn't make its button any taller.
    const word = listener.locator('.tt-card button').nth(2);
    const tall = async () => (await word.boundingBox()).height;
    const before = await tall();
    await room.sleep(SETTLE_MS);
    await word.click();
    await listener.locator('.tt-card .armed small').waitFor();
    assert.ok(Math.abs(await tall() - before) < 1, `${before} to ${await tall()}`);
    const cut = await word.evaluate((el) => el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth);
    assert.equal(cut, false, 'the question fits under the word');
    await room.shot('tonguetied-small-asking', { phone: listener });

    // With this many who could have got it, there's a lot to choose from when putting it right.
    const [one, another] = now().public.guessers.map((id) => names[id]);
    await tapped(room, describer, one);
    await room.until(() => now().public.cards.length === 1, 'the point');
    for (let n = 1; n < 7; n++) {
      await tapped(room, describer, another);
      await room.until(() => now().public.cards.length === n + 1, 'another');
    }
    await room.send('Host', { t: 'skip', id: now().public.describer });
    // The listener's up next, with the rules to read, and there's still room for the turn they've just heard.
    await listener.getByRole('button', { name: 'Start' }).waitFor();
    await room.sleep(SETTLE_MS);
    await room.shot('tonguetied-small-between', { phone: listener });
    const { list, drawer } = await listener.evaluate(() => {
      const box = (at) => document.querySelector(at).getBoundingClientRect();
      return { list: box('.tt-recap li:nth-child(2)').bottom, drawer: [box('.next').top, box('.next').bottom, innerHeight] };
    });
    assert.ok(list <= drawer[0] && drawer[1] <= drawer[2] + 1, `two cards down to ${list}, and a drawer at ${drawer}`);
    await fix(room, listener, 0, `${another} got it`, 'tonguetied-small-fix');
    await room.until(() => names[now().public.last.cards[0].by] === another, 'the point to go to somebody else');
    assert.deepEqual(room.errors, []);
  });

  // Any game in the list, with no need to add it here.
  test('how each game goes is explained to anyone who has never played it', { timeout: 120_000 }, async (t) => {
    const room = await openRoom(t, 3);
    const { now, phones, tv } = room;
    for (const [i, name] of Object.keys(phones).entries()) await room.send(name, { t: 'rename', name: `Wilhelmina Moor${i}` });
    const start = phones.Host.getByRole('button', { name: 'Start', exact: true });
    for (const { id, name } of now().room.games) {
      await room.pick(id);
      await phones.Host.getByRole('button', { name: `Start ${name}` }).click();
      await tv.locator('.tv-rules > p').first().waitFor();
      await phones.Gus.locator('.rules').waitFor();
      const said = await tv.locator('.tv-rules > p').allTextContents();
      assert.equal(said.length, 2, id);
      assert.deepEqual(await phones.Gus.locator('.rules p.big').allTextContents(), said, 'the same on a phone');
      assert.equal(now().public, null, 'it has yet to begin');
      assert.equal(await phones.Gus.locator('.rules button').count(), 0, 'only the host can start it');
      await start.waitFor();
      // The example comes last, and some of them are acted out.
      await tv.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect.getComputedTiming().endTime < Infinity).map((a) => a.finished)));
      await room.shot(`rules-${id}`);
      await room.send('Host', { t: 'end' });
      assert.equal(now().room.phase, 'room');
    }

    // Turned off, it's off for every game.
    await room.pick('sketchit');
    const row = phones.Host.locator('.options .row', { hasText: 'Explain the rules' });
    await row.getByRole('button', { name: 'Off' }).click();
    await row.getByRole('button', { name: 'Off', pressed: true }).waitFor();
    await room.shot('rules-off', { host: phones.Host });
    assert.equal(await phones.Gus.getByText('Explain the rules').count(), 0, "it's the host's business");
    await room.pick('headstart');
    await phones.Host.getByRole('button', { name: 'Start Head Start' }).click();
    await room.until(() => now().room.phase === 'game', 'it to start straight away');
    await room.send('Host', { t: 'end' });
    assert.deepEqual(room.errors, []);
  });

  // They've nothing to do in it, but it's still their game to keep moving.
  test("a host who's sitting out can go on without people", { timeout: 120_000 }, async (t) => {
    const room = await openRoom(t, 3);
    const { now, phones } = room;
    for (const [game, phases, options] of [['mistitled', ['draw']], ['headstart', ['write']], ['harmony', ['write', 'guess'], { teams: 'solo' }]]) {
      await room.pick(game, options);
      await room.send('Host', { t: 'seat', id: room.idOf('Host'), playing: false });
      await room.start();
      for (const phase of phases) {
        await room.until(() => now().public?.phase === phase, `${game} to get to ${phase}`);
        await phones.Host.getByText('Waiting for 2 people').or(phones.Host.getByText('Waiting for 3 people')).waitFor();
        await room.shot(`sat-out-${game}-${phase}`, { host: phones.Host });
        // Something for the rest of it to be about.
        if (phase === 'write' && game === 'harmony') for (const name of ['Gus', 'Gwen']) await room.act(name, { type: 'clue', text: 'Marmalade', n: 0 });
        await room.sleep(1000);   // a tap any sooner was meant for what was there before
        if (game === 'mistitled') {
          // It's in the bar as well once everyone who's left has dropped, and not before.
          const away = phones.Host.locator('.chrome .gone');
          for (const name of Object.keys(phones)) {
            if (name === 'Host') continue;
            assert.equal(await away.count(), 0);
            await room.goOffline(name);
          }
          await away.getByText('3 people are away').waitFor();
          await room.shot('sat-out-away', { host: phones.Host });
          await away.click();
          assert.equal(now().public.phase, phase, 'the first tap only asks');
          await away.click();
          await room.until(() => now().public.phase !== phase, 'it to go on');
          for (const name of Object.keys(phones)) if (name !== 'Host') await room.goOffline(name, false);
        } else await goOnWithout(room, `${now().room.stillToGo.length} people`);
        await room.until(() => now().public.phase !== phase, `${game} to go on from ${phase}`);
      }
      await room.send('Host', { t: 'end' });
      if (now().room.phase !== 'room') await room.send('Host', { t: 'unpick' });
    }
    assert.deepEqual(room.errors, []);
  });

  // A full room, long names and the smallest phone anyone's likely to have, with a bar along the bottom of it.
  test("what's next stays in reach under a long result", { timeout: 120_000 }, async (t) => {
    const room = await openRoom(t, 7);
    const { now, names, phones } = room;
    for (const [i, name] of Object.keys(phones).entries()) await room.send(name, { t: 'rename', name: `Wilhelmina Moor${i}` });
    const small = { host: phones.Host, guest: phones.Gus };
    for (const phone of Object.values(small)) {
      await (await phone.frameElement()).evaluate((el) => { el.style.cssText += 'width: 320px !important; height: 568px !important;'; });
      await phone.waitForFunction(() => innerWidth === 320 && innerHeight === 568);
      await phone.evaluate(() => document.documentElement.style.setProperty('--safe-bottom', '24px'));
    }
    const fits = async (what) => {
      for (const [who, phone] of Object.entries(small)) {
        const at = await phone.evaluate(() => {
          const box = (el) => el.getBoundingClientRect();
          const list = document.querySelectorAll('.outcome .scores li');
          const last = list[list.length - 1];
          last?.scrollIntoView({ block: 'end' });
          const button = document.querySelector('.next button');
          return { last: last ? box(last).bottom : 0, drawer: box(document.querySelector('.next')).top, end: box(document.querySelector('.next')).bottom, button: button ? box(button).bottom : 0 };
        });
        assert.ok(at.last <= at.drawer + 1, `${what}, ${who}: the last score is at ${at.last} and the drawer at ${at.drawer}`);
        assert.ok(Math.abs(at.end - 568) <= 1, `${what}, ${who}: the drawer ends at ${at.end}`);
        assert.ok(at.button <= 568 - 24, `${what}, ${who}: the button is under the phone's own bar`);
      }
    };

    await room.pick('sketchit', { teams: 'solo' });
    await room.start();
    const drawer = names[now().public.drawer];
    await phones[drawer].locator('.si-word').first().click();
    await room.until(() => now().public.phase === 'draw', 'the drawing to start');
    await room.act(drawer, { type: 'giveUp' });
    await phones.Gus.locator('.next').waitFor();
    await room.shot('small-sketchit-result', small);
    await fits('Sketch It');
    await room.send('Host', { t: 'end' });
    if (now().room.phase !== 'room') await room.send('Host', { t: 'unpick' });

    await room.pick('harmony', { laps: 1, teams: 'solo' });
    await room.start();
    for (const name of Object.keys(phones)) await room.act(name, { type: 'clue', text: 'Wombats wearing woolly mittens', n: 0 });
    await room.until(() => now().public.phase === 'guess', 'the first clue');
    const place = () => Promise.all(Object.values(small).map((phone) => phone.locator('.dial svg').first().evaluate((el) => { const { top, width } = el.getBoundingClientRect(); return [top, width].map(Math.round); })));
    const was = await place();
    await room.shot('small-harmony-guess', small);
    await room.skip();
    await phones.Gus.locator('.next').waitFor({ timeout: 20_000 });
    await room.shot('small-harmony-result', small);
    await fits('Harmony');
    assert.deepEqual(await place(), was, "the dial hasn't moved or changed size");
    await room.send('Host', { t: 'end' });
    if (now().room.phase !== 'room') await room.send('Host', { t: 'unpick' });

    await room.pick('quiz', { about: 'history', count: 5 });
    await room.start();
    await room.until(() => now().public.phase === 'year', 'a year to guess');
    for (const name of Object.keys(phones)) await room.act(name, { type: 'lock', n: 0, year: now().public.from + 100 });
    await phones.Gus.locator('.next').waitFor({ timeout: 20_000 });
    await room.shot('small-quiz-result', small);
    await fits('Quiz Night');
    await room.send('Host', { t: 'end' });
    if (now().room.phase !== 'room') await room.send('Host', { t: 'unpick' });

    await room.pick('bitsus');
    await room.start();
    for (const name of Object.keys(phones)) await room.act(name, { type: 'ready', n: now().public.n });
    await room.until(() => now().public.phase === 'ask', 'the answers');
    await room.act(names[now().public.guesser], { type: 'stop', n: now().public.n });
    await phones.Gus.locator('.next').waitFor({ timeout: 20_000 });
    await room.shot('small-bitsus-result', small);
    await fits('Bit Sus');
    assert.deepEqual(room.errors, []);
  });

  // The busiest screens Head Start has: eight long answers, then one that several people had.
  test('eight long answers fit under a category', { timeout: 120_000 }, async (t) => {
    const room = await openRoom(t, 7);
    const { now, tv } = room;
    const people = Object.keys(room.phones);
    for (const [i, name] of people.entries()) await room.send(name, { t: 'rename', name: `Wilhelmina Moor${i}` });
    await room.pick('headstart');
    await room.start();
    const act = (name, a) => room.phones[name].evaluate((m) => window.castgameDev.send(m), { t: 'act', a });
    await room.until(() => now().public.phase === 'write', 'the letter to turn over');
    const { letter } = now().public;
    // Far enough apart not to be the same thing spelt wrong.
    const long = (i) => `${letter}${'abcdefgh'[i].repeat(4)} wombat warm mammoth mums`;
    for (const [i, name] of people.entries()) {
      await act(name, { type: 'answer', i: 0, text: long(i) });
      await act(name, { type: 'answer', i: 1, text: long(i < 4 ? 0 : i) });
      await act(name, { type: 'answer', i: 2, text: long(0) });
    }
    await room.until(() => room.secret(people[7]).sheet[2], 'all of it to get there');
    await room.shot('headstart-full-write', { tv, phone: room.phones[people[1]] });
    // The longest category there is.
    const wide = await tv.locator('.hs-tv-categories > div').evaluateAll((els) => els.map((el) => {
      el.textContent = 'Something a ghost would be afraid of';
      return el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth;
    }));
    assert.deepEqual(wide, Array(5).fill(true));
    for (const name of people) await act(name, { type: 'done', on: true });
    const cut = () => tv.locator('.hs-tv-answer, .hs-tv-text, .hs-tv-up, .hs-tv-names .name').evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 4).map((el) => el.textContent));
    for (const [at, count] of [8, 5, 1].entries()) {
      await room.until(async () => now().public.at === at && now().public.phase === 'check' && await tv.locator('.hs-tv-answer').count() === count, `category ${at}`);
      await room.shot(`headstart-full-${count}`, { tv, phone: room.phones[people[1]] });
      assert.deepEqual(await cut(), [], `${count} answers`);
      if (at === 0) {
        await act(people[1], { type: 'challenge', at, by: room.idOf(people[0]) });
        await tv.locator('.hs-tv-vote').waitFor();
        await room.shot('headstart-full-vote', { tv, phone: room.phones[people[2]], author: room.phones[people[0]] });
        await act(people[0], { type: 'withdraw', at, by: room.idOf(people[0]) });
        await tv.locator('.hs-tv-answer.out').waitFor();
      }
      await room.sleep(1000);   // a tap any sooner was meant for what's just ended
      await room.skip();
    }
    await room.until(() => now().public.phase === 'result', 'the scores');
    await room.shot('headstart-full-result', { tv, phone: room.phones[people[1]] });
    assert.deepEqual(room.errors, []);
  });

  test('eight people with long names fit beside the words', { timeout: 60_000 }, async (t) => {
    const room = await openRoom(t, 7);
    const { now, names, tv } = room;
    const people = Object.keys(room.phones);
    for (const [i, name] of people.entries()) await room.send(name, { t: 'rename', name: `Wilhelmina Moor${i}` });
    await room.pick('oddoneout');
    await room.start();
    await room.until(() => now().public.phase === 'look', 'the first word');
    const act = (name, a) => room.phones[name].evaluate((m) => window.castgameDev.send(m), { t: 'act', a });
    const cut = () => tv.locator('.na-tv-board > div, .na-tv-line, .na-tv-what p, .na-tv-name, .na-tv-aside .topic').evaluateAll((els) => els.filter((el) => el.offsetParent && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 6)).map((el) => el.textContent));
    // Every word there is, on whichever board, and every topic.
    const boards = readFileSync(new URL('oddoneout/boards.txt', resources)).toString().split('\n').filter((line) => /^[^#].*: /.test(line)).map((line) => line.split(': '));
    const { sizeOf } = await import('../../web/games/oddoneout/tv.js');
    const tooBig = (at, all) => tv.locator(at).first().evaluate((el, list) => {
      const [was, cls] = [el.textContent, el.className];
      const wide = list.filter(([word, size]) => { el.textContent = word; el.className = size; return el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight; });
      el.textContent = was;
      el.className = cls;
      return wide;
    }, all);
    assert.deepEqual(await tooBig('.na-tv-board > div', boards.flatMap(([, list]) => list.split(', ')).map((word) => [word, sizeOf(word).slice(1)])), []);
    assert.deepEqual(await tooBig('.na-tv-aside .topic', boards.map(([topic]) => [topic, 'topic'])), []);

    for (const name of people) await act(name, { type: 'ready', index: 0 });
    for (let n = 0; n < 8; n++) {
      await room.until(() => now().public.said === n, `go ${n}`);
      if (n === 5) {
        await room.shot('oddoneout-full-go', { tv, phone: room.phones[people[1]] });
        assert.deepEqual(await cut(), []);
      }
      await act(names[now().public.speaker], { type: 'said', n });
    }
    await room.until(() => now().public.phase === 'vote', 'the vote');
    // Who it's waiting for is still on the screen under seven names, on a short phone.
    await act(people[1], { type: 'vote', index: 0, who: room.idOf(people[2]) });
    await room.phones[people[1]].getByText('Waiting for').waitFor();
    assert.ok(await room.phones[people[1]].getByText('Waiting for').evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight), 'the note is on the screen');
    await room.shot('oddoneout-full-vote', { tv, phone: room.phones[people[1]] });
    const bluffer = people.find((name) => room.secret(name).bluffing);
    const [blamed, second, ...rest] = people.filter((name) => name !== bluffer);
    for (const name of [...rest, second]) await act(name, { type: 'vote', index: 0, who: room.idOf(blamed) });
    for (const name of [blamed, bluffer]) await act(name, { type: 'vote', index: 0, who: room.idOf(second) });
    await tv.locator('.na-tv-name.up').nth(1).waitFor();
    await room.shot('oddoneout-full-unmask', { tv });
    assert.deepEqual(await cut(), []);
    await room.until(() => now().public.phase === 'result', 'the scores');
    await room.shot('oddoneout-full-result', { tv, phone: room.phones[people[1]] });
    assert.deepEqual(await cut(), []);
    assert.deepEqual(room.errors, []);
  });

  // There's no keyboard here, so this says there's one over the bottom of the smallest phone anyone's likely to have.
  test("Head Start's letter, clock and box stay over a keyboard", { timeout: 60_000 }, async (t) => {
    const room = await openRoom(t, 1);
    const phone = room.phones.Gus;
    await room.pick('headstart');
    await room.start();
    await phone.locator('.hs-field').first().waitFor();
    await (await phone.frameElement()).evaluate((el) => { el.style.cssText += 'width: 320px !important; height: 568px !important;'; });
    await phone.waitForFunction(() => innerWidth === 320 && innerHeight === 568);
    const keyboard = (height) => phone.evaluate((taken) => {
      Object.defineProperty(window.visualViewport, 'height', { value: innerHeight - taken, configurable: true });
      window.visualViewport.dispatchEvent(new Event('resize'));
    }, height);
    const places = () => phone.evaluate(() => ['.hs-letter', '.timer', '.hs-field:focus-within'].map((at) => document.querySelector(at).getBoundingClientRect()).map(({ top, bottom }) => [top, bottom]));
    for (const box of [0, 4]) {
      await phone.locator('.hs-field input').nth(box).focus();
      await keyboard(290);
      for (const [top, bottom] of await places()) assert.ok(top >= 0 && bottom <= 278, `box ${box}: ${top} to ${bottom}`);
    }
    await room.shot('headstart-keyboard', { phone });
    await keyboard(0);
    assert.equal(await phone.locator('.hs-player').evaluate((el) => el.style.maxHeight), '');
    assert.deepEqual(room.errors, []);
  });

  // The same for the box in this one, whichever way a phone makes room for its keyboard.
  test("Loosely Defined's clock, box and button stay over a keyboard", { timeout: 60_000 }, async (t) => {
    const room = await openRoom(t, 2);
    const phone = room.phones.Gus;
    await room.pick('looselydefined');
    await room.start();
    await phone.getByLabel('Your meaning').focus();
    const size = async (height) => {
      await (await phone.frameElement()).evaluate((el, h) => { el.style.cssText += `width: 320px !important; height: ${h}px !important;`; }, height);
      await phone.waitForFunction((h) => innerWidth === 320 && innerHeight === h, height);
      await phone.evaluate(() => new Promise(requestAnimationFrame));
    };
    const over = async (most, how) => {
      const places = await phone.evaluate(() => ['.timer', '.ld-word', 'textarea', '.answer-box button'].map((at) => document.querySelector(at).getBoundingClientRect()).map(({ top, bottom }) => [top, bottom]));
      for (const [top, bottom] of places) assert.ok(top >= 0 && bottom <= most, `${how}: ${top} to ${bottom}`);
    };
    // Android's makes the page smaller.
    await size(310);
    await phone.locator('.ld-player.short').waitFor();
    await over(310, 'a smaller page');
    await room.shot('looselydefined-keyboard', { phone });
    // An iPhone's covers it.
    await size(568);
    assert.equal(await phone.locator('.ld-player.short').count(), 0);
    await phone.evaluate(() => {
      Object.defineProperty(window.visualViewport, 'height', { value: innerHeight - 258, configurable: true });
      window.visualViewport.dispatchEvent(new Event('resize'));
    });
    await over(310, 'a covered page');
    assert.deepEqual(room.errors, []);
  });

  // The same, for the longest questions and answers there are.
  test('a full room fits under the longest Bit Sus question and answer', { timeout: 120_000 }, async (t) => {
    const lines = readFileSync(new URL('bitsus/questions.txt', resources), 'utf8').split('\n').filter((line) => line.includes(' | ') && !line.startsWith('#')).map((line) => line.split(' | '));
    const longest = (i) => lines.map((parts) => parts[i]).sort((a, b) => b.length - a.length).slice(0, 4);
    const room = await openRoom(t, 7);
    const { now, tv } = room;
    const everyone = Object.keys(room.phones);
    for (const [i, name] of everyone.entries()) await room.send(name, { t: 'rename', name: `Wilhelmina Moor${i}` });
    await room.pick('bitsus');
    await room.start();
    const act = (name, a) => room.phones[name].evaluate((m) => window.castgameDev.send(m), { t: 'act', a: { n: now().public.n, ...a } });
    await room.until(() => now().public.phase === 'think', 'the question');
    /** Puts each of these in turn, and makes sure nothing reaches the cards. Those are left as they'd be. */
    const fits = async (where, texts, others = {}) => {
      for (const text of texts) {
        const gap = await tv.locator(where).evaluate((el, [text, others, long]) => {
          for (const [sel, value] of Object.entries(others)) document.querySelector(sel).textContent = value;
          el.textContent = text;
          el.classList.toggle('long', text.length > long);
          const block = el.closest('.bs-tv-ask, .bs-tv-told').getBoundingClientRect();
          const card = Math.min(...[...document.querySelectorAll('.bs-card')].map((card) => card.getBoundingClientRect().top));
          return card - block.bottom;
        }, [text, others, where === '.bs-tv-question' ? 50 : 26]);
        assert.ok(gap > 0, `"${text}" is ${gap}px clear of the cards`);
      }
    };
    await fits('.bs-tv-question', [...longest(0), ...lines.map(([q]) => q).filter((q) => q.length <= 50).sort((a, b) => b.length - a.length).slice(0, 4)]);
    await room.shot('bitsus-full-think', { tv });
    for (const name of everyone) await act(name, { type: 'ready' });
    await room.until(() => now().public.phase === 'ask', 'the answers');
    const guesser = everyone.find((name) => room.idOf(name) === now().public.guesser);
    // The way to stop is in view without scrolling, however many names there are.
    const stop = room.phones[guesser].getByRole('button', { name: "Don't pick anyone" });
    await stop.waitFor();
    assert.ok(await stop.evaluate((el) => el.getBoundingClientRect().bottom <= window.innerHeight), 'the button is off the screen');
    await act(guesser, { type: 'pick', player: now().public.speakers[0] });
    await room.until(() => now().public.phase === 'turn', 'the pause');
    await room.sleep(600);
    await fits('.bs-tv-question', longest(0));
    await room.shot('bitsus-full-turn', { tv });
    await room.until(() => now().public.phase !== 'turn', 'it to come out');
    if (now().public.phase === 'ask') {
      await room.shot('bitsus-full-guess', { tv, guesser: room.phones[guesser] });
      await act(guesser, { type: 'stop' });
    }
    await room.until(() => now().public.phase === 'result', 'the result');
    await room.sleep(1600);
    await fits('.bs-tv-answer', longest(1), { '.bs-tv-asked': longest(0)[0], '.bs-tv-more': longest(2)[0] });
    await room.shot('bitsus-full-result', { tv, phone: room.phones[guesser] });
    assert.deepEqual(room.errors, []);
  });

  // Its busiest screens come later than the one above looks at.
  test('eight long titles fit beside a drawing', { timeout: 120_000 }, async (t) => {
    const room = await openRoom(t, 7);
    const { now, names, tv } = room;
    const everyone = Object.keys(room.phones);
    for (const [i, name] of everyone.entries()) await room.send(name, { t: 'rename', name: `Wilhelmina Moor${i}` });
    await room.pick('mistitled');
    await room.start();
    const act = (name, a) => room.phones[name].evaluate((m) => window.castgameDev.send(m), { t: 'act', a });
    for (const name of everyone) {
      await act(name, { type: 'stroke', s: [1, 2, 200, 200, 200, 500, 500] });
      await act(name, { type: 'done', on: true });
    }
    await room.until(() => now().public.phase === 'title', 'the first drawing');
    const artist = names[now().public.artist];
    const others = everyone.filter((name) => name !== artist);
    for (const [i, name] of others.entries()) await act(name, { type: 'title', text: `${'Wombats making marmalade with warm mums'} ${i}`.slice(-40) });
    await room.until(() => now().public.phase === 'vote', 'the vote');
    assert.equal(now().public.titles.length, 8);
    await room.shot('mistitled-full-vote', { tv, phone: room.phones[others[0]] });
    const cut = await tv.locator('.mt-tv-titles > div').evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent));
    assert.deepEqual(cut, []);

    // Everybody falls for the same one.
    const first = await room.secret(others[0]).mine;
    const second = await room.secret(others[1]).mine;
    for (const name of others) await act(name, { type: 'vote', i: name === others[0] ? second : first });
    await act(artist, { type: 'favourite', i: first });
    await room.until(() => now().public.phase === 'reveal', 'the reveal');
    await room.until(async () => await tv.locator('.bluff-names').first().locator('.name').count() === 6, 'the one that fooled six');
    await room.shot('mistitled-full-fooled', { tv });
    await tv.getByText('Nobody found it').waitFor();
    await room.shot('mistitled-full-real', { tv });
    await tv.locator('.mt-tv-liked').waitFor();
    await room.shot('mistitled-full-told', { tv });
    assert.deepEqual(room.errors, []);
  });

  // Nine of the longest there can be, for the longest words there are.
  test('nine long meanings fit on the TV', { timeout: 120_000 }, async (t) => {
    const room = await openRoom(t, 7);
    const { now, tv } = room;
    const everyone = Object.keys(room.phones);
    for (const [i, name] of everyone.entries()) await room.send(name, { t: 'rename', name: `Wilhelmina Moor${i}` });
    await room.pick('looselydefined');
    await room.start();
    const act = (name, a) => room.phones[name].evaluate((m) => window.castgameDev.send(m), { t: 'act', a: { ...a, n: 0 } });
    const words = readFileSync(new URL('looselydefined/words.txt', resources)).toString().split('\n')
      .filter((line) => /^[^#[].*\|/.test(line)).map((line) => line.split('|')[0].trim());
    assert.ok(words.length > 250);
    await tv.locator('.ld-tv-word').waitFor();
    const { wordSize } = await import('../../web/shared/ui.js');
    const { WORD } = await import('../../web/games/looselydefined/tv.js');
    const tooWide = await tv.locator('.ld-tv-word').evaluate((el, all) => {
      const [text, size] = [el.textContent, el.style.fontSize];
      const wide = all.filter(([word, fits]) => { el.textContent = word; el.style.fontSize = fits; return el.scrollWidth > el.clientWidth; });
      el.textContent = text;
      el.style.fontSize = size;
      return wide.map(([word]) => word);
    }, words.map((word) => [word, wordSize(word, WORD, 13)]));
    assert.deepEqual(tooWide, []);

    const long = 'Woman whose job is warming mittens for gamekeepers in damp, dreadful woods';
    for (const [i, name] of everyone.entries()) await act(name, { type: 'meaning', text: `${i} ${long}`.slice(0, 70) });
    await room.until(() => now().public.phase === 'vote', 'the vote');
    assert.equal(now().public.answers.length, 9);
    await room.shot('looselydefined-full-vote', { tv, phone: room.phones[everyone[0]] });
    const cut = await tv.locator('.ld-tv-list span').evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent));
    assert.deepEqual(cut, []);

    // Everybody falls for the same one.
    const [first, second] = [room.secret(everyone[0]).mine, room.secret(everyone[1]).mine];
    for (const name of everyone) await act(name, { type: 'vote', i: name === everyone[0] ? second : first });
    await room.until(() => now().public.phase === 'reveal', 'the reveal');
    await room.until(async () => await tv.locator('.bluff-names').first().locator('.name').count() === 7, 'the one that fooled seven');
    await room.shot('looselydefined-full-fooled', { tv });
    await tv.locator('.tv-score').first().waitFor();
    // Everyone's scores don't fit on a small phone, and the host can still go on.
    const phone = room.phones.Host;
    const next = phone.getByRole('button', { name: 'Next word' });
    await next.waitFor();
    await (await phone.frameElement()).evaluate((el) => { el.style.cssText += 'width: 320px !important; height: 568px !important;'; });
    await phone.waitForFunction(() => innerWidth === 320 && innerHeight === 568);
    // The drawer slides up into place first.
    await next.evaluate((el) => Promise.all(el.closest('.next').getAnimations().map((a) => a.finished)));
    const { y, height } = await next.evaluate((el) => { const { top, height } = el.getBoundingClientRect(); return { y: top, height }; });
    assert.ok(y > 0 && y + height <= 568, `the button is at ${y}`);
    await room.shot('looselydefined-full-told', { tv, phone });
    assert.deepEqual(room.errors, []);
  });

  for (const [name, play] of Object.entries(tests)) {
    test(name, { timeout: 150_000 }, async (t) => {
      const room = await openRoom(t, name.includes('in teams') ? 3 : name.includes('for two') ? 1 : name === 'bitsus' ? 4 : 2);
      try {
        await play(room);
      } catch (e) {
        await room.shot(`${name.replaceAll(' ', '-')}-failed`).catch(() => {});
        throw e;
      }
      assert.deepEqual(room.errors, []);
      // A game that builds or changes its buttons in some new way could lose it.
      assert.deepEqual(await room.dead(), [], 'every button ticks on an iPhone');
    });
  }
});
