// Slide layouts. Each scene gets the slide's config and returns the art behind the headline.
// Canvas is 540 x 960 (phone slides) or 1024 x 500 (feature graphic), in CSS px; see `sizes` for the rest.
// Positions are absolute so things can overlap and run off the edges.
//
// One idea to a slide, and no two neighbours alike. A TV and a phone together are only for the slides about
// how the two work together.

(function () {
  const { phone, foldable, FOLD_DP, tv, screen, piece } = window.UI;
  const S = window.STORE;

  const at = (css, html) => `<div class="abs" style="${css}">${html}</div>`;
  const glow = (s) => S.looks[s.look].glow;
  /** What's on the slide's phone or TV, or a piece of one. */
  const on = (s, what, dp) => screen({ state: s.state, ...what }, dp);
  const telly = (s) => ({ state: s.state, css: s.tv?.css });
  const bit = (s, what, size) => piece({ state: s.state, ...what }, size);

  window.SCENES = {
    // The whole TV, and one big phone coming up in front of it.
    together: (s) => [
      at('left:14px; top:206px', tv(telly(s), { width: 512, glow: glow(s) })),
      at('left:105px; top:452px', phone(on(s, { tall: 652, ...s.phone }), { width: 330 })),
    ].join(''),

    // Close up on the left of the TV, for the code, with a phone below it.
    scan: (s) => [
      at('left:26px; top:212px', tv(telly(s), { width: 790, glow: glow(s) })),
      at('right:26px; top:612px', phone(on(s, { tall: 480, ...s.phone }), { width: 316 })),
    ].join(''),

    // The games, off the shelf in the app.
    games: (s) => at('left:90px; top:250px', bit(s, s.games, { width: 360 })),

    // Just the phone, as big as it goes.
    phone: (s) => at('left:32px; top:216px', phone(on(s, { tall: 690, ...s.phone }), { width: 476 })),

    // Just the TV, close up on its left, with something from it bigger underneath.
    telly: (s) => [
      at('left:26px; top:212px', tv(telly(s), { width: 900, glow: glow(s) })),
      at('left:36px; top:772px', bit(s, s.piece, { width: 468 })),
    ].join(''),

    // The clock and the letters.
    clock: (s) => [
      at('left:175px; top:226px', bit(s, s.clock, { width: 190 })),
      at('left:36px; top:458px', bit(s, s.letters, { width: 468 })),
    ].join(''),

    // The board running off the edges, with a rack of tiles in front. It fades out behind them unless `fade` is false.
    board: (s) => [
      at('left:-60px; top:236px; transform:rotate(-7deg)', bit(s, s.board, { width: 760 })),
      s.fade === false ? '' : at(`left:0; right:0; bottom:0; height:290px; background:linear-gradient(transparent, ${S.looks[s.look].bg} 52%)`, ''),
      at('left:28px; bottom:56px', `<div class="lifted" style="filter:drop-shadow(0 7px 0 ${S.looks[s.look].shadow})">${bit(s, s.rack, { width: 484 })}</div>`),
    ].join(''),

    // A card from the TV and one from a phone, big enough to play.
    pair: (s) => [
      at('left:20px; top:226px', bit(s, s.tvs, { width: 400 })),
      at('right:20px; top:592px', bit(s, s.phones, { width: 340 })),
    ].join(''),

    // Everyone's names.
    names: (s) => at('left:40px; top:256px', bit(s, s.names, { width: 460 })),

    // ---- Foldables ----

    // 1:1 or 4:3. The TV with the unfolded screen in front, to the right: the left of the TV has the drawing or the code.
    foldTogether: (s) => (s.size === 'foldSquare' ? [
      at('left:44px; top:280px', tv(telly(s), { width: 820, glow: glow(s) })),
      at('right:44px; top:500px', foldable(on(s, s.phone, FOLD_DP.inner), { width: 480 })),
    ] : [
      at('left:40px; top:286px', tv(telly(s), { width: 720, glow: glow(s) })),
      at('right:40px; top:356px', foldable(on(s, s.phone, FOLD_DP.inner), { width: 410 })),
    ]).join(''),

    // 3:4, unfolded.
    foldOpen: (s) => at('left:64px; top:300px', foldable(on(s, s.phone, FOLD_DP.inner), { width: 640 })),

    // 16:10, unfolded, headline on the left.
    foldBeside: (s) => at('right:40px; top:44px', foldable(on(s, s.phone, FOLD_DP.inner), { width: 532 })),

    // 10:16, on the outer screen with the device folded shut.
    foldShut: (s) => at('left:100px; top:232px', foldable(on(s, { tall: 690, ...s.phone }, FOLD_DP.outer), { width: 400, folded: true })),

    // 1024 x 500: headline on the left, TV and phone on the right.
    feature: (s) => [
      at('left:512px; top:56px', tv(telly(s), { width: 580, glow: glow(s) })),
      at('left:410px; top:120px', phone(on(s, { tall: 850, ...s.phone }), { width: 190 })),
    ].join(''),

    // 1280 x 640 README banner: like the feature graphic, with room for a subline.
    banner: (s) => [
      at('left:696px; top:96px', tv(telly(s), { width: 648, glow: glow(s) })),
      at('left:600px; top:176px', phone(on(s, { tall: 800, ...s.phone }), { width: 236 })),
    ].join(''),
  };
})();
