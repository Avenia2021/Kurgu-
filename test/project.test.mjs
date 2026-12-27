import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { applyOps } from '../src/timeline.mjs';
import { commit, findProjectDir, markOf, newIn, openProject, readLog, readProject, recordOutput, redo, removeFolder, replaceFile, safeOutput, saveProject, undo, withLock, writeAtomic } from '../src/project.mjs';

const root = mkdtempSync(join(tmpdir(), 'kurgu proje ş-'));
test.after(() => rmSync(root, { recursive: true, force: true }));
let n = 0;
function fresh() {
  const dir = join(root, `p${++n}`);
  mkdirSync(dir);
  writeFileSync(join(dir, 'cekim.mp4'), 'x');
  const p = openProject(dir, { create: true });
  p.sources.cekim = { path: 'cekim.mp4', kind: 'video', dur: 60, w: 1920, h: 1080, fps: 30, audio: true, sig: '1:1' };
  p.state.canvas = { w: 1920, h: 1080, fps: 30, fit: 'cover' };
  saveProject(p, { amend: true });
  return p;
}
const ctx = { sourceIds: ['cekim'], source: (id) => id === 'cekim' && { kind: 'video', audio: true, frames: (f) => 60 * f } };
const edit = (p, ops) => { const r = applyOps(p.state, ops, ctx); return commit(p, r.state, { ops, lines: r.lines }); };

test('a commit survives reopening', () => {
  const p = fresh();
  assert.equal(edit(p, 'add cekim 1-3'), 1);
  assert.equal(edit(p, 'add cekim 5-8'), 2);
  const q = openProject(p.dir);
  assert.deepEqual(q.state, p.state);
  assert.deepEqual(q.sources, p.sources);
  assert.equal(q.version, 2);
  assert.deepEqual(readLog(q).map((l) => [l.v, l.ops]), [[1, 'add cekim 1-3'], [2, 'add cekim 5-8']]);
});

test('what could not be read again is never written, and nothing is lost for it', () => {
  const p = fresh();
  for (const o of ['add cekim 1-2', 'add cekim 2-3']) edit(p, o);
  undo(p, 1);
  const text = readFileSync(join(p.dir, 'kurgu.json'), 'utf8');
  const { state } = applyOps(p.state, 'color c1 light=20', ctx);
  state.clips[0].light = 5000;
  assert.throws(() => commit(p, state, { ops: 'x', lines: [] }), /would leave a project that cannot be opened: clip c1: light must be between -100 and 100.*nothing was changed/);
  assert.equal(readFileSync(join(p.dir, 'kurgu.json'), 'utf8'), text);
  assert.equal(p.state.clips[0].light, undefined);
  assert.deepEqual(redo(p, 1), { from: 1, to: 2 }, 'what was taken back can still come again');
});

test('undo and redo walk the history, a new edit drops the redo branch', () => {
  const p = fresh();
  for (const o of ['add cekim 1-2', 'add cekim 2-3', 'add cekim 3-4']) edit(p, o);
  assert.deepEqual(undo(p, 2), { from: 3, to: 1 });
  assert.equal(p.state.clips.length, 1);
  assert.deepEqual(redo(p, 1), { from: 1, to: 2 });
  assert.equal(openProject(p.dir).state.clips.length, 2);
  // Pictures of a version that is about to become another edit would mislead.
  for (const f of ['look/tl-v3_1.00.jpg', 'look/tl-v30_1.00.jpg', 'look/tl-v2_1.00.jpg', 'clip/tl-v3_0.00-1.00_360.mp4']) { mkdirSync(p.at(f, '..'), { recursive: true }); writeFileSync(p.at(f), ''); }
  assert.equal(edit(p, 'clear'), 3);
  assert.deepEqual([readdirSync(p.at('look')).sort(), readdirSync(p.at('clip'))], [['tl-v2_1.00.jpg', 'tl-v30_1.00.jpg'], []]);
  assert.throws(() => redo(p, 1), /nothing to redo/);
  assert.deepEqual(readLog(p).map((l) => l.ops), ['add cekim 1-2', 'add cekim 2-3', 'clear']);
  undo(p, 99);
  assert.equal(p.version, 0);
  assert.equal(p.state.clips.length, 0);
  assert.equal(p.state.canvas.w, 1920);
  assert.throws(() => undo(p, 1), /nothing to undo/);
});

