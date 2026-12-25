// A film of the studio is a project of its own, in Studyo/<folder>: what is done to it never touches the timeline of the user. It
// takes the recordings from where they lie, and their small copies from the main project, so nothing is read in twice.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, linkSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { readJsonFile } from './cache.mjs';
import { context } from './edit.mjs';
import { fail } from './errors.mjs';
import { checkLength } from './inside.mjs';
import { canvasFps } from './ingest.mjs';
import { keptState } from './kept.mjs';
import { parseSize } from './ops.mjs';
import { commit, DONE, filmed, filmMark, markOfFile, namesOf, openProject, readProject, replaceFile, saveProject, sourcePath, withLock } from './project.mjs';
import { renderFinal } from './render.mjs';
import { asShape, inShape } from './shapes.mjs';
import { changeStudio, findIdea, isPost, readStudio, rootOf, STUDIO } from './studio.mjs';
import { applyOps, DEFAULT_CANVAS } from './timeline.mjs';

const plain = (text) => text.toLowerCase().replace(/ı/g, 'i').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
export const OWN = /^f\d+(-[a-z0-9-]+)?$/;
export const folderName = (id, title) => [id, plain(title).slice(0, 26).replace(/-+$/, '')].filter(Boolean).join('-');
const posix = (path) => path.split(sep).join('/');

// ---- small copies

// What is known of a source, as far as a film can use it. Not the words: from a film they do not come back (giveBack).
const MEASURED = ['sight.json', 'sight.bin', 'light.json', 'voice.json', 'phrases.json', 'beats.json'];
const READ = ['proxy.mp4', 'times.txt', 'audio.pcm', 'levels.f32'];
const HEARD = ['listened.json'];
const BEGUN = /\.\d+(-[a-z0-9]+)?(\.\w+)+$/;
const within = (dir, folder) => { try { return readdirSync(join(dir, folder), { withFileTypes: true }).filter((e) => e.isFile() && !BEGUN.test(e.name)).map((e) => join(folder, e.name)); } catch { return []; } };
const measured = (dir) => [...MEASURED.filter((f) => existsSync(join(dir, f))), ...within(dir, 'shake')];
// The same file under another name takes no room and no time. Whoever writes a new one puts it in its place and leaves the other
// alone. What is small is copied all the same, so that nothing that goes wrong in a film can reach it.
function lend(from, to) {
  mkdirSync(dirname(to), { recursive: true });
  const near = `${to}.${process.pid}.tmp`;
  rmSync(near, { force: true });
  try { if (!/\.(mp4|pcm)$/.test(from)) throw new Error('small'); linkSync(from, near); } catch { copyFileSync(from, near); }
  replaceFile(near, to);
}
const cacheOf = (p, id) => p.at('src', id);
const metaOf = (p, id) => readJsonFile(join(cacheOf(p, id), 'meta.json'));
// Which source of the film is which of the main project.
const borrowed = (root, film) => {
  const at = new Map(filmed(film).map((id) => [resolve(sourcePath(film, id)).toLowerCase(), id]));
  return filmed(root).flatMap((id) => { const mine = at.get(resolve(sourcePath(root, id)).toLowerCase()); return mine ? [[id, mine]] : []; });
};
function borrow(root, film) {
  for (const [id, mine] of borrowed(root, film)) {
    const [from, to] = [cacheOf(root, id), cacheOf(film, mine)];
    const theirs = metaOf(root, id);
    if (!theirs || theirs.sig !== root.sources[id].sig || metaOf(film, mine)?.sig === theirs.sig) continue;
    rmSync(join(to, 'meta.json'), { force: true });
    for (const f of [...READ.filter((x) => existsSync(join(from, x))), ...HEARD.filter((x) => existsSync(join(from, x))), ...measured(from), ...within(from, 'neon')]) lend(join(from, f), join(to, f));
    // It says that the rest is right. While the file is read in anew it is gone; then the film reads it in for itself.
    if (metaOf(root, id)?.sig === theirs.sig) lend(join(from, 'meta.json'), join(to, 'meta.json'));
  }
}
// What was measured for one film is there for the next. Never what was heard: that would write other captions into the video of the user.
export function giveBack(rootDir, dir) {
  const [root, film] = [openProject(rootDir), openProject(dir)];
  for (const [id, mine] of borrowed(root, film)) {
    const [theirs, own] = [metaOf(root, id), metaOf(film, mine)];
    if (!theirs || !own || theirs.sig !== own.sig || theirs.fps !== own.fps) continue;
    for (const f of measured(cacheOf(film, mine))) if (!existsSync(join(cacheOf(root, id), f))) try { lend(join(cacheOf(film, mine), f), join(cacheOf(root, id), f)); } catch { /* it is measured again */ }
  }
}
// What can be drawn again. A night of films would fill the disk with it.
export function clearFilm(dir) {
  for (const f of ['seg', 'final', 'look', 'clip', 'preview.mp4', 'preview.json']) try { rmSync(join(dir, '.kurgu', f), { recursive: true, force: true }); } catch { /* in use */ }
}

// ---- the project

const ratio = ({ w, h }) => w / h;
const isIn = (canvas, shape) => Math.abs(ratio(canvas) / ratio(parseSize(shape)) - 1) < 0.01;

