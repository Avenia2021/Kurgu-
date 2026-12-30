// What things are made of: metal, wood, leather, glass, stone, cloth, enamel. A shape is filled with it, lit from the upper left, with an edge that
// catches the light and a shadow, so that a watch looks like brass and not like a yellow piece of paper. And the light of a room, and wheels with teeth.
import { chance } from './kit.js';

// colour, and how it answers the light: metal bends it in bands, the others have a skin that is drawn once.
const KINDS = {
  brass: { colour: '#b8862f', metal: 1 }, gold: { colour: '#d9a92e', metal: 1 }, copper: { colour: '#b3663a', metal: 1 }, steel: { colour: '#8e9aa6', metal: 1 }, iron: { colour: '#4a4d52', metal: 0.5 },
  wood: { colour: '#6b4226', skin: 'grain' }, leather: { colour: '#7a4526', skin: 'pores' }, stone: { colour: '#8b877f', skin: 'specks' }, cloth: { colour: '#7d2f36', skin: 'weave' },
  enamel: { colour: '#efe6d0', gloss: 0.5 }, plastic: { colour: '#c43d2f', gloss: 0.8 }, rubber: { colour: '#26272b', gloss: 0.15 }, glass: { colour: '#bfe0ea', glass: true },
};
const N = 512;