test('a hand edit becomes a version, a broken file is explained in one line', async () => {
  const p = fresh();
  edit(p, 'add cekim 1-3');
  const file = join(p.dir, 'kurgu.json');
  const j = JSON.parse(readFileSync(file, 'utf8'));
  j.clips[0].out = 4;
  writeFileSync(file, '\ufeff' + JSON.stringify(j));
  const files = () => readdirSync(p.cache, { recursive: true }).sort().map((f) => { const s = statSync(join(p.cache, f)); return s.isFile() ? `${f} ${s.mtimeMs}` : f; });
  const before = files();
  assert.equal(openProject(p.dir).state.clips[0].out, 120);
  assert.deepEqual(files(), before, 'only the holder of the lock may write');
  const q = await readProject(p.dir);
  assert.equal(q.version, 2);
  assert.equal(q.state.clips[0].out, 120);
  assert.match(readLog(q).at(-1).ops, /by hand/);
  assert.equal((await readProject(p.dir)).version, 2);
  undo(q, 1);
  assert.equal(q.state.clips[0].out, 90);
  writeFileSync(file, '{ "clips": [');
  assert.throws(() => openProject(p.dir), (e) => /kurgu\.json is not valid JSON/.test(e.message) && !e.message.includes('\n'));
});

test('losing the cache only loses the history', () => {
  const p = fresh();
  edit(p, 'add cekim 1-3');
  rmSync(p.cache, { recursive: true });
  const q = openProject(p.dir);
  assert.equal(q.version, 0);
  assert.equal(q.state.clips.length, 1);
});

test('a project started again after kurgu.json was deleted has no old steps to redo', () => {
  const p = fresh();
  edit(p, 'add cekim 1-3');
  edit(p, 'add cekim 4-5');
  rmSync(join(p.dir, 'kurgu.json'));
  const q = openProject(p.dir, { create: true });
  Object.assign(q.sources, p.sources);
  saveProject(q);
  const again = openProject(p.dir);
  assert.equal(again.version, 0);
  assert.throws(() => redo(again, 1), /nothing to redo/);
  assert.deepEqual(readLog(again), []);
  assert.ok(readdirSync(p.cache).some((f) => /^history-/.test(f)), 'the old steps are kept aside, not lost');
});

test('the project is found from a subfolder; a missing one says how to start', () => {
  const p = fresh();
  mkdirSync(join(p.dir, 'a', 'b'), { recursive: true });
  assert.equal(findProjectDir(join(p.dir, 'a', 'b')), p.dir);
  const empty = mkdtempSync(join(root, 'bos-'));
  assert.equal(findProjectDir(empty), null);
  assert.throws(() => openProject(empty), /no project.*kurgu ingest/);
});