// Makes the project of a film, or brings it up to date with the recordings.
export async function openFilm(rootDir, id) {
  const root = await readProject(rootDir);
  // A post can be drawn from nothing.
  if (!filmed(root).length && !isPost(findIdea(readStudio(rootDir), id))) fail('nothing is read in here yet; a film needs recordings');
  const { folder, title, shapes, kind } = await changeStudio(rootDir, (s) => {
    const idea = findIdea(s, id);
    // The file may come from somebody else, and a name can lead anywhere.
    if (!OWN.test(idea.folder ?? '')) idea.folder = folderName(id, idea.title);
    return { ...idea };
  });
  const dir = join(rootDir, STUDIO, folder);
  checkLength(join(dir, '.kurgu'));
  mkdirSync(dir, { recursive: true });
  const made = await withLock(dir, 'project', () => {
    const film = openProject(dir, { create: true, locked: true });
    const first = !existsSync(join(dir, 'kurgu.json'));
    const known = new Map(borrowed(root, film));
    const taken = namesOf(film);
    const names = new Map();
    const near = (file) => posix(relative(dir, file));
    for (const src of filmed(root)) {
      let mine = known.get(src) ?? src;
      if (!known.has(src)) for (let n = 2; taken.has(mine); n++) mine = `${src.slice(0, 20)}_${n}`;
      taken.add(mine);
      names.set(src, mine);
      const { words, ...source } = root.sources[src];
      film.sources[mine] = { ...source, path: near(sourcePath(root, src)), ...(words ? { words: near(resolve(rootDir, words)) } : {}) };
    }
    if (first) {
      film.name = title;
      const { photos, said } = structuredClone(root.state);
      film.state.canvas = { ...(root.state.canvas ?? DEFAULT_CANVAS) };
      film.state.photos = Object.fromEntries(Object.entries(photos ?? {}).flatMap(([src, x]) => (names.has(src) ? [[names.get(src), x]] : [])));
      if (said) film.state.said = said;
      // Also where the recordings are small: the words and what is drawn need not be.
      const { w, h } = film.state.canvas;
      const [size, post] = [parseSize(shapes[0]), kind === 'post'];
      if (Math.min(w, h) < 1080 || !isIn(film.state.canvas, shapes[0]) || (post && w !== size.w)) film.state = applyOps(film.state, `canvas ${shapes[0]}`, context(film)).state;
    }
    mkdirSync(film.cache, { recursive: true });
    borrow(root, film);
    saveProject(film, { amend: first });
    // Names that were put right since are right in every film.
    const { said } = root.state;
    const more = (said ?? []).filter((x) => !(film.state.said ?? []).some((y) => isDeepStrictEqual(x, y)));
    if (!first && more.length) commit(film, { ...film.state, said: [...film.state.said ?? [], ...more] }, { ops: '(words put right in the main project)', lines: [] });
    return first;
  });
  return { dir, made };
}

// ---- the finished files

const TAIL = { '16:9': 'yatay', '9:16': 'dik', '1:1': 'kare' };
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;
function cleanTitle({ id, title }) {
  const name = title.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '');
  return !name || RESERVED.test(name) ? id : name;
}
const same = (a, b) => a.toLocaleLowerCase('tr') === b.toLocaleLowerCase('tr');

// The folder of a film in Bitenler, which stays its own.
export const outOf = (rootDir, folder) => changeStudio(rootDir, (s) => {
  const idea = s.ideas.find((i) => i.folder === folder) ?? fail(`${join(rootDir, STUDIO, folder)} is no film of the studio`);
  if (!idea.out) { const name = cleanTitle(idea); idea.out = s.ideas.some((i) => i !== idea && i.out && same(i.out, name)) ? `${name} (${idea.id})` : name; }
  return { ...idea };
});

// Makes the film of this folder in every shape its idea asks for. What is there already as it is now is not made again; a film
// that was changed gets files of its own beside the older ones.
// max: how many MB a file may have at most; what is there already serves if it is no larger.
export async function renderFilm(dir, { max, progress } = {}) {
  const rootDir = rootOf(dir);
  const folder = basename(dir);
  const mine = (s) => s.ideas.find((i) => i.folder === folder) ?? fail(`${dir} is no film of the studio`);
  if (isPost(mine(readStudio(rootDir)))) return (await import('./carousel.mjs')).renderPost(dir, { progress });
  const p = await readProject(dir);
  if (!p.state.clips.length) fail('the timeline of this film is empty');
  const { shapes, out } = await outOf(rootDir, folder);
  const files = [];
  for (const [i, shape] of shapes.entries()) {
    const mark = shape.replace(':', 'x');
    const own = keptState(p, mark);
    const q = own ? asShape(p, own, mark) : isIn(p.state.canvas, shape) ? p : await inShape(p, shape);
    // Also when only what lies in a file is another.
    const used = [...new Set([...q.state.clips, ...q.state.overs, ...q.state.music].map((c) => c.src))].sort();
    const cut = createHash('sha1').update(JSON.stringify([filmMark(q), used.map((src) => markOfFile(q, src))])).digest('hex').slice(0, 16);
    const there = readStudio(rootDir).ideas.find((x) => x.folder === folder)?.files?.findLast((f) => f.shape === shape && f.cut === cut && existsSync(join(rootDir, f.name)) && (max ? statSync(join(rootDir, f.name)).size <= max * 1e6 : !f.max));
    const told = (x) => progress?.((i + x) / shapes.length);
    if (there) { files.push(there); told(1); continue; }
    let target;
    for (let n = 1; !target || existsSync(target); n++) target = join(rootDir, DONE, out, `${out}_${TAIL[shape]}${n > 1 ? `-${n}` : ''}.mp4`);
    const r = await renderFinal(q, { out: target, max, progress: told });
    const file = { shape, name: posix(relative(rootDir, r.file)), seconds: Math.round((r.frames / canvasFps(q)) * 100) / 100, cut, ...(max ? { max } : {}), at: new Date().toISOString() };
    await changeStudio(rootDir, (s) => { const idea = mine(s); idea.files = [...(idea.files ?? []), file]; });
    files.push(file);
  }
  return files;
}
