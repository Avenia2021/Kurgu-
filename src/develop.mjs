// Edited photos as files: a small copy to look at and cut with, one at full size that stands in for
// the original, and what is saved for the user.
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { basename } from 'node:path';
import { prune, settle } from './cache.mjs';
import { fail } from './errors.mjs';
import { ffmpeg } from './ff.mjs';
import { writeTable } from './hdr.mjs';
import { developing } from './photo.mjs';
import { INTRA, NO_PROFILE, solid, TAGS, withDecoder } from './picture.mjs';
import { inputFlags } from './probe.mjs';
import { wholeFile } from './made.mjs';

// How much is kept: of the small copies of one photo, and of all pictures at full size.
const [COPIES, WHOLE] = [100e6, 1e9];

export const editedFile = (id, meta) => `src/${id}/edited/${meta.sig}.mp4`;

// One picture out of the file of a photo. meta is that of the edited one.
async function make(p, id, { plain: { probe: info }, photo }, { w, h, then, args, file }) {
  const source = await wholeFile(p, id);
  if (!existsSync(source)) fail(`the source file of "${id}" is missing: ${source}`);
  writeTable(p, info);
  const filter = [developing(p, photo, { sw: info.w, sh: info.h, info }, { w, h }), NO_PROFILE, ...then].join(',');
  await withDecoder(info, (hw) => ffmpeg([...hw, ...inputFlags(source), '-i', source, '-map', `0:${info.video}`, '-vf', filter, ...args, file], { cwd: p.cache, what: `editing ${basename(source)}` }));
}

// Into the cache, unless it is there already.
let runs = 0;
async function once(p, file, room, work) {
  if (existsSync(p.at(file))) return file;
  const [dir, ending] = [file.slice(0, file.lastIndexOf('/')), /\.\w+$/.exec(file)[0]];
  mkdirSync(p.at(dir), { recursive: true });
  const tmp = `${file}.${process.pid}.${++runs}.tmp${ending}`;
  try {
    await work(tmp);
    settle(p.at(tmp), p.at(file));
  } finally { rmSync(p.at(tmp), { force: true }); }
  prune(p.at(dir), room, [file]);
  return file;
}

export const smallCopy = (p, id, meta) => once(p, editedFile(id, meta), COPIES, (file) => make(p, id, meta, {
  ...meta.proxy, file, args: ['-frames:v', String(meta.frames), ...INTRA(meta.fps), '-an'],
  then: [`${solid(meta.probe)}scale=flags=bilinear:out_color_matrix=bt709:out_range=tv:out_chroma_loc=left`, 'setsar=1', 'format=yuv420p', TAGS, `fps=${meta.fps}:start_time=0`, 'tpad=stop=-1:stop_mode=clone'],
}));

const PNG = (clear) => ({ then: [`format=${clear ? 'rgba' : 'rgb24'}`], args: ['-frames:v', '1', '-compression_level', '1'] });

export const develop = (p, id, meta) => once(p, `photo/${meta.sig}.png`, WHOLE, (file) => make(p, id, meta, { w: meta.probe.w, h: meta.probe.h, file, ...PNG(meta.probe.alpha) }));

// How a picture is written into a file; its ending says of which kind.
export function writing(file, clear = false) {
  const kind = /\.(\w+)$/.exec(file)[1].toLowerCase();
  return kind === 'png' ? PNG(clear)
    : kind === 'webp' ? { then: [`format=${clear ? 'bgra' : 'rgb24'}`], args: ['-frames:v', '1', '-c:v', 'libwebp', '-quality', '92'] }
      : { then: ['scale=out_color_matrix=bt601:out_range=pc', 'format=yuvj444p'], args: ['-frames:v', '1', '-update', '1', '-q:v', '2'] };
}
export const developInto = (p, id, meta, { w, h, file }) => make(p, id, meta, { w, h, file, ...writing(file, meta.probe.alpha) });
