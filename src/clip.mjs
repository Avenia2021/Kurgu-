// A small video with sound, for people and for agents that can watch one.
import { statSync } from 'node:fs';
import { mixToWav } from './audio.mjs';
import { writeConcat } from './cache.mjs';
import { fail } from './errors.mjs';
import { ffmpeg } from './ff.mjs';
import { deliver, withFiles } from './look.mjs';
import { shortSide } from './picture.mjs';
import { fmt } from './timeparse.mjs';
import { openView, parseWhen } from './view.mjs';

const BIG = 20 * 1024 * 1024;

// Draws a to b of a view as a small file with its sound. rate: how many frames a second are enough;
// most: how many bytes it may have. list and wav are names for its own use, in the cache.
export async function film(p, view, { a, b, h, rate, most }, { out, list, wav }) {
  const { fps } = view;
  mixToWav({ fps, from: a, frames: b - a, items: await view.sound(), out: p.at(wav) });
  const sound = ['-c:a', 'aac', '-b:a', most ? '64k' : '96k', ...(most ? ['-ac', '1'] : []), '-movflags', '+faststart'];
  if (!view.size) {
    await ffmpeg(['-i', wav, ...sound, out], { cwd: p.cache, what: 'making the clip' });
    return {};
  }
  writeConcat(p.at(list), await view.spans(a, b), fps);
  const size = shortSide(view.size.w, view.size.h, h);
  const slow = rate && rate < fps ? rate : fps;
  // kbit/s that are left for the picture
  const room = most && Math.min(20_000, Math.max(60, Math.floor((most * 8) / 1000 / ((b - a) / fps) - 80)));
  await ffmpeg([
    '-f', 'concat', '-safe', '0', '-i', list, '-i', wav, '-map', '0:v', '-map', '1:a',
    '-vf', `setpts=N/(${fps}*TB)${slow < fps ? `,fps=${slow}:start_time=0:round=down` : ''},scale=${size.w}:${size.h}:flags=area`, '-r', String(slow),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', ...(room ? ['-maxrate', `${room}k`, '-bufsize', `${room * 2}k`] : []), '-g', String(slow * 2), '-pix_fmt', 'yuv420p', ...sound, out,
  ], { cwd: p.cache, what: 'making the clip' });
  return size;
}

export async function clip(p, { target, when, h = 360, out, force } = {}) {
  if (!(h >= 120 && h <= 1080)) fail('--h must be between 120 and 1080');
  const view = await openView(p, target);
  const { fps } = view;
  const t = parseWhen(view, when);
  if (t.at !== undefined) fail(`clip needs a range, e.g. ${fmt(t.at, fps)}-${fmt(Math.min(view.frames, t.at + 5 * fps), fps)}`);
  const { a, b } = t;
  const picture = !!view.size;
  const kind = picture ? '.mp4' : '.m4a';
  const name = `${view.file}_${fmt(a, fps)}-${fmt(b, fps)}_${h}${kind}`;
  const r = await deliver(p, 'clip', name, { out, force, types: [kind] }, (tmp) => withFiles(p, ['clip.ffconcat', 'clip.wav'], (list, wav) => film(p, view, { a, b, h }, { out: tmp, list, wav })));
  const bytes = statSync(r.file).size;
  const lines = [r.file, `${picture ? `${r.w}x${r.h} ` : 'sound only '}${fmt(b - a, fps)}s ${(bytes / 1e6).toFixed(1)} MB | ${view.name} ${fmt(a, fps)}-${fmt(b, fps)}`];
  if (bytes > BIG) lines.push('note: over 20 MB, too big for most agents to read directly; use a shorter range or --h 240');
  return { ...r, bytes, lines };
}
