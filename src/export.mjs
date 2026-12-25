// What else than a video can be had of the timeline: subtitles, chapters, its sound alone, a moving picture.
import { rmSync, statSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';
import { writeConcat } from './cache.mjs';
import { fail } from './errors.mjs';
import { ffmpeg } from './ff.mjs';
import { withFiles } from './look.mjs';
import { doneName, moveInto, recordOutput, safeOutput } from './project.mjs';
import { requireClips, soundFile } from './render.mjs';
import { tell } from './tell.mjs';
import { duration } from './timeline.mjs';
import { fitRange, fmt, isRange, parseRange } from './timeparse.mjs';
import { openView } from './view.mjs';

const SOUNDS = { mp3: ['-c:a', 'libmp3lame', '-b:a', '192k', '-id3v2_version', '3'], wav: ['-c:a', 'pcm_s16le'] };
export const EXPORTS = ['srt', 'vtt', 'chapters', ...Object.keys(SOUNDS), 'gif'];
const ENDING = { chapters: 'txt' };
// A gif has no more than 256 colours and is large for what it is.
const GIF = { most: 30, wide: 480, rate: 12.5 };
// What YouTube asks for: the first begins with the video, there are three, and each lasts ten seconds.
const CHAPTERS = { least: 3, seconds: 10 };

// 0:00, 12:05 or 1:02:05, as they are written under a video.
const clock = (s) => { const [h, m, x] = [Math.floor(s / 3600), Math.floor((s % 3600) / 60), Math.floor(s % 60)]; const two = (n) => String(n).padStart(2, '0'); return h ? `${h}:${two(m)}:${two(x)}` : `${m}:${two(x)}`; };

// Notes that begin with # say where a chapter begins and what it is called; without any the titles do.
export function chaptersOf(state) {
  const { fps } = state.canvas;
  const end = duration(state) / fps;
  const one = (text) => text.replace(/\s+/g, ' ').trim();
  const marked = (state.notes ?? []).filter((n) => /^#+\s*\S/.test(n.text)).map((n) => ({ at: n.start / fps, name: one(n.text.replace(/^#+/, '')) }));
  const titles = state.texts.filter((t) => t.bar === undefined && !t.count).map((t) => ({ at: t.start / fps, name: one(t.text) }));
  const found = (marked.length ? marked : titles).filter((c) => c.at < end && c.name).sort((x, y) => x.at - y.at);
  const [list, left] = [[], []];
  if (found.length && found[0].at >= CHAPTERS.seconds) list.push({ at: 0, name: 'Intro' });
  for (const c of found) {
    const at = list.length ? c.at : 0;
    // Counted in whole seconds, as they are written.
    if (list.length && (Math.floor(at) - Math.floor(list.at(-1).at) < CHAPTERS.seconds || end - Math.floor(at) < CHAPTERS.seconds)) left.push(c); else list.push({ at, name: c.name });
  }
  return { list, left, marked: marked.length > 0 };
}

function chapters(p, file) {
  const { list, left, marked } = chaptersOf(p.state);
  if (list.length < CHAPTERS.least) fail(`YouTube wants ${CHAPTERS.least} chapters at least, each ${CHAPTERS.seconds} seconds long, and the ${marked ? 'notes' : 'titles'} give ${list.length}; say where they begin: kurgu do "note 0 '# Giriş'; note 45 '# ...'"`);
  const rows = list.map((c) => `${clock(c.at)} ${c.name}`);
  const target = file();
  writeFileSync(target, `${rows.join('\n')}\n`);
  return { target, lines: [`${list.length} chapters, to be put into the description on YouTube:`, ...rows, ...left.map((c) => `note: "${c.name}" at ${clock(c.at)} was left out; a chapter lasts ${CHAPTERS.seconds} seconds at least`)] };
}

async function moving(p, { a, b, w }, out) {
  const view = await openView(p, 'tl');
  const { fps, size } = view;
  const h = 2 * Math.round((w * size.h) / size.w / 2);
  await withFiles(p, ['gif.ffconcat'], async (list) => {
    writeConcat(p.at(list), await view.spans(a, b), fps);
    await ffmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', list, '-filter_complex',
      `[0:v]setpts=N/(${fps}*TB),fps=${GIF.rate}:start_time=0:round=down,scale=${w}:${h}:flags=lanczos+accurate_rnd+full_chroma_int:in_color_matrix=bt709:in_range=tv,format=rgb24,split[x][y];[x]palettegen=stats_mode=full[p];[y][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
      '-loop', '0', out], { cwd: p.cache, what: 'making the gif' });
  });
  return `${w}x${h}`;
}

export async function exportAs(p, kind, { when, w, out, force } = {}) {
  if (!EXPORTS.includes(kind)) fail(`export makes ${EXPORTS.slice(0, -1).join(', ')} or gif, not "${kind}"; the video itself: kurgu render --final`);
  const frames = requireClips(p);
  const { fps } = p.state.canvas;
  const ending = ENDING[kind] ?? kind;
  if (w && kind !== 'gif') fail('--w is for gif: how many pixels wide it is');
  if (out && extname(out).toLowerCase() !== `.${ending}`) fail(`--out must end in .${ending}`);
  const written = ['srt', 'vtt', 'chapters'].includes(kind);
  if (when && written) fail(`${kind} is made of the whole video; leave out the range`);
  if (when && !isRange(when)) fail(`${kind} takes a range, e.g. kurgu export ${kind} 0-${fmt(Math.min(frames, 5 * fps), fps)}`);
  const { a, b } = when ? fitRange(parseRange(when, { fps, end: frames }), frames, 'the timeline', fps) : { a: 0, b: frames };
  const part = when ? `_${fmt(a, fps)}-${fmt(b, fps)}` : '';
  const name = kind === 'chapters' ? '_chapters.txt' : written ? `_final.${kind}` : `${part || '_final'}.${kind}`;
  const target = out ?? doneName(p, name, kind);
  const where = (make = true) => safeOutput(p, target, { force, make });

  if (kind === 'srt' || kind === 'vtt') { const { lines } = tell(p, { out: target, force }); return { file: lines[0], lines }; }
  if (kind === 'chapters') {
    const { target: file, lines } = chapters(p, where);
    recordOutput(p, file, kind);
    return { file, lines: [file, ...lines] };
  }
  if (kind === 'gif' && b - a > GIF.most * fps) fail(`${when ? 'that part' : 'the video'} is ${fmt(b - a, fps)}s long, and a gif may last ${GIF.most} at most; say which part: kurgu export gif 0-6`);
  where(false); // told before the work
  const tmp = `export.${process.pid}.tmp.${ending}`;
  try {
    let about;
    if (kind === 'gif') about = await moving(p, { a, b, w: w ?? GIF.wide }, tmp);
    else {
      const sound = await soundFile(p, { from: a, frames: b - a, args: SOUNDS[kind], out: tmp });
      if (!sound) fail(`nothing is heard on the timeline${when ? ' there' : ''}`);
      about = `sound ${sound.loudness} -> ${sound.level} LUFS`;
    }
    const file = where();
    moveInto(p.at(tmp), file);
    recordOutput(p, file, kind);
    return { file, lines: [file, `${fmt(b - a, fps)}s | ${(statSync(file).size / 1e6).toFixed(1)} MB | ${about}`] };
  } finally { rmSync(p.at(tmp), { force: true }); }
}
