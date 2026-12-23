// A service worker, only so that the TV's one player has something to play: it answers for live.wav with a WAV
// file that never ends, made of whatever the desk (shared/desk.js) sends it. Everything else goes by it.
//
// A plain WAV because that's what a Chromecast plays properly. The same samples as FLAC, through MediaSource, sound
// slightly off on a real one. And 48000 samples a second, twice what the desk makes: a Chromecast reads files
// 32 KB at a time, and at half the rate that's too long to wait for each.

const RATE = 48000;
/** As long as a WAV can say it is: about six hours. The page asks for another when it's over. */
const LONGEST = 0xffffff00;
/** The player can ask before word of where the samples come from has got here. */
const WAIT_MS = 2000;
const ports = new Map();     // id -> where its samples come from
const waiting = new Map();   // id -> who to tell when that's known

/** What goes between two samples depends on the 32 around it, the near ones most. */
const AROUND = 32;
const WEIGHTS = Array.from({ length: AROUND }, (_, k) => {
  const x = Math.PI * (k - AROUND / 2 + 0.5);
  const edge = 2 * x / AROUND;
  return Math.sin(x) / x * (0.42 + 0.5 * Math.cos(edge) + 0.08 * Math.cos(2 * edge));
});

/** Makes two samples out of each, for left and right in turn. It remembers the last few, so there's no join between one lot and the next. */
function createDoubler() {
  const before = (AROUND - 1) * 2;
  let was = new Int16Array(before);
  return (samples) => {
    const all = new Int16Array(before + samples.length);
    all.set(was);
    all.set(samples, before);
    was = all.slice(-before);
    const out = new Int16Array(samples.length * 2);
    for (let i = 0; i < samples.length; i++) {
      const at = (i >> 1) * 4 + (i & 1);
      out[at] = all[i + AROUND - 2];
      let sum = 0;
      for (let k = 0; k < AROUND; k++) sum += all[i + k * 2] * WEIGHTS[k];
      out[at + 2] = Math.max(-32768, Math.min(32767, Math.round(sum)));
    }
    return out;
  };
}

function header() {
  const head = new DataView(new ArrayBuffer(44));
  const text = (at, letters) => [...letters].forEach((c, i) => head.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  head.setUint32(4, LONGEST + 36, true);
  text(8, 'WAVEfmt ');
  head.setUint32(16, 16, true);
  head.setUint16(20, 1, true);
  head.setUint16(22, 2, true);
  head.setUint32(24, RATE, true);
  head.setUint32(28, RATE * 4, true);
  head.setUint16(32, 4, true);
  head.setUint16(34, 16, true);
  text(36, 'data');
  head.setUint32(40, LONGEST, true);
  return new Uint8Array(head.buffer);
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('message', ({ data }) => {
  if (data.t === 'port') {
    ports.set(data.id, data.port);
    waiting.get(data.id)?.();
  }
  if (data.t === 'claim') self.clients.claim();
  // Anything else is only the page keeping this awake: what comes through a port doesn't.
});

self.addEventListener('fetch', (event) => {
  const { pathname, search } = new URL(event.request.url);
  if (!pathname.endsWith('/live.wav')) return;
  event.respondWith(answer(search.slice(1)));
});

async function answer(id) {
  if (!ports.has(id)) {
    await new Promise((known) => {
      waiting.set(id, known);
      setTimeout(known, WAIT_MS);
    });
    waiting.delete(id);
  }
  const port = ports.get(id);
  // This has been restarted since, so the page has to start again too.
  if (!port) return new Response(null, { status: 404 });
  const done = () => {
    ports.delete(id);
    port.postMessage('close');
  };
  const double = createDoubler();
  return new Response(new ReadableStream({
    start(stream) {
      stream.enqueue(header());
      port.onmessage = ({ data }) => {
        try {
          stream.enqueue(new Uint8Array(double(data).buffer));
        } catch {
          done();   // nobody's listening any more
        }
      };
      port.postMessage('open');
    },
    cancel: done,
  }), { headers: { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' } });
}
