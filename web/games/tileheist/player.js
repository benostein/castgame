// Tile Heist on a phone: the grid to trace words on, the word as it's traced, and who holds how many
// tiles. People who aren't in the game see the same grid without being able to play.

import { fill, formatTime, h, secondsLeft } from '../../shared/client.js';
import { createBoard, createDemo, describePlay, joinNames, loadStyle, playerName, ranked, resultTitle, sideColour, sideName, sideOf } from './board.js';
import { createTracer } from './trace.js';

const MIN_WORD = 3;
const TIME_CHOICES = [[120, '2 min'], [180, '3 min'], [300, '5 min']];
const TEAM_CHOICES = [['solo', 'Off'], ['two', 'Two teams']];

/**
 * The two teams as the host has them. Until they've chosen, or if a team has emptied, people are
 * dealt out in turn by id. TileHeist.kt does the same when the game starts; change both together.
 */
function teamsOf(players, second) {
  let ids = second.split(',').filter((id) => players.some((p) => p.id === id));
  if (!ids.length || ids.length === players.length) ids = players.map((p) => p.id).sort().filter((_, i) => i % 2);
  return [players.filter((p) => !ids.includes(p.id)), players.filter((p) => ids.includes(p.id))];
}

/** Both teams side by side. The host taps someone to move them across. */
function teamPicker(players, options, canEdit, set) {
  const teams = teamsOf(players, options.second);
  const move = (p) => {
    const ids = teams[1].map((q) => q.id);
    set({ second: (ids.includes(p.id) ? ids.filter((id) => id !== p.id) : [...ids, p.id]).join(',') });
  };
  return h('div.th-teams',
    h('div.th-team-row', teams.map((team, i) => h('div.th-team',
      h('h3', `Team ${i + 1}`),
      // A team can't be left empty, so its last member stays put.
      team.map((p) => h(`button.seat-${p.colour}`, { disabled: !canEdit || team.length === 1, onclick: () => move(p) },
        h('span.dot'), h('span.name', p.name)))))),
    canEdit && h('p.th-note', 'Tap someone to switch their team.'));
}

/** Game setup. Everyone sees the settings; only the host can change them. */
export function renderOptions(el, { options, canEdit, players, set }) {
  loadStyle();
  // Two people in teams are just two people.
  const canTeam = players.length >= 3;
  const row = (label, key, choices) => h('div.row',
    h('span', label),
    h('div.choices', choices.map(([value, text]) =>
      h(`button${options[key] === value ? '.on' : ''}`, { disabled: !canEdit && options[key] !== value, onclick: () => set({ [key]: value }) }, text))));
  fill(el,
    row('Time', 'time', TIME_CHOICES),
    canTeam && row('Teams', 'teams', TEAM_CHOICES),
    canTeam && options.teams === 'two' && teamPicker(players, options, canEdit, set),
  );
}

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
  const footer = h('div.th-footer');
  const top = h('div.th-top', status, timer);
  const el = h('div.th.th-player', top, ready, word, frame, h('div.th-under', buttons, feed), scores, footer);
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
      fill(word, h('span.th-note', mySide() < 0 ? "You're watching this one. You can play in the next." : 'Drag across the letters'));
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
    const px = Math.floor(Math.min(el.clientWidth - 16, Math.max(220, el.clientHeight - others - 8)));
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
    status.textContent = p.over ? "Time's up" : side < 0 ? 'Watching' : `${tiles} ${tiles === 1 ? 'tile' : 'tiles'}`;
    countdown.textContent = p.paused ? 'Paused' : String(left ?? '');
    timer.textContent = p.paused ? 'Paused' : left == null ? '' : formatTime(left);
    timer.classList.toggle('low', p.phase === 'play' && left != null && left <= 10);
  }

  function renderScores() {
    const p = pub();
    scores.classList.toggle('final', p.over);
    fill(scores, ranked(p).map((s) => h(`li.seat-${sideColour(state, s.i)}${s.i === mySide() ? '.you' : ''}`,
      h('span.dot'), h('span.name', sideName(state, s.i, state.you)), h('span.points', String(s.tiles)))));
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

  function renderFooter() {
    const p = pub();
    if (!p.over) return fill(footer);
    const self = state.room.players.find((q) => q.id === state.you);
    const host = state.room.players.find((q) => q.host);
    fill(footer, self?.host
      ? h('button.primary', { onclick: () => api.room({ t: 'end' }) }, 'Play again')
      : h('p.th-note', `Waiting for ${host ? host.name : 'the host'}`));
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
    top.hidden = p.phase === 'ready';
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
    renderFooter();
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
