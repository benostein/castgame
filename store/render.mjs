// Renders every slide in config.js to out/ at Play Store sizes.
//   node render.mjs            render everything
//   node render.mjs 02 fold    render slides with "02" or "fold" in their name
//   node render.mjs --readme   render the GitHub README images to ../docs/images/
//   node render.mjs --tv       render the picture of each game on the TV that the app shows, to ../web/games/<id>/tv.png
//   node render.mjs --serve    just serve the preview at http://localhost:4321/store/
//
// Uses your installed Google Chrome through playwright-core (no browser download).

import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, dirname, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..'); // the slides show the pages in web/, so serve the lot
const out = join(here, 'out');
const PORT = 4321;

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf' };

/** The player and TV pages as they are, except that they get their state from feed.js and don't wait for Google's Cast script. */
const fed = (html) => html
  .replace(/<script src="\/\/www\.gstatic\.com[^>]*><\/script>/, '')
  .replace('</head>', '<script src="/store/src/feed.js"></script></head>');

function serve(port) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      const path = normalize(decodeURIComponent(url.pathname));
      const file = join(root, path.endsWith('/') ? `${path}index.html` : path);
      if (!file.startsWith(root + sep)) throw new Error('outside root');
      let body = await readFile(file);
      if (url.searchParams.has('state') && extname(file) === '.html') body = fed(body.toString());
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  // This machine only: it serves the whole repo.
  return new Promise((ok, fail) => server.once('error', fail).listen(port, 'localhost', () => ok(server)));
}

/** Reads config.js without a browser, to know which slides and sizes exist. */
async function loadConfig() {
  const ctx = { window: {} };
  vm.runInNewContext(await readFile(join(here, 'config.js'), 'utf8'), ctx);
  return ctx.window.STORE;
}

/** Opens one slide and waits until its fonts, images and framed pages are all showing. */
async function open(browser, base, { id, size }) {
  // Reduced motion, so nothing is caught part-way through sliding in.
  const page = await browser.newPage({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: size.scale, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/store/index.html?slide=${encodeURIComponent(id)}`);
  if (!await page.locator('#canvas').count()) errors.push('no such slide');
  errors.push(...await page.evaluate(async () => {
    const docs = [document];
    const problems = [];
    for (const { contentWindow: w } of document.querySelectorAll('iframe')) {
      await w.storeReady?.catch(() => {});
      if (!w.storeReady || w.storeError) problems.push(w.storeError || `${w.location.pathname} has no feed`);
      docs.push(w.document);
    }
    await window.cropped.catch((e) => problems.push(e.message));
    for (const doc of docs) {
      await doc.fonts.ready;
      await Promise.all([...doc.images].map((i) => i.decode().catch(() => {})));
      problems.push(...[...doc.images].filter((i) => !i.naturalWidth).map((i) => `missing image ${i.src}`));
    }
    return problems;
  }));
  if (errors.length) throw new Error(`${id}: ${errors.join('; ')}`);
  return page;
}

/** Opens the TV page on its own, showing a moment from states/. */
async function openTv(browser, base, { state, size }) {
  const page = await browser.newPage({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: size.scale, reducedMotion: 'reduce' });
  await page.goto(`${base}/web/tv/index.html?debug=&r=store&state=${state}`);
  const error = await page.evaluate(() => window.storeReady.then(() => null, (e) => e.message));
  if (error) throw new Error(`${state}: ${error}`);
  return page;
}

const args = process.argv.slice(2);
// The preview uses a fixed port; renders take any free one, so they work while the preview is open.
const server = await serve(args.includes('--serve') ? PORT : 0);

if (args.includes('--serve')) {
  console.log(`Preview: http://localhost:${PORT}/store/  (Ctrl+C to stop)`);
} else {
  const { chromium } = await import('playwright-core');
  const S = await loadConfig();
  const { banner, strip } = S.readme;
  const stripSize = {
    width: strip.slides.length * S.sizes.phone.width * strip.shrink + (strip.slides.length - 1) * strip.gap,
    height: S.sizes.phone.height * strip.shrink,
    scale: strip.scale,
  };
  const jobs = args.includes('--tv') ? Object.entries(S.tv).map(([id, state]) => ({ state, size: S.sizes.tv, file: `../../web/games/${id}/tv.png` }))
  : args.includes('--readme') ? [
    { id: banner.id, size: S.sizes.banner, file: '../../docs/images/banner.png' },
    { id: strip.id, size: stripSize, file: '../../docs/images/screenshots.png', clear: true },
  ] : [
    ...S.slides.filter((s) => !s.readmeOnly).map((s) => ({ id: s.id, size: S.sizes.phone, file: `phone/${s.id}.png` })),
    ...S.foldables.map((s) => ({ id: s.id, size: S.sizes[s.size], file: `foldable/${s.id}.png` })),
    { id: S.feature.id, size: S.sizes.feature, file: `${S.feature.id}.png` },
    { id: S.icon.id, size: S.sizes.icon, file: `${S.icon.id}.png` },
  ].filter((j) => !args.length || args.some((a) => j.id.includes(a)));
  // Without the graphics card, which draws gradients and edges slightly differently each time: the images are committed,
  // so only a real change should show up in git.
  const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-gpu'] });
  try {
    await mkdir(join(out, 'phone'), { recursive: true });
    await mkdir(join(out, 'foldable'), { recursive: true });
    await mkdir(join(root, 'docs/images'), { recursive: true });
    await Promise.all(jobs.map(async (j) => {
      const page = await (j.state ? openTv : open)(browser, `http://localhost:${server.address().port}`, j);
      // Opaque unless it's for the README, as Play rejects an alpha channel.
      await page.locator(j.state ? 'body' : '#canvas').screenshot({ path: join(out, j.file), omitBackground: !!j.clear });
      await page.close();
      console.log(`  ${j.file}  ${j.size.width * j.size.scale} x ${j.size.height * j.size.scale}`);
    }));
  } finally {
    await browser.close();
    server.close();
  }
}
