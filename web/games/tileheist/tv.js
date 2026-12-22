// Tile Heist on the TV: the grid on the left, and beside it the clock, who holds how many tiles and
// the latest words. The final grid stays up at the end, next to who won.

import { fill, formatTime, h, secondsLeft } from '../../shared/client.js';
import { winsTag } from '../../shared/ui.js';
import { createBoard, createDemo, describePlay, loadStyle, playerName, ranked, resultTitle, sideColour, sideName, sideOf } from './board.js';

/** See "Sounds" in CLAUDE.md. */
export function sounds(was, now) {
  // Nothing while the rules are up: it starts when the letters appear.
  if (!was || was.phase === 'ready') return now.phase === 'play' ? [['start']] : [];
  if (now.over) return was.over ? [] : [['end'], ['win', 1.6]];
  const played = now.count - was.count;
  if (played <= 0) return [];
  return [[now.feed.slice(-played).some((play) => play.stolen) ? 'good' : 'play']];
}

export const tickTo = (p) => (p.phase === 'play' ? p.deadline : null);

export function mount(root) {
  let state = null;
  let ticker = 0;
  let lineUp = '';
  let shown = -1;     // words played when the feed was last drawn

  loadStyle(() => fit());
  const board = createBoard();
  const countdown = h('div.th-tv-countdown');
  const clock = h('div.th-tv-clock', h('span.time'), h('div.bar', h('div.fill')));
  const title = h('div.th-tv-title');
  const scores = h('div.th-tv-scores');
  const feed = h('div.th-tv-feed');
  root.append(h('div.th.th-tv',
    h('div.th-tv-left', board.el, countdown),
    h('div.th-tv-side', title, clock, scores, feed)));

  const fit = () => board.resize(board.el.clientWidth);
  window.addEventListener('resize', fit);

  function renderClock() {
    const p = state.public;
    const left = p.deadline ? secondsLeft(p.deadline, state.clockOffset) : 0;
    countdown.hidden = p.phase !== 'ready';
    countdown.textContent = p.paused ? 'Paused' : String(left);
    clock.hidden = p.phase !== 'play';
    clock.firstChild.textContent = p.paused ? 'Paused' : formatTime(left);
    if (!p.deadline) return;
    const msLeft = Math.max(0, p.deadline - (Date.now() + state.clockOffset));
    clock.classList.toggle('low', left <= 10);
    clock.querySelector('.fill').style.transform = `scaleX(${Math.min(1, msLeft / p.time)})`;
  }

  /** Rows are built once and then moved, so they slide when someone overtakes. */
  function renderScores() {
    const p = state.public;
    const key = p.sides.map((s) => s.players.join('+')).join(',');
    if (key !== lineUp) {
      lineUp = key;
      fill(scores, p.sides.map(() => h('div', h('span.dot'), h('span.name'), h('span.won'), h('span.points'))));
    }
    scores.style.height = `${p.sides.length * 6.4}vh`;
    ranked(p).forEach((s, place) => {
      const row = scores.children[s.i];
      const away = s.players.every((id) => state.room.players.find((q) => q.id === id)?.connected === false);
      row.className = `th-tv-score seat-${sideColour(state, s.i)}${away ? ' away' : ''}${p.over && p.winners.includes(s.i) ? ' won' : ''}`;
      row.style.transform = `translateY(${place * 6.4}vh)`;
      row.children[1].textContent = sideName(state, s.i);
      // A team is one row for several people, so there's no one count to show.
      const alone = p.over && s.players.length === 1 && state.room.players.find((q) => q.id === s.players[0]);
      fill(row.children[2], alone && winsTag(alone));
      row.children[3].textContent = String(s.tiles);
    });
  }

  function renderFeed() {
    const p = state.public;
    if (p.over) {
      fill(feed, p.longest && h('div.th-tv-longest', 'Longest word', h('b', p.longest.word), `by ${playerName(state, p.longest.id)}`));
      return;
    }
    if (p.phase === 'ready') {
      // Once only: drawing it again would start the animation over.
      if (!feed.firstChild) feed.append(createDemo(sideColour(state, 0), sideColour(state, 1)));
      return;
    }
    if (shown === p.count) return;
    shown = p.count;
    fill(feed, [...p.feed].reverse().map((play, i) => h(`div.th-tv-play.seat-${sideColour(state, sideOf(p, play.id))}${i ? '' : '.new'}`,
      h('b', play.word), h('span', `${playerName(state, play.id)} ${describePlay(play)}`))));
  }

  return {
    update(next) {
      state = next;
      const p = state.public;
      if (!p) return;
      title.textContent = p.over ? resultTitle(state) : p.phase === 'ready' ? 'Get ready' : '';
      title.hidden = p.phase === 'play';
      board.update(state);
      fit();
      renderScores();
      renderFeed();
      renderClock();
      clearInterval(ticker);
      if (p.deadline) ticker = setInterval(renderClock, 250);
    },
    unmount() {
      clearInterval(ticker);
      window.removeEventListener('resize', fit);
      root.replaceChildren();
    },
  };
}
