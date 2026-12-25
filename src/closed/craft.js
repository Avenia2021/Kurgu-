// Ready pieces for drawings, so that a scene looks made by hand after a few lines: paper with a skin, cut shapes with a shadow, words that can be
// read on any ground, things that jump with weight, eyes that blink, a last coat of light and grain, and small sounds of a game or a stage.
// Sizes are parts of the smaller side of the frame, so that they fit into every shape.
import { chance } from './kit.js';

const light = (c) => { const [r, g, b] = c; return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };

export function craft(k) {
  const unit = Math.min(k.w, k.h);
  let skin = null; // fine fibres and specks, neither light nor dark in all
  const skinOf = (x) => {
    if (!skin) {
      const [n, r] = [512, chance(7)];
      skin = new OffscreenCanvas(n, n);
      const s = skin.getContext('2d');
      const dots = s.createImageData(n, n);
      for (let i = 0; i < dots.data.length; i += 4) { const v = r() < 0.5 ? 0 : 255; dots.data.set([v, v, v, r() * 34], i); }
      s.putImageData(dots, 0, 0);
      s.lineWidth = 1.2;
      for (let i = 0; i < 260; i++) { const [a, b, c] = [r() * n, r() * n, r() * 6.3]; s.strokeStyle = r() < 0.5 ? 'rgba(0,0,0,.07)' : 'rgba(255,255,255,.1)'; s.beginPath(); s.moveTo(a, b); s.quadraticCurveTo(a + 9 * Math.cos(c), b + 9 * Math.sin(c), a + 22 * Math.cos(c + 0.5), b + 22 * Math.sin(c + 0.5)); s.stroke(); }
    }
    return x.createPattern(skin, 'repeat');
  };
  // What a colour is made of, whatever way it was written in.
  let one = null;
  const parts = (colour) => { one ??= new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true }); one.clearRect(0, 0, 1, 1); one.fillStyle = colour; one.fillRect(0, 0, 1, 1); return one.getImageData(0, 0, 1, 1).data; };

  const paper = (x, colour = '#f3e6c8', { grain = 1, from = [0.3, 0.15] } = {}) => {
    x.save();
    x.fillStyle = colour; x.fillRect(0, 0, k.w, k.h);
    const g = x.createRadialGradient(from[0] * k.w, from[1] * k.h, 0, from[0] * k.w, from[1] * k.h, Math.hypot(k.w, k.h));
    g.addColorStop(0, 'rgba(255,240,210,.22)'); g.addColorStop(0.45, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,20,.38)');
    x.fillStyle = g; x.fillRect(0, 0, k.w, k.h);
    x.globalAlpha = Math.min(1, grain); x.fillStyle = skinOf(x); x.fillRect(0, 0, k.w, k.h);
    x.restore();
  };
  // shape: a Path2D, or what draws one: (p) => p.ellipse(...). lift: how far it stands off the ground.
  const cut = (x, shape, colour, { lift = 1, grain = 1 } = {}) => {
    let path = shape;
    if (typeof shape === 'function') { path = new Path2D(); shape(path); }
    x.save();
    if (lift > 0) { x.shadowColor = 'rgba(0,0,15,.42)'; x.shadowBlur = unit * 0.022 * lift; x.shadowOffsetX = unit * 0.005 * lift; x.shadowOffsetY = unit * 0.012 * lift; }
    x.fillStyle = colour; x.fill(path);
    x.shadowColor = 'transparent';
    x.clip(path);
    x.globalAlpha *= Math.min(1, grain); x.strokeStyle = 'rgba(255,255,255,.4)'; x.lineWidth = unit * 0.005; x.stroke(path);
    x.fillStyle = skinOf(x); x.fill(path);
    x.restore();
  };
  // Words on a thing: whole inside box ([x, y, w, h] in dots, wherever the canvas stands), as large as size allows, and without an edge, like ink.
  const write = (x, text, [bx, by, bw, bh], { size, colour, font, weight, align }) => {
    if (![bx, by, bw, bh].every(Number.isFinite) || !(bw > 0 && bh > 0)) throw new Error('k.say: box has to be [x, y, w, h] in dots, e.g. { box: [100, 200, 400, 150] }');
    const [mx, my] = [bw * 0.05, bh * 0.05];
    const words = String(text).split('\n').map((l) => l.split(' '));
    x.save();
    let [px, lines, w] = [Math.max(0.01, size) * unit, [], 0];
    for (; ; px *= 0.94) {
      x.font = `${weight} ${px}px "${font}"`;
      lines = words.flatMap((l) => l.reduce((all, v) => { const last = all.at(-1); if (last && x.measureText(`${last} ${v}`).width <= bw - 2 * mx) all[all.length - 1] = `${last} ${v}`; else all.push(v); return all; }, []));
      w = Math.max(...lines.map((l) => x.measureText(l).width));
      if ((w <= bw - 2 * mx && lines.length * px * 1.15 <= bh - 2 * my) || px < 2) break;
    }
    const h = lines.length * px * 1.15;
    const top = by + (bh - h) / 2;
    const sx = align === 'center' ? bx + bw / 2 : align === 'right' ? bx + bw - mx : bx + mx;
    x.textAlign = align; x.textBaseline = 'middle'; x.fillStyle = colour;
    lines.forEach((l, i) => x.fillText(l, sx, top + px * 1.15 * (i + 0.5)));
    x.restore();
    return { x: align === 'center' ? sx - w / 2 : align === 'right' ? sx - w : sx, y: top, w, h };
  };
  // Words that are always whole inside the frame and readable: broken into lines, made smaller if need be, with an edge of the other brightness.
  const say = (x, text, { at = [0.5, 0.5], size = 0.1, colour = '#fff4dc', font = 'Segoe UI', weight = 900, width = 0.88, align = 'center', box = null } = {}) => {
    if (box) return write(x, text, box, { size, colour, font, weight, align });
    const most = width * k.w;
    const words = String(text).split('\n').map((l) => l.split(' '));
    let px = Math.max(0.045, size) * unit;
    x.save();
    const set = () => { x.font = `${weight} ${px}px "${font}"`; };
    set();
    const widest = Math.max(...words.flat().map((v) => x.measureText(v).width));
    if (widest > most) { px *= most / widest; set(); }
    const lines = words.flatMap((l) => l.reduce((all, v) => { const last = all.at(-1); if (last && x.measureText(`${last} ${v}`).width <= most) all[all.length - 1] = `${last} ${v}`; else all.push(v); return all; }, []));
    const [w, h] = [Math.max(...lines.map((l) => x.measureText(l).width)), lines.length * px * 1.15];
    const [mx, my] = [0.04 * k.w + px * 0.08, 0.04 * k.h];
    const left = Math.max(mx, Math.min(k.w - mx - w, at[0] * k.w - (align === 'center' ? w / 2 : align === 'right' ? w : 0)));
    const top = Math.max(my, Math.min(k.h - my - h, at[1] * k.h - h / 2));
    x.textAlign = align; x.textBaseline = 'middle'; x.lineJoin = 'round';
    x.strokeStyle = light(parts(colour)) > 0.45 ? 'rgba(20,14,24,.92)' : 'rgba(255,248,232,.95)';
    x.lineWidth = px * 0.17; x.fillStyle = colour;
    const sx = align === 'center' ? left + w / 2 : align === 'right' ? left + w : left;
    for (const draw of ['strokeText', 'fillText']) lines.forEach((l, i) => x[draw](l, sx, top + px * 1.15 * (i + 0.5)));
    x.restore();
    return { x: left, y: top, w, h };
  };
  // Jumps between two seconds: up (0 on the ground, 1 at the top), and how it is squeezed and stretched (for x.scale). On the ground it breathes.
  // Somebody: a body cut out of paper with a face, arms and legs. It stands with its feet at at, parts of the frame; tall is its height.
  const BODIES = { // in a box one wide and one high, with its ground at 0
    loaf: (p) => { p.moveTo(-0.42, 0); p.lineTo(-0.42, -0.5); p.bezierCurveTo(-0.62, -0.72, -0.46, -1, 0, -1); p.bezierCurveTo(0.46, -1, 0.62, -0.72, 0.42, -0.5); p.lineTo(0.42, 0); p.closePath(); },
    round: (p) => p.ellipse(0, -0.5, 0.5, 0.5, 0, 0, Math.PI * 2),
    box: (p) => p.roundRect(-0.45, -1, 0.9, 1, 0.12),
    drop: (p) => { p.moveTo(0, -1); p.bezierCurveTo(0.12, -0.78, 0.5, -0.6, 0.5, -0.32); p.bezierCurveTo(0.5, 0.1, -0.5, 0.1, -0.5, -0.32); p.bezierCurveTo(-0.5, -0.6, -0.12, -0.78, 0, -1); p.closePath(); },
    tall: (p) => p.roundRect(-0.3, -1, 0.6, 1, 0.28),
  };
  const figure = (x, { at = [0.5, 0.8], tall = 0.45, shape = 'loaf', colour = '#e8a04c', limbs = '#3a2430', hop: J = { up: 0, sx: 1, sy: 1 }, jump = 0.22, lean = 0, mood = 'open', look = [0, 0], arms = 'down', walk = null, turn = 1 } = {}) => {
    const body = typeof shape === 'function' ? shape : BODIES[shape];
    if (!body) throw new Error(`there is no shape "${shape}" (${Object.keys(BODIES).join(', ')})`);
    const H = tall * unit;
    const [gx, gy] = [at[0] * k.w, at[1] * k.h];
    const [leg, b, w] = [H * 0.16, H * 0.84, H * 0.8];
    const swing = walk === null ? 0 : Math.sin(walk * Math.PI * 2);
    // Its shadow stays on the ground and grows faint when it leaps.
    x.save(); x.globalAlpha *= 0.32 * (1 - 0.6 * J.up); x.fillStyle = '#0a0614'; x.beginPath(); x.ellipse(gx, gy, w * 0.46 * (1 - 0.35 * J.up), H * 0.035, 0, 0, 6.3); x.fill(); x.restore();
    x.save();
    x.translate(gx, gy - J.up * jump * unit); x.rotate(lean); x.scale(J.sx * turn, J.sy);
    x.strokeStyle = limbs; x.lineCap = 'round'; x.lineJoin = 'round'; x.lineWidth = H * 0.05;
    const line = (...at) => { x.beginPath(); x.moveTo(at[0], at[1]); if (at.length > 4) x.quadraticCurveTo(at[2], at[3], at[4], at[5]); else x.lineTo(at[2], at[3]); x.stroke(); };
    for (const s of [-1, 1]) {
      const [fx, fy] = [s * w * 0.18 + s * swing * w * 0.2, -Math.max(0, s * swing) * leg * 0.55];
      line(s * w * 0.16, -leg * 1.3, fx, fy - H * 0.03);
      x.fillStyle = limbs; x.beginPath(); x.ellipse(fx + H * 0.025, fy - H * 0.022, H * 0.055, H * 0.028, 0, 0, 6.3); x.fill();
    }
    const arm = (s) => {
      const [sx, sy] = [s * w * 0.42, -leg - b * 0.42];
      if (arms === 'up') line(sx, sy, s * w * 0.68, sy - H * 0.02, s * w * 0.66, sy - H * (0.27 + 0.03 * Math.sin(k.t * 14 + s)));
      else if (arms === 'out') line(sx, sy, s * w * 0.62, sy + H * 0.02, s * w * 0.76, sy - H * 0.05);
      else line(sx, sy, s * w * 0.62, sy + H * 0.05, s * w * (0.56 + 0.1 * s * swing), sy + H * 0.2);
    };
    arm(-1); arm(1);
    const path = new Path2D(); const one = new Path2D(); body(one); path.addPath(one, new DOMMatrix([w, 0, 0, b, 0, -leg]));
    cut(x, path, colour, { lift: 0.9 });
    // Light from above on the left, dark below on the right, cheeks.
    x.save(); x.clip(path);
    const g = x.createLinearGradient(-w * 0.4, -leg - b, w * 0.4, -leg);
    g.addColorStop(0, 'rgba(255,255,255,.26)'); g.addColorStop(0.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(40,0,30,.3)');
    x.fillStyle = g; x.fillRect(-w, -leg - b * 1.1, w * 2, b * 1.2);
    const face = -leg - b * (shape === 'drop' ? 0.42 : 0.6);
    x.fillStyle = 'rgba(255,90,80,.33)'; for (const s of [-1, 1]) { x.beginPath(); x.ellipse(s * w * (shape === 'tall' ? 0.2 : 0.32), face + b * 0.17, w * 0.085, w * 0.055, 0, 0, 6.3); x.fill(); }
    x.restore();
    const r = w * (shape === 'tall' ? 0.1 : 0.135);
    eyes(x, 0, face, r, { look: [look[0] * turn, look[1]], mood: { angry: 'open', sad: 'open' }[mood] ?? mood, gap: 2.3 });
    x.strokeStyle = '#1b1420'; x.fillStyle = '#1b1420'; x.lineWidth = r * 0.34;
    if (mood === 'angry' || mood === 'sad') for (const s of [-1, 1]) { const q = mood === 'angry' ? 1 : -1; line(s * r * 0.35, face - r * (1.35 - 0.3 * q), s * r * 1.95, face - r * (1.35 + 0.35 * q)); }
    const m = face + b * 0.2;
    x.beginPath();
    if (mood === 'wide') { x.ellipse(0, m + r * 0.25, r * 0.5, r * 0.72, 0, 0, 6.3); x.fill(); } else if (mood === 'happy') {
      x.arc(0, m - r * 0.1, r * 0.95, 0, Math.PI); x.closePath(); x.fill();
      x.fillStyle = '#e8606a'; x.beginPath(); x.ellipse(0, m + r * 0.6, r * 0.5, r * 0.22, 0, 0, 6.3); x.fill();
    } else if (mood === 'sad' || mood === 'angry') { x.arc(0, m + r * 0.75, r * 0.7, Math.PI * 1.2, Math.PI * 1.8); x.stroke(); } else { x.arc(0, m - r * 0.4, r * 0.75, Math.PI * 0.2, Math.PI * 0.8); x.stroke(); }
    x.restore();
    return { x: gx - w / 2, y: gy - J.up * jump * unit - H, w, h: H };
  };
  // A blow: call it before anything is drawn. The picture grows by as much as it is pushed, so that its edge is never seen.
  const shake = (x, t, at, { size = 0.02, long = 0.5 } = {}) => {
    const s = (t - at) / long;
    if (!(s >= 0 && s < 1)) return;
    const push = size * (1 - s) ** 2;
    const [z, a] = [1 + 2.02 * push, (t - at) * 60];
    x.translate(k.w / 2 + push * unit * Math.sin(a * 1.31), k.h / 2 + push * unit * Math.cos(a * 1.07));
    x.scale(z, z);
    x.translate(-k.w / 2, -k.h / 2);
  };
  // One place seen from far, from near and along: shots is [[from second, [x, y] in the middle, how near, seconds it travels there]], without the last it
  // is a cut. What is drawn in world is seen through it, what comes after is not. While it rests it creeps nearer; it never looks past the edge.
  const camera = (x, t, shots, world) => {
    const wrong = (what) => { throw new Error(`k.camera: ${what}`); };
    if (!Array.isArray(shots) || !shots.length || typeof world !== 'function') wrong('it takes shots and what they show: k.camera(x, t, [[0, [0.5, 0.5], 1], [2, [0.4, 0.6], 2]], () => { ... })');
    shots.forEach(([from, at, near, long = 0], i) => {
      if (![from, at?.[0], at?.[1], near, long].every(Number.isFinite) || long < 0) wrong(`shot ${i + 1} has to be [second, [x, y], how near, seconds it travels]`);
      if (near < 1 || near > 8) wrong(`how near goes from 1 (the whole place) to 8, not ${near}`);
      if (i && from <= shots[i - 1][0]) wrong(`each shot begins after the one before it, but ${from} comes after ${shots[i - 1][0]}`);
    });
    const seen = (i) => {
      const [from, at, near, long = 0] = shots[i];
      const here = [...at, near * (1 + 0.012 * Math.max(0, Math.min(6, t - from)))];
      if (!i || !long || t >= from + long) return here;
      const [a, u] = [seen(i - 1), k.ease.inOut((t - from) / long)];
      return [a[0] + (here[0] - a[0]) * u, a[1] + (here[1] - a[1]) * u, a[2] * (here[2] / a[2]) ** u];
    };
    const [cx, cy, z] = seen(Math.max(0, shots.findLastIndex(([from]) => from <= t)));
    const inside = (v) => Math.max(0.5 / z, Math.min(1 - 0.5 / z, v));
    x.save();
    try {
      x.translate(k.w / 2, k.h / 2); x.scale(z, z); x.translate(-inside(cx) * k.w, -inside(cy) * k.h);
      world();
    } finally { x.restore(); }
  };
  const hop = (t, from, to, times = 1) => {
    if (t <= from || t >= to) { const b = 0.025 * Math.sin(t * 4.2); return { up: 0, sx: 1 - b, sy: 1 + b }; }
    const v = (((t - from) / (to - from)) * times) % 1;
    const air = Math.max(0, Math.min(1, (v - 0.14) / 0.72));
    const up = 4 * air * (1 - air);
    const low = v < 0.14 ? Math.sin((v / 0.14) * Math.PI) : v > 0.86 ? Math.sin(((1 - v) / 0.14) * Math.PI) : 0;
    const s = low ? -0.3 * low : 0.16 * Math.abs(1 - 2 * air) * (up > 0 ? 1 : 0);
    return { up, sx: 1 - s, sy: 1 + s };
  };
  // Two eyes that live. mood: open, wide, happy, shut. look: where to, -1 to 1.
  const eyes = (x, cx, cy, r, { look = [0, 0], mood = 'open', gap = 2.5, ink = '#1b1420' } = {}) => {
    const blink = mood !== 'wide' && (k.t + 0.6) % 3.1 < 0.13;
    for (const side of [-1, 1]) {
      const ex = cx + (side * gap * r) / 2;
      x.save();
      if (mood === 'shut' || mood === 'happy' || blink) {
        x.strokeStyle = ink; x.lineWidth = r * 0.36; x.lineCap = 'round'; x.beginPath();
        if (mood === 'happy') x.arc(ex, cy + r * 0.4, r * 0.75, Math.PI * 1.1, Math.PI * 1.9); else { x.moveTo(ex - r * 0.75, cy); x.lineTo(ex + r * 0.75, cy); }
        x.stroke();
      } else {
        const s = mood === 'wide' ? 1.25 : 1;
        x.fillStyle = '#fffaf0'; x.beginPath(); x.ellipse(ex, cy, r * s, r * 1.12 * s, 0, 0, 6.3); x.fill();
        const [a, b] = [ex + look[0] * r * 0.42, cy + look[1] * r * 0.42];
        x.fillStyle = ink; x.beginPath(); x.arc(a, b, r * 0.55, 0, 6.3); x.fill();
        x.fillStyle = '#fff'; x.beginPath(); x.arc(a - r * 0.18, b - r * 0.22, r * 0.17, 0, 6.3); x.fill();
      }
      x.restore();
    }
  };
  // The last coat: darker edges and grain that is never quite still.
  const finish = (x, { grain = 0.7, dark = 0.32 } = {}) => {
    x.save();
    const g = x.createRadialGradient(k.w / 2, k.h / 2, unit * 0.42, k.w / 2, k.h / 2, Math.hypot(k.w, k.h) / 2);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,12,${dark})`);
    x.fillStyle = g; x.fillRect(0, 0, k.w, k.h);
    const [a, b] = [Math.floor(chance(k.f + 11)() * 512), Math.floor(chance(k.f + 12)() * 512)];
    x.globalAlpha = Math.min(1, grain); x.translate(-a, -b); x.fillStyle = skinOf(x); x.fillRect(0, 0, k.w + 512, k.h + 512);
    x.restore();
  };

  // ---- sounds

  const voice = (a, out, { type = 'sine', from, to = from, at, long, vol = 0.3, attack = 0.005, through }) => {
    const [o, g] = [a.createOscillator(), a.createGain()];
    o.type = type; o.frequency.setValueAtTime(from, at); o.frequency.exponentialRampToValueAtTime(to, at + long);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + attack); g.gain.exponentialRampToValueAtTime(0.0001, at + long);
    o.connect(g); g.connect(through ?? out); o.start(at); o.stop(at + long + 0.02);
    return o;
  };
  const rustle = (a, out, { at, long, vol = 0.3, low = 200, high = 4000, seed = 1 }) => {
    const b = a.createBuffer(1, Math.ceil(long * a.sampleRate), a.sampleRate);
    const [d, r] = [b.getChannelData(0), chance(seed)];
    for (let i = 0; i < d.length; i++) d[i] = (r() * 2 - 1) * (1 - i / d.length) ** 2;
    const [s, f, g] = [a.createBufferSource(), a.createBiquadFilter(), a.createGain()];
    s.buffer = b; f.type = 'bandpass'; f.frequency.value = Math.sqrt(low * high); f.Q.value = f.frequency.value / (high - low); g.gain.value = vol;
    s.connect(f); f.connect(g); g.connect(out); s.start(at);
  };
  const SOUNDS = {
    hop: (a, o, at) => voice(a, o, { type: 'triangle', from: 260, to: 720, at, long: 0.16, vol: 0.32 }),
    land: (a, o, at) => { voice(a, o, { from: 170, to: 60, at, long: 0.14, vol: 0.5 }); rustle(a, o, { at, long: 0.07, vol: 0.25, low: 200, high: 1800 }); },
    coin: (a, o, at) => { voice(a, o, { type: 'square', from: 988, at, long: 0.08, vol: 0.09 }); voice(a, o, { type: 'square', from: 1319, at: at + 0.07, long: 0.32, vol: 0.09 }); },
    thud: (a, o, at) => { voice(a, o, { from: 110, to: 34, at, long: 0.5, vol: 0.85 }); rustle(a, o, { at, long: 0.2, vol: 0.5, low: 60, high: 900 }); },
    creak: (a, o, at) => { for (let i = 0; i < 26; i++) voice(a, o, { type: 'sawtooth', from: 210 + 150 * k.noise(i * 0.35) + i * 4, at: at + i * 0.034 + 0.008 * k.noise(i * 3.1), long: 0.035, vol: 0.17 }); },
    crunch: (a, o, at) => { for (let i = 0; i < 6; i++) rustle(a, o, { at: at + i * 0.035, long: 0.05, vol: 0.5, low: 900, high: 5200, seed: i + 5 }); },
    paper: (a, o, at) => { for (let i = 0; i < 3; i++) rustle(a, o, { at: at + i * 0.06, long: 0.16, vol: 0.3, low: 1800, high: 7500, seed: i + 40 }); },
    win: (a, o, at) => [523, 659, 784, 1047].forEach((from, i) => voice(a, o, { type: 'triangle', from, at: at + i * 0.1, long: i === 3 ? 0.6 : 0.16, vol: 0.26 })),
    lose: (a, o, at) => [392, 370, 349, 262].forEach((from, i) => voice(a, o, { type: 'triangle', from, to: i === 3 ? 180 : from, at: at + i * 0.17, long: i === 3 ? 0.7 : 0.2, vol: 0.26 })),
    meow: (a, o, at) => {
      const f = a.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2.2; f.connect(o);
      f.frequency.setValueAtTime(800, at); f.frequency.linearRampToValueAtTime(1900, at + 0.22); f.frequency.linearRampToValueAtTime(750, at + 0.75);
      const v = voice(a, o, { type: 'sawtooth', from: 430, at, long: 0.8, vol: 0.55, attack: 0.09, through: f });
      v.frequency.cancelScheduledValues(at); v.frequency.setValueAtTime(430, at); v.frequency.linearRampToValueAtTime(690, at + 0.24); v.frequency.linearRampToValueAtTime(390, at + 0.8);
    },
  };
  const out = (a, vol) => { const g = a.createGain(); g.gain.value = vol; g.connect(a.destination); return g; };
  const sfx = (a, name, at, vol = 1) => {
    if (!Object.hasOwn(SOUNDS, name)) throw new Error(`k.sfx: no sound "${name}" (${Object.keys(SOUNDS).join(', ')})`);
    if (at >= 0 && at < k.seconds) SOUNDS[name](a, out(a, vol), at);
  };
  // 'C4 E4 G4 - C5:2': one after the other, - is a rest, :2 lasts two beats.
  const tune = (a, notes, { from = 0, beat = 0.25, vol = 0.5, type = 'triangle' } = {}) => {
    const g = out(a, vol);
    let at = from;
    for (const n of notes.trim().split(/\s+/)) {
      const m = /^(?:([A-G])([#b]?)(\d)|-)(?::([\d.]+))?$/.exec(n);
      if (!m) throw new Error(`k.tune: cannot read "${n}"; notes are like C4 F#3 - G4:2`);
      const long = beat * Number(m[4] ?? 1);
      if (m[1] && at < k.seconds) voice(a, g, { type, from: 440 * 2 ** ((12 * (Number(m[3]) - 4) + { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 }[m[1]] + (m[2] === '#' ? 1 : m[2] ? -1 : 0)) / 12), at, long: long * 0.95 + 0.05, vol: 0.3, attack: 0.012 });
      at += long;
    }
    return at;
  };
  return { paper, cut, say, figure, hop, shake, camera, eyes, finish, sfx, tune };
}
