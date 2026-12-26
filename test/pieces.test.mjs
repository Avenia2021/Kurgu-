// Drawings with settings, and drawings that are drawn within others.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFileSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { findBrowser, runCode } from '../src/closed.mjs';
import { drawings, knobsNow, like, look, make, picture, setKnobs, swap, swapSeen, write } from '../src/drawing.mjs';
import { edit } from '../src/edit.mjs';
import { UserError } from '../src/errors.mjs';
import { ffmpegNow } from '../src/ff.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { guideText } from '../src/app/guides.mjs';
import { openProject } from '../src/project.mjs';
import { tempDir } from './helpers.mjs';

const skip = !findBrowser() && 'no Edge or Chrome';
const refused = (work, like) => assert.rejects(work, (e) => (e instanceof UserError && like.test(e.message)) || assert.fail(e.stack));
const near = (a, b, by = 6) => assert.ok(a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= by), `${a} is not ${b}`);
const dot = (dir, file, at, x, y) => [...ffmpegNow(['-i', join(dir, file), '-vf', `select=eq(n\\,${at}),scale=in_color_matrix=bt709:in_range=tv:out_range=pc,format=rgba,crop=1:1:${x}:${y}:exact=1`, '-frames:v', '1', '-f', 'rawvideo', '-'])];
const project = async (...names) => { const dir = tempDir(names); for (const n of names) await ingestFile(dir, join(dir, n)); await edit(dir, 'canvas 320x180'); return dir; };
const state = (dir, name) => drawings(openProject(dir)).find((d) => d.name === name)?.state;

// A block that is as high as its picture; from second 1 on its lower half is black.
const BLOCK = `export const film = { seconds: 2, clear: true, size: [40, 80] };
export const knobs = { ten: '#c83214', dolu: true, boy: [1, 0.2, 1] };
export function draw(x, t, k) { if (!k.knobs.dolu) return; x.fillStyle = k.knobs.ten; x.fillRect(0, k.h * (1 - k.knobs.boy), k.w, k.h * k.knobs.boy); if (t >= 1) { x.fillStyle = '#000000'; x.fillRect(0, k.h / 2, k.w, k.h / 2); } }`;
const SCENE = `export const film = { seconds: 2 };
export const uses = { adam: 'blok piece' };
export function draw(x, t, k) { x.fillStyle = '#ffffff'; x.fillRect(0, 0, k.w, k.h); k.piece('adam', { t: t + 0.5, x: 0.25, y: 1, h: 0.5 }); k.piece('adam', { t: 0, x: 0.75, y: 1, h: 0.5, knobs: { ten: '#1432c8' } }); }`;

