// The small pictures and the sound waves of the sources, loaded once and drawn wherever they are needed.
const [strips, waves, photos] = [new Map(), new Map(), new Map()];
const waiting = new Set();

// fn is called when something new can be drawn.
export const onPictures = (fn) => waiting.add(fn);
const news = () => { for (const fn of waiting) fn(); };

// Two at a time: the browser has only a few lines to the server, and what the user does needs them, too.
const queue = [];
let busy = 0;
function next() {
  while (busy < 2 && queue.length) {
    busy++;
    queue.shift()().finally(() => { busy--; next(); });
  }
}

// What load brings for a source, or null while it is not there.
function get(map, source, load) {
  const key = `${source.id} ${source.sig}`;
  const known = map.get(key);
  if (known) return known.got;
  const it = { got: null, tries: 0 };
  map.set(key, it);
  const ask = () => {
    queue.push(async () => {
      if (map.get(key) !== it) return;
      try { it.got = await load(source, it.tries); news(); } catch { setTimeout(ask, Math.min(30_000, 500 * 2 ** it.tries++)); }
    });
    next();
  };
  ask();
  return null;
}
// Another project has other pictures, also under the same names.
export function forget() { for (const m of [strips, waves, photos]) m.clear(); }

const picture = ({ id, sig, strip }, tries) => new Promise((done, refuse) => {
  const img = Object.assign(new Image(), { strip });
  img.onload = () => done(img);
  img.onerror = () => refuse(new Error('no picture'));
  img.src = `/media/strip/${id}.jpg?v=${sig}&try=${tries}`;
});
const levels = async ({ id, sig }) => {
  const r = await fetch(`/media/wave/${id}.bin?v=${sig}`);
  if (r.status !== 200) throw new Error('no wave');
  return new Uint8Array(await r.arrayBuffer());
};
// The small pictures of a source in one, with how they lie in it: strip.
export function stripFor(source) {
  if (!source?.strip) return null;
  const img = get(strips, source, picture);
  if (source.kind !== 'image') return img;
  // A photo that was just edited looks as before until its new picture is there.
  if (img) photos.set(source.id, img);
  return img ?? photos.get(source.id) ?? null;
}
export const waveFor = (source) => (source?.audio && source.sig ? get(waves, source, levels) : null);

// A canvas as sharp as the screen, this wide and high in pixels of the page.
export function fresh(canvas, w, h) {
  const r = Math.min(3, devicePixelRatio || 1);
  const [W, H] = [Math.max(1, Math.round(w * r)), Math.max(1, Math.round(h * r))];
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  canvas.style.width = `${w}px`;
  const c = canvas.getContext('2d');
  c.setTransform(r, 0, 0, r, 0, 0);
  c.clearRect(0, 0, w, h);
  return c;
}

// Draws one picture of a source so that it fills the box, turned and mirrored as the piece that shows it.
export function drawFrame(c, img, frame, x, y, w, h, { turn = 0, flip = 0 } = {}) {
  const { strip } = img;
  const k = Math.min(strip.n - 1, Math.max(0, Math.floor(frame / strip.every)));
  const [across, down] = turn % 180 ? [h, w] : [w, h];
  const scale = Math.max(across / strip.w, down / strip.h);
  const [sw, sh] = [Math.min(strip.w, across / scale), Math.min(strip.h, down / scale)];
  c.save();
  c.translate(x + w / 2, y + h / 2);
  if (flip) c.scale(flip.includes('h') ? -1 : 1, flip.includes('v') ? -1 : 1);
  c.rotate((turn * Math.PI) / 180);
  c.drawImage(img, (k % strip.cols) * strip.w + (strip.w - sw) / 2, Math.floor(k / strip.cols) * strip.h + (strip.h - sh) / 2, sw, sh, -across / 2, -down / 2, across, down);
  c.restore();
}

export function thumb(source, canvas, w = 62, h = 36) {
  const img = stripFor(source);
  if (!img) return;
  drawFrame(fresh(canvas, w, h), img, img.strip.frames * 0.3, 0, 0, w, h);
}
