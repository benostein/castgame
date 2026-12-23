// Mistitled on a phone. Everyone draws at once, each from a prompt only they can see. Then, for each
// drawing in turn, the artist watches while everyone else makes up a title for it and picks the one they
// think is real. How it went stays off the phones until the TV has been through it.
//
// Each screen is built once and then updated in place: rebuilding would wipe the pad or close the keyboard
// whenever anyone else did anything.

import { fill, h } from '../../shared/client.js';
import { icon } from '../../shared/icons.js';
import { createSketchPad, createToolbar } from '../../shared/sketch/pad.js';
import { createSketchView } from '../../shared/sketch/sketch.js';
import { countingDown, createAnswerBox, createStatusBar, createWarning, listNames, moveOnButton, msLeft, nameFor, namesFor, resultTitle, scoreList, twoTap, watchingLine } from '../../shared/ui.js';
import { artistOf, foundBy, loadStyle, partOf, progress, revealed, standings } from './common.js';

// The same as in Mistitled.kt.
const MAX_TITLE = 40;

export function mount(root, api) {
  let state = null;
  let screen = null;   // { key, update(), tick?(), destroy?() }
  let ticker = 0;

  loadStyle();
  const bar = createStatusBar();
  const warn = createWarning();
  const main = h('div.mt-main');
  root.append(h('div.mt.mt-player', bar.el, main));

  const pub = () => state.public;
  const priv = () => state.private || {};
  const inGame = () => pub().players.some((p) => p.id === state.you);
  const isHost = () => Boolean(state.room.players.find((p) => p.id === state.you)?.host);
  const mine = () => pub().artist === state.you;
  const ready = () => Boolean(pub().ready?.includes(state.you));

  function mode() {
    const p = pub();
    if (p.over) return 'over';
    if (p.phase === 'reveal') return revealed(state) ? 'result' : 'hush';
    if (!inGame()) return p.phase === 'draw' ? 'wait' : 'look';
    if (p.phase === 'draw') return 'draw';
    if (p.phase === 'title') return mine() || priv().found ? 'look' : 'title';
    return priv().found || (mine() && !priv().likes?.length) ? 'look' : 'vote';
  }

  function update(next) {
    state = next;
    if (!pub()) return;
    draw();
    // Left running between updates, so somebody else's title arriving doesn't hold up the one sent at zero.
    if (!pub().deadline) {
      clearInterval(ticker);
      ticker = 0;
    } else if (!ticker) {
      ticker = setInterval(tick, 200);
    }
  }

  const keyNow = () => `${mode()}:${partOf(pub())}`;

  function draw() {
    const key = keyNow();
    if (screen?.key !== key) {
      const changed = Boolean(screen);
      screen?.destroy?.();
      main.replaceChildren();
      main.scrollTop = 0;
      screen = { key, ...SCREENS[mode()]() };
      // Everyone starts together, and the TV has a sound for that, so phones only buzz.
      if (changed && ['draw', 'title', 'vote'].includes(mode())) navigator.vibrate?.(60);
    }
    screen.update();
    renderTop();
  }

  function tick() {
    // The reveal opens up part-way through, with nothing new from the host.
    if (screen.key !== keyNow()) return draw();
    screen.tick?.();
    renderTop();
    if (['draw', 'title', 'vote'].includes(mode()) && !ready()) warn(state, partOf(pub()));
  }

  function renderTop() {
    const p = pub();
    // The result says it all.
    bar.el.hidden = p.over;
    if (p.over) return;
    if (p.phase === 'draw') bar.say(progress(p) || 'Everyone\u2019s drawing');
    else bar.say(mine() ? 'Your drawing' : `${artistOf(state).name}\u2019s drawing`, artistOf(state).colour);
    bar.time(state, { timed: p.phase !== 'reveal', matters: !ready() });
  }

  /** The drawing that's up, for as long as the screen it's on. */
  function hung(cls = '') {
    const frame = h(`div.mt-view${cls}`);
    main.append(frame);
    const view = createSketchView(frame);
    return { show: () => view.show(pub().strokes || [], { animate: false }), destroy: () => view.destroy() };
  }

  /** What there is to say to somebody who's done their part, and for the host, a way to go on without the rest. */
  function waitingNote() {
    const el = h('div.mt-waiting');
    const text = h('p.mt-hint', { role: 'status' });
    // Two taps, as it cuts off whatever they were doing.
    const go = twoTap(`goOn:${partOf(pub())}`, { label: 'Go on without them', act: () => api.room({ t: 'skip' }) });
    return {
      el,
      update(on, before = '') {
        const p = pub();
        const others = p.players.filter(({ id }) => id !== state.you && !p.ready.includes(id) && (id !== p.artist || p.phase === 'vote'));
        const left = others.map(({ id }) => id);
        text.textContent = [before, on && left.length === 1 ? `Waiting for ${nameFor(state, left[0])}` : on && left.length ? `Waiting for ${left.length} people` : ''].filter(Boolean).join(' ');
        if (el.firstChild !== text) fill(el, text, go);
        go.hidden = !(on && isHost() && left.length);
      },
    };
  }

  const SCREENS = {
    /** Your prompt, the pad and its tools. */
    draw() {
      const prompt = h('p.mt-prompt.mt-capital', priv().prompt);
      const frame = h('div.mt-pad');
      main.append(prompt, frame);
      const pad = createSketchPad(frame, {
        onChange(change) {
          if (change.type === 'stroke') api.send({ type: 'stroke', s: change.stroke });
          else api.send({ type: change.type });
          render();
        },
        onFull: () => api.toast('The page is full. Undo or clear to draw more.'),
      });
      // After a reload part-way through, carry on from what the host has.
      pad.load(priv().page || []);
      const tools = createToolbar(pad);
      const done = h('button.primary', { onclick: () => api.send({ type: 'done', on: !ready() }) });
      const note = waitingNote();
      const under = h('div.mt-tools', tools.el, note.el);
      main.append(under, h('div.mt-foot', done));
      function render() {
        const on = ready();
        pad.setEnabled(!on);
        under.classList.toggle('off', on);
        note.el.hidden = !on;
        note.update(on);
        done.className = on ? '' : 'primary';
        done.textContent = on ? 'Draw some more' : 'Done';
        done.disabled = !on && !pad.strokes().length;
      }
      return {
        update: render,
        destroy() { tools.destroy(); pad.destroy(); },
      };
    },

    /** Someone else's drawing, and a box for what it could be called. */
    title() {
      const view = hung();
      const note = waitingNote();
      const kept = h('p.mt-kept');
      let sent = false;
      const send = (text) => api.send({ type: 'title', text });
      const box = createAnswerBox({
        label: 'Your title', placeholder: 'Make up a title', button: 'Send', most: MAX_TITLE,
        attrs: { autocapitalize: 'sentences', autocorrect: 'on', spellcheck: 'true' },
        act(text) {
          if (send(text) !== false) box.input.blur();
        },
      });
      const again = h('button.quiet', { onclick: () => { editing = true; render(); box.input.focus(); } }, 'Change it');
      let editing = false;
      let had = priv().title;
      if (had) box.input.value = had;
      main.append(h('div.mt-foot.steady', h('div.mt-row', kept, again), note.el, box.el));
      function render() {
        const { title } = priv();
        if (title !== had) editing = false;
        had = title;
        const settled = Boolean(title) && !editing;
        kept.textContent = settled ? title : 'Fool people into thinking it\u2019s the real one';
        kept.classList.toggle('mt-hint', !settled);
        again.hidden = !settled;
        box.el.hidden = settled;
        note.el.hidden = !settled;
        note.update(settled);
      }
      return {
        update() { view.show(); render(); },
        tick() {
          // Out of time with something in the box: better that than nothing.
          if (sent || pub().paused || msLeft(state) > 0) return;
          sent = true;
          const text = box.input.value.trim();
          if (text && text !== priv().title) send(text);
        },
        destroy: view.destroy,
      };
    },

    /** All the titles, to pick the real one from. The artist picks the made-up one they like best. */
    vote() {
      const choosing = mine();
      const type = choosing ? 'favourite' : 'vote';
      const can = (i) => (choosing ? priv().likes.includes(i) : i !== priv().mine);
      const view = hung('.small');
      const note = waitingNote();
      const buttons = pub().titles.map(({ text }, i) => [i, h('button.mt-title', { onclick: () => api.send({ type, i }) }, h('span', text), icon('check'))])
        .filter(([i]) => can(i));
      const own = !choosing && priv().mine != null && pub().titles[priv().mine].text;
      main.append(
        h('h2', choosing ? 'Which one do you like best?' : 'Which is the real title?'),
        h('div.mt-titles', buttons.map(([, el]) => el)),
        h('div.mt-foot', own && h('p.mt-hint.mt-own', `Yours is \u201c${own}\u201d`), note.el));
      return {
        update() {
          view.show();
          const { picked } = priv();
          for (const [i, el] of buttons) {
            el.classList.toggle('on', i === picked);
            el.setAttribute('aria-pressed', String(i === picked));
          }
          note.update(picked != null);
        },
        destroy: view.destroy,
      };
    },

    /** Nothing to do for this one: it's yours, you've found the title already, or you're not playing. */
    look() {
      const view = hung();
      const line = h('p.mt-big.mt-capital');
      const note = waitingNote();
      main.append(h('div.mt-foot.mt-centre', line, note.el));
      return {
        update() {
          view.show();
          const titling = pub().phase === 'title';
          line.textContent = !inGame() ? watchingLine(state)
            : !mine() ? 'That\u2019s the real title! You\u2019ve found it.'
            : titling ? priv().prompt : 'Nobody made one up in time';
          // Who's left is worth more than what they're doing, once somebody's finished.
          const begun = pub().ready.length > 0;
          note.update(inGame() && (begun || !titling), mine() && titling && !begun ? 'Everyone\u2019s making up a title for it' : '');
        },
        destroy: view.destroy,
      };
    },

    /** Not playing, and there's nothing up yet. */
    wait() {
      main.append(h('div.mt-screen', h('p.mt-big', 'Everyone\u2019s drawing'), h('p.mt-hint', watchingLine(state)), scoreList(state, standings(state))));
      return { update() {} };
    },

    /** The TV is going through the titles. */
    hush() {
      main.append(h('div.mt-screen.mt-centre', h('p.mt-big', 'Look at the TV')));
      return { update() {} };
    },

    result() {
      const box = h('div.mt-screen');
      const next = moveOnButton(api);
      main.append(box);
      function tick() {
        const p = pub();
        next.textContent = countingDown(state, p.at + 1 < p.count ? 'Next drawing' : p.lap + 1 < p.laps ? 'Draw again' : 'See who won');
      }
      return {
        tick,
        update() {
          tick();
          fill(box,
            h('p.mt-label', 'The real title'),
            h('p.mt-big', pub().titles[pub().real].text),
            howYouDid().map((line) => h('p.mt-hint', line)),
            scoreList(state, standings(state), { extra: (entry) => h('span.mt-gain', entry.gain ? `+${entry.gain}` : '') }),
            isHost() && h('div.mt-foot', next));
        },
      };
    },

    /** What happens next is up to the room, in the strip under this. */
    over() {
      const box = h('div.mt-screen');
      main.append(box);
      return { update() { fill(box, h('p.mt-big', resultTitle(namesFor(state, pub().winners))), scoreList(state, standings(state))); } };
    },
  };

  /** What this drawing's points were for. Only what happened: the scores say who got none. */
  function howYouDid() {
    const p = pub();
    const lines = [];
    if (mine()) {
      const found = foundBy(p);
      if (found.length) lines.push(`${listNames(namesFor(state, found))} got it`);
      return lines;
    }
    if (foundBy(p).includes(state.you)) lines.push('You found it');
    const i = p.titles.findIndex((t) => t.by.includes(state.you));
    if (i < 0) return lines;
    if (p.titles[i].votes.length) lines.push(`You fooled ${listNames(namesFor(state, p.titles[i].votes))}`);
    if (p.favourite === i) lines.push(`${artistOf(state).name} liked yours best`);
    return lines;
  }

  return {
    update,
    unmount() {
      clearInterval(ticker);
      screen?.destroy?.();
      state = null;
      root.replaceChildren();
    },
  };
}