describe('a drawing with knobs', { concurrency: 3, skip }, () => {
  test('is drawn as they are set, says how they stand, and is made anew when they change', async () => {
    const dir = await project('say.mp4');
    await write(dir, 'blok', BLOCK);
    assert.match((await look(dir, 'blok', { times: ['0'] })).lines.join('\n'), /knobs: ten=#c83214 {2}dolu=true {2}boy=1 \(0\.2 to 1\)/);
    await make(dir, 'blok');
    assert.equal(state(dir, 'blok'), 'made');
    const before = readFileSync(join(dir, 'cizim', 'blok.js'), 'utf8');
    await setKnobs(dir, 'blok', { ten: '#1432C8' });
    assert.equal(state(dir, 'blok'), 'changed');
    assert.equal(readFileSync(join(dir, 'cizim', 'blok.js'), 'utf8'), before);
    await make(dir, 'blok');
    assert.equal(state(dir, 'blok'), 'made');
    near(dot(dir, 'cizim/blok.mov', 3, 10, 10), [20, 50, 200, 255]);
    // Back to what the code says: that is another picture again.
    await setKnobs(dir, 'blok', { ten: '#c83214' });
    assert.equal(state(dir, 'blok'), 'changed');
    assert.equal(JSON.parse(readFileSync(openProject(dir).at('drawn.json'), 'utf8')).blok.knobs.ten, undefined);
    await refused(() => setKnobs(dir, 'blok', { ten: 'red' }), /colour/);
    await refused(() => setKnobs(dir, 'blok', { kol: 1 }), /no knob "kol"/);
  });

  test('keeps what was set when its code changes elsewhere, also through a change that was refused, and in another shape', async () => {
    const dir = await project('say.mp4');
    await write(dir, 'blok', BLOCK);
    await setKnobs(dir, 'blok', { ten: '#1432c8', boy: 0.5 });
    const now = (name = 'blok') => Object.fromEntries(knobsNow(openProject(dir), name).map((k) => [k.name, k.now]));
    await swap(dir, 'blok', 'seconds: 2', 'seconds: 1.5');
    assert.deepEqual(now(), { ten: '#1432c8', dolu: true, boy: 0.5 });
    await refused(() => swapSeen(dir, 'blok', ["ten: '#c83214', dolu: true", "ten: '#00ff00', dolu: yok"], () => look(dir, 'blok')), /not kept/);
    assert.deepEqual(now(), { ten: '#1432c8', dolu: true, boy: 0.5 });
    await like(dir, 'blok_dik', 'blok', '100x100');
    assert.deepEqual(now('blok_dik'), { ten: '#1432c8', dolu: true, boy: 0.5 });
    // Who writes another colour into the code wants to see that one.
    await swap(dir, 'blok', '#c83214', '#00ff00');
    assert.deepEqual(now(), { ten: '#00ff00', dolu: true, boy: 0.5 });
  });

  test('can be seen with other values before anything is kept', async () => {
    const dir = await project('say.mp4');
    await write(dir, 'blok', BLOCK);
    const p = await picture(dir, 'blok', { set: { ten: '#1432c8' }, most: 40 });
    assert.deepEqual([p.w, p.h, [...p.data.subarray(0, 4)]], [20, 40, [20, 50, 200, 255]]);
    assert.equal(knobsNow(openProject(dir), 'blok')[0].now, '#c83214');
    await write(dir, 'ses', 'export const film = { seconds: 1 };\nexport function sound() {}');
    assert.equal(await picture(dir, 'ses'), null);
  });

  test('has only knobs that stand plainly in the code', async () => {
    const dir = await project('say.mp4');
    const end = 'export const film = { seconds: 1 };\nexport function draw() {}';
    await write(dir, 'a', `const knobs = { ten: 1 }; export { knobs };\n${end}`);
    await refused(() => look(dir, 'a'), /knobs has to be written out/);
    await write(dir, 'b', `export const knobs = { ten: Math.random() };\n${end}`);
    await refused(() => look(dir, 'b'), /plain values/);
    // The list of all drawings does not break over it.
    assert.deepEqual(drawings(openProject(dir)).map((d) => d.state), ['not made', 'not made']);
  });

  test('is set from the command line', async () => {
    const dir = await project('say.mp4');
    await write(dir, 'blok', BLOCK);
    const run = (...args) => new Promise((done) => { execFile(process.execPath, [join(import.meta.dirname, '..', 'bin', 'kurgu.mjs'), ...args], { cwd: dir, windowsHide: true, encoding: 'utf8' }, (e, out, err) => done({ code: e?.code ?? 0, out, err })); });
    const said = await run('draw', 'blok', 'set', 'ten=#1432c8', 'boy=0.5');
    assert.equal(said.code, 0, said.err);
    assert.match(said.out, /knobs: ten=#1432c8 \[the code says #c83214\].*boy=0\.5[\s\S]*\.jpg/);
    assert.match((await run('draw', 'blok')).out, /ten=#1432c8/);
    assert.match((await run('draw', 'blok', 'set', 'boy=5')).err, /from 0\.2 to 1/);
    assert.match((await run('draw', 'blok', 'set')).err, /what to set/);
  });
});

describe('a piece in a scene', { concurrency: 3, skip }, () => {
  test('is drawn at the time, the place, the size and with the knobs the scene wants', async () => {
    const dir = await project('say.mp4');
    await write(dir, 'blok', BLOCK);
    await write(dir, 'sahne', SCENE);
    await make(dir, 'sahne');
    // 90 high and 45 wide, on the ground.
    const at = (f, x, y) => dot(dir, 'cizim/sahne.mp4', f, x, y);
    near(at(3, 80, 100), [200, 50, 20, 255]);
    near(at(3, 80, 170), [200, 50, 20, 255]);
    near(at(3, 240, 170), [20, 50, 200, 255]);
    for (const [x, y] of [[80, 80], [50, 150], [110, 150], [160, 150]]) near(at(3, x, y), [255, 255, 255, 255]);
    // It goes by the time it was given: half a second ahead of the scene.
    near(at(20, 80, 170), [0, 0, 0, 255]);
    near(at(20, 80, 100), [200, 50, 20, 255]);
    near(at(20, 240, 170), [20, 50, 200, 255]);
  });

  test('makes the scene old when its code, its knobs or what is in it change', async () => {
    const dir = await project('say.mp4');
    await write(dir, 'nokta', BLOCK);
    await write(dir, 'blok', `export const film = { seconds: 1, size: [40, 80] };\nexport const uses = { ic: 'nokta' };\nexport function draw(x, t, k) { k.piece('ic', { x: 0.5, y: 1, h: 2 }); }`);
    await write(dir, 'sahne', SCENE.replace(", knobs: { ten: '#1432c8' }", ''));
    await make(dir, 'sahne');
    assert.equal(state(dir, 'sahne'), 'made');
    near(dot(dir, 'cizim/sahne.mp4', 3, 80, 100), [200, 50, 20, 255]);
    await setKnobs(dir, 'nokta', { ten: '#1432c8' });
    assert.equal(state(dir, 'sahne'), 'changed');
    await make(dir, 'sahne');
    near(dot(dir, 'cizim/sahne.mp4', 3, 80, 100), [20, 50, 200, 255]);
    assert.equal(state(dir, 'sahne'), 'made');
    await swap(dir, 'blok', 'h: 2', 'h: 1');
    assert.equal(state(dir, 'sahne'), 'changed');
    // Whoever makes the piece is told of the scene.
    assert.match((await make(dir, 'blok')).lines.join('\n'), /sahne shows it as it was before: kurgu draw sahne make/);
  });

  test('may prepare itself for every set of knobs, but not for endlessly many', async () => {
    const dir = await project('say.mp4');
    const slow = "let own; export async function setup(k) { await null; own = k.knobs.ten; }\nexport function draw(x, t, k) { x.fillStyle = own; x.fillRect(0, 0, k.w, k.h); }";
    await write(dir, 'blok', BLOCK.replace(/export function draw[\s\S]*/, slow));
    await write(dir, 'sahne', SCENE);
    const { data, w } = await picture(dir, 'sahne', { most: 320 });
    const at = (x, y) => [...data.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)];
    near(at(80, 170), [200, 50, 20, 255]);
    near(at(240, 170), [20, 50, 200, 255]);
    await write(dir, 'cok', SCENE.replace(/k\.piece\('adam'.*/, "for (let i = 0; i < 40; i++) k.piece('adam', { knobs: { boy: 0.2 + i / 100 } }); }"));
    await refused(() => look(dir, 'cok', { times: ['0'] }), /more than 24 different sets/);
  });

  test('never goes round in a circle, and every mistake is told with whose it is', async () => {
    const dir = await project('say.mp4', 'foto.jpg');
    const film = 'export const film = { seconds: 1 };\n';
    await write(dir, 'a', `${film}export const uses = { b: 'b piece' };\nexport function draw(x, t, k) { k.piece('b'); }`);
    await write(dir, 'b', `${film}export const uses = { a: 'a piece' };\nexport function draw(x, t, k) { k.piece('a'); }`);
    await refused(() => look(dir, 'a'), /"a" would be drawn within itself \(a > b > a\)/);
    await write(dir, 'kendi', `${film}export const uses = { b: 'kendi' };\nexport function draw() {}`);
    await refused(() => look(dir, 'kendi'), /kendi > kendi/);
    const wrong = async (piece, call, like) => { await write(dir, 'blok', piece); await write(dir, 'sahne', SCENE.replace(/k\.piece\('adam'.*/, `${call} }`)); await refused(() => look(dir, 'sahne', { times: ['0'] }), like); };
    await wrong(BLOCK, "k.piece('kim')", /uses names no drawing "kim"/);
    await wrong(BLOCK, "k.piece('adam', { x: 960 })", /parts of the frame/);
    await wrong(BLOCK, "k.piece('adam', { knobs: { kol: 1 } })", /"blok" has no knob "kol" \(ten, dolu, boy\)/);
    await wrong(BLOCK, "k.piece('adam', { knobs: { boy: 'x' } })", /knob "boy" cannot be x/);
    await wrong(`${film}export function draw(x) {\n  nothere();\n}`, "k.piece('adam')", /the code of "blok" went wrong in line 3: nothere is not defined/);
    await wrong(`${film}export function draw(x) {{`, "k.piece('adam')", /the code of "blok" is not right/);
    await wrong(`${film}export async function draw() {}`, "k.piece('adam')", /async draw/);
    await wrong(`${film}export const uses = { f: 'fo' + 'to' };\nexport function draw() {}`, "k.piece('adam')", /plain values/);
    await write(dir, 'yok', SCENE.replace('blok piece', 'nerede piece'));
    await refused(() => look(dir, 'yok'), /no drawing "nerede"/);
  });

  test('has the photos it uses itself, and is not what the scene uses', async () => {
    const dir = await project('say.mp4', 'foto.jpg');
    await write(dir, 'blok', "export const film = { seconds: 1, size: [100, 100] };\nexport const uses = { f: 'foto' };\nexport function draw(x, t, k) { x.drawImage(k.uses.f, 0, 0, 100, 100); if (k.uses.gizli) throw new Error('too much'); }");
    await write(dir, 'sahne', "export const film = { seconds: 1, clear: true };\nexport const uses = { adam: 'blok', gizli: 'say 1' };\nexport function draw(x, t, k) { k.piece(x, 'adam', { x: 0.5, y: 1, h: 1, turn: -1 }); if (k.uses.adam || !k.uses.gizli) throw new Error('mixed up'); }");
    await make(dir, 'sahne');
    assert.equal(dot(dir, 'cizim/sahne.mov', 1, 160, 90)[3], 255);
    assert.equal(dot(dir, 'cizim/sahne.mov', 1, 20, 90)[3], 0);
    await edit(dir, 'photo foto light=-60');
    assert.equal(state(dir, 'sahne'), 'changed');
  });
});

// A piece is one more code of somebody else.
test('a piece reaches nothing either', { skip }, async () => {
  const hits = [];
  const other = createServer((q, r) => { hits.push(q.url); r.setHeader('access-control-allow-origin', '*'); r.end('export default 1'); }).listen(0, '127.0.0.1');
  await new Promise((r) => { other.once('listening', r); });
  const there = `127.0.0.1:${other.address().port}`;
  const ways = {
    fetch: `await fetch('http://${there}/fetch', { mode: 'no-cors' })`, load: `await import('http://${there}/load')`, file: "await fetch('file:///C:/Windows/win.ini')", node: "await import('node:fs')",
    socket: `await new Promise((ok, no) => { const w = new WebSocket('ws://${there}/socket'); w.onopen = ok; w.onerror = () => no(new Error('no')); })`,
    // Neither kurgu's own doors, nor its page, nor other workers.
    door: "await fetch(import.meta.url.replace(/piece0.*/, 'wrong'), { method: 'POST', body: '{}' })", page: "if (typeof document === 'undefined' || !parent.document) throw new Error('no')", worker: "new Worker(import.meta.url, { type: 'module' })", disk: "await caches.open('x')",
  };
  const code = `export const film = { seconds: 1 };
const ways = { ${Object.entries(ways).map(([n, c]) => `${n}: async () => { ${c} }`).join(', ')} };
export async function setup() { const out = []; await Promise.all(Object.entries(ways).map(async ([n, f]) => { try { await Promise.race([f(), new Promise((_, no) => setTimeout(() => no(new Error('late')), 1500))]); out.push(n); } catch {} })); if (out.length) throw new Error('it reached ' + out); }
export function draw(x) { x.fillStyle = '#ff0000'; x.fillRect(0, 0, 999, 999); }`;
  // Both where pictures are drawn and where the sound is made.
  const scene = "export const film = { seconds: 1 };\nexport const uses = { a: 'a piece' };\nexport function setup(k) { k.piece('a'); }\nexport function draw(x, t, k) { k.piece('a', { x: 0.5, y: 1, h: 1 }); }\nexport function sound() {}";
  let seen = null;
  await runCode({ code: scene, size: [64, 36], fps: 10, frames: [0], uses: async () => ({ a: { kind: 'piece', piece: { name: 'a', code, size: [64, 36], fixed: false, knobs: {}, wants: '[]', uses: {} } } }), each: async (_, data) => { seen = [...data.subarray(0, 4)]; } });
  assert.deepEqual(seen, [255, 0, 0, 255]);
  await new Promise((r) => { setTimeout(r, 300); });
  assert.deepEqual(hits, []);
  other.close();
});

// What the AIs are shown is copied more than any rule is followed, so it has to run as it stands.
test('the example of the guide is a piece and a scene that takes it', { skip }, async () => {
  const guide = guideText('maker', { way: 'closed' });
  const codes = [...guide.matchAll(/kurgu draw (\w+) '\.\.\.'`, [^\n]*\n```js\n([\s\S]*?)```/g)].map(([, name, code]) => ({ name, code }));
  assert.deepEqual(codes.map((c) => c.name), ['caydanlik', 'mutfak']);
  const dir = await project('say.mp4');
  if (process.env.EXAMPLE_SHOT) await edit(dir, 'canvas 1280x720');
  for (const { name, code } of codes) await write(dir, name, code);
  assert.deepEqual(knobsNow(openProject(dir), 'caydanlik').map((k) => k.kind), ['colour', 'number', 'switch']);
  const files = [];
  for (const { name } of codes) files.push((await look(dir, name, { times: ['0.3', '1.6', '2.4', '3.1'] })).lines.find((l) => /\.jpg$/.test(l)));
  if (process.env.EXAMPLE_SHOT) files.forEach((f, i) => copyFileSync(f, `${process.env.EXAMPLE_SHOT}${i}.jpg`));
});
