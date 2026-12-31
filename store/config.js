// CastGame Play Store images. Copy, colours and slide order all live here.
// Edit, then `npm run preview` to look, `npm run render` to export. See README.md.

// Parts of a page to leave out.
const JUST_THE_CLOCK = `.clock-bar .note, .si-tv-word, .tv-latest, .tv-scores { display: none !important; }
  .tv-heading { font-size: 7.4vh !important; } .clock-bar .time { font-size: 15vh !important; line-height: 1.1; } .clock-bar .bar { height: 1.6vh !important; }`;
const JUST_THE_PAD = '.chrome, .si-give-up, .si-drawer-info { display: none !important; }';
const JUST_THE_CODE = '#lobby-hint, #lobby-players, #lobby-next, #lobby-last { display: none !important; }';

window.STORE = {
  // Slide backgrounds. `bg` is any CSS background; `text`, `sub` and `em` colour the headline, subline and
  // *emphasised* words. `glow` is the light the TV throws, and `shadow` is under a piece in front. The games' colours are from docs/game-icons.md.
  looks: {
    night: {
      bg: 'radial-gradient(120% 70% at 50% 62%, #10296B 0%, #0A1738 60%, #070F26 100%)',
      text: '#FFFFFF', sub: 'rgba(255,255,255,0.74)', em: '#8FB1FF', glow: '#2D6BFF',
    },
    sky: { bg: 'linear-gradient(180deg, #EAF0FF 0%, #D9E4FF 100%)', text: '#0A1330', sub: 'rgba(10,19,48,0.68)', em: '#2D6BFF' },
    blue: {
      bg: 'radial-gradient(110% 60% at 50% 75%, #437BFF 0%, #2D6BFF 50%, #1F5AEA 100%)',
      text: '#FFFFFF', sub: 'rgba(255,255,255,0.88)', em: '#FFDD6B',
    },
    crosstiles: { bg: '#02985F', shadow: '#00502F', text: '#FFFFFF', sub: '#FFFFFF', em: '#FFE88A' },
    sketchit: { bg: '#8A65DC', text: '#FFFFFF', sub: '#FFFFFF', em: '#FFE88A' },
    mistitled: { bg: '#03A8E6', text: '#17181C', sub: '#17181C', em: '#17181C' },
    tileheist: { bg: '#03919D', text: '#FFFFFF', sub: '#FFFFFF', em: '#FFE88A' },
    harmony: { bg: '#F36F08', text: '#17181C', sub: '#17181C', em: '#17181C' },
    countdown: { bg: '#D44B40', text: '#FFFFFF', sub: '#FFFFFF', em: '#FFE88A' },
    tonguetied: { bg: '#CB4985', text: '#FFFFFF', sub: '#FFFFFF', em: '#FFE88A' },
    rummy: { bg: '#50AF0B', shadow: '#2D650B', text: '#17181C', sub: '#17181C', em: '#17181C' },
    highfive: { bg: '#B254B9', text: '#FFFFFF', sub: '#FFFFFF', em: '#FFE88A' },
    headstart: { bg: '#FD617F', text: '#17181C', sub: '#17181C', em: '#17181C' },
    looselydefined: { bg: '#52DAFF', text: '#17181C', sub: '#17181C', em: '#17181C' },
    threads: { bg: '#C895FF', text: '#17181C', sub: '#17181C', em: '#17181C' },
    doubletake: { bg: '#F2A70C', text: '#17181C', sub: '#17181C', em: '#17181C' },
    quiz: { bg: '#12D1B1', text: '#17181C', sub: '#17181C', em: '#17181C' },
    oddoneout: { bg: '#FF7FE0', text: '#17181C', sub: '#17181C', em: '#17181C' },
    bitsus: { bg: '#A4DA1F', text: '#17181C', sub: '#17181C', em: '#17181C' },
    saynomore: { bg: '#8B0CCD', text: '#FFFFFF', sub: '#FFFFFF', em: '#FFE88A' },
  },

  // Phone screenshots, in store order. `look` picks a background above.
  // Wrap words in *asterisks* to colour them; \n forces a line break.
  // `scene` picks a layout from scenes.js; everything else is passed to it.
  // `state` is a moment from states/ (made by StoreStates.kt). Then what's shown of it, depending on the scene:
  //   phone            somebody's phone. Without a `name`, it's someone who hasn't joined yet.
  //   tv               the TV
  //   anything else    a piece of a page with no device: `pick` is which element, from the TV unless there's a `name`.
  // `act` is what they're doing on their phone (see src/feed.js), and `css` is extra style for the page: hide what's
  // too small to read on a slide, but don't make up anything the app doesn't have.
  slides: [
    {
      id: '01-games-night',
      look: 'night',
      title: 'Games night,\n*on your TV*',
      sub: 'Cast a game to your TV and play along on your phones.',
      scene: 'together',
      state: 'sketchit-balloon',
      tv: { css: JUST_THE_CLOCK },
      phone: { name: 'Maya', css: JUST_THE_PAD },
    },
    {
      id: '02-scan-to-join',
      look: 'sky',
      title: 'Guests scan\n*and play*',
      sub: 'Your guests join in their browser, without the app.',
      scene: 'scan',
      state: 'lobby',
      tv: { css: JUST_THE_CODE },
      phone: { act: [{ type: ['.join input', 'Gran'] }] },
    },
    {
      id: '03-games',
      look: 'night',
      title: 'Seventeen games\n*to choose from*',
      sub: 'Switch between them and keep count of who\'s won.',
      scene: 'games',
      state: 'lobby',
      // Rows of four, with the last one in the middle.
      games: {
        name: 'Maya', pick: '.shelf',
        css: `.count { display: none !important; } .shelf { grid-template-columns: repeat(8, 1fr) !important; gap: 22px 10px !important; }
          .game-card { grid-column: span 2; } .game-card:nth-child(17) { grid-column: 4 / span 2; } .game-card .title { font-size: 12px !important; margin-top: 6px !important; }`,
      },
    },
    {
      id: '04-tile-heist',
      look: 'tileheist',
      title: 'Longer words\n*steal tiles*',
      sub: 'Find words in the grid and take each other\'s tiles.',
      scene: 'phone',
      state: 'tileheist',
      phone: { name: 'Maya', css: '.chrome, .th-under { display: none !important; } .th-scores { margin-top: 18px !important; }', act: [{ trace: [15, 10, 17, 23, 22, 16, 21, 14] }] }, // TREASURE
    },
    {
      id: '05-crunch-time',
      look: 'countdown',
      title: 'Make the\n*longest word*',
      sub: 'You get nine letters and 45 seconds to find it.',
      scene: 'clock',
      state: 'countdown',
      // White on the slide's red, where the app has blue on black.
      clock: { pick: '.cd-tv-clock', css: '.cd-tv-clock .track { stroke: rgba(255,255,255,.25) !important; } .cd-tv-clock .hand { stroke: #fff !important; }' },
      letters: { name: 'Maya', pick: '.cd-rack', css: '.cd-rack > * { height: 112px !important; font-size: 60px !important; }' },
    },
    {
      id: '06-sketch-it',
      look: 'sketchit',
      title: 'Is it a slug?\n*A cinnamon roll?*',
      sub: 'One of you draws and everyone else tries to guess.',
      scene: 'telly',
      state: 'sketchit-snail',
      tv: { css: '.tv-side { display: none !important; }' },
      piece: {
        pick: '.tv-latest',
        // Each guess gets a pill, so they can be read off the TV.
        css: `
          .tv-side > :not(.tv-latest), .tv-board { display: none !important; }
          .tv-side { flex: none !important; width: 450px !important; }
          .tv-latest { flex: none !important; margin: 0 !important; flex-flow: row wrap !important; }
          .si-guess-line { width: auto !important; background: #161616 !important; border-radius: 99px; padding: 9px 20px !important; margin: 0 10px 10px 0 !important; font-size: 25px !important; line-height: 1.3 !important; color: #f2f2f2 !important; }`,
      },
    },
    {
      id: '07-crosstiles',
      look: 'crosstiles',
      title: 'Build words\n*on the big board*',
      sub: 'The board\'s on the TV and your tiles are on your phone.',
      scene: 'board',
      state: 'crosstiles',
      board: { pick: '.board' },
      rack: { name: 'Maya', pick: '.ct-rack' },
    },
    {
      id: '08-no-ads',
      look: 'blue',
      title: 'No ads\n*or sign-ups*',
      sub: 'Guests only need to type in their name.',
      scene: 'names',
      state: 'lobby',
      names: {
        pick: '#lobby-players',
        css: `
          #lobby { display: block !important; padding: 0 !important; }
          .qr-card, .brand, #lobby-title, #lobby-hint, #lobby-last, #lobby-next { display: none !important; }
          #lobby-players { width: 460px !important; margin: 0 !important; flex-flow: column nowrap !important; align-items: flex-start; }
          #lobby-players .chip { flex: none; margin: 0 0 18px !important; padding: 22px 44px 22px 34px !important; font-size: 54px !important; background: #0b0b0c !important; }
          #lobby-players .chip:nth-child(even) { align-self: flex-end; }
          #lobby-players .dot { width: 28px !important; height: 28px !important; margin-right: 20px !important; }`,
      },
    },
  ],

  // More of the same that the store has no room for, as Play takes eight at most. For the README's row.
  spares: [
    {
      id: 'rummy',
      look: 'rummy',
      title: 'Lay sets and runs\n*on the TV*',
      sub: 'Only you can see the cards on your phone.',
      scene: 'board',
      state: 'rummy',
      board: { pick: '.rm-tv-table', css: '.rm-tv-piles { display: none !important; }' },
      fade: false,
      // In one row, or it'd cover the cards behind it.
      rack: { name: 'Maya', pick: '.rm-hand', css: '.rm-hand { grid-template-columns: repeat(6, minmax(0, 52px)) !important; height: auto !important; }' },
    },
    {
      id: 'double-take',
      look: 'doubletake',
      title: 'One picture\n*is on both*',
      sub: 'Be the first to spot it and the card\'s yours.',
      scene: 'pair',
      state: 'doubletake',
      tvs: { pick: '.dt-tv-board .dt-card' },
      phones: { name: 'Maya', pick: '.dt-frame .dt-card' },
    },
  ],

  // Foldable screenshots, rendered to out/foldable/. Same looks and moments as the phone slides.
  // `size` picks an entry in `sizes`; Play needs one 1:1 and one 4:3 of the unfolded screen, and one 10:16
  // of the outer (folded) screen. Others can be 4:3, 3:4, 16:10, 10:16, 1:1, 16:9 or 9:16.
  // `from` is the phone slide it copies; anything else given here replaces what that has.
  foldables: [
    { id: 'fold-01-games-night', from: '01-games-night', size: 'foldSquare', scene: 'foldTogether' },
    { id: 'fold-02-scan-to-join', from: '02-scan-to-join', size: 'foldWide', scene: 'foldTogether' },
    {
      id: 'fold-03-games', from: '03-games', size: 'foldPortrait', scene: 'foldOpen',
      state: 'lobby', phone: { name: 'Maya', css: '.brand, .shelf ~ *, .count { display: none !important; } h1 { margin-top: 20px !important; }' },
    },
    { id: 'fold-04-tile-heist', from: '04-tile-heist', size: 'foldTall', scene: 'foldShut' },
    { id: 'fold-05-sketch-it', from: '06-sketch-it', size: 'foldLandscape', scene: 'foldBeside', phone: { name: 'Dad', css: JUST_THE_PAD } },
  ],

  // Feature graphic (1024 x 500), shown at the top of the listing.
  feature: {
    id: 'feature-graphic',
    look: 'night',
    title: 'Games night,\n*on your TV*',
    scene: 'feature',
    state: 'sketchit-balloon',
    tv: { css: JUST_THE_CLOCK },
    phone: { name: 'Maya', css: JUST_THE_PAD },
  },

  // Play icon (512 x 512): src/logo.svg, full-bleed. Play applies the rounded mask.
  icon: { id: 'play-icon' },

  // GitHub README images, rendered to ../docs/images/ by `npm run render:readme`.
  readme: {
    // Top of the README. Also right for the repo's social preview (Settings > Social preview).
    banner: {
      id: 'readme-banner',
      look: 'night',
      title: 'Games night,\n*on your TV*',
      sub: 'Cast a game to your TV and play along on your phones. Only the host needs the app.',
      scene: 'banner',
      state: 'sketchit-balloon',
      tv: { css: JUST_THE_CLOCK },
      phone: { name: 'Maya', css: JUST_THE_PAD },
    },
    // Slides side by side, one for each game that has one, in the order the README lists them. Transparent around them, to suit
    // light and dark mode.
    strip: { id: 'readme-screenshots', slides: ['07-crosstiles', '06-sketch-it', '04-tile-heist', '05-crunch-time', 'rummy', 'double-take'], shrink: 0.6, gap: 24, scale: 1.25 },
  },

  // The picture of each game on the TV that the app shows before anyone's playing, rendered to
  // ../web/games/<id>/tv.png by `npm run render:tv`. Game id -> a moment from states/.
  tv: {
    crosstiles: 'crosstiles', sketchit: 'sketchit-balloon', tileheist: 'tileheist', countdown: 'countdown', harmony: 'harmony',
    tonguetied: 'tonguetied', mistitled: 'mistitled', rummy: 'rummy', highfive: 'highfive', doubletake: 'doubletake',
    quiz: 'quiz',
    headstart: 'headstart', oddoneout: 'oddoneout', bitsus: 'bitsus', looselydefined: 'looselydefined', threads: 'threads', saynomore: 'saynomore',
  },

  // Output sizes. `scale` multiplies the CSS canvas: 540 x 960 at 2 gives Play's 1080 x 1920.
  sizes: {
    phone: { width: 540, height: 960, scale: 2 },
    foldSquare: { width: 1024, height: 1024, scale: 2 }, // 1:1 unfolded, 2048 x 2048
    foldWide: { width: 1024, height: 768, scale: 2 }, // 4:3 unfolded, 2048 x 1536
    foldTall: { width: 600, height: 960, scale: 2 }, // 10:16 folded, 1200 x 1920
    foldPortrait: { width: 768, height: 1024, scale: 2 }, // 3:4, 1536 x 2048
    foldLandscape: { width: 1024, height: 640, scale: 2 }, // 16:10, 2048 x 1280
    feature: { width: 1024, height: 500, scale: 1 },
    icon: { width: 512, height: 512, scale: 1 },
    banner: { width: 1280, height: 640, scale: 1 },
    tv: { width: 1280, height: 720, scale: 0.75 }, // laid out as on a TV, but only as big as a phone needs
  },
};
