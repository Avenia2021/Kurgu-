// The open project as the window sees it: what is on the timeline, the preview that follows every
// change whoever made it, files being read in, the finished file, and the talk with Claude.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, rmdirSync, watch } from 'node:fs';
import { copyFile, link, mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { FRAME_BYTES, RATE } from '../audio.mjs';
import { readJsonFile } from '../cache.mjs';
import { allow, askedFor, isAllowed } from '../consent.mjs';
import { asksSources } from '../edit.mjs';
import { fail, UserError } from '../errors.mjs';
import { inside } from '../inside.mjs';
import { MEDIA, pcmFile, proxyFile } from '../ingest.mjs';
import { byOf, namesOf } from '../names.mjs';
import { findAgy } from '../neon.mjs';
import { lastText, newIn, openProject, sourcePath, stepText } from '../project.mjs';
import { rootOf } from '../studio.mjs';
import { fmt } from '../timeparse.mjs';
import { TRANSCRIPT } from '../transcript.mjs';
import { hasModel, MODEL } from '../listen.mjs';
import { endsIt, orderOf, turnText } from '../orders.mjs';
import { asksForHelp, helpText, meant } from '../tasks.mjs';
import { addressBook, linksOf } from '../web.mjs';
import { waveOf } from './board.mjs';
import { openMaker, placeOf, soFar } from './makers.mjs';
import { openHands } from './hands.mjs';
import { pastedIn } from './pasted.mjs';
import { inTurn, permit, toContent } from './tool.mjs';
import { inTurkish } from './turkish.mjs';

const KEPT = 200; // messages of the talk that are kept
const MAKES = ['render', 'photo', 'collage', 'get', 'frame', 'export']; // commands that leave a file for the user
const DOING = {
  audio: 'Ses hazırlıyor', watch: 'Neon izliyor, dinliyor', draw: 'Sahne çiziyor', listen: 'Konuşmaları yazıya döküyor', get: 'İnternetten alıyor',
  do: 'Kurguyu değiştiriyor', undo: 'Geri alıyor', redo: 'Yineliyor', ingest: 'Dosyaları okuyor', render: 'Son hali hazırlıyor',
  draft: 'İlk taslağı hazırlıyor', keep: 'Bu hali saklıyor', open: 'Saklanan hali açıyor', frame: 'Kapak karesi seçiyor', export: 'Dosyayı hazırlıyor',
  photo: 'Fotoğrafı kaydediyor', collage: 'Fotoğrafları birleştiriyor', transitions: 'Geçiş seçiyor', look: 'Karelere bakıyor', shots: 'Çekimleri inceliyor', best: 'En iyi anları arıyor', measure: 'Işığı ve renkleri ölçüyor', find: 'Aynı görüntüyü arıyor', repeats: 'Tekrarlara bakıyor', sync: 'Kayıtları eşliyor', fonts: 'Fontlara bakıyor', compare: 'Ne değiştiğine bakıyor', check: 'Kesimleri denetliyor', review: 'Videoyu baştan sona izliyor', words: 'Konuşulanları okuyor', show: 'Çizelgeye bakıyor', info: 'Dosyaya bakıyor',
};

// The tools of its own that a Claude with free code has.
const OWN = { Bash: 'Kod çalıştırıyor', PowerShell: 'Kod çalıştırıyor', Write: 'Kod yazıyor', Edit: 'Kodu düzeltiyor' };
export const doingOf = ({ tool, args }) => (tool ? OWN[tool] : DOING[args[0] === 'kurgu' ? args[1] : args[0]]) ?? 'Bakıyor';

// Where a Claude with free code that the user talks with writes and draws: beside the recordings, and not among them.
export const OWN_FOLDER = 'Cizimler';

// Sound as a WAV file whose data is the file with the samples.
function wavHead(bytes) {
  const b = Buffer.alloc(44);
  b.write('RIFF', 0); b.writeUInt32LE(Math.min(0xffffffff, 36 + bytes), 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * FRAME_BYTES, 28); b.writeUInt16LE(FRAME_BYTES, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(Math.min(0xffffffff, bytes), 40);
  return b;
}

const byName = new Intl.Collator('tr', { numeric: true }).compare;
// A step without its shape: that is what the first video gives an empty timeline when it is read in.
const shapeless = (text) => text?.replace(/^ {2}"canvas": .*\n/m, '');
const moved = () => Object.assign(new UserError('the timeline has changed in the meantime'), { code: 'MOVED' });

// tell(part, value) passes on what changed. claude: how to start it, see openMaker; tool(run) gives it
// the way to have commands run. home: where a talk that says nothing about it was held.
// recycle(files) puts files into the recycle bin and says of each 'yes', 'no', or 'never' where that is not possible.
// finished is told every film that is done. sounds: the service that makes sounds (sounds.mjs).
// alone: the studio works at it and nobody looks on: no preview is drawn, no question is asked, and onAnswer is told every answer.
export async function openDesk(dir, { tell, claude: how, recycle, sounds, finished = () => {}, alone = false, onAnswer, awake = () => {}, minute = how.minute ?? 60_000 }) {
  const home = rootOf(dir); // of a film the folder with the recordings, where the finished films lie
  const role = home === dir ? 'editor' : 'maker';
  const at = (...way) => join(dir, '.kurgu', ...way);
  const isProject = () => existsSync(join(dir, 'kurgu.json'));
  // What an operation has to look at first may depend on whether something is held still.
  const held = () => ({ steady: [...parts.board?.clips ?? [], ...parts.board?.overs ?? []].some((x) => x.steady) });
  const hands = openHands({ dir });
  const kept = readJsonFile(at('app', 'chat.json')) ?? {};
  const pasted = pastedIn(at('app', 'pasted'));
  pasted.tidy([...(kept.items ?? []).flatMap((i) => i.pictures ?? []), ...(kept.drafted ?? [])], { young: true });
  const parts = {
    // n counts how often the board was told, so that the window knows which one belongs to an answer.
    board: { n: 0, dir, name: basename(dir), version: 0, last: 0, canvas: { w: 1920, h: 1080, fps: 30 }, total: 0, looks: [], clips: [], overs: [], texts: [], captions: null, music: [], sources: [] },
    // share: how much of the pictures the next one needs is drawn, while it is made
    preview: { version: null, url: null, busy: false, share: 0, error: null },
    reading: [], found: [], final: null,
    // draft: words the user wrote that were not sent any more
    // asking: what Claude wants Neon to watch, a source or 'tl', until the user has said yes or no
    neon: { allowed: isAllowed(at), asking: null },
    // the drawing that the user has made anew, and how much of it is there
    redraw: null,
    // asking: whether the model that writes down what is said may be fetched; share: how much of it is there, while it comes
    ear: { asking: false, share: null, size: MODEL.size },
    // asking: the sound Claude wants made, until the user has said yes or no to it
    sound: { asking: null },
    // drafted: the pictures that belong to the draft
    chat: { items: kept.items ?? [], busy: false, waiting: [], draft: kept.draft ?? '', drafted: kept.drafted ?? [] }, live: null,
  };
  const set = (part, value) => { parts[part] = value; tell(part, value); };
  let closed = false;

  // ---- the timeline and its preview

  function took(board) {
    if (closed) return;
    const { n } = parts.board;
    if (!isDeepStrictEqual({ ...board, n }, parts.board)) set('board', { ...board, n: n + 1 });
    look();
    mend();
  }
  // All that tells the state of the project goes through one lane, so an older one never comes last.
  const reload = async () => { if (isProject()) took(await hands.ask('edit', 'board')); };

  let [wanted, made, drawing] = [0, 0, false];
  let breaking = null; // ends the work on the preview that is being made
  let seen = null; // the board the last preview was asked for
  function look() {
    if (alone) return;
    // It tells of every setting there is, also of those the window does not draw itself, but not of notes.
    const { film, captions, sources } = parts.board;
    const what = { film, captions, sources: sources.map((s) => [s.id, s.sig, s.lost]) };
    if (isDeepStrictEqual(what, seen)) {
      if (parts.preview.version !== parts.board.version && !drawing) set('preview', { ...parts.preview, version: parts.board.version });
      return;
    }
    seen = what;
    wanted++;
    // Nobody will see the one that is being made. What is ready of its pictures is used again.
    if (drawing) breaking?.abort(); else draw();
  }
  async function draw() {
    drawing = true;
    let [again, left] = [false, false];
    while (made < wanted && !closed) {
      const now = wanted;
      const { total, version } = parts.board;
      if (!total) { set('preview', { version, url: null, busy: false, share: 0, error: null }); made = now; continue; }
      set('preview', { ...parts.preview, busy: true, share: 0, error: null });
      breaking = new AbortController();
      const onProgress = (x) => { const share = Math.floor(x * 100) / 100; if (now === wanted && share > parts.preview.share) set('preview', { ...parts.preview, share }); };
      try {
        const { file, version: of } = await hands.ask('preview', 'preview', { tidied: left }, { signal: breaking.signal, onProgress });
        const name = await present(file);
        if (closed) return;
        set('preview', { version: of, url: `/media/show/${name}.mp4`, busy: wanted > now, share: 0, error: null });
      } catch (e) {
        if (closed) return;
        left = e.code === 'STOPPED' || e.code === 'BROKEN';
        // That its process was ended says nothing about the work.
        if (e.code === 'BROKEN' && !again) { again = true; continue; }
        if (e.code !== 'STOPPED') set('preview', { ...parts.preview, busy: false, error: inTurkish(e) });
      }
      made = now;
    }
    drawing = false;
    // Making the preview also reads a source in again that had lost its small copy.
    if (!closed && parts.board.sources.some((s) => !s.sig && !s.lost)) reload().catch(() => {});
  }

  // The window reads a preview bit by bit while kurgu may already write the next one over it. So each
  // one it is shown gets a name of its own; that costs no space, it is the same file. The browser
  // remembers films by their address, which must therefore not come again in another project.
  const me = randomBytes(6).toString('hex');
  let shown = 0;
  async function present(file) {
    await mkdir(at('app'), { recursive: true });
    const name = `${me}-${++shown}`;
    const to = at('app', `show-${name}.mp4`);
    await link(file, to).catch(() => copyFile(file, to));
    sweep(shown - 1, new Set(parts.board.sources.flatMap((s) => [filmOf(s, 'mp4'), filmOf(s, 'pcm')])));
    return name;
  }
  async function sweep(from = Infinity, films = new Set()) {
    for (const f of await readdir(at('app')).catch(() => [])) {
      const m = /^show-(\w+)-(\d+)\.mp4$/.exec(f);
      if (m ? m[1] !== me || Number(m[2]) < from : f.startsWith('film-') && !films.has(f)) await rm(at('app', f)).catch(() => {}); // still being read; next time
    }
  }
  // The same for the small copies of the files, which are written anew when a file has changed.
  const filmOf = (s, end) => `film-${me}-${s.id}-${s.sig}.${end}`;
  async function lend(file, source, end) {
    const to = at('app', filmOf(source, end));
    if (!existsSync(to) && existsSync(file)) {
      await mkdir(at('app'), { recursive: true });
      await link(file, to).catch((e) => e.code !== 'EEXIST' && copyFile(file, to));
      sweep(shown, new Set(parts.board.sources.flatMap((s) => [filmOf(s, 'mp4'), filmOf(s, 'pcm')])));
    }
    return to;
  }

  // ---- files

  const twin = (list, file) => list.some((f) => resolve(f).toLowerCase() === resolve(file).toLowerCase());
  function lookAround() {
    let files = [];
    try { files = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && MEDIA.has(extname(e.name).toLowerCase())).map((e) => e.name); } catch { /* the folder is gone */ }
    if (isProject()) try { files = newIn(openProject(dir), files); } catch { return; }
    const busy = new Set(parts.reading.filter((r) => !r.error).map((r) => resolve(r.file).toLowerCase()));
    const found = files.filter((f) => !busy.has(join(dir, f).toLowerCase())).sort(byName);
    if (!isDeepStrictEqual(found, parts.found)) set('found', found);
  }

  let count = 0;
  const reading = (change) => set('reading', change(parts.reading));
  async function add(chosen) {
    // Words can only be read in once their video is there.
    const files = [...chosen].sort((a, b) => TRANSCRIPT.test(a) - TRANSCRIPT.test(b));
    const news = files.filter((f) => !twin(parts.reading.filter((r) => !r.error).map((r) => r.file), f)).map((file) => ({ id: ++count, file, name: basename(file), share: 0, error: null }));
    reading((list) => [...list.filter((r) => !(r.error && twin(files, r.file))), ...news]);
    lookAround();
    await Promise.all(news.map(async ({ id, file }) => {
      const change = (x) => reading((list) => list.map((r) => (r.id === id ? { ...r, ...x } : r)));
      let told = 0;
      try {
        await hands.ask('read', 'add', { file }, { onProgress: (share) => { if (share - told > 0.02) { told = share; change({ share }); } } });
        reading((list) => list.filter((r) => r.id !== id));
        await reload();
      } catch (e) {
        if (e.code === 'STOPPED') reading((list) => list.filter((r) => r.id !== id));
        else change({ error: inTurkish(e) });
      }
    }));
    lookAround();
  }

  // The file the user means: one of the project, or one that only lies in the folder. Nothing else can be named.
  function fileOf({ id, name }) {
    if (name !== undefined) return parts.found.includes(name) ? join(dir, name) : fail(`no such file: ${name}`);
    const source = parts.board.sources.find((s) => s.id === id && !s.made) ?? fail(`no such file: ${id}`);
    return sourcePath(openProject(dir), source.id);
  }
  // Out of the folder first: what cannot go from there stays in the project as it was.
  let throwing = 0;
  let turn = Promise.resolve();
  function remove({ files }) {
    throwing += 1;
    const next = turn.then(() => throwAway(files)).finally(() => { throwing -= 1; });
    turn = next.catch(() => {});
    return next;
  }
  async function throwAway(files) {
    const all = files.map(({ id, name }) => ({ id, file: fileOf({ id, name }) }));
    if (making()) fail('the finished file is being made; delete files when that is done');
    // To a film the recordings are only lent.
    if (home !== dir && all.some(({ file }) => !inside(dir, file))) fail('this recording belongs to all films; delete it in the main project');
    if (all.some(({ file }) => parts.reading.some((r) => !r.error && twin([r.file], file)))) fail('this file is being read in; delete it when that is done');
    const there = all.filter(({ file }) => existsSync(file));
    const said = there.length ? await recycle(there.map(({ file }) => file)) : [];
    const kept = there.map((x, i) => ({ ...x, why: said[i] })).filter(({ file }) => existsSync(file));
    const gone = all.filter((x) => !kept.some((k) => k.file === x.file));
    const ids = gone.map((x) => x.id).filter((id) => id !== undefined);
    if (ids.length) await changing('drop', { ids });
    if (gone.length) byHand.push(`deleted ${gone.map(({ file }) => basename(file)).join(', ')}`);
    lookAround();
    if (kept.length) fail(`"${kept.map(({ file }) => basename(file)).join(', ')}" ${kept.some(({ why }) => why === 'never') ? 'cannot go to the recycle bin' : 'could not be deleted; it may be open in another program'}`);
    return { gone: gone.length };
  }

  // Files whose reading was cut short, or whose small copy was thrown away, are read in again. Each is
  // tried once, until it has been there again.
  const tried = new Set();
  function mend() {
    const half = [];
    for (const { id, sig, lost, made } of parts.board.sources) {
      if (sig) { tried.delete(id); continue; }
      if (lost || tried.has(id)) continue;
      tried.add(id);
      // What kurgu makes itself is no file of the user. Most of the time it is just being made; this waits for that.
      if (made) hands.ask('remake', 'remake', { id }).then(reload, () => {}); else half.push(id);
    }
    if (!half.length) return;
    try { const p = openProject(dir); add(half.map((id) => sourcePath(p, id))); } catch { /* it changes just now; the next board brings them again */ }
  }

  const strips = new Map();
  async function stripOf(id, sig) {
    const key = `${id} ${sig}`;
    for (let again = false; ; again = true) {
      if (!strips.has(key)) strips.set(key, hands.ask('strips', 'strip', { id }).catch((e) => { strips.delete(key); throw e; }));
      const strip = await strips.get(key);
      if (!strip || again || existsSync(strip.file)) return strip;
      strips.delete(key); // thrown away in the meantime
    }
  }
  // v names the state of the source that is wanted, so that nothing else is ever taken for it. What is
  // not there any more is no mistake; null is for what never was.
  async function media(path, v) {
    const show = /^show\/(\w+-\d+)\.mp4$/.exec(path);
    const there = (file, more) => (existsSync(file) ? { file, ...more } : null);
    const [, shot] = /^pasted\/(\w+)\.jpg$/.exec(path) ?? [];
    if (shot) return pasted.file(shot) && there(pasted.file(shot), { type: 'image/jpeg', keep: true });
    if (show) return show[1].startsWith(`${me}-`) ? there(at('app', `show-${show[1]}.mp4`), { type: 'video/mp4' }) : null;
    const [, kind, id] = /^(strip|wave|proxy|sound)\/([a-z][a-z0-9_]*)\.\w+$/.exec(path) ?? [];
    const source = parts.board.sources.find((s) => s.id === id);
    if (!kind) return null;
    if (!source || (v && v !== source.sig)) return { gone: true };
    const p = openProject(dir);
    // Taken out just now; the page does not know it yet.
    if (!p.sources[id]) return { gone: true };
    if (kind === 'proxy') {
      const file = p.at(proxyFile(p, id));
      // That of a photo is made anew after every change of its settings, once someone wants to see it.
      if (!existsSync(file)) await hands.ask('strips', 'source', { id });
      // Changed again before its turn came: then only the newer one was made.
      if (!existsSync(file) && p.at(proxyFile(openProject(dir), id)) !== file) return { gone: true };
      return there(await lend(file, source, 'mp4'), { type: 'video/mp4' });
    }
    if (kind === 'wave') return { data: Buffer.from(waveOf(p, id)), type: 'application/octet-stream' };
    if (kind === 'sound') return there(await lend(pcmFile(p, id), source, 'pcm'), { type: 'audio/wav', head: wavHead(source.dur * RATE * FRAME_BYTES) });
    const strip = await stripOf(id, source.sig);
    return strip && there(strip.file, { type: 'image/jpeg', keep: true });
  }

  // ---- the finished file

  const making = () => parts.final !== null && parts.final.share !== undefined;
  function final({ max } = {}) {
    if (making()) fail('another kurgu command is still working');
    set('final', { share: 0 });
    let told = 0;
    hands.ask('final', 'final', { max }, { onProgress: (share) => { if (share - told > 0.005) { told = share; set('final', { share }); } } })
      .then(({ file }) => { set('final', { file, name: basename(file) }); speak([{ who: 'made', files: madeOf([file]) }]); save(); finished(file); }, (e) => set('final', e.code === 'STOPPED' ? null : { error: inTurkish(e) }));
  }

  // ---- pictures

  const saved = new Set(); // names of the photos that were saved from here
  // A frame with changes that are only tried, see still.mjs. Never what somebody else is waiting for;
  // null when the project is closed meanwhile, or is no longer at the version the page had when it asked.
  const still = ({ ops, frame, bare, whole, photo, version }) => hands.ask('still', 'still', { ops, frame: Number(frame) || 0, bare, whole, photo, version })
    .catch((e) => { if (e.code === 'STOPPED') return null; throw e; });
  async function savePhoto({ id }) {
    const { file } = await hands.ask('photo', 'savePhoto', { id: String(id) });
    saved.add(basename(file));
    return { name: basename(file) };
  }
  const savedPhoto = (name) => (saved.has(name) ? join(dir, name) : fail(`no such file: ${name}`));

  // ---- drawings that the user changes

  let trying = null;
  // A picture of one with other values. Only the last one that was asked for is of use; null when a newer one took its place.
  function trial({ id, knobs }) {
    trying?.abort();
    trying = new AbortController();
    return hands.ask('trial', 'trial', { id: String(id), set: knobs }, { signal: trying.signal }).catch((e) => { if (e.code === 'STOPPED') return null; throw e; });
  }
  let redrawing = null;
  // Made in its lane, so it waits for what an AI draws just now. What was set stays, also when the making is stopped.
  async function redraw({ id, knobs }) {
    if (redrawing) fail('a drawing is being made already');
    trying?.abort();
    redrawing = new AbortController();
    set('redraw', { id, share: 0 });
    byHand.push(`set the knobs of the drawing ${id}: ${Object.entries(knobs ?? {}).map(([k, v]) => `${k}=${v}`).join(' ')}`);
    const onProgress = (x) => { const share = Math.floor(x * 100) / 100; if (share > parts.redraw?.share) set('redraw', { id, share }); };
    try { return await hands.ask('draw', 'redraw', { id: String(id), set: knobs }, { signal: redrawing.signal, onProgress }); } finally {
      redrawing = null;
      if (!closed) { set('redraw', null); await reload().catch(() => {}); }
    }
  }

  // Files that were made stand in the talk by their names, from the folder on. Only what stands there can be opened from
  // the window, and only while it lies in the folder.
  const madeOf = (files) => [...new Set(files)].map((f) => ({ name: relative(dir, f) }));
  function madeFile(name) {
    const file = parts.chat.items.some((i) => i.files?.some((f) => f.name === name)) ? join(dir, name) : null;
    const fits = file && inside(home, file) && /\.(mp4|mov|webm|jpe?g|png|webp|gif|avif|heic|mp3|m4a|wav|flac|ogg|srt|vtt|txt)$/i.test(file) && existsSync(file);
    return fits ? file : fail(`no such file: ${name}`);
  }

  // ---- the talk with Claude

  // Where in the internet Claude may go. Nothing it wrote itself may get in here, such as a name, an error that repeats it or
  // the words it searched for: that would let it carry out what it has seen.
  const seenAt = addressBook();
  for (const i of kept.items ?? []) if (i.who === 'you') seenAt.learn(i.text ?? '');
  const byHand = []; // what the user changed with the mouse since Claude last knew
  // Clips that Claude put in and that review has not looked at yet. Told with every change, or he forgets it with a short film.
  const fresh = new Set();
  function unseen() {
    const names = (parts.board?.clips ?? []).filter((c) => fresh.has(c.id)).map((c) => c.id);
    if (!names.length) return [];
    return [`note: ${names.length > 8 ? `${names.length} clips` : names.join(' ')} ${names.length > 1 ? 'are' : 'is'} new since the last review; it sees what trembles, is dark or stands out by its sound, so run it before you tell the user that you are done: review`];
  }
  // Of the answer being given: from and before tell how the timeline was, after how the last command left
  // it, hand that somebody else changed it too, commands what is being done for it, and stop ends that.
  let work = null;
  // before: how the timeline was before the last change of Claude, where the history does not say it.
  // by: whose talk that is; told: whether an answer ever came in it.
  const talk = { session: kept.session, told: kept.told, by: kept.by ?? 'claude', cwd: kept.cwd ?? how.home ?? how.cwd, before: kept.before, model: null, claude: null, line: null };

  // The talk is kept for the next time. Nothing waits for that, and where it cannot be done the talk goes on.
  let [unsaved, saving] = [false, Promise.resolve()];
  function save() {
    if (unsaved) return;
    unsaved = true;
    saving = saving.then(async () => {
      unsaved = false;
      const { items, draft, drafted } = parts.chat;
      const [file, tmp] = [at('app', 'chat.json'), at('app', `chat.json.${process.pid}.tmp`)];
      try {
        await mkdir(at('app'), { recursive: true });
        await writeFile(tmp, JSON.stringify({ session: talk.session, told: talk.told, by: talk.by, cwd: talk.cwd, before: talk.before, draft, drafted, items: items.slice(-KEPT) }));
        for (let i = 1; ; i++) try { await rename(tmp, file); break; } catch (e) { if (i > 8) throw e; await sleep(40 * i); }
      } catch (e) { console.error(`the talk was not kept: ${e.message}`); await rm(tmp, { force: true }).catch(() => {}); }
    });
  }

  function speak(items, more = {}) { set('chat', { ...parts.chat, items: [...parts.chat.items, ...items].slice(-KEPT), ...more }); }

  // What was marked when something was said, with what it was called then: src is the file of a piece, or the file itself.
  const marksOf = (selected) => {
    const { clips, overs, texts, music, sources } = parts.board;
    return [selected ?? []].flat().slice(0, 50).flatMap((x) => {
      const { id, name } = typeof x === 'string' ? { id: x } : x ?? {};
      const y = [...clips, ...overs, ...texts, ...music].find((z) => z.id === id);
      const file = !y && sources.find((z) => z.id === id);
      return y || file ? [{ id, name: String(name ?? y?.name ?? file?.name ?? id).slice(0, 120), ...(y?.src || file ? { src: y?.src ?? id } : {}) }] : [];
    });
  };

  // What Claude has to know to understand "this" and "here".
  function situation(frame, selected = [], shown = 0) {
    const { board, found } = parts;
    const { fps } = board.canvas;
    const time = (f) => `${fmt(f, fps)}s`;
    const list = [`window v${board.version}`, board.total ? `${time(board.total)} long` : 'the timeline is empty'];
    if (board.total && Number.isFinite(frame)) list.push(`playhead at ${time(frame)}`);
    const all = [...board.clips, ...board.overs, ...board.texts, ...board.music, ...board.sources];
    const here = selected.map((x) => x.id).filter((id) => all.some((x) => x.id === id));
    if (here.length) list.push(`selected: ${here.join(', ')}`);
    if (shown) list.push(shown > 1 ? `${shown} pictures pasted` : 'a picture pasted');
    if (byHand.length) list.push(`changed by hand since your last answer: ${byHand.splice(0).slice(-30).join('; ')}`);
    if (found.length) list.push(`in the folder but not read in: ${found.slice(0, 40).join(', ')}${found.length > 40 ? ` and ${found.length - 40} more` : ''}`);
    return `[${list.join(' | ')}]`;
  }

  const isFree = () => how.free?.() ?? false;
  function open() {
    talk.model = how.model();
    talk.free = isFree();
    talk.guide = how.guide;
    talk.line = how.tool(command);
    // A talk is found only by the one who held it, and only in the folder it was begun in.
    const [by, cwd] = [byOf(talk.model), placeOf(talk.model, { ...how, free: talk.free })];
    if (talk.by !== by || talk.cwd !== cwd) talk.session = talk.told = undefined;
    Object.assign(talk, { by, cwd });
    if (talk.free && mkdirSync(cwd, { recursive: true })) talk.made = true;
    talk.claude = openMaker({ ...how, free: talk.free, url: talk.line.url, key: talk.line.key, model: talk.model, session: talk.session, told: talk.session && talk.told, emit: hear });
  }
  // The folder for its programs goes when nothing was made in it; one that holds something cannot be removed like this, and one that was
  // there before is not ours.
  const clear = () => { if (talk.made && (!talk.claude || !talk.free)) try { rmdirSync(join(dir, OWN_FOLDER)); talk.made = false; } catch { /* it is not there, or not empty */ } };
  // Lets go of Claude: from now on it can do nothing here, however long its process takes to end.
  let gone = Promise.resolve();
  function dismiss() {
    const { claude, line } = talk;
    Object.assign(talk, { claude: null, line: null });
    line?.close();
    if (claude) gone = Promise.all([gone, claude.close()]).then(clear);
  }
  function hear(e) {
    if (closed) return;
    if (e.type === 'session') { talk.session = e.id; talk.told = false; save(); }
    if (e.type === 'told') { talk.told = true; save(); }
    if (!work) return;
    if (e.type === 'text') whisper({ text: e.text, doing: null });
    if (e.type === 'searching') whisper({ text: parts.live?.text ?? '', doing: 'İnternette arıyor' });
    if (e.type === 'found') linksOf(e.text, e.query).forEach(seenAt.add);
    if (e.type === 'doing') whisper({ text: parts.live?.text ?? '', doing: doingOf(e) });
    if (e.type === 'done') {
      // It is over when all it had begun is over, so that nothing of it comes later.
      const mine = work;
      Promise.allSettled([...mine.commands]).then(() => { if (work === mine && !closed) answered(e); });
    }
  }
  function answered(e) {
    clearTimeout(quiet);
    quiet = null;
    notice();
    const { from, before, hand, files, refused, again } = work;
    work = null;
    const { version: to, mark } = parts.board;
    const now = stepText({ at }, to);
    // One click takes it back, unless somebody else worked on the timeline in the meantime.
    const changed = !hand && now !== before && (to !== from || shapeless(now) !== shapeless(before));
    const steps = changed ? { from, to, mark } : {};
    if (changed) talk.before = before !== null && stepText({ at }, from) !== before ? before : undefined;
    const { waiting } = parts.chat;
    const on = waiting.length > 0 && !e.trouble && !e.stopped;
    const { loop } = parts.chat;
    // It said something is done, but the last change was refused and the film is as it was: ChatGPT passes over that at times.
    const undone = !!refused && !changed && !hand && !again && !alone && !on && !loop && !e.trouble && !e.stopped;
    const { over, text: words } = loop ? endsIt(e.text) : { over: false, text: e.text };
    set('live', null);
    speak([{ who: 'claude', ...(talk.by === 'claude' ? {} : { by: talk.by }), text: words, ...(files.length ? { files: madeOf(files) } : {}), ...steps, ...(e.trouble ? { trouble: e.trouble, ...(e.resets ? { resets: e.resets } : {}) } : {}), ...(e.stopped ? { stopped: true } : {}) }],
      { busy: on || undone, ...(on ? {} : takenBack(waiting)) });
    save();
    onAnswer?.(e);
    // Free code that was taken back meanwhile goes with its process, and with whatever that left running.
    if (talk.claude && talk.free && !isFree()) dismiss();
    if (on) ask(waiting[0], waiting.slice(1));
    else if (undone) ask({ show: 'Film değişmedi, bir daha dene.', again: true, text: `Your last change did not happen, and the film is as it was before the message of the user. The tool had said:\n${refused}\n\nDo what the user asked for in another way ("help do" tells how it is written) and look at it afterwards. If it cannot be done, or no change was wanted, say so plainly; never say that something is done which is not.` });
    else if (loop) turnOver(loop, e, over && !changed); // who still found something to do is not at the end
  }

  // ---- the loop: one answer after the other to the same task, until it is done, its time is over or the user ends it

  let opening = null; // what the user said to begin it, until its first turn shows it
  let pause; // the timer of a loop that waits until somebody can be asked again
  const inLoop = (change) => set('chat', { ...parts.chat, loop: { ...parts.chat.loop, ...change } });
  function endLoop(why) {
    clearTimeout(pause);
    awake(false);
    speak([{ who: 'loop', text: why }], { loop: null });
    save();
  }
  function beginLoop({ task, until, turns }, said) {
    awake(true);
    // tries: how often in a row nobody answered; quiet: a question stayed open, so nobody is there
    set('chat', { ...parts.chat, loop: { task, until, turns, turn: 0, tries: 0, wait: null, timed: until - Date.now() < 23 * 3_600_000, ending: false, quiet: false } });
    opening = said;
    if (!parts.chat.busy) nextTurn();
  }
  function nextTurn() {
    const { loop } = parts.chat;
    if (loop.ending) { endLoop('Döngü bitti.'); return; }
    if (loop.turns && loop.turn >= loop.turns) { endLoop(`Döngü bitti: ${loop.turns} tur yapıldı.`); return; }
    if (Date.now() >= loop.until) { endLoop('Döngü bitti: süresi doldu.'); return; }
    inLoop({ turn: loop.turn + 1, wait: null });
    const said = opening ?? { show: `Döngü, ${loop.turn + 1}. tur` };
    opening = null;
    ask({ ...said, text: turnText(parts.chat.loop) });
  }
  function turnOver(loop, e, over) {
    if (e.stopped) { endLoop('Döngü durduruldu.'); return; }
    if (!e.trouble) {
      // The first "nothing is left" comes too soon; the next one has looked again.
      inLoop({ tries: 0, done: over });
      if (over && loop.done && !loop.ending) endLoop('Döngü bitti: yapılacak bir şey kalmadı.'); else nextTurn();
      return;
    }
    const left = e.resets ? e.resets * 1000 + minute - Date.now() : 0;
    const ms = e.trouble === 'limit' ? Math.max(minute, left || 30 * minute) : ['server', 'other'].includes(e.trouble) ? [1, 5, 15][loop.tries] * minute : NaN;
    if (loop.ending || !(ms > 0) || Date.now() + ms >= loop.until) { endLoop('Döngü durdu.'); return; }
    // What was not answered does not count as a turn.
    inLoop({ turn: loop.turn - 1, tries: e.trouble === 'limit' ? loop.tries : loop.tries + 1, wait: Date.now() + ms });
    pause = setTimeout(() => { if (!closed && !parts.chat.busy && parts.chat.loop) nextTurn(); }, ms);
  }
  // A question that nobody answers must not hold up a loop for the night.
  function unlessNobody(no) {
    if (!parts.chat.loop) return () => {};
    const timer = setTimeout(() => { if (parts.chat.loop) inLoop({ quiet: true }); no(); }, 5 * minute);
    return () => clearTimeout(timer);
  }
  // What was still to be said goes back to the user.
  const takenBack = (waiting) => ({
    waiting: [], draft: [parts.chat.draft, ...waiting.map((w) => w.text)].filter(Boolean).join('\n'),
    drafted: [...new Set([...parts.chat.drafted, ...waiting.flatMap((w) => w.pictures)])],
  });

  // An answer grows many times a second; the window need not hear of every letter.
  let quiet = null;
  let latest = null;
  const WAITS = 'Senden cevap bekliyor';
  function whisper(live) {
    // As long as a question is open, that is what everything waits for.
    latest = question || parts.ear.asking || parts.sound.asking ? { ...live, doing: WAITS } : live;
    if (quiet) return;
    set('live', latest);
    quiet = setTimeout(() => { quiet = null; if (parts.live && latest !== parts.live) set('live', latest); }, 70);
  }

  // show is what the talk says instead of the text, when it was not the user who wrote it.
  function ask({ text, show = text, at: frame, about = [], pictures = [], again = false }, waiting = []) {
    clearTimeout(pause);
    // What was agreed about how films are made holds for the next answer, too.
    if (!talk.claude || talk.model !== how.model() || talk.free !== isFree() || talk.guide !== how.guide) { dismiss(); open(); }
    const { version: from } = parts.board;
    // Whoever comes new to the talk is told it.
    const sofar = soFar(parts.chat.items);
    work = { from, before: stepText({ at }, from), after: shapeless(lastText({ at })), hand: false, commands: new Set(), files: [], refused: null, again, stop: new AbortController() };
    latest = null;
    speak([{ who: 'you', text: show, ...(about.length ? { about } : {}), ...(pictures.length ? { pictures } : {}) }], { busy: true, waiting, draft: '', drafted: [] });
    save();
    set('live', { text: '', doing: 'Düşünüyor' });
    // Only what the user wrote: another Claude's words could hold an address it made up.
    seenAt.learn(show);
    // What is written for a film that nobody looks at has nobody who points at something.
    talk.claude.say(alone ? text : `${situation(frame, about, pictures.length)}\n${meant(text) || '(no words, only the picture)'}`, pasted.read(pictures), sofar);
  }

  // Sees whether another program changed the timeline since the last command of this answer.
  const notice = () => { if (shapeless(lastText({ at })) !== work.after) work.hand = true; };

  const DECLINED = 'the user does not want Neon to watch; do not ask for it again, and work with pictures and numbers';
  // Lets the user decide whether Neon may watch, unless they have. Is done with yes or no; stopping Claude
  // is a no, too.
  let decide = null;
  let question = null; // the open one: whoever else asks meanwhile gets the same answer
  function mayWatch(words, mine) {
    const { signal } = mine.stop;
    if (signal.aborted) return Promise.resolve(false);
    if (isAllowed(at)) {
      // It may have been given on the command line.
      if (!parts.neon.allowed) set('neon', { ...parts.neon, allowed: true });
      return Promise.resolve(true);
    }
    if (mine.declined || alone || parts.chat.loop?.quiet) return Promise.resolve(false);
    if (question) return question;
    const { live } = parts;
    const { sources, clips } = parts.board;
    const what = askedFor(words).what ?? (!clips.length && sources.length === 1 ? sources[0].id : 'tl');
    question = new Promise((done) => {
      const over = (yes) => {
        settled();
        signal.removeEventListener('abort', no);
        decide = question = null;
        mine.declined = !yes;
        if (!closed) { set('neon', { ...parts.neon, asking: null }); if (work === mine) whisper({ text: parts.live?.text ?? '', doing: live?.doing ?? null }); }
        done(yes);
      };
      const no = () => over(false);
      const settled = unlessNobody(no);
      signal.addEventListener('abort', no, { once: true });
      decide = over;
      // At once: the question and the line that says so belong together.
      latest = { text: live?.text ?? '', doing: WAITS };
      set('live', latest);
      set('neon', { ...parts.neon, asking: { what: sources.some((s) => s.id === what) ? what : 'tl' } });
    });
    return question;
  }

  const NO_MODEL = 'the user does not want the model fetched that writes down what is said; do not ask for it again. Without it captions need a subtitle file beside the video';
  // The same for the model that writes down what is said: it is large, so the user says whether it may come. Once for this computer.
  let allowModel = null; // answers the open question
  let model = null; // the question and the fetching: whoever else needs it meanwhile waits for the same
  const earned = (change) => { if (!closed) set('ear', { ...parts.ear, ...change }); };
  function fetchedModel(mine) {
    const { signal } = mine.stop;
    if (hasModel()) return Promise.resolve(true);
    if (mine.deaf || alone || parts.chat.loop?.quiet || signal.aborted) return Promise.resolve(false);
    const { doing } = parts.live ?? {};
    const show = (what) => { if (!closed && work === mine) whisper({ text: parts.live?.text ?? '', doing: what }); };
    model ??= (async () => {
      const yes = await new Promise((done) => {
        const no = () => done(false);
        const settled = unlessNobody(no);
        signal.addEventListener('abort', no, { once: true });
        allowModel = (answer) => { settled(); signal.removeEventListener('abort', no); done(answer); };
        earned({ asking: true });
        show(WAITS);
      });
      allowModel = null;
      earned({ asking: false });
      mine.deaf = !yes;
      if (!yes) { show(doing ?? null); return false; }
      earned({ share: 0 });
      show('Konuşma modelini indiriyor');
      try { await hands.ask('model', 'model', {}, { signal, onProgress: (share) => earned({ share }) }); } finally { earned({ share: null }); }
      show(doing ?? null);
      return true;
    })().finally(() => { model = null; });
    return model;
  }

  // A sound is paid for by the user, so each one needs their click, which names the question it answers. One is asked for after the other.
  const NO_SOUND = 'the user does not want this sound made; do not ask for another one in this answer, and go on without it';
  const NOBODY = 'every new sound costs the user something and needs their yes, and nobody is here to give it; go on with the recordings, "sound" and drawn music';
  let answerSound = null;
  let soundsAsked = Promise.resolve();
  function mayBuy(order, mine) {
    const next = soundsAsked.then(() => {
      const { signal } = mine.stop;
      if (signal.aborted || mine.mute || alone || parts.chat.loop?.quiet) return false;
      return new Promise((done) => {
        const id = randomBytes(6).toString('hex');
        const over = (yes) => {
          settled();
          signal.removeEventListener('abort', no);
          answerSound = null;
          mine.mute = !yes;
          if (!closed) { set('sound', { asking: null }); if (work === mine) whisper({ text: parts.live?.text ?? '', doing: DOING.audio }); }
          done(yes);
        };
        const no = () => over(false);
        const settled = unlessNobody(no);
        signal.addEventListener('abort', no, { once: true });
        answerSound = { id, over };
        sounds.look().catch(() => {}); // the question says how much is left
        set('sound', { asking: { id, kind: order.kind, text: order.text, voice: order.voice?.name ?? null, seconds: order.seconds } });
        if (work === mine) whisper({ text: parts.live?.text ?? '', doing: WAITS });
      });
    });
    soundsAsked = next.catch(() => {});
    return next;
  }
  // Has it made, unless it is there already, and reads it in. The sounds of a film lie with the recordings, where the next film finds them.
  let bringing = 0;
  async function bring(order) {
    bringing += 1;
    try {
      const made = await sounds.make(home, order);
      if (closed) return made; // it lies in its folder, and is found there when it is asked for again
      try {
        const { id } = await hands.ask('read', 'add', { file: made.file });
        await reload();
        lookAround();
        return { ...made, id };
      } catch (e) { if (closed) return made; throw e; }
    } finally { bringing -= 1; }
  }
  async function audio({ words: [kind, text], opts }, mine) {
    if (!sounds) fail(NOBODY);
    if (kind === 'voices') return (await sounds.voices()).map((v) => [v.name, v.id, v.about].filter(Boolean).join(' | '));
    const { signal } = mine.stop;
    const wish = { kind, text, voice: opts.voice, seconds: opts.seconds };
    let order = sounds.known(home, wish);
    if (!order) {
      if (alone || parts.chat.loop?.quiet) fail(NOBODY);
      order = await sounds.order(wish);
      if (!sounds.known(home, order) && !await mayBuy(order, mine)) fail(signal.aborted ? 'the user stopped this' : NO_SOUND);
    }
    if (signal.aborted) fail('the user stopped this');
    // What is paid for is made to its end, but nobody who was stopped waits for it.
    const stop = new Promise((_, no) => { signal.addEventListener('abort', () => no(new UserError('the user stopped this')), { once: true }); });
    const { file, old, id } = await Promise.race([bring(order), stop]);
    mine.files.push(file);
    const source = parts.board.sources.find((s) => s.id === id);
    return [`${old ? 'this sound is here already, nothing was paid' : 'made'}: ${basename(file)}`, `${id}${source ? `, ${source.dur.toFixed(1)}s` : ''}; lay it under the film with: do "music ${id}"`];
  }

  // Runs a command Claude wants run.
  function command(args) {
    const mine = work;
    // All of a call belongs to the answer it was made in, also when that is stopped halfway.
    const job = inTurn((one) => perform(one, mine))(args);
    mine?.commands.add(job);
    return job;
  }
  // Whatever goes wrong is told in the answer: without one Claude would wait for a long time.
  async function perform(args, mine) {
    const refuse = (why) => toContent({ code: 1, lines: [`error: ${why}`] }, dir);
    const signal = mine?.stop.signal;
    if (!signal || signal.aborted) return refuse('the user stopped this');
    let name;
    try {
      const plan = permit(args, dir, { knows: seenAt.knows, role: mine.role ?? role, alone, draws: how.draws?.() ?? true });
      const { lane, ops } = plan;
      if (plan.name === 'render' && making()) return refuse('the finished file is being made already; the window shows how far it is');
      name = plan.name;
      if (!isProject() && name !== 'help') {
        await hands.ask('edit', 'create');
        mine.before ??= lastText({ at });
        mine.after ??= shapeless(mine.before);
      }
      if (name === 'audio') return toContent({ code: 0, lines: await audio(plan, mine) }, dir);
      // Where the program is missing there is nothing to agree to; the command says so.
      if (name === 'watch' && findAgy() && !await mayWatch(plan.words, mine)) return refuse(signal.aborted ? 'the user stopped this' : DECLINED);
      if (name === 'listen' && !hasModel() && !await fetchedModel(mine)) return refuse(signal.aborted ? 'the user stopped this' : NO_MODEL);
      if (name === 'render') set('final', { share: null });
      if (ops !== undefined && asksSources(ops, held())) await hands.ask('ready', 'ready', { ops }, { signal });
      // Choosing takes a while, so a draft does not stand in the way of what the user changes; it can be stopped.
      const changes = lane === 'edit' || lane === 'draft';
      if (changes && work === mine) notice();
      const stood = new Set((parts.board?.clips ?? []).map((c) => c.id));
      // A change to the timeline takes no time and is let through, so that it is never half done.
      const result = await hands.ask(lane, 'command', { args: plan.args }, lane === 'edit' ? {} : { signal, ...(['listen', 'draw'].includes(name) ? { onProgress: (share) => { if (work === mine) whisper({ text: parts.live?.text ?? '', doing: `${DOING[name]}, %${Math.floor(share * 100)}` }); } } : {}) });
      if (changes) mine.after = shapeless(lastText({ at }));
      // What kurgu could not do. What is not allowed never gets here: nobody is asked to find a way around it.
      if (['do', 'draft'].includes(name)) mine.refused = result.code ? result.lines.join('\n').slice(0, 1500) : null;
      if (name === 'render') {
        set('final', result.code ? null : { file: result.lines[0], name: basename(result.lines[0]) });
        if (!result.code) finished(result.lines[0]);
      }
      // Each stands on a line of its own; the picture Claude looks at lies in the folder of kurgu.
      if (MAKES.includes(name)) mine.files.push(...result.lines.filter((l) => isAbsolute(l) && inside(home, l) && !inside(at(), l) && existsSync(l)));
      if (name === 'get' && !result.code && result.lines[0]?.startsWith('page: ')) seenAt.learn(result.lines.join('\n'));
      // What Neon has heard are words the captions may be made of.
      if (['edit', 'draft', 'read', 'net', 'neon', 'ear', 'draw'].includes(lane)) { await reload(); lookAround(); }
      // After clear the names begin again: c1 is another clip than the c1 before.
      if (result.lines.some((l) => l.startsWith('cleared the timeline'))) { stood.clear(); fresh.clear(); }
      if (['do', 'draft', 'open'].includes(name) && !result.code) for (const { id } of parts.board?.clips ?? []) if (!stood.has(id)) fresh.add(id);
      if (name === 'review' && !result.code) fresh.clear();
      const notes = byHand.length ? [`note: meanwhile the user changed by hand: ${byHand.splice(0).slice(-30).join('; ')}`] : [];
      return toContent({ ...result, lines: [...result.lines, ...notes, ...(['do', 'draft', 'open'].includes(name) && !result.code ? unseen() : [])] }, dir);
    } catch (e) {
      if (name === 'render') set('final', null);
      if (e.code === 'STOPPED') return refuse(name === 'watch' && !signal.aborted ? DECLINED : 'the user stopped this');
      if (!(e instanceof UserError)) console.error(e);
      return refuse(e.message);
    }
  }

  // ---- what others do in the folder

  let watcher = null;
  let later = null;
  try {
    watcher = watch(dir, (kind, name) => {
      const emptied = name === '.kurgu' && isProject() && lastText({ at }) === null;
      if (name && !(emptied || name === 'kurgu.json' || TRANSCRIPT.test(name) || /\.cube$/i.test(name) || MEDIA.has(extname(name).toLowerCase()))) return;
      clearTimeout(later);
      later = setTimeout(() => { if (!closed) { lookAround(); reload().catch(() => {}); } }, 350);
    });
    watcher.on('error', () => {});
  } catch { /* some network folders cannot be watched; the window then sees only its own changes */ }

  sweep();
  if (existsSync(at('final'))) hands.ask('strips', 'tidy').catch(() => {});
  if (existsSync(at('removed.json'))) hands.ask('strips', 'clearOut').catch(() => {});
  if (isProject()) parts.board = { n: 0, ...await hands.ask('edit', 'board').catch(async (e) => { await hands.close(); watcher?.close(); throw e; }) };
  lookAround();
  look();
  mend();

  const changing = async (job, args) => {
    if (args?.ops && asksSources(args.ops, held())) await hands.ask('ready', 'ready', { ops: args.ops });
    const { board, ...more } = await hands.ask('edit', job, args).catch(async (e) => {
      // The window does not know how it is now, and would go on asking in vain.
      if (e.code === 'MOVED') await reload().catch(() => {});
      throw e;
    });
    if (work) work.hand = true;
    took(board);
    return { ...more, n: parts.board.n };
  };
  return {
    dir, parts, add, fileOf, remove, media, final, still, trial, redraw, savePhoto, savedPhoto, madeFile,
    fonts: () => hands.ask('strips', 'fonts'),
    knobs: ({ id }) => hands.ask('edit', 'knobs', { id: String(id) }),
    stopRedraw() { redrawing?.abort(); },
    async edit({ ops, base }) {
      const r = await changing('do', { ops: String(ops), base });
      byHand.push(String(ops));
      return r;
    },
    async undo() { const r = await changing('undo'); byHand.push('undo'); return r; },
    async redo() { const r = await changing('redo'); byHand.push('redo'); return r; },
    // Back to how it was before the last answer that changed something, if nothing else has since.
    async takeBack() {
      const { version, mark } = parts.board;
      const last = parts.chat.items.findLast((i) => i.mark);
      if (!last || last.mark !== mark || last.to !== version) throw moved();
      const r = await (talk.before ? changing('restore', { text: talk.before, base: version }) : changing('undo', { to: last.from, base: version }));
      byHand.push('undo');
      return r;
    },
    drawAgain() { seen = null; look(); },
    forget({ id }) { reading((list) => list.filter((r) => r.id !== id || !r.error)); },
    // What was made so far can take a lot of room.
    // The finished files of a film of the studio, in every shape. Is done when they are there; signal breaks it off.
    async finish(onProgress, signal) {
      const { files } = await hands.ask('final', 'final', {}, { onProgress, signal });
      speak([{ who: 'made', files: madeOf(files.map((f) => join(home, f.name))) }]);
      save();
      return files;
    },
    // A drawing whose code was changed is made anew, with the scenes that show it.
    async makeAnew(id, onProgress, signal) { try { await hands.ask('draw', 'redraw', { id }, { onProgress, signal }); } finally { if (!closed) await reload().catch(() => {}); } },
    // The pictures of a post as a phone shows them: { pictures, faults } (carousel.mjs).
    pictures: (signal) => hands.ask('draw', 'phone', {}, { signal }),
    stopFinal() { hands.stop('final').then(() => hands.ask('strips', 'tidy')).catch(() => {}); },
    closeFinal() { if (!making()) set('final', null); },
    // A picture is put into the talk; it is sent with the message that names it.
    paste: (body) => ({ name: pasted.keep(body) }),
    say({ text, show, where, pictures }) {
      const [words, shown] = [String(text ?? '').trim(), pasted.known(pictures)];
      if (!words && !shown.length) return;
      if (!alone && asksForHelp(words)) { speak([{ who: 'loop', text: helpText() }]); save(); return; }
      const order = alone ? null : orderOf(words);
      if (order?.kind === 'end') {
        if (!parts.chat.loop) { this.stopClaude(); return; }
        // The turn at hand is brought to its end; the button cuts it short.
        if (parts.chat.busy) inLoop({ ending: true }); else endLoop('Döngü bitti.');
        return;
      }
      if (order && parts.chat.loop) fail('a loop is running already');
      const said = { text: words, ...(show ? { show } : {}), at: where?.at, about: marksOf(where?.selected), pictures: shown };
      if (order) { beginLoop(order, { ...said, show: words }); return; }
      if (parts.chat.busy) set('chat', { ...parts.chat, waiting: [...parts.chat.waiting, said] });
      else ask(said);
    },
    // Ends the answer and what is being done for it; what the user began goes on.
    stopClaude() {
      if (!work) return;
      work.stop.abort();
      talk.claude.stop();
    },
    // The user said something in the studio that holds here, too: what Neon may see, or how films are made.
    agreed() {
      if (parts.neon.allowed !== isAllowed(at)) set('neon', { ...parts.neon, allowed: isAllowed(at) });
      if (talk.claude && talk.free && !isFree()) { if (work) this.stopClaude(); else dismiss(); }
    },
    // For another Claude that looks at the same project, with a role of its own: run does its commands, stop ends them.
    guest(as) {
      const mine = { role: as, commands: new Set(), files: [], stop: new AbortController() };
      return { run: inTurn((args) => perform(args, mine)), stop: () => mine.stop.abort() };
    },
    // The user says whether Neon may watch what is in this folder. A no takes back an earlier yes.
    neon({ yes }) {
      // A yes counts only for a question that is still open: the one it answers may be gone, and the project, too.
      if (yes === true && !decide) return;
      allow(at, yes === true);
      set('neon', { ...parts.neon, allowed: yes === true });
      if (yes !== true) {
        if (work) work.declined = true;
        hands.stop('neon');
      }
      decide?.(yes === true);
    },
    // Whether the model may be fetched. A yes counts only for a question that is still open.
    ear({ yes }) { allowModel?.(yes === true); },
    // Whether the sound that is asked for may be made. Which one is said along: the next question may be open by the time they answer.
    sound({ id, yes }) { if (answerSound && answerSound.id === id) answerSound.over(yes === true); },
    // What the user has made in the panel; their click there is the yes.
    async makeSound(wish) {
      const { file, old } = await bring(await sounds.order(wish));
      return { name: basename(file), old };
    },
    // pictures: those that lie in the box and are not sent yet.
    newChat({ pictures = [] } = {}) {
      if (parts.chat.busy) return;
      if (parts.chat.loop) endLoop('');
      dismiss();
      Object.assign(talk, { session: undefined, told: undefined, before: undefined });
      set('chat', { items: [], busy: false, waiting: [], draft: '', drafted: [] });
      pasted.tidy([pictures].flat());
      save();
    },
    // What runs that closing the window must not end, in words for the user.
    get doing() {
      return [parts.chat.loop && 'sohbette döngü sürüyor', !parts.chat.loop && parts.chat.busy && `${namesOf(talk.by).name} çalışıyor`, parts.reading.some((r) => !r.error) && 'dosyalar ekleniyor', making() && 'videonun son hali hazırlanıyor', bringing && 'ses üretiliyor', redrawing && 'çizim yenileniyor', throwing && 'dosyalar siliniyor'].filter(Boolean);
    },
    async close() {
      if (work) {
        work.stop.abort();
        const { items, waiting } = parts.chat;
        parts.chat = { items: [...items, { who: 'claude', text: (latest ?? parts.live)?.text ?? '', stopped: true }], busy: false, ...takenBack(waiting) };
        save();
      }
      closed = true;
      if (parts.chat.loop) awake(false);
      clearTimeout(pause);
      clearTimeout(later);
      clearTimeout(quiet);
      watcher?.close();
      dismiss();
      await Promise.all([gone, hands.close(), saving]);
      await sweep();
    },
  };
}
