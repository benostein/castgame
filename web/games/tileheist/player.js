// Tile Heist on a phone: the grid to trace words on, the word as it's traced, and who holds how many
// tiles. People who aren't in the game see the same grid without being able to play.

import { fill, h, secondsLeft } from '../../shared/client.js';
import { feel, feelDrag } from '../../shared/feel.js';
import { createStatusBar, createWarning, finalScores, lineUp, nameFor, playerOf, watchingLine } from '../../shared/ui.js';
import { createBoard, createDemo, describePlay, loadStyle, sideColour, sideName, sideOf, sidesTitle, standings } from './board.js';
import { createTracer } from './trace.js';

const MIN_WORD = 3;

export function mount(root, api) {
  let state = null;
  let ticker = 0;
  let count = -1;      // words played when last drawn
  let note = null;     // what your last word did or why it was refused, shown until you start another
  let noteTimer = 0;
  let played = false;  // once they've played a word they know how
  let traced = 0;      // how many letters long the word being traced was last
  let notch = null;    // for each letter it gets, once there's a grid

  loadStyle(() => fit());
  const bar = createStatusBar();
  const warn = createWarning();
  const word = h('div.th-word');
  const buttons = h('div.th-buttons', { hidden: true },
    h('button', { onclick: () => tracer.clear() }, 'Clear'),
    h('button.primary', { onclick: () => tracer.submit() }, 'Play'));
  const feed = h('div.th-feed');
  const scores = h('ul.th-scores');
  const board = createBoard();
  const frame = h('div.th-frame', board.el);
  const team = h('p.th-with');
  const demo = h('div');
  const countdown = h('div.th-countdown');
  const ready = h('div.th-ready', team, demo, countdown);
  const result = h('div.th-result', { hidden: true });
  const el = h('div.th.th-player', bar.el, ready, result, word, frame, h('div.th-under', buttons, feed), scores);
  root.append(el);

  const pub = () => state.public;
  const mySide = () => sideOf(pub(), state.you);

  const tracer = createTracer(board, {
    canTrace: () => state?.public?.phase === 'play' && !pub().paused && mySide() >= 0,
    change(path, tapping) {
      board.trace(path, mySide());
      if (path.length) note = null;
      if (path.length && path.length !== traced) notch?.();
      traced = path.length;
      buttons.hidden = !tapping;
      feed.hidden = tapping;
      buttons.lastChild.disabled = path.length < MIN_WORD;
      renderWord(path);
    },
    play(path) {
      // Letting go after a letter or two is a slip or a change of mind, not a word.
      if (path.length >= MIN_WORD) api.send({ type: 'word', path });
    },
  });

  function renderWord(path = []) {
    if (path.length) {
      fill(word, h('span.th-spelt', path.map((i) => pub().letters[i]).join('')), h('span.th-length', String(path.length)));
    } else if (note?.error) {
      fill(word, h('span.th-error', { role: 'alert' }, note.error));
    } else if (note) {
      fill(word, h('span.th-spelt.good', note.word), h('span.th-note', note.text));
    } else {
      fill(word, h('span.th-note', mySide() < 0 ? watchingLine(state) : played ? '' : 'Drag across the letters'));
    }
  }

  /** Takes the place of the traced word, as the usual pop-up would cover the grid on a small phone. */
  function showError(message) {
    if (state?.public?.phase !== 'play') return false;
    feel('wrong');
    // Already on to the next word: that matters more than what was wrong with the last.
    if (word.querySelector('.th-length')) return true;
    const mine = { error: message };
    note = mine;
    renderWord();
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => {
      if (note !== mine) return;
      note = null;
      if (state?.public?.phase === 'play') renderWord();
    }, 3200);
    return true;
  }

  // The grid is as big as it can be and still leave the scores on screen, unless that's too small to use.
  function fit() {
    if (!state?.public || pub().phase === 'ready') return;
    const others = [...el.children].filter((c) => c !== frame).reduce((sum, c) => sum + c.offsetHeight, 0);
    const across = el.clientWidth - 16;
    const left = el.clientHeight - others - 8;
    // With a lot of scores over it at the end it has to be scrolled to anyway, so it may as well be big.
    const px = Math.floor(Math.min(across, left >= 220 ? left : pub().over ? across : 220));
    board.el.style.width = `${px}px`;
    board.el.style.height = `${px}px`;
    board.resize(px);
  }
  window.addEventListener('resize', fit);

  function renderTop() {
    const p = pub();
    const side = mySide();
    const left = p.deadline ? secondsLeft(p.deadline, state.clockOffset) : null;
    const tiles = side >= 0 ? p.sides[side].tiles : 0;
    if (side >= 0) bar.say(`${tiles} ${tiles === 1 ? 'tile' : 'tiles'}`, sideColour(state, side));
    countdown.textContent = p.paused ? 'Paused' : String(left ?? '');
    bar.time(state);
    if (p.phase === 'play' && side >= 0) warn(state, p.phase);
  }

  function renderScores() {
    const p = pub();
    fill(scores, standings(p).map((s) => h(`li.seat-${sideColour(state, s.i)}${s.i === mySide() ? '.you' : ''}`,
      h('span.dot'), h('span.name', sideName(state, s.i)), h('span.points', String(s.tiles)))));
  }

  /** The get ready screen: who you're with if there are teams, and the rules acted out in your colour. */
  function renderReady() {
    const side = mySide();
    // Once only: drawing it again would start the animation over.
    if (!demo.firstChild) demo.append(createDemo(sideColour(state, Math.max(side, 0)), sideColour(state, side === 1 ? 0 : 1)));
    const { title, against, colour } = lineUp(state);
    team.className = `th-with${colour == null ? '' : ` seat-${colour}`}`;
    fill(team, h('b', title), against && h('span', against));
  }

  function update(next) {
    const before = state?.public?.phase;
    state = next;
    const p = pub();
    if (!p) return;
    if (p.phase !== 'play' || p.paused) tracer.clear();
    const newest = p.feed[p.feed.length - 1];
    if (count >= 0 && p.count > count && newest.id === state.you) {
      played = true;
      note = { word: newest.word, text: newest.taken ? describePlay(newest) : 'Harder to steal now' };
      feel(newest.stolen ? 'good' : 'ok');
      if (!word.querySelector('.th-length')) renderWord();
    }
    count = p.count;

    ready.hidden = p.phase !== 'ready';
    bar.el.hidden = p.phase !== 'play';
    scores.hidden = p.phase !== 'play';
    word.hidden = p.phase !== 'play';
    result.hidden = !p.over;
    frame.hidden = p.phase === 'ready';
    if (before !== p.phase) {
      if (p.phase === 'play') {
        renderWord();
        if (before === 'ready') feel('start');
      }
      buttons.hidden = true;
      feed.hidden = false;
    }
    if (p.over) {
      fill(result, finalScores(state, standings(p).map((s) => ({ players: s.players, score: s.tiles })), { title: sidesTitle(state) }));
      fill(feed, p.longest && `Longest word: ${p.longest.word}, by ${p.longest.id === state.you ? 'you' : playerOf(state, p.longest.id).name}`);
    } else {
      fill(feed, newest && h('span', h('b', nameFor(state, newest.id)), ` ${newest.word}`));
    }
    renderTop();
    renderScores();
    if (p.phase === 'ready') renderReady();
    board.update(state);
    notch ??= feelDrag(board.el);
    fit();
    clearInterval(ticker);
    if (p.deadline) ticker = setInterval(renderTop, 250);
  }

  return {
    update,
    showError,
    unmount() {
      clearInterval(ticker);
      clearTimeout(noteTimer);
      window.removeEventListener('resize', fit);
      tracer.destroy();
      state = null;
      root.replaceChildren();
    },
  };
}
