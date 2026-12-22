// Phone, foldable and TV frames, from CastPic's store images. What's on their screens is the real thing: the
// pages in web/, each in a frame of its own and fed a saved state by feed.js.
//
// Screens are laid out in dp at 412 x 915 (a typical phone), then scaled into the phone frame. They also
// take `dp: {w, h}` for foldables, and the pages reflow as they would there.

(function () {
  // ---- Devices ----------------------------------------------------------------

  const PHONE_DP = { w: 412, h: 915 };
  // Foldable screens in dp, roughly a Galaxy Z Fold: near-square inner screen, tall narrow outer one.
  const FOLD_DP = { inner: { w: 792, h: 820 }, outer: { w: 368, h: 905 } };
  const TV_PX = { w: 1280, h: 720 };

  const scaled = (dp, k, html) => `<div class="dp" style="width:${dp.w}px;height:${dp.h}px;transform:scale(${k})">${html}</div>`;

  /** A phone of `width` canvas px. */
  function phone(screen, { width }) {
    const bezel = width * 0.028;
    const k = (width - 2 * bezel) / PHONE_DP.w;
    return `
      <div class="phone shadow-lg" style="width:${width}px;height:${PHONE_DP.h * k + 2 * bezel}px;padding:${bezel}px;border-radius:${width * 0.15}px">
        <div class="glass" style="border-radius:${width * 0.125}px">${scaled(PHONE_DP, k, screen)}</div>
      </div>`;
  }

  /**
   * A foldable of `width` canvas px. Unfolded: the near-square inner screen, with the crease down the
   * middle and the hinge splitting the frame. Folded: the narrow outer screen, hinge side on the left.
   * `screen` has to be laid out at the matching FOLD_DP.
   */
  function foldable(screen, { width, folded = false }) {
    if (folded) {
      const dp = FOLD_DP.outer;
      // The hinge side (left) has a slightly thicker frame and tighter corners, like the real thing.
      const bezel = width * 0.03;
      const hinge = bezel * 1.5;
      const k = (width - bezel - hinge) / dp.w;
      const r = width * 0.13;
      return `
        <div class="fold folded shadow-lg" style="width:${width}px;height:${dp.h * k + 2 * bezel}px;padding:${bezel}px ${bezel}px ${bezel}px ${hinge}px;border-radius:${r * 0.6}px ${r}px ${r}px ${r * 0.6}px;--hinge:${hinge}px">
          <div class="glass" style="border-radius:${r * 0.45}px ${r * 0.8}px ${r * 0.8}px ${r * 0.45}px">${scaled(dp, k, screen)}</div>
        </div>`;
    }
    const dp = FOLD_DP.inner;
    const bezel = width * 0.024;
    const k = (width - 2 * bezel) / dp.w;
    return `
      <div class="fold unfolded shadow-lg" style="width:${width}px;height:${dp.h * k + 2 * bezel}px;padding:${bezel}px;border-radius:${width * 0.055}px;--bezel:${bezel}px">
        <div class="glass" style="border-radius:${width * 0.034}px">${scaled(dp, k, screen)}<div class="crease"></div></div>
        <i class="hinge top"></i><i class="hinge bottom"></i><i class="cam"></i>
      </div>`;
  }

  /** A TV of `width` canvas px showing the receiver page. `glow` is the colour of the light behind it, `css` extra style for the page. */
  function tv({ state, css }, { width, glow = null }) {
    const bezel = Math.max(3, width * 0.012);
    const k = (width - 2 * bezel) / TV_PX.w;
    return `
      <div class="tv" style="width:${width}px">
        ${glow ? `<div class="tv-glow" style="background:${glow}"></div>` : ''}
        <div class="tv-panel" style="padding:${bezel}px;border-radius:${bezel * 1.6}px">
          <div class="tv-screen" style="height:${TV_PX.h * k}px">${scaled(TV_PX, k, page('tv', { debug: '', state, css }, TV_PX))}</div>
        </div>
        <div class="tv-feet"><i></i><i></i></div>
      </div>`;
  }

  // ---- Screens -------------------------------------------------------------------

  let seats = 0; // every frame gets a seat of its own, as they share this page's localStorage

  function page(which, params, { w, h }) {
    const given = Object.entries(params).filter(([, value]) => value !== undefined);
    const query = new URLSearchParams({ r: 'store', p: String(++seats), ...Object.fromEntries(given) });
    return `<iframe src="/web/${which}/index.html?${query.toString().replace(/&/g, '&amp;')}" style="width:${w}px;height:${h}px"></iframe>`;
  }

  // Room for the camera and the corners, where the clock and icons would be. They're left out: nobody needs them here.
  const TOP = 44;

  /**
   * What `name` sees. `tall` is how much of the screen the page gets, in dp,
   * for a phone that runs off the slide: the page then fits in the part that shows.
   */
  function screen({ state, name = '', act, css, tall }, dp = PHONE_DP) {
    return `
      <div class="screen" style="padding-top:${TOP}px">
        ${page('player', { state, seat: name, css, act: act && JSON.stringify(act) }, { w: dp.w, h: (tall || dp.h) - TOP })}
      </div>`;
  }

  /**
   * One element off a page, `width` canvas px wide, with no device around it. index.html measures it once the page is up.
   * With `name` it's from that person's phone, otherwise from the TV.
   */
  function piece({ state, name, act, css = '', pick }, { width }) {
    const clear = `html, body { background: transparent !important; } ${css}`;
    const html = name
      ? page('player', { state, seat: name, css: clear, act: act && JSON.stringify(act) }, PHONE_DP)
      : page('tv', { debug: '', state, css: clear }, TV_PX);
    return `<div class="piece" data-pick="${pick}" data-width="${width}">${html}</div>`;
  }

  window.UI = { phone, foldable, FOLD_DP, tv, screen, piece };
})();