test('eight parallel edits all land', async () => {
  const p = fresh();
  const url = (f) => JSON.stringify(pathToFileURL(join(import.meta.dirname, '..', 'src', f)).href);
  const code = `
    const { openProject, commit, withLock } = await import(${url('project.mjs')});
    const { applyOps } = await import(${url('timeline.mjs')});
    const ctx = { sourceIds: ['cekim'], source: () => ({ kind: 'video', audio: true, frames: (f) => 60 * f }) };
    await withLock(process.argv[1], 'project', () => {
      const p = openProject(process.argv[1]);
      const ops = 'add cekim ' + process.argv[2] + '+1';
      const r = applyOps(p.state, ops, ctx);
      commit(p, r.state, { ops, lines: r.lines });
    });`;
  const codes = await Promise.all(Array.from({ length: 8 }, (_, i) => new Promise((res) => {
    const c = spawn(process.execPath, ['--input-type=module', '-e', code, '--', p.dir, String(i)], { stdio: 'inherit' });
    c.on('close', res);
  })));
  assert.deepEqual(codes, Array(8).fill(0));
  const q = openProject(p.dir);
  assert.equal(q.version, 8);
  assert.deepEqual(q.state.clips.map((c) => c.in / 30).sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(new Set(q.state.clips.map((c) => c.id)).size, 8);
});

// Whoever waits longer after every try misses the short moments in which nobody reads.
test('a file that is hardly ever let go is still replaced', { skip: process.platform !== 'win32' }, async () => {
  const p = fresh();
  const file = join(p.dir, 'tutulan.json');
  writeFileSync(file, '0');
  const holder = spawn(process.execPath, ['-e', `
    const { openSync, closeSync } = require('node:fs');
    const wait = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
    const end = Date.now() + 20_000;
    console.log('on');
    while (Date.now() < end) { try { const f = openSync(process.argv[1], 'r'); wait(400); closeSync(f); } catch {} wait(4); }`, '--', file], { stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    await new Promise((res) => { holder.stdout.once('data', res); });
    for (let i = 1; i <= 3; i++) { writeAtomic(file, String(i)); assert.equal(readFileSync(file, 'utf8'), String(i)); }
  } finally { holder.kill(); }
});
test('reading beside an edit neither undoes it nor invents steps', async () => {
  const p = fresh();
  edit(p, `add cekim ${Array.from({ length: 300 }, (_, i) => `${i % 50}+0.5`).join(' ')}`);
  const over = join(p.dir, 'bitti');
  const head = `
    const { existsSync, writeFileSync } = await import('node:fs');
    const { openProject, readProject, commit, withLock } = await import(${JSON.stringify(pathToFileURL(join(import.meta.dirname, '..', 'src', 'project.mjs')).href)});
    const { applyOps } = await import(${JSON.stringify(pathToFileURL(join(import.meta.dirname, '..', 'src', 'timeline.mjs')).href)});
    const [, dir, over] = process.argv;`;
  const writer = `${head}
    const ctx = { sourceIds: ['cekim'], source: () => ({ kind: 'video', audio: true, frames: (f) => 60 * f }) };
    for (let i = 0; i < 40; i++) await withLock(dir, 'project', () => {
      const p = openProject(dir, { locked: true });
      const r = applyOps(p.state, 'add cekim 1-2', ctx);
      commit(p, r.state, { ops: 'add cekim 1-2', lines: r.lines });
    });
    writeFileSync(over, '');`;
  const reader = `${head}
    const end = Date.now() + 25_000;
    while (!existsSync(over) && Date.now() < end) { await readProject(dir); await new Promise((r) => { setTimeout(r, Math.random() * 6); }); }`;
  const codes = await Promise.all([writer, reader, reader, reader].map((code) => new Promise((res) => {
    spawn(process.execPath, ['--input-type=module', '-e', code, '--', p.dir, over], { stdio: 'inherit' }).on('close', res);
  })));
  assert.deepEqual(codes, [0, 0, 0, 0]);
  const q = await readProject(p.dir);
  assert.deepEqual([q.state.clips.length, q.version, readLog(q).length], [340, 41, 41]);
});

test('a file that another program does not let go of is named, and nothing half written stays', () => {
  const p = fresh();
  const taken = join(p.dir, 'dolu.json');
  mkdirSync(taken); // a folder in its place is as good as a file that is held open
  assert.throws(() => writeAtomic(taken, 'x'), /^Error: cannot write .*dolu\.json: it is open in another program/);
  assert.deepEqual(readdirSync(p.dir).filter((f) => f.endsWith('.tmp')), []);
});

test('the lock stays exclusive while its holders keep dying', async () => {
  const p = fresh();
  const counter = join(p.dir, 'sayaç.txt');
  writeFileSync(counter, '0');
  const code = `
    import { readFileSync, writeFileSync } from 'node:fs';
    const { withLock } = await import(${JSON.stringify(pathToFileURL(join(import.meta.dirname, '..', 'src', 'project.mjs')).href)});
    const [, dir, counter, turns] = process.argv;
    for (let i = 1; i <= Number(turns); i++) {
      await withLock(dir, 'project', async () => {
        const n = Number(readFileSync(counter, 'utf8'));
        await new Promise((r) => { setTimeout(r, 2); });
        writeFileSync(counter, String(n + 1));
        if (i === Number(turns)) process.exit(0); // gone without letting go
      });
    }`;
  const t0 = performance.now();
  await Promise.all(Array.from({ length: 16 }, () => new Promise((res) => {
    spawn(process.execPath, ['--input-type=module', '-e', code, '--', p.dir, counter, '5'], { stdio: 'inherit' }).on('close', res);
  })));
  assert.equal(readFileSync(counter, 'utf8'), '80');
  assert.ok(performance.now() - t0 < 14_000, 'a dead holder must not make others wait');
});

test('a busy lock gives up with one clear line, and frees itself after an error', async () => {
  const p = fresh();
  await assert.rejects(withLock(p.dir, 'project', () => withLock(p.dir, 'project', () => {}, { patience: 200 })), /another kurgu command is still working/);
  await assert.rejects(withLock(p.dir, 'project', () => { throw new Error('içeride'); }), /içeride/);
  assert.equal(await withLock(p.dir, 'project', () => 7), 7);
  await withLock(p.dir, 'project', () => withLock(p.dir, 'preview', () => {}, { patience: 200 }));
});

test('output never lands on a source or on a file kurgu did not make', () => {
  const p = fresh();
  assert.throws(() => safeOutput(p, join(p.dir, 'cekim.mp4'), { force: true }), /source file/);
  if (process.platform === 'win32') assert.throws(() => safeOutput(p, join(p.dir, 'CEKIM.MP4'), { force: true }), /source file/);
  const mine = join(p.dir, 'cikti.mp4');
  assert.equal(safeOutput(p, mine), mine);
  writeFileSync(mine, 'kullanıcının dosyası');
  assert.throws(() => safeOutput(p, mine), /not made by kurgu.*--force/);
  assert.equal(safeOutput(p, mine, { force: true }), mine);
  recordOutput(p, mine);
  assert.equal(safeOutput(p, mine), mine);
  writeFileSync(mine, 'kullanıcı sonradan değiştirdi');
  assert.throws(() => safeOutput(p, mine), /not made by kurgu/);
});

// Windows does not remove what a program still has open; one that was just stopped lets go a moment later.
test('removeFolder waits for a program that still works in the folder', async () => {
  const dir = join(root, 'dolu');
  mkdirSync(join(dir, 'ic'), { recursive: true });
  writeFileSync(join(dir, 'ic', 'x.txt'), 'x');
  const child = spawn(process.execPath, ['-e', 'console.log(1); setTimeout(() => {}, 400)'], { cwd: join(dir, 'ic') });
  const ended = new Promise((r) => { child.on('exit', r); });
  await new Promise((r) => { child.stdout.once('data', r); });
  if (process.platform === 'win32') assert.throws(() => removeFolder(dir, { patience: 0 }), { code: 'EPERM' });
  removeFolder(dir);
  assert.equal(existsSync(dir), false);
  removeFolder(dir);
  await ended;
});

test('replaceFile swaps files in place', () => {
  const p = fresh();
  const a = join(p.dir, 'a.tmp'); const b = join(p.dir, 'b.txt');
  writeFileSync(a, 'yeni'); writeFileSync(b, 'eski');
  replaceFile(a, b);
  assert.equal(readFileSync(b, 'utf8'), 'yeni');
  assert.ok(!existsSync(a));
});

test('which files of the folder are new, told quickly also where there are many', () => {
  const p = fresh();
  const file = (name, text = name) => { writeFileSync(join(p.dir, name), text); return name; };
  const known = Array.from({ length: 120 }, (_, i) => file(`Ş ${i}.mp4`));
  known.forEach((path, i) => { p.sources[`s${i}`] = { ...p.sources.cekim, path }; });
  p.sources.s1.path = 'ş 1.MP4'; // as someone may have written it by hand
  p.sources.s2.path = join(p.dir, known[2]);
  for (const name of ['son.mp4', 'degisen.mp4']) recordOutput(p, join(p.dir, file(name)));
  file('degisen.mp4', 'başka bir şey');
  const others = Array.from({ length: 200 }, (_, i) => file(`yeni ${i}.mp4`));
  const t = performance.now();
  const found = newIn(p, [...known, ...others, 'cekim.mp4', 'son.mp4', 'degisen.mp4']);
  const took = performance.now() - t;
  assert.deepEqual(found.sort(), [...others, 'degisen.mp4', ...(process.platform === 'win32' ? [] : [known[1]])].sort());
  assert.ok(took < 500, `${took} ms`);
});

test('the mark of a timeline tells whether it is the same one', () => {
  const p = fresh();
  edit(p, 'add cekim 1-3');
  const one = markOf(p);
  edit(p, 'add cekim 5-8');
  const two = markOf(p);
  undo(p);
  assert.equal(markOf(p), one);
  assert.equal(edit(p, 'add cekim 7-8'), 2);
  assert.notEqual(markOf(p), two);
  assert.equal(markOf(openProject(p.dir)), markOf(p));
});

test('a folder whose path is too long for ffmpeg is told at once', { skip: process.platform !== 'win32' }, () => {
  const long = (n) => join(root, 'u'.repeat(100), 'v'.repeat(n - root.length - 102));
  assert.equal(long(236).length, 236);
  mkdirSync(long(236), { recursive: true });
  assert.throws(() => openProject(long(236), { create: true }), /too long/);
  assert.ok(!existsSync(join(long(236), '.kurgu')));
  mkdirSync(long(235), { recursive: true });
  openProject(long(235), { create: true });
});
