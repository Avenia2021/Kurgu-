// A finished video that has to fit into so many megabytes, for mail and messengers.
import { rmSync, statSync } from 'node:fs';
import { fail } from './errors.mjs';
import { encode, ffmpeg, follow, TOLD } from './ff.mjs';
import { shortSide, TAGS, timescale } from './picture.mjs';

// Bits for every pixel of every frame below which a smaller picture looks better than a blocky one.
const ENOUGH = 0.04;
const SIDES = [1080, 720, 540, 360, 240];
// What the file needs besides picture and sound.
const REST = 0.97;

// Kilobits a second for picture and sound, and the size of the picture they are enough for.
export function fitInto({ bytes, seconds, canvas, sound }) {
  const { w, h, fps } = canvas;
  const all = (bytes * 8 * REST) / seconds / 1000;
  const audio = !sound ? 0 : all > 1000 ? 128 : all > 400 ? 96 : all > 200 ? 64 : 48;
  const sizes = [{ w, h }, ...SIDES.filter((s) => s < Math.min(w, h)).map((s) => shortSide(w, h, s))];
  const need = (s) => (s.w * s.h * fps * ENOUGH) / 1000;
  const least = need(sizes.at(-1)) / 2;
  if (all - audio < least) {
    const time = `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;
    fail(`a video of ${time} cannot be made that small; it needs at least ${Math.ceil(((least + (sound ? 48 : 0)) * 1000 * seconds) / 8 / REST / 1e6)} MB, or has to get shorter`);
  }
  const video = Math.floor(all - audio);
  return { ...(sizes.find((s) => video >= need(s)) ?? sizes.at(-1)), video, audio };
}

// Encodes a finished file again so that it stays below the size. The first pass looks where the
// pictures are hard, the second spends the bits there. progress is told how much is done, from 0 to 1.
export async function squeeze(p, from, to, { bytes, total, sound, progress }) {
  const { canvas } = p.state;
  const plan = fitInto({ bytes, seconds: total / canvas.fps, canvas, sound });
  const log = `${to}.pass`;
  const filter = `${plan.w === canvas.w ? '' : `scale=${plan.w}:${plan.h}:flags=lanczos,`}${TAGS}`;
  try {
    for (let video = plan.video, tries = 0; ; tries++) {
      const args = ['-i', from, '-map', '0:v', '-vf', filter, '-fps_mode', 'passthrough', '-c:v', 'libx264', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-b:v', `${video}k`, '-maxrate', `${video * 2}k`, '-bufsize', `${video * 4}k`, '-g', String(canvas.fps * 4), '-passlogfile', log];
      if (!tries) await ffmpeg([...TOLD, ...args, '-pass', '1', '-f', 'null', '-'], { cwd: p.cache, what: 'measuring for a smaller file', onOut: follow('frame', progress && ((n) => progress((0.4 * n) / total))) });
      const got = await encode([...args, '-pass', '2', ...(sound ? ['-map', '0:a', '-c:a', 'aac', '-b:a', `${plan.audio}k`] : []), '-video_track_timescale', String(timescale(canvas.fps)), '-movflags', '+faststart', to], { cwd: p.cache, what: 'making the file smaller', onFrame: progress && ((n) => progress(0.4 + (0.6 * n) / total)) });
      if (got !== total) fail(`the smaller file has ${got} frames instead of ${total}`);
      const { size } = statSync(p.at(to));
      if (size <= bytes) return { w: plan.w, h: plan.h, video, audio: plan.audio };
      if (tries === 3) fail(`the file stays larger than ${bytes / 1e6} MB (${(size / 1e6).toFixed(1)} MB); make the video shorter`);
      video = Math.floor(video * Math.min(0.97, (bytes / size) * 0.98));
    }
  } finally { for (const end of ['-0.log', '-0.log.mbtree', '-0.log.temp', '-0.log.mbtree.temp']) rmSync(p.at(`${log}${end}`), { force: true }); }
}
