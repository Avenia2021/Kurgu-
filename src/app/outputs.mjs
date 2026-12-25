// The finished films of a folder: all that lies in Bitenler, whoever made it, and which of them are set aside to be posted.
import { linkSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, dirname, extname, join } from 'node:path';
import { readJsonFile } from '../cache.mjs';
import { fail } from '../errors.mjs';
import { ffmpeg, ffprobeJson, pool } from '../ff.mjs';
import { inside } from '../inside.mjs';
import { DONE, writeAtomic } from '../project.mjs';
import { readStudio } from '../studio.mjs';

export const READY = 'PAYLASILACAKLAR';
const FILM = /\.(mp4|mov|webm)$/i;
const DEEP = 3;

const inodeOf = (file) => { const { dev, ino } = statSync(file, { bigint: true }); return `${dev}:${ino}`; };
function walk(root, folder = '', depth = 0) {
  let entries = [];
  try { entries = readdirSync(join(root, DONE, folder), { withFileTypes: true }); } catch { return []; }
  return entries.flatMap((e) => {
    const name = folder ? `${folder}/${e.name}` : e.name;
    if (e.isDirectory()) return depth < DEEP && !e.name.startsWith('.') ? walk(root, name, depth + 1) : [];
    return e.isFile() && FILM.test(e.name) && !e.name.startsWith('.') ? [name] : [];
  });
}
// The file behind a name of the list; anything else is not to be reached here.
export function filmFile(root, name) {
  const file = join(root, DONE, String(name));
  return FILM.test(file) && inside(join(root, DONE), file) && existsSync(file) ? file : fail(`no such file: ${name}`);
}

const keep = (root, ...way) => join(root, '.kurgu', 'studio', ...way);
export const markOf = (file) => { const { size, mtimeMs } = statSync(file); return `${size}:${Math.round(mtimeMs)}`; };
const posterAt = (root, name, mark) => keep(root, 'posters', `${createHash('sha1').update(`${name} ${mark}`).digest('hex').slice(0, 16)}.jpg`);

// How long and how large a finished film is.
export async function filmFacts(file) {
  const { streams = [], format = {} } = await ffprobeJson(file, ['-show_entries', 'stream=codec_type,width,height:format=duration']);
  const v = streams.find((s) => s.codec_type === 'video');
  return { seconds: Math.round(Number(format.duration) * 10) / 10 || 0, w: v?.width ?? 0, h: v?.height ?? 0 };
}
// Newest first: { name (below Bitenler), folder, title, mark, at, size, seconds, w, h, ready, idea }. ready: it is set aside, or lies there itself.
export async function listFilms(root) {
  const known = readJsonFile(keep(root, 'films.json')) ?? {};
  const now = {};
  const made = new Map(readStudio(root).ideas.flatMap((i) => (i.files ?? []).map((f) => [f.name.slice(DONE.length + 1), i.id])));
  const names = walk(root);
  const aside = new Set(names.filter((n) => n.startsWith(`${READY}/`)).map((n) => inodeOf(join(root, DONE, n))));
  const films = [];
  await pool(3, names.map((name) => async () => {
    const file = join(root, DONE, name);
    let mark;
    try { mark = markOf(file); } catch { return; } // gone just now
    let facts = known[name]?.mark === mark ? known[name] : null;
    if (!facts) {
      try { facts = { mark, ...await filmFacts(file) }; } catch { return; } // half written, or no film at all
    }
    now[name] = facts;
    const { size, mtimeMs } = statSync(file);
    const folder = dirname(name) === '.' ? '' : dirname(name);
    films.push({ name, folder, title: basename(name, extname(name)), at: Math.round(mtimeMs), size, ...facts, ready: aside.has(inodeOf(file)), ...(made.has(name) ? { idea: made.get(name) } : {}) });
  }));
  if (JSON.stringify(known) !== JSON.stringify(now)) { mkdirSync(keep(root), { recursive: true }); writeAtomic(keep(root, 'films.json'), JSON.stringify(now)); }
  return films.sort((a, b) => b.at - a.at || a.name.localeCompare(b.name, 'tr'));
}

// A small picture out of the film, made once.
export async function poster(root, name) {
  const file = filmFile(root, name);
  const to = posterAt(root, name, markOf(file));
  if (existsSync(to)) return to;
  mkdirSync(dirname(to), { recursive: true });
  const { format = {} } = await ffprobeJson(file, ['-show_entries', 'format=duration']);
  const tmp = `${to}.${process.pid}.tmp.jpg`;
  await ffmpeg(['-y', '-ss', String(Math.max(0, (Number(format.duration) || 0) * 0.3)), '-i', file, '-frames:v', '1', '-vf', 'scale=480:480:force_original_aspect_ratio=decrease:force_divisible_by=2', '-q:v', '4', tmp], { what: `the picture of ${name}` });
  writeAtomicFrom(tmp, to);
  return to;
}
// Six moments of a film in one picture, as base64.
export async function sheet(root, name) {
  const file = filmFile(root, name);
  const { format = {} } = await ffprobeJson(file, ['-show_entries', 'format=duration']);
  const seconds = Number(format.duration) || 1;
  const six = [0, 1, 2, 3, 4, 5];
  mkdirSync(keep(root), { recursive: true });
  const to = keep(root, `sheet.${process.pid}.tmp.jpg`);
  const look = six.map((i) => `[${i}:v]scale=480:480:force_original_aspect_ratio=decrease,pad=480:480:(ow-iw)/2:(oh-ih)/2,setsar=1[p${i}]`).join(';');
  try {
    await ffmpeg(['-y', ...six.flatMap((i) => ['-ss', String(((i + 0.5) / 6) * seconds), '-i', file]), '-filter_complex', `${look};[p0][p1][p2]hstack=3[a];[p3][p4][p5]hstack=3[b];[a][b]vstack`, '-frames:v', '1', '-q:v', '4', to], { what: `pictures of ${name}` });
    return readFileSync(to).toString('base64');
  } finally { rmSync(to, { force: true }); }
}
const writeAtomicFrom = (tmp, to) => { try { linkSync(tmp, to); } catch { if (!existsSync(to)) copyFileSync(tmp, to); } finally { rmSync(tmp, { force: true }); } };

// Puts a film with those that are to be posted, or takes it out from there. It is the same file at two places and takes no room twice;
// taking it out never takes the film itself.
export function setAside(root, name, on) {
  const file = filmFile(root, name);
  const all = walk(root).map((n) => ({ n, file: join(root, DONE, n) }));
  const mine = inodeOf(file);
  const same = all.filter((x) => inodeOf(x.file) === mine);
  const there = same.filter((x) => x.n.startsWith(`${READY}/`));
  if (on) {
    if (there.length) return;
    const folder = dirname(name) === '.' ? '' : dirname(name);
    const dir = join(root, DONE, READY, folder || basename(name, extname(name)).replace(/_(yatay|dik|kare|\d+x\d+)(-\d+)?$/i, ''));
    mkdirSync(dir, { recursive: true });
    const end = extname(name);
    let to = join(dir, basename(name));
    for (let n = 2; existsSync(to); n++) to = join(dir, `${basename(name, end)}-${n}${end}`);
    try { linkSync(file, to); } catch { copyFileSync(file, to); }
    return;
  }
  if (!there.length) return;
  if (there.length === same.length) fail('this film lies only there; it is not taken out');
  for (const x of there) rmSync(x.file);
}
