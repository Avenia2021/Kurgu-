// Where folders lie: whether a path stays in one, also behind links, and whether one can be worked in.
import { realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, parse, relative, resolve } from 'node:path';
import { fail } from './errors.mjs';

// Windows starts no program in a folder with a longer path, and ffmpeg does not find its files there.
const LONGEST = 235;
export function checkLength(dir) {
  if (process.platform === 'win32' && dir.length > LONGEST) fail(`the path of this folder is too long for ffmpeg, ${dir.length} characters and not at most ${LONGEST}; move it to a shorter place: ${dir}`);
}

// Where a path really leads; of one that is not there (yet), or a pattern, as far as it is.
function real(path) {
  try { return realpathSync.native(path); } catch { return dirname(path) === path ? path : join(real(dirname(path)), basename(path)); }
}

export function inside(dir, path) {
  const root = (x) => parse(x).root.toLowerCase();
  // Another drive, or a computer in the network, is not even looked at.
  if (root(resolve(dir, path)) !== root(resolve(dir))) return false;
  const way = relative(real(dir), real(resolve(dir, path)));
  return !isAbsolute(way) && !/^\.\.([\\/]|$)/.test(way);
}
