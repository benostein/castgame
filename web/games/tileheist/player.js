// Tile Heist on a phone: the grid to trace words on, the word as it's traced, and who holds how many
// tiles. People who aren't in the game see the same grid without being able to play.

import { fill, formatTime, h, secondsLeft } from '../../shared/client.js';
import { watchingLine, winsTag } from '../../shared/ui.js';
import { createBoard, createDemo, describePlay, joinNames, loadStyle, playerName, ranked, resultTitle, sideColour, sideName, sideOf } from './board.js';
import { createTracer } from './trace.js';

const MIN_WORD = 3;

export function mount(root, api) {
  let state = null;
  let ticker = 0;
  let count = -1;      // words played when last drawn
  let note = null;     // what your last word did or why it was refused, shown until you start another
  let noteTimer = 0;

  loadStyle(() => fit());
  const status = h('div.th-status');
  const timer = h('div.th-timer');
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
  const top = h('div.th-top', status, timer);
  const el = h('div.th.th-player', top, ready, word, frame, h('div.th-under', buttons, feed), scores);
  root.append(el);

  const pub = () => state.public;
  const mySide = () => sideOf(pub(), state.you);

  const tracer = createTracer(board, {
    canTrace: () => state?.public?.phase === 'play' && !pub().paused && mySide() >= 0,
    change(path, tapping) {
      board.trace(path, mySide());
      if (path.length) note = null;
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
      fill(word, h('span.th-note', mySide() < 0 ? watchingLine(state) : 'Drag across the letters'));
    }
  }

  /** Takes the place of the traced word, as the usual pop-up would cover the grid on a small phone. */
  function showError(message) {
    if (state?.public?.phase !== 'play') return false;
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

  // The grid is as big as it can be and still leave the scores on screen.
  function fit() {
    if (!state?.public || pub().phase === 'ready') return;
    const others = [...el.children].filter((c) => c !== frame).reduce((sum, c) => sum + c.offsetHeight, 0);
    // At the end the scores matter more, so on a small phone the grid gives way to them.
    const least = pub().over ? 140 : 220;
    const px = Math.floor(Math.min(el.clientWidth - 16, Math.max(least, el.clientHeight - others - 8)));
    board.el.style.width = `${px}px`;
    board.el.style.height = `${px}px`;
    board.resize(px);
  }
  window.addEventListener('resize', fit);

  function renderTop() {
    const p = pub();
    const side = mySide();
    const left = p.deadline ? secondsLeft(p.deadline, state.clockOffset) : null;
    status.className = `th-status${side >= 0 ? ` seat-${sideColour(state, side)}` : ''}`;
    const tiles = side >= 0 ? p.sides[side].tiles : 0;
    status.textContent = side < 0 ? 'Watching' : `${tiles} ${tiles === 1 ? 'tile' : 'tiles'}`;
    countdown.textContent = p.paused ? 'Paused' : String(left ?? '');
    timer.textContent = p.paused ? 'Paused' : left == null ? '' : formatTime(left);
    timer.classList.toggle('low', p.phase === 'play' && left != null && left <= 10);
  }

  function renderScores() {
    const p = pub();
    scores.classList.toggle('final', p.over);
    fill(scores, ranked(p).map((s) => h(`li.seat-${sideColour(state, s.i)}${s.i === mySide() ? '.you' : ''}`,
      h('span.dot'), h('span.name', sideName(state, s.i, state.you)), h('span.points', String(s.tiles)),
      // A team is one row for several people, so there's no one count to show.
      p.over && s.players.length === 1 && winsTag(state.room.players.find((q) => q.id === s.players[0])))));
  }

  /** The get ready screen: who you're with if there are teams, and the rules acted out in your colour. */
  function renderReady() {
    const p = pub();
    const side = mySide();
    // Once only: drawing it again would start the animation over.
    if (!demo.firstChild) demo.append(createDemo(sideColour(state, Math.max(side, 0)), sideColour(state, side === 1 ? 0 : 1)));
    if (side < 0 || !p.sides.some((s) => s.players.length > 1)) {
      team.className = 'th-with';
      fill(team, h('b', 'Get ready'));
      return;
    }
    const mates = p.sides[side].players.filter((id) => id !== state.you).map((id) => playerName(state, id));
    const others = sideName(state, 1 - side);
    team.className = `th-with seat-${sideColour(state, side)}`;
    fill(team, h('b', mates.length ? `You're with ${joinNames(mates)}` : "You're on your own"), h('span', `against ${others}`));
  }

  function update(next) {
    const before = state?.public?.phase;
    state = next;
    const p = pub();
    if (!p) return;
    if (p.phase !== 'play' || p.paused) tracer.clear();
    const newest = p.feed[p.feed.length - 1];
    if (count >= 0 && p.count > count && newest.id === state.you) {
      note = { word: newest.word, text: newest.taken ? describePlay(newest) : 'Harder to steal now' };
      navigator.vibrate?.(newest.stolen ? [30, 40, 30] : 30);
      if (!word.querySelector('.th-length')) renderWord();
    }
    count = p.count;

    ready.hidden = p.phase !== 'ready';
    top.hidden = p.phase !== 'play';
    scores.hidden = p.phase === 'ready';
    word.hidden = p.phase === 'ready';
    frame.hidden = p.phase === 'ready';
    if (before !== p.phase) {
      if (p.phase === 'play') {
        renderWord();
        if (before === 'ready') navigator.vibrate?.(60);
      }
      buttons.hidden = true;
      feed.hidden = false;
    }
    if (p.over) {
      fill(word, h('span.th-spelt', resultTitle(state, state.you)));
      fill(feed, p.longest && `Longest word: ${p.longest.word}, by ${p.longest.id === state.you ? 'you' : playerName(state, p.longest.id)}`);
    } else {
      fill(feed, newest && h('span', h('b', newest.id === state.you ? 'You' : playerName(state, newest.id)), ` ${newest.word}`));
    }
    renderTop();
    renderScores();
    if (p.phase === 'ready') renderReady();
    board.update(state);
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
