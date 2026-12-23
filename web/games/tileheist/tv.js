// Tile Heist on the TV: the grid on the left, and beside it the clock, who holds how many tiles and
// the latest words. The final grid stays up at the end, next to who won.

import { fill, h, secondsLeft } from '../../shared/client.js';
import { createClockBar, createScoreRows, playerOf } from '../../shared/ui.js';
import { createBoard, createDemo, describePlay, loadStyle, sideColour, sideOf, sidesTitle, standings } from './board.js';
import tune from './tune.js';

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

export const music = (p) => (p.phase === 'play' && !p.paused ? { tune, on: true, time: p.time, until: p.deadline } : { tune, on: false });

export function mount(root) {
  let state = null;
  let ticker = 0;
  let shown = -1;     // words played when the feed was last drawn

  loadStyle(() => fit());
  const board = createBoard();
  const countdown = h('div.th-tv-countdown');
  const clock = createClockBar();
  const title = h('div.tv-heading');
  const scores = createScoreRows();
  const feed = h('div.tv-latest');
  root.append(h('div.th.th-tv.tv-split',
    h('div.tv-board', board.el, countdown),
    h('div.tv-side', title, clock.el, scores.el, feed)));

  const fit = () => board.resize(board.el.clientWidth);
  window.addEventListener('resize', fit);

  function renderClock() {
    const p = state.public;
    countdown.hidden = p.phase !== 'ready';
    countdown.textContent = p.paused ? 'Paused' : String(p.deadline ? secondsLeft(p.deadline, state.clockOffset) : 0);
    clock.el.hidden = p.phase !== 'play';
    clock.show(state);
  }

  function renderFeed() {
    const p = state.public;
    if (p.over) {
      fill(feed, p.longest && h('div.th-tv-longest', 'Longest word', h('b', p.longest.word), playerOf(state, p.longest.id).name));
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
      h('b', play.word), h('span', i ? playerOf(state, play.id).name : `${playerOf(state, play.id).name} ${describePlay(play)}`))));
  }

  return {
    update(next) {
      state = next;
      const p = state.public;
      if (!p) return;
      title.textContent = p.over ? sidesTitle(state) : p.phase === 'ready' ? 'Get ready' : '';
      title.hidden = !title.textContent;
      title.classList.toggle('over', p.over);
      board.update(state);
      fit();
      scores.update(state, standings(p).map((s) => ({ ids: s.players, score: s.tiles, won: p.over && p.winners.includes(s.i) })));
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
