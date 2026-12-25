// Films of a camera whose every move is known: a picture full of things of all sizes, seen from wherever the way
// leads at that moment. What is in focus has hard edges, as where one thing stands before another.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { readProject } from '../src/project.mjs';
import { ff, tempDir } from './helpers.mjs';

function random(seed) {
  let x = seed * 7919 + 17;
  return () => { x = (x * 48271) % 2147483647; return x / 2147483647; };
}

// The scene is twice as fine as the film, so that a camera can stand between two pixels.
const FINE = 2;
const scenes = new Map();
function scene(seed, W, H) {
  const key = `${seed} ${W} ${H}`;
  if (!scenes.has(key)) {
    const rnd = random(seed);
    const g = new Float32Array(W * H).fill(90);
    // From the large ones to the small ones, about as many of each size as there are in the world.
    for (let i = 0; i < 900; i++) {
      const [size, cx, cy, light, round, long] = [W / 5 / (1 + i / 12), rnd() * W, rnd() * H, 20 + rnd() * 215, rnd() < 0.5, 0.4 + rnd() * 1.2];
      const [rx, ry] = [Math.max(3, size * long), Math.max(3, size / long)];
      for (let y = Math.max(0, Math.floor(cy - ry)); y < Math.min(H, cy + ry); y++) {
        const dx = round ? rx * Math.sqrt(Math.max(0, 1 - ((y - cy) / ry) ** 2)) : rx;
        g.fill(light, y * W + Math.max(0, Math.floor(cx - dx)), y * W + Math.max(0, Math.min(W, Math.floor(cx + dx))));
      }
    }
    scenes.set(key, g);
  }
  return scenes.get(key);
}

// The same out of focus: each pixel is the mean of those up to r around it, three times over.
function blurred(g, W, H, r) {
  let from = g;
  for (let pass = 0; pass < 3; pass++) for (const [step, count, next, lines] of [[1, W, W, H], [W, H, 1, W]]) {
    const to = new Float32Array(from.length);
    for (let l = 0; l < lines; l++) {
      const at = (i) => from[l * next + Math.max(0, Math.min(count - 1, i)) * step];
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += at(i);
      for (let i = 0; i < count; i++) { to[l * next + i * step] = sum / (2 * r + 1); sum += at(i + r + 1) - at(i - r); }
    }
    from = to;
  }
  return from;
}

// shots, one after the other, each { seconds, seed, way, soft, light, noise, passer }:
//   way(t)     where the camera looks, across and down in percent of the width of the frame
//   soft(t)    how far out of focus it is, in pixels of the frame
//   light(t)   1 is as it is, 0.2 dark, 2 so bright that much burns out
//   noise      how restless every pixel is by itself, of 255
//   passer(t)  where somebody is who walks through the picture, in percent of its width
export function film(file, shots, { w = 640, h = 360, fps = 30, sound, args = [] } = {}) {
  const [W, H] = [w, h].map((v) => Math.ceil(v * 1.6) * FINE);
  const frames = [];
  for (const { seconds = 2, seed = 1, way = () => [0, 0], soft = () => 0, light = () => 1, noise = 0, passer } of shots) {
    const versions = new Map();
    const rnd = random(seed + 99);
    const row = new Float32Array((w + 1) * FINE + 1);
    for (let n = 0; n < Math.round(seconds * fps); n++) {
      const t = n / fps;
      const r = Math.round(soft(t) * FINE);
      if (!versions.has(r)) versions.set(r, r ? blurred(scene(seed, W, H), W, H, r) : scene(seed, W, H));
      const g = versions.get(r);
      const [x, y] = way(t);
      const [u, v] = [(W - w * FINE) / 2 + (x * w * FINE) / 100, (H - h * FINE) / 2 + (y * w * FINE) / 100];
      const [a, b] = [Math.floor(u), Math.floor(v)];
      const [p, q, k] = [u - a, v - b, (light(t) * 0.859) / FINE ** 2];
      const out = Buffer.alloc((w * h * 3) / 2, 128);
      for (let j = 0; j < h; j++) {
        // Two fine rows make one, and what lies between two rows is taken from both.
        const o = (b + j * FINE) * W + a;
        for (let i = 0; i < row.length; i++) row[i] = g[o + i] * (1 - q) + g[o + W + i] + g[o + 2 * W + i] * q;
        for (let i = 0; i < w; i++) {
          const s = 16 + (row[2 * i] * (1 - p) + row[2 * i + 1] + row[2 * i + 2] * p) * k + (noise ? noise * (rnd() - 0.5) : 0);
          out[j * w + i] = s < 16 ? 16 : s > 235 ? 235 : s;
        }
      }
      if (passer) {
        const from = Math.round((passer(t) / 100) * w);
        for (let j = Math.round(h * 0.3); j < h; j++) for (let i = Math.max(0, from); i < Math.min(w, from + w / 8); i++) out[j * w + i] = 60 + (((i - from) * 5 + j * 3) % 90);
      }
      frames.push(out);
    }
  }
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', `${w}x${h}`, '-r', String(fps), '-i', '-', ...(sound ? ['-f', 'lavfi', '-i', sound] : []),
    '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '14', '-pix_fmt', 'yuv420p', ...(sound ? ['-c:a', 'aac', '-shortest'] : []), ...args, file], { input: Buffer.concat(frames), maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(r.stderr.toString());
  return file;
}

// A project of such films, [name, shots, options]; photos are moments of them, { 'a.png': [film, second, filter] }, and words
// what is said in them, { film: [[from, to, text], ...] }. files are some of those of helpers.mjs.
export async function filmed(films, { photos = {}, words = {}, files = [], ops } = {}) {
  const dir = tempDir(files);
  for (const [name, shots, options] of films) film(join(dir, `${name}.mp4`), shots, options);
  for (const [name, [from, at, vf]] of Object.entries(photos)) ff(['-ss', String(at), '-i', join(dir, `${from}.mp4`), '-vf', vf, '-frames:v', '1', join(dir, name)]);
  const time = (t) => `00:00:${t.toFixed(3).padStart(6, '0').replace('.', ',')}`;
  for (const [name, lines] of Object.entries(words)) writeFileSync(join(dir, `${name}.srt`), lines.map(([a, b, text], i) => `${i + 1}\n${time(a)} --> ${time(b)}\n${text}\n`).join('\n'));
  const all = [...films.map(([n]) => `${n}.mp4`), ...files, ...Object.keys(photos)];
  // The first one decides on the frame rate of the canvas.
  await ingestFile(dir, join(dir, all[0]));
  await Promise.all(all.slice(1).map((f) => ingestFile(dir, join(dir, f))));
  if (ops) await edit(dir, ops);
  return readProject(dir);
}
