// A process that does one kind of work for the window, one job after the other. It ends when the
// window lets go of it, and its ffmpeg with it.
import { existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import { runHere } from '../cli.mjs';
import { edit, readySources } from '../edit.mjs';
import { tidy } from '../cache.mjs';
import { UserError } from '../errors.mjs';
import { allFonts, fontChoice, usualFont } from '../fonts.mjs';
import { ensureSource, ingestFile } from '../ingest.mjs';
import { commit, filmed, openProject, readProject, redo, saveProject, signature, sourceAt, sourcePath, stateFrom, undo, withLock } from '../project.mjs';
import { fetchModel } from '../listen.mjs';
import { clearOut, removeSource } from '../remove.mjs';
import { renderFinal, renderPreview } from '../render.mjs';
import { savePhotos } from '../save.mjs';
import { ingestWords } from '../speech.mjs';
import { renderFilm } from '../film.mjs';
import { listFilms, poster, setAside, sheet } from './outputs.mjs';
import { rootOf } from '../studio.mjs';
import { still } from '../still.mjs';
import { TRANSCRIPT } from '../transcript.mjs';
import { boardOf, stripOf } from './board.mjs';
import { knobsFor, redraw, trial } from './drawer.mjs';
import { phonePictures } from '../carousel.mjs';

const dir = process.cwd();
const board = async () => boardOf(await readProject(dir));

// base: the version that was looked at when this was asked for.
const openAt = (base) => {
  const p = openProject(dir, { locked: true });
  if (base !== undefined && p.version !== base) throw Object.assign(new UserError('the timeline has changed in the meantime'), { code: 'MOVED' });
  return p;
};
// Goes a step back (1) or forth (-1), or to a version.
const step = (steps, { to, base } = {}) => withLock(dir, 'project', () => {
  const p = openAt(base);
  const n = to === undefined ? steps : p.version - to;
  if (n > 0) undo(p, n);
  if (n < 0) redo(p, -n);
  return boardOf(p);
});

// The source whose file is gone from its place and is this one: the same data, or at least the same name.
function goneTo(file) {
  if (!existsSync(join(dir, 'kurgu.json')) || !existsSync(file)) return undefined;
  const p = openProject(dir);
  if (sourceAt(p, file)) return undefined;
  const lost = filmed(p).filter((id) => !existsSync(sourcePath(p, id)));
  const name = (f) => basename(f).toLowerCase();
  return lost.find((id) => p.sources[id].sig === signature(file)) ?? lost.find((id) => name(p.sources[id].path) === name(file));
}

const JOBS = {
  board,
  tidy: () => tidy(join(dir, '.kurgu')),
  async do({ ops, base }) {
    const { p, version, lines } = await edit(dir, ops, { base });
    return { version, lines, board: boardOf(p) };
  },
  ready: ({ ops }) => readySources(dir, ops),
  undo: async (where) => ({ board: await step(1, where) }),
  redo: async (where) => ({ board: await step(-1, where) }),
  // Puts a timeline from before back as a new step.
  restore: ({ text, base }) => withLock(dir, 'project', () => {
    const p = openAt(base);
    commit(p, stateFrom(p, JSON.parse(text)), { ops: '(the last answer taken back)', lines: [] });
    return { board: boardOf(p) };
  }),
  // tidied: with what the one before left behind when it was broken off taken away first.
  async preview({ tidied }, progress) {
    if (tidied) tidy(join(dir, '.kurgu'));
    const p = await readProject(dir);
    const { file, frames } = await renderPreview(p, { progress });
    return { version: p.version, file, frames };
  },
  async add({ file, force }, progress) {
    if (TRANSCRIPT.test(file)) return { id: (await ingestWords(dir, file)).id, words: true };
    return { id: (await ingestFile(dir, file, { id: goneTo(file), force, progress })).id };
  },
  async drop({ ids }) { await removeSource(dir, ids); return { board: await board() }; },
  clearOut: () => clearOut(dir),
  // What kurgu made itself, when its files are gone. By then it may have been taken back.
  async remake({ id }) { const p = await readProject(dir); if (p.sources[id]) await ensureSource(p, id); },
  async final({ out, max }, progress) {
    // A film of the studio is made in all its shapes, into the folder with the others.
    if (rootOf(dir) !== dir && !out) { const files = await renderFilm(dir, { max, progress }); return { file: join(rootOf(dir), files[0].name), files }; }
    const { file, small } = await renderFinal(await readProject(dir), { out, max, progress });
    return { file, small };
  },
  // The finished films of the folder.
  films: () => listFilms(dir),
  poster: ({ name }) => poster(dir, name),
  sheet: ({ name }) => sheet(dir, name),
  aside: ({ name, on }) => { setAside(dir, name, on); return listFilms(dir); },
  // An empty project, so that what is read in next does not join one in a folder above.
  create: () => withLock(dir, 'project', () => { if (!existsSync(join(dir, 'kurgu.json'))) saveProject(openProject(dir, { create: true })); }),
  fonts: () => ({ groups: fontChoice(), all: allFonts(), usual: usualFont()?.name }),
  strip: async ({ id }) => { const p = await readProject(dir); return p.sources[id] ? stripOf(p, id) : null; },
  // The page asks for what it sees. When that is gone by now, there is nothing to show, and it is no mistake.
  async still({ version, ...what }) {
    const p = await readProject(dir);
    try { return await still(p, what); } catch (e) { if (version !== undefined && version !== p.version) return null; throw e; }
  },
  async savePhoto({ id }) { const { saved: [{ file }] } = await savePhotos(await readProject(dir), [id], { fresh: true }); return { file }; },
  source: async ({ id }) => { const p = await readProject(dir); if (p.sources[id]) await ensureSource(p, id); },
  command: ({ args }, progress) => runHere(args, { within: dir, progress }),
  knobs: (what) => knobsFor(dir, what),
  trial: (what) => trial(dir, what),
  phone: () => phonePictures(dir),
  redraw: (what, progress) => redraw(dir, what, progress),
  model: async (_, progress) => { await fetchModel({ tell: progress }); },
};

// The next job only comes when this one is done.
process.on('message', async ({ id, job, args }) => {
  const tell = (message) => { if (process.connected) process.send({ id, ...message }); };
  try { tell({ value: await JOBS[job](args ?? {}, (share) => tell({ share })) }); } catch (e) {
    tell({ error: { message: e.message, code: e.code, user: e instanceof UserError, stack: e.stack } });
  }
});
process.on('disconnect', () => process.exit());
// The first job only comes now. If the window has let go of it in the meantime, the event has passed already.
if (process.connected) process.send({ ready: true }, () => {}); else process.exit();
