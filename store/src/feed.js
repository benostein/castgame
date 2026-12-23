// render.mjs adds this to the player and TV pages when a slide shows them. It stands in for the host's
// phone: the page gets one saved state (?state=, from states/) instead of a connection, and the clock is
// stopped so a slide comes out the same every time.
//
// A plain script in <head>, so it's in place before the page opens its socket.
//
// ?css= is extra style for the slide, mostly to hide what's too small to read there.
// ?act= is what the person holding the phone is part-way through, as a JSON list of:
//   {"tap": ["selector", ...]}            buttons tapped, in order
//   {"type": ["selector", "text"]}        text in a box, not sent
//   {"trace": [15, 10, ...]}              a finger on the Tile Heist grid, still down on the last tile

(() => {
  const params = new URLSearchParams(location.search);
  const name = params.get('state');
  const who = params.get('seat');   // null on the TV, '' for someone who hasn't joined
  const tv = who === null;
  const state = fetch(`/store/states/${name}.json`).then((r) => {
    if (!r.ok) throw new Error(`No state "${name}". Run ./gradlew :server:storeStates`);
    return r.json();
  }).then((all) => {
    const mine = tv ? all.tv : all.players[who];
    if (!mine && who !== '') throw new Error(`Nobody called "${who}" in ${name}`);
    return mine;
  });
  state.catch((e) => { window.storeError = e.message; });

  const stopped = Date.now();
  Date.now = () => stopped;

  // The player page only skips its "what's your name" form if it has a seat. &p= keeps the seats apart.
  if (who) localStorage.setItem(`castgame:${params.get('r')}:${params.get('p') || ''}`, '{"secret":"store"}');

  window.WebSocket = class {
    static OPEN = 1;
    constructor() {
      this.readyState = 1;
      state.then((msg) => {
        this.onopen?.();
        if (who) this.receive({ t: 'joined', id: msg.you, secret: 'store' });
        this.receive(msg);
      });
    }
    receive(msg) { this.onmessage?.({ data: JSON.stringify(msg) }); }
    send() {}
    close() {}
  };

  const frame = () => new Promise(requestAnimationFrame);
  async function find(selector) {
    for (let i = 0; i < 300; i++) {
      const el = document.querySelector(selector);
      if (el) return el;
      await frame();
    }
    throw new Error(`Never saw ${selector}`);
  }

  const middle = (el) => {
    const box = el.getBoundingClientRect();
    return { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 };
  };

  const ACTS = {
    async tap(selectors) {
      for (const selector of selectors) (await find(selector)).click();
    },
    async type([selector, text]) {
      (await find(selector)).value = text;
    },
    async trace(cells) {
      const board = await find('.th-board');
      const at = (i) => middle(board.querySelectorAll('.th-cell')[i]);
      const send = (type, i) => board.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: 'touch', bubbles: true, ...at(i) }));
      send('pointerdown', cells[0]);
      for (const i of cells.slice(1)) send('pointermove', i);
      const last = board.querySelectorAll('.th-cell')[cells[cells.length - 1]].style;
      const finger = document.createElement('div');
      finger.style.cssText = `position:absolute;left:calc(${last.left} + ${last.width} / 2 - 30px);top:calc(${last.top} + ${last.height} / 2 - 30px);width:60px;height:60px;border-radius:50%;background:rgba(10,19,48,.42);border:3px solid #fff;box-shadow:0 0 0 7px rgba(255,255,255,.22),0 6px 18px rgba(0,0,0,.45);z-index:9`;
      board.append(finger);
    },
  };

  /** Resolves once the page shows its state and any acting is done. index.html waits for it. */
  window.storeReady = (async () => {
    const inGame = (await state)?.room?.phase === 'game';
    // A phone shows its bar before the game has loaded, which takes a while with every slide loading at once.
    await find(!tv ? (inGame ? '.stage > *' : '#app[class]:not(.screen-message):not(:empty)') : '#game:not(.hidden) > *, #lobby:not(.hidden)');
    const extra = document.createElement('style');
    // Nothing moving, or a piece could be measured part-way through.
    extra.textContent = `*, *::before, *::after { transition: none !important; animation: none !important; } ${params.get('css') || ''}`;
    document.head.append(extra);
    // Stylesheets a game adds for itself, and the layout that follows them.
    await Promise.all([...document.querySelectorAll('link[rel=stylesheet]')].map((l) => l.sheet || new Promise((ok) => { l.onload = ok; })));
    await document.fonts.ready;
    for (let i = 0; i < 10; i++) await frame();
    // With reduced motion on, Tile Heist measures its grid before its stylesheet has settled.
    window.dispatchEvent(new Event('resize'));
    for (const act of JSON.parse(params.get('act') || '[]')) {
      for (const [kind, arg] of Object.entries(act)) await ACTS[kind](arg);
    }
    // The TV draws the last couple of strokes at the speed they were drawn.
    if (document.querySelector('.sk-page')) await new Promise((ok) => setTimeout(ok, 3500));
  })();
  window.storeReady.catch((e) => { window.storeError = e.message; });
})();