export function stuff(k, { unit, under, parts }) {
  const skins = new Map();
  const wrap = (v) => ((v % N) + N) % N;
  // Neither lighter nor darker in all, and without a seam where it begins anew.
  const SKINS = {
    grain(s, r) {
      for (let i = 0; i < 190; i++) {
        const [y, dark, bend, thick] = [r() * N, r() < 0.6, 2 + r() * 7, 0.5 + r() * 2.4];
        s.strokeStyle = dark ? `rgba(20,8,0,${0.08 + r() * 0.22})` : `rgba(255,225,180,${0.04 + r() * 0.1})`; s.lineWidth = thick;
        for (const off of [-N, 0, N]) { s.beginPath(); for (let a = 0; a <= N; a += 16) s.lineTo(a, y + off + Math.sin((a / N) * 6.2832 + i) * bend); s.stroke(); }
      }
    },
    pores(s, r) { for (let i = 0; i < 5200; i++) { const [a, b, c] = [r() * N, r() * N, 0.6 + r() * 1.8]; s.fillStyle = 'rgba(20,8,0,.2)'; s.beginPath(); s.arc(a, b, c, 0, 7); s.fill(); s.fillStyle = 'rgba(255,220,180,.13)'; s.beginPath(); s.arc(wrap(a - 1), wrap(b - 1), c * 0.6, 0, 7); s.fill(); } },
    specks(s, r) { for (let i = 0; i < 2600; i++) { s.fillStyle = r() < 0.5 ? `rgba(0,0,0,${r() * 0.22})` : `rgba(255,255,255,${r() * 0.2})`; const c = r() ** 3 * 7 + 0.6; s.beginPath(); s.ellipse(r() * N, r() * N, c, c * (0.4 + r() * 0.6), r() * 3, 0, 7); s.fill(); } },
    weave(s) { for (let a = 0; a < N; a += 8) for (let b = 0; b < N; b += 8) { const over = (a / 8 + b / 8) % 2; s.fillStyle = over ? 'rgba(255,255,255,.1)' : 'rgba(0,0,0,.16)'; s.fillRect(a, b, over ? 8 : 6, over ? 6 : 8); } },
  };
  const skinOf = (x, name) => {
    if (!skins.has(name)) { const c = new OffscreenCanvas(N, N); SKINS[name](c.getContext('2d'), chance(11)); skins.set(name, c); }
    return x.createPattern(skins.get(name), 'repeat');
  };
  const shade = ([r, g, b], by) => { const to = by > 0 ? 255 : 0; const m = (v) => Math.round(v + (to - v) * Math.abs(by)); return `rgb(${m(r)},${m(g)},${m(b)})`; };

  // Where a shape lies: said by what draws it, or looked for on a grid. The canvas may stand anywhere.
  const boxes = new WeakMap();
  function boxOf(x, path) {
    if (boxes.has(path)) return boxes.get(path);
    const back = x.getTransform().inverse();
    const at = (a, b) => new DOMPoint(a, b).matrixTransform(back);
    let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity];
    const step = Math.max(x.canvas.width, x.canvas.height) / 64;
    for (let i = 0; i <= x.canvas.width; i += step) for (let j = 0; j <= x.canvas.height; j += step) if (x.isPointInPath(path, i, j)) { const p = at(i, j); l = Math.min(l, p.x); r = Math.max(r, p.x); t = Math.min(t, p.y); b = Math.max(b, p.y); }
    return l < r && t < b ? [l, t, r - l, b - t] : null; // too small to be found
  }
  // Follows what a function draws, for the box of it.
  function drawnBy(shape) {
    const path = new Path2D();
    let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity];
    const see = (x, y) => { if (Number.isFinite(x) && Number.isFinite(y)) { l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); } };
    const round = (x, y, a, c = a) => { see(x - a, y - c); see(x + a, y + c); };
    const LOOK = {
      moveTo: see, lineTo: see, quadraticCurveTo: (a, c, d, e) => { see(a, c); see(d, e); }, bezierCurveTo: (a, c, d, e, f, g) => { see(a, c); see(d, e); see(f, g); }, arcTo: (a, c, d, e) => { see(a, c); see(d, e); },
      rect: (a, c, w, h) => { see(a, c); see(a + w, c + h); }, roundRect: (a, c, w, h) => { see(a, c); see(a + w, c + h); }, arc: (a, c, d) => round(a, c, d), ellipse: (a, c, d, e, turn) => round(a, c, turn ? Math.max(d, e) : d, turn ? Math.max(d, e) : e),
    };
    let whole = true;
    shape(new Proxy(path, { get(p, name) { const f = p[name]; if (typeof f !== 'function') return f; return (...args) => { if (LOOK[name]) LOOK[name](...args); else if (name !== 'closePath') whole = false; return f.apply(p, args); }; } }));
    if (whole && l < r && t < b) boxes.set(path, [l, t, r - l, b - t]);
    return path;
  }

  // shape as for cut. round: turned on a lathe, like a dial or a wheel. turn: how the light has moved along it, in turns, so that a thing that turns gleams.
  const made = (x, shape, kind = 'steel', { colour, lift = 1, round = false, turn = 0, edge = 1, size = 1, opacity = 1 } = {}) => {
    const how = KINDS[kind] ?? (() => { throw new Error(`k.stuff: no such stuff: "${kind}"; there are ${Object.keys(KINDS).join(' ')}`); })();
    const path = typeof shape === 'function' ? drawnBy(shape) : shape;
    const box = boxOf(x, path);
    const base = parts(colour ?? how.colour);
    under(x, path);
    x.save();
    x.globalAlpha *= opacity;
    if (lift > 0) { x.shadowColor = `rgba(0,0,8,${how.glass ? 0.25 : 0.5})`; x.shadowBlur = unit * 0.024 * lift; x.shadowOffsetX = unit * 0.006 * lift; x.shadowOffsetY = unit * 0.014 * lift; }
    if (how.glass) { const [r, g, b] = base; x.fillStyle = `rgba(${r},${g},${b},.16)`; } else x.fillStyle = shade(base, 0);
    x.fill(path);
    x.shadowColor = 'transparent';
    if (!box) { x.restore(); return path; }
    const [l, t, w, h] = box;
    x.clip(path);
    const most = Math.max(w, h);
    if (how.metal) {
      const bands = [[0, 0.5], [0.12, 0.05], [0.24, -0.42], [0.38, 0.1], [0.5, 0.62], [0.6, 0.05], [0.74, -0.5], [0.88, -0.05], [1, 0.5]];
      const g = round ? x.createConicGradient(-2.2 + turn * 6.2832, l + w / 2, t + h / 2) : x.createLinearGradient(l + turn * w, t, l + w * 0.75 + turn * w, t + h);
      for (const [at, by] of round ? [...bands.slice(0, -1).map(([a, v]) => [a / 2, v]), ...bands.map(([a, v]) => [0.5 + a / 2, v * 0.8])] : bands) g.addColorStop(at, shade(base, by * (how.metal === 1 ? 0.85 : 0.45)));
      x.fillStyle = g; x.fillRect(l, t, w, h);
      // The fine rings of the lathe, all in one: stroked one by one they took five times as long as the rest of the picture.
      if (round) {
        const rings = x.createRadialGradient(l + w / 2, t + h / 2, 0, l + w / 2, t + h / 2, most / 2);
        for (let i = 0; i <= 90; i++) rings.addColorStop(i / 90, i % 2 ? 'rgba(255,255,255,0)' : i % 4 ? 'rgba(0,0,0,.09)' : 'rgba(255,255,255,.08)');
        x.fillStyle = rings; x.fillRect(l, t, w, h);
      }
    } else {
      if (how.skin) { const s = (unit / 1000) * size; x.save(); x.translate(l, t); x.scale(s, s); x.fillStyle = skinOf(x, how.skin); x.fillRect(0, 0, w / s, h / s); x.restore(); }
      const g = x.createRadialGradient(l + w * 0.3, t + h * 0.2, 0, l + w * 0.4, t + h * 0.35, most * 0.95);
      const strong = how.glass ? 0.4 : 1;
      g.addColorStop(0, `rgba(255,246,225,${0.3 * strong})`); g.addColorStop(0.45, 'rgba(128,120,110,0)'); g.addColorStop(1, `rgba(0,0,12,${0.5 * strong})`);
      x.fillStyle = g; x.fillRect(l, t, w, h);
      if (how.gloss || how.glass) {
        const s = x.createLinearGradient(l, t, l + w * 0.7, t + h * 0.7);
        const v = how.glass ? 0.34 : how.gloss * 0.45;
        s.addColorStop(0.12, 'rgba(255,255,255,0)'); s.addColorStop(0.2, `rgba(255,255,255,${v})`); s.addColorStop(0.32, `rgba(255,255,255,${v * 0.6})`); s.addColorStop(0.36, 'rgba(255,255,255,0)');
        x.fillStyle = s; x.fillRect(l, t, w, h);
      }
    }
    // The edge: light above, dark below, as thick as the thing is large.
    if (edge > 0) {
      const d = Math.min(unit * 0.006, Math.min(w, h) * 0.05) * edge;
      x.lineWidth = d * 2;
      x.strokeStyle = 'rgba(0,0,8,.5)'; x.translate(-d * 0.7, -d * 0.7); x.stroke(path);
      x.strokeStyle = 'rgba(255,250,232,.62)'; x.translate(d * 1.4, d * 1.4); x.stroke(path);
    }
    x.restore();
    return path;
  };

  // A wheel with teeth around x, y, as a shape for stuff and cut. hole and spokes: parts of the radius, and how many; turn in turns.
  const gear = (cx, cy, r, { teeth = 24, deep = 0.12, spokes = 0, hole = 0.12, rim = 0.68, turn = 0 } = {}) => {
    const p = new Path2D();
    const on = (a, d) => [cx + Math.cos(a) * d, cy + Math.sin(a) * d];
    const from = turn * 6.2832;
    for (let i = 0; i < teeth; i++) for (const [part, d] of [[0, 1 - deep], [0.22, 1 - deep], [0.36, 1], [0.64, 1], [0.78, 1 - deep]]) { const at = on(from + ((i + part) / teeth) * 6.2832, r * d); if (i || part) p.lineTo(...at); else p.moveTo(...at); }
    p.closePath();
    // What is cut out runs the other way round.
    if (spokes > 0) for (let i = 0; i < spokes; i++) { const wide = 0.32 / Math.max(0.3, spokes / 5); const a = from + (i / spokes) * 6.2832; const e = 6.2832 / spokes; if (e > wide * 1.2) { p.moveTo(...on(a + e - wide / 2, r * rim)); p.arc(cx, cy, r * rim, a + e - wide / 2, a + wide / 2, true); p.arc(cx, cy, r * Math.max(hole * 2, 0.24), a + wide / 2, a + e - wide / 2); p.closePath(); } }
    if (hole > 0) { p.moveTo(cx + r * hole, cy); p.arc(cx, cy, r * hole, 6.2832, 0, true); p.closePath(); }
    boxes.set(p, [cx - r, cy - r, 2 * r, 2 * r]);
    return p;
  };

  // The light of the place: warm where it falls and dark where it does not. After the things, before the words.
  const lamp = (x, { at = [0.5, 0.4], reach = 0.7, colour = '#ffd9a0', dark = 0.6, strong = 0.35 } = {}) => {
    const [cx, cy, d] = [at[0] * k.w, at[1] * k.h, reach * Math.hypot(k.w, k.h) * 0.75];
    const [r, g, b] = parts(colour);
    x.save(); x.setTransform(1, 0, 0, 1, 0, 0);
    let l = x.createRadialGradient(cx, cy, d * 0.15, cx, cy, d);
    l.addColorStop(0, 'rgba(4,4,14,0)'); l.addColorStop(1, `rgba(4,4,14,${Math.max(0, Math.min(1, dark))})`);
    x.fillStyle = l; x.fillRect(0, 0, k.w, k.h);
    x.globalCompositeOperation = 'soft-light';
    l = x.createRadialGradient(cx, cy, 0, cx, cy, d * 0.8);
    l.addColorStop(0, `rgba(${r},${g},${b},${Math.min(1, strong * 2)})`); l.addColorStop(1, `rgba(${r},${g},${b},0)`);
    x.fillStyle = l; x.fillRect(0, 0, k.w, k.h);
    x.restore();
  };
  return { stuff: made, gear, lamp };
}
