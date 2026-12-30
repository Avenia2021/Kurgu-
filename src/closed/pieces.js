// Drawings inside a drawing: k.piece('adam', { t, x, y, h, knobs }) draws another one at the time, the place and the size the scene wants. A piece
// is code like the scene itself: it runs in the same closed place, beside it, and is given nothing that the scene does not have.
import { craft } from './craft.js';
import { chance, kitOf } from './kit.js';

const MOST = 24; // so many sets of knobs of pieces that have a setup
const LARGEST = 3840 * 2160;

// What a code finds under k.uses, out of all the pictures of the job.
export const picturesOf = (uses, things) => Object.fromEntries(uses.filter((u) => u.kind === 'picture').map((u) => [u.name, things[u.i]]));

// plan.pieces: { name, size, fixed, knobs, wants, uses } of every drawing that is used in it, however deep.
export function piecesOf({ fps, pieces }, things) {
  const ready = new Map(); // by its number as it is, and by its number and knobs
  let owed = new Map(); // what was asked for and is not read in yet
  let [read, sets] = [0, 0];
  const keyOf = (i, knobs) => `${i} ${JSON.stringify(knobs)}`;

  async function load(i, knobs) {
    const key = keyOf(i, knobs);
    if (ready.has(key)) return;
    const { name, size, fixed, wants, uses, knobs: own } = pieces[i];
    const wrong = (what) => { throw new Error(`piece "${name}": ${what}`); };
    const isPlain = key === keyOf(i, own);
    if (!isPlain && ++sets > MOST) wrong(`more than ${MOST} different sets of knobs; what a setup() prepared is prepared anew for each, so take it out of setup() if its knobs are to move`);
    // Chance begins as it does where the piece is drawn alone, and goes on in the scene as if nothing had been.
    const was = Math.random;
    Math.random = chance(1);
    try {
      // Another address is another module: what one set of knobs prepared is not taken for that of the next.
      const code = await import(`./piece${i}.js/${read++}`);
      if (typeof code.draw !== 'function') wrong('there is no draw(x, t, k) in it');
      if (Object.keys(code.knobs ?? {}).join() !== Object.keys(own).join()) wrong('its knobs have to be written out in its code: export const knobs = { ... }');
      if (JSON.stringify(Object.entries(code.uses ?? {})) !== wants) wrong('its uses have to be written out in its code: export const uses = { ... }');
      const [w, h] = (!fixed && code.film?.size ? code.film.size : size).map((v) => 2 * Math.round(Number(v) / 2));
      if (!(w >= 16 && h >= 16 && w * h <= LARGEST)) wrong('film.size has to be [width, height]');
      const { kit, anew } = kitOf({ w, h, fps, seconds: Number(code.film?.seconds) || 1, uses: picturesOf(uses, things), knobs });
      const canvas = new OffscreenCanvas(w, h);
      const pen = canvas.getContext('2d', { willReadFrequently: true });
      Object.assign(kit, craft(kit), { piece: drawer(uses, kit, pen) });
      anew(0);
      await settled(() => code.setup?.(kit));
      const one = { name, code, kit, anew, canvas, pen };
      ready.set(key, one);
      if (isPlain) ready.set(i, one);
    } finally { Math.random = was; }
  }
  // Does fn, and does it once more after what it asked for was read in: a scene cannot wait in the middle of a picture.
  async function settled(fn) {
    for (;;) {
      let [failed, why] = [false, null];
      try { await fn(); } catch (e) { [failed, why] = [true, e]; }
      if (!owed.size) { if (failed) throw why; return; }
      const now = [...owed.values()];
      owed = new Map();
      for (const [i, knobs] of now) await load(i, knobs);
    }
  }

  // k.piece of a scene or of a piece: uses is what that one takes, kit what it works with, pen where it draws unless it says so.
  function drawer(uses, kit, pen) {
    return (...said) => {
      const [on, called, { t = kit.t, x = 0.5, y = 0.9, h = 0.5, turn = 1, mid = false, knobs = {} } = {}] = typeof said[0] === 'string' ? [pen, ...said] : said;
      const use = uses.find((u) => u.kind === 'piece' && u.name === called);
      if (!use) throw new Error(`k.piece: uses names no drawing "${called}"; e.g. export const uses = { ${/^[a-z]\w*$/i.test(called) ? called : 'adam'}: 'adam piece' }`);
      if (![t, x, y, h, turn].every(Number.isFinite)) throw new Error(`k.piece "${called}": t, x, y, h and turn have to be numbers`);
      if (!(h > 0) || Math.max(Math.abs(x), Math.abs(y), h) > 9) throw new Error(`k.piece "${called}": x, y and h are parts of the frame, e.g. { x: 0.5, y: 0.9, h: 0.6 }, not dots`);
      const { name, knobs: own } = pieces[use.i];
      for (const [n, v] of Object.entries(knobs)) if (!Object.hasOwn(own, n) || typeof v !== typeof own[n] || Number.isNaN(v)) throw new Error(`k.piece "${called}": ${Object.hasOwn(own, n) ? `knob "${n}" cannot be ${v}` : `"${name}" has no knob "${n}" (${Object.keys(own).join(', ') || 'it has none'})`}`);
      const all = Object.fromEntries(Object.entries(own).map(([n, v]) => [n, Object.hasOwn(knobs, n) ? knobs[n] : v]));
      const plain = ready.get(use.i);
      // Where nothing was prepared, one will do for all knobs, also for those that move.
      const one = plain && !plain.code.setup ? plain : ready.get(keyOf(use.i, all));
      if (!one) { const wanted = plain ? all : own; owed.set(keyOf(use.i, wanted), [use.i, wanted]); throw new Error(`piece "${name}" is not read in yet`); }
      one.pen.reset();
      one.anew(Math.round(t * fps));
      Object.assign(one.kit, { t, knobs: all });
      const later = one.code.draw(one.pen, t, one.kit);
      if (typeof later?.then === 'function') { later.then(null, () => {}); throw new Error(`piece "${name}" has an async draw; a piece has to draw at once`); }
      const high = h * Math.min(kit.w, kit.h);
      const wide = (high * one.canvas.width) / one.canvas.height;
      on.save();
      on.imageSmoothingQuality = 'high';
      on.translate(x * kit.w, y * kit.h);
      on.scale(turn, 1);
      on.drawImage(one.canvas, -wide / 2, mid ? -high / 2 : -high, wide, high);
      on.restore();
      return { x: x * kit.w - wide / 2, y: y * kit.h - (mid ? high / 2 : high), w: wide, h: high };
    };
  }
  return { drawer, settled };
}
