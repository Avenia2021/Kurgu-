// Scenes and music that are written as code, and become sources of the project.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { findBrowser } from '../src/closed.mjs';
import { drawings, formatDrawings, like, look, make, swap, withoutSound, write } from '../src/drawing.mjs';
import { edit } from '../src/edit.mjs';
import { UserError } from '../src/errors.mjs';
import { ffmpegNow } from '../src/ff.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { toContent } from '../src/app/tool.mjs';
import { unknown } from '../src/studio.mjs';
import { tidy } from '../src/cache.mjs';
import { openProject } from '../src/project.mjs';
import { removeSource } from '../src/remove.mjs';
import { review } from '../src/review.mjs';
import { tempDir } from './helpers.mjs';

const ROOT = join(import.meta.dirname, '..');

const skip = !findBrowser() && 'no Edge or Chrome';
const RED = 'export const film = { seconds: 1 };\nexport function draw(x, t, k) { x.fillStyle = "#c83214"; x.fillRect(0, 0, k.w, k.h); }';
const dot = (dir, file, at, x, y) => [...ffmpegNow(['-i', join(dir, file), '-vf', `select=eq(n\\,${at}),scale=in_color_matrix=bt709:in_range=tv:out_range=pc,format=rgba,crop=1:1:${x}:${y}:exact=1`, '-frames:v', '1', '-f', 'rawvideo', '-'])];
const near = (a, b, by = 4) => assert.ok(a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= by), `${a} is not ${b}`);
const refused = (work, like) => assert.rejects(work, (e) => (e instanceof UserError && like.test(e.message)) || assert.fail(e.stack));
const project = async (...names) => { const dir = tempDir(names); for (const n of names) await ingestFile(dir, join(dir, n)); return dir; };

describe('a drawing', { concurrency: 3, skip }, () => {
  test('becomes a source with the right colours, length and place', async () => {
    const dir = await project('say.mp4');
    await edit(dir, 'canvas 320x180');
    await write(dir, 'sahne', RED);
    // In the window Claude sees the picture itself.
    const seen = toContent({ code: 0, lines: (await look(dir, 'sahne', { times: [0, 0.5] })).lines }, dir);
    assert.deepEqual(seen.content.map((c) => c.type), ['image', 'text']);
    assert.equal(drawings(openProject(dir))[0].state, 'not made');
    const r = await make(dir, 'sahne');
    assert.match(r.lines.join('\n'), /sahne {2}1\.00s {2}320x180/);
    const p = openProject(dir);
    assert.deepEqual([p.sources.sahne.path, p.sources.sahne.dur, p.sources.sahne.w, p.sources.sahne.fps], ['cizim/sahne.mp4', 1, 320, p.state.canvas.fps]);
    near(dot(dir, 'cizim/sahne.mp4', 3, 100, 100), [200, 50, 20, 255]);
    await edit(dir, 'add sahne 0-1');
    // It is nothing that was filmed, so nobody has to get to know it.
    assert.deepEqual(unknown(p, {}), ['say']);
  });

  test('is made for another shape too, and the first stays as it is', async () => {
    const dir = await project('say.mp4');
    await edit(dir, 'canvas 320x180');
    await write(dir, 'sahne', RED);
    await make(dir, 'sahne');
    await like(dir, 'sahne_dik', 'sahne', '180x320');
    assert.match((await look(dir, 'sahne_dik', { times: [0] })).lines[0], /180x320/);
    await make(dir, 'sahne_dik');
    // Another change of the first is taken over by saying it once more; the size stays.
    await swap(dir, 'sahne', '#c83214', '#1432c8');
    await like(dir, 'sahne_dik', 'sahne');
    assert.deepEqual(drawings(openProject(dir)).map((d) => [d.name, d.state]), [['sahne', 'changed'], ['sahne_dik', 'changed']]);
    await make(dir, 'sahne_dik');
    near(dot(dir, 'cizim/sahne_dik.mp4', 3, 100, 100), [20, 50, 200, 255]);
    near(dot(dir, 'cizim/sahne.mp4', 3, 100, 100), [200, 50, 20, 255]);
    const { sources } = openProject(dir);
    assert.deepEqual([sources.sahne.w, sources.sahne.h, sources.sahne_dik.w, sources.sahne_dik.h], [320, 180, 180, 320]);
    // A size that the code itself has gives way, too.
    await write(dir, 'kare', RED.replace('seconds: 1', 'seconds: 1, size: [100, 100]'));
    await like(dir, 'kare_en', 'kare', '200x100');
    assert.match((await look(dir, 'kare_en', { times: [0] })).lines[0], /200x100/);
    await refused(() => like(dir, 'x', 'yok', '100x100'), /no drawing "yok"/);
    await refused(() => like(dir, 'x', 'sahne', 'dik'), /size/);
    await refused(() => like(dir, 'sahne', 'sahne', '100x100'), /another name/);
  });

  test('that is changed is made anew under its clips', async () => {
    const dir = await project('say.mp4');
    await edit(dir, 'canvas 320x180');
    await write(dir, 'sahne', RED);
    await make(dir, 'sahne');
    await edit(dir, "add sahne 0.2-0.8; add say 0-1; text 'Merhaba' 0-1");
    await swap(dir, 'sahne', '#c83214', '#1432c8');
    await refused(() => swap(dir, 'sahne', '#c83214', 'x'), /is not in the code/);
    await refused(() => swap(dir, 'sahne', 'k', 'x'), /times in the code/);
    assert.equal(drawings(openProject(dir))[0].state, 'changed');
    assert.match(formatDrawings(openProject(dir)).join('\n'), /sahne.*changed since it was made/);
    await make(dir, 'sahne');
    near(dot(dir, 'cizim/sahne.mp4', 3, 100, 100), [20, 50, 200, 255]);
    const p = openProject(dir);
    assert.deepEqual(p.state.clips.map((c) => [c.src, c.out - c.in]), [['sahne', Math.round(0.6 * p.state.canvas.fps)], ['say', p.state.canvas.fps]]);
    // The same once more is no work.
    assert.match((await make(dir, 'sahne')).lines.join('\n'), /made already/);
  });

  // Every correction of a sound drew all the pictures once more.
  test('of which only the sound was changed keeps its pictures', async () => {
    const dir = await project('say.mp4');
    await edit(dir, 'canvas 320x180');
    const says = async () => (await make(dir, 'sahne')).lines.join('\n');
    await write(dir, 'sahne', `${RED}\nexport function sound(a, k) { /* } */ k.sfx(a, 'thud', 0.1, 0.5); }`);
    assert.doesNotMatch(await says(), /only the sound/);
    const loud = async () => { const r = await ffmpegNow(['-i', join(dir, 'cizim', 'sahne.mp4'), '-map', '0:a', '-af', 'atrim=0.6:0.9', '-f', 'f32le', '-'], { what: 'x' }); const v = new Float32Array(r.buffer.slice(r.byteOffset, r.byteOffset + (r.length & ~3))); return Math.max(...v.map(Math.abs)); };
    const before = await loud();
    await swap(dir, 'sahne', "'thud', 0.1", "'thud', 0.6");
    assert.match(await says(), /only the sound/);
    assert.ok(await loud() > before + 0.05, 'it is heard later now');
    near(dot(dir, 'cizim/sahne.mp4', 3, 100, 100), [200, 50, 20, 255]);
    assert.match(await says(), /made already/);
    await swap(dir, 'sahne', '#c83214', '#1432c8');
    assert.doesNotMatch(await says(), /only the sound/);
    near(dot(dir, 'cizim/sahne.mp4', 3, 100, 100), [20, 50, 200, 255]);
  });
  test('is known without its sound, and only where that is certain', () => {
    const draw = 'export function draw(x, t, k) { x.fillText("}", 0, 0); }';
    const sound = 'export async function sound(a, k) { const s = `}${"{"}`; if (/[}]/.test(s)) { k.bed(a, "room"); } }';
    assert.equal(withoutSound(`${sound}\n${draw}`), `\n${draw}`);
    assert.equal(withoutSound(`${draw}\n${sound}\nconst u = 1;`), `${draw}\n\nconst u = 1;`);
    for (const none of [draw, `${draw}\nexport const sound = (a) => {};`, `${sound}\nexport function draw(x) { sound(x); }`, `${draw}\nexport function sound(a) { {`]) assert.equal(withoutSound(none), null);
  });

  test('can be see-through, have a size of its own, use photos and sounds of the project, and be music alone', async () => {
    const dir = await project('say.mp4', 'foto.jpg', 'muzik.mp3');
    await write(dir, 'ust', 'export const film = { seconds: 0.5, clear: true, size: [200, 100] };\nexport const uses = { f: "foto", kare: "say 1", s: "muzik 0-0.5 sound" };\nexport function draw(x, t, k) { x.drawImage(k.uses.f, 0, 0, 50, 50); x.drawImage(k.uses.kare, 100, 0, 50, 50); }\nexport function sound(a, k) { const s = a.createBufferSource(); s.buffer = k.uses.s; s.connect(a.destination); s.start(); }');
    await make(dir, 'ust');
    const p = openProject(dir);
    assert.deepEqual([p.sources.ust.path, p.sources.ust.w, p.sources.ust.audio], ['cizim/ust.mov', 200, true]);
    assert.equal(dot(dir, 'cizim/ust.mov', 2, 80, 80)[3], 0);
    assert.equal(dot(dir, 'cizim/ust.mov', 2, 20, 20)[3], 255);
    await write(dir, 'melodi', 'export const film = { seconds: 2 };\nexport function sound(a) { const o = a.createOscillator(); const g = a.createGain(); g.gain.value = 4; o.connect(g); g.connect(a.destination); o.start(); }');
    const r = await make(dir, 'melodi');
    assert.match(r.lines.join('\n'), /too loud.*taken down/);
    assert.deepEqual([openProject(dir).sources.melodi.path, openProject(dir).sources.melodi.kind], ['cizim/melodi.wav', 'audio']);
    await edit(dir, 'add say 0-2; music melodi');
    await write(dir, 'yok', 'export const film = { seconds: 1 };\nexport const uses = { f: "nerede" };\nexport function draw() {}');
    await refused(() => make(dir, 'yok'), /nerede/);
  });

  // Five seconds of a real one with fine grain over it took up a gigabyte.
  test('that is see-through and has grain is not huge, and loses nothing', async () => {
    const dir = await project('say.mp4');
    await edit(dir, 'canvas 320x180');
    await write(dir, 'gren', `export const film = { seconds: 1, clear: true };
let tile;
export function setup(k) {
  tile = new OffscreenCanvas(64, 64);
  const g = tile.getContext('2d'), d = g.createImageData(64, 64);
  for (let i = 0; i < 4096; i++) d.data.set([k.rnd(i) * 255, k.rnd(i + 5000) * 255, k.rnd(i + 9000) * 255, 128], i * 4);
  g.putImageData(d, 0, 0);
}
export function draw(x, t, k) {
  const n = Math.round(t * 30) * 7 % 64;
  x.translate(-n, 0); x.fillStyle = x.createPattern(tile, 'repeat'); x.fillRect(0, 0, k.w + 64, k.h); x.translate(n, 0);
  x.fillStyle = '#c83214'; x.fillRect(Math.round(t * 100), 20, 60, 60); }`);
    await make(dir, 'gren');
    const file = join(dir, 'cizim', 'gren.mov');
    const pixels = ffmpegNow(['-i', file, '-pix_fmt', 'rgba', '-f', 'rawvideo', '-']);
    assert.equal(pixels.length, 320 * 180 * 4 * 30);
    assert.ok(statSync(file).size < pixels.length / 4, `${statSync(file).size} bytes for ${pixels.length} of pictures`);
    const at = (f, x, y) => [...pixels.subarray((f * 320 * 180 + y * 320 + x) * 4).subarray(0, 4)];
    assert.deepEqual(at(0, 30, 40), [200, 50, 20, 255]);
    assert.deepEqual(at(0, 200, 100), at(1, 200 - 7, 100));
    assert.equal(at(0, 200, 100)[3], 128);
  });
  test('never takes the place of anything that is not a drawing', async () => {
    const dir = await project('say.mp4');
    await refused(() => write(dir, 'say', RED), /"say" is/);
    for (const name of ['../x', 'a b', 'a/b', '1a', '', 'con']) await refused(() => write(dir, name, RED), /name/);
    await write(dir, 'sahne', RED);
    writeFileSync(join(dir, 'cizim', 'sahne.mp4'), 'mine');
    await refused(() => make(dir, 'sahne'), /not made by kurgu/);
    assert.equal(readFileSync(join(dir, 'cizim', 'sahne.mp4'), 'utf8'), 'mine');
    writeFileSync(join(dir, 'cizim', 'elle.js'), 'mine');
    await refused(() => write(dir, 'elle', RED), /not written by kurgu/);
    await refused(() => make(dir, 'olmayan'), /no drawing "olmayan"/);
    assert.equal(existsSync(join(dir, 'cizim', 'olmayan.js')), false);
  });
});

describe('a drawing that is in use', { concurrency: 3, skip }, () => {
  const SMALL = 'export const film = { seconds: 0.4 };\nexport function draw(x, t, k) { x.fillStyle = "#c83214"; x.fillRect(0, 0, k.w, k.h); }';
  const state = (dir, name) => drawings(openProject(dir)).find((d) => d.name === name).state;

  test('is listed whether it is made or not', async () => {
    const dir = await project('say.mp4');
    await write(dir, 'sahne', SMALL);
    assert.match(formatDrawings(openProject(dir)).join('\n'), /^sahne {2}not made yet: kurgu draw sahne make$/);
  });

  // What the whole drawing would be thrown away for in the end is said before it begins.
  test('has a name that can be a source, or is refused at once', async () => {
    const dir = await project('say.mp4');
    await refused(() => write(dir, 'start', SMALL), /"start" is a word of kurgu/);
    for (const name of ['kagit_masal_orman_sahnesi_dik', 'c1', 'Say', 'constructor']) await refused(() => write(dir, name, SMALL), /name/);
    assert.equal(existsSync(join(dir, 'cizim')) && readdirSync(join(dir, 'cizim')).length > 0, false);
    await write(dir, 'Sahne', SMALL);
    assert.deepEqual(readdirSync(join(dir, 'cizim')), ['sahne.js']);
    assert.match((await look(dir, 'SAHNE', { times: [0] })).lines[0], /^sahne /);
    await make(dir, 'Sahne');
    assert.equal(state(dir, 'sahne'), 'made');
  });

  test('is made anew when it was taken out of the project', async () => {
    const dir = await project('say.mp4');
    await write(dir, 'sahne', SMALL);
    await make(dir, 'sahne');
    await removeSource(dir, 'sahne');
    assert.equal(openProject(dir).sources.sahne, undefined);
    await swap(dir, 'sahne', '#c83214', '#1432c8');
    await make(dir, 'sahne');
    near(dot(dir, 'cizim/sahne.mp4', 3, 100, 100), [20, 50, 200, 255]);
    assert.equal(openProject(dir).sources.sahne.path, 'cizim/sahne.mp4');
  });

  test('is made anew when the canvas or a photo in it has changed, and only then', async () => {
    const dir = await project('say.mp4', 'foto.jpg');
    await edit(dir, 'canvas 320x180');
    // The word size alone says nothing about the size of the film.
    await write(dir, 'sahne', `${SMALL.replace('x.fillRect', 'const dots = { size: 3 }; x.fillRect')}\nexport const uses = { f: 'foto' };`);
    await make(dir, 'sahne');
    assert.equal(state(dir, 'sahne'), 'made');
    await edit(dir, 'photo foto light=-60');
    assert.equal(state(dir, 'sahne'), 'changed');
    assert.doesNotMatch((await make(dir, 'sahne')).lines.join('\n'), /made already/);
    assert.equal(state(dir, 'sahne'), 'made');
    await edit(dir, 'canvas 180x320');
    assert.equal(state(dir, 'sahne'), 'changed');
    await make(dir, 'sahne');
    assert.equal(openProject(dir).sources.sahne.w, 180);
    await write(dir, 'kare', SMALL.replace('seconds: 0.4', 'seconds: 0.4, size: [100, 100]'));
    await make(dir, 'kare');
    await edit(dir, 'canvas 320x180');
    assert.equal(state(dir, 'kare'), 'made');
    // Another photo in the place of the first.
    ffmpegNow(['-f', 'lavfi', '-i', 'color=c=blue:s=64x64', '-frames:v', '1', '-y', join(dir, 'foto.jpg')]);
    assert.equal(state(dir, 'sahne'), 'changed');
  });

  test('forgets none of many that are written at once, and nothing that somebody changed by hand', async () => {
    const dir = await project('say.mp4');
    const names = Array.from({ length: 24 }, (_, i) => `sahne${i}`);
    await Promise.all(names.map((n) => write(dir, n, SMALL)));
    assert.equal(Object.keys(JSON.parse(readFileSync(openProject(dir).at('drawn.json'), 'utf8'))).length, 24);
    const file = join(dir, 'cizim', 'sahne0.js');
    const mine = SMALL.replace('#c83214', '#0a0b0c');
    writeFileSync(file, mine);
    await refused(() => write(dir, 'sahne0', SMALL), /changed.*not by kurgu/);
    assert.equal(readFileSync(file, 'utf8'), mine);
    // The same words, or a change of a part of them, lose nothing.
    await write(dir, 'sahne0', mine);
    writeFileSync(file, `${mine}\n`);
    await swap(dir, 'sahne0', '#0a0b0c', '#111111');
    assert.match(readFileSync(file, 'utf8'), /#111111/);
    // Several changes at once are all made.
    const parts = Array.from({ length: 6 }, (_, i) => i);
    await write(dir, 'cok', `${SMALL}\n// ${parts.map((i) => `old${i}`).join(' ')}`);
    await Promise.all(parts.map((i) => swap(dir, 'cok', `old${i}`, `new${i}`)));
    assert.match(readFileSync(join(dir, 'cizim', 'cok.js'), 'utf8'), /new0 new1 new2 new3 new4 new5/);
  });

  // Somebody may put a file there; it is listed under the name it can be made with, or not at all.
  test('that was put there by hand is listed by the name it has', async () => {
    const dir = await project('say.mp4');
    await write(dir, 'sahne', SMALL);
    writeFileSync(join(dir, 'cizim', 'Elle.js'), SMALL);
    writeFileSync(join(dir, 'cizim', 'bu_ad_bir_kaynak_icin_fazla_uzun.js'), SMALL);
    await make(dir, 'elle');
    assert.deepEqual(drawings(openProject(dir)).map((d) => [d.name, d.state]), [['elle', 'made'], ['sahne', 'not made']]);
  });

  test('keeps its film when the new one would not fit where it is used', async () => {
    const dir = await project('say.mp4');
    await write(dir, 'sahne', SMALL);
    await make(dir, 'sahne');
    await edit(dir, 'add sahne 0-0.4');
    await write(dir, 'sahne', 'export const film = { seconds: 1 };\nexport function sound() {}');
    const before = readFileSync(join(dir, 'cizim', 'sahne.mp4'));
    await refused(() => make(dir, 'sahne'), /no picture any more, but c1/);
    assert.ok(before.equals(readFileSync(join(dir, 'cizim', 'sahne.mp4'))));
    // Also where only something made of it is shown.
    await edit(dir, 'reverse c1');
    await refused(() => make(dir, 'sahne'), /no picture any more, but c1/);
    assert.ok(before.equals(readFileSync(join(dir, 'cizim', 'sahne.mp4'))));
    await edit(dir, 'clear; add sahne 0-0.4');
    // Shorter than the clip that shows it: that is told.
    await write(dir, 'sahne', SMALL.replace('0.4', '0.2'));
    assert.match((await make(dir, 'sahne')).lines.join('\n'), /c\d+ .*0\.40s.*0\.20s/);
  });

  test('says before it begins that its film is open elsewhere', { skip: process.platform !== 'win32' && 'only Windows holds files' }, async () => {
    const dir = await project('say.mp4');
    await write(dir, 'sahne', SMALL);
    await make(dir, 'sahne');
    await swap(dir, 'sahne', '#c83214', '#1432c8');
    // Another program that reads it and lets nobody write.
    const other = execFile('powershell.exe', ['-NoProfile', '-Command', "$f = [IO.File]::Open($env:FILM, 'Open', 'Read', 'Read'); 'open'; [void][Console]::In.ReadLine(); $f.Close()"], { env: { ...process.env, FILM: join(dir, 'cizim', 'sahne.mp4') }, windowsHide: true });
    await new Promise((done) => { other.stdout.once('data', done); });
    const begun = [];
    await refused(() => make(dir, 'sahne', { progress: (v) => begun.push(v) }), /open in another program/);
    assert.deepEqual(begun, []);
    const closed = new Promise((done) => { other.once('exit', done); });
    other.stdin.end('\n');
    await closed;
    await make(dir, 'sahne');
    near(dot(dir, 'cizim/sahne.mp4', 3, 100, 100), [20, 50, 200, 255]);
  });

  test('names moments like everything else, and says what it cannot use', async () => {
    const dir = await project('say.mp4');
    const { fps } = openProject(dir).state.canvas ?? { fps: 30 };
    await write(dir, 'sahne', SMALL.replace('0.4', '2'));
    const { lines } = await look(dir, 'sahne', { times: ['15f', '1.0'] });
    assert.match(lines.at(-1), /the moments asked for/);
    assert.deepEqual((await look(dir, 'sahne', { times: ['15f'] })).frames, [15]);
    assert.deepEqual((await look(dir, 'sahne', { times: ['1.0'] })).frames, [fps]);
    await write(dir, 'yok', `${SMALL}\nexport const uses = { a: 'constructor' };`);
    await refused(() => look(dir, 'yok'), /there is no "constructor" here/);
  });

  test('that was broken off leaves nothing for good', async () => {
    const dir = await project('say.mp4');
    await write(dir, 'sahne', SMALL);
    await make(dir, 'sahne');
    const p = openProject(dir);
    for (const f of ['drawn/uzun.99999999.p.mp4', 'draw.99999999.raw', 'draw-0.99999999.png']) writeFileSync(p.at(f), 'x');
    tidy(p.cache);
    assert.deepEqual(readdirSync(p.at('drawn')), []);
    assert.deepEqual(readdirSync(p.cache).filter((f) => f.startsWith('draw')), ['drawn', 'drawn.json']);
  });
});

describe('ready pieces', { concurrency: 2, skip }, () => {
  // Words in the colour of the ground they stand on can still be read, and lie inside the frame wherever they were put.
  test('words can be read on any ground and stay inside, shapes throw a shadow', async () => {
    const dir = await project('say.mp4');
    await edit(dir, 'canvas 320x180');
    await write(dir, 'yazi', `export const film = { seconds: 1 };
let box;
export function draw(x, t, k) {
  k.paper(x, '#14233b', { grain: 0 });
  k.cut(x, (p) => p.rect(40, 100, 60, 40), '#e87932', { grain: 0 });
  k.eyes(x, 70, 120, 5, { mood: 'wide' });
  box = k.say(x, 'KAZANDIN şimdi çok uzun bir cümle geliyor', { at: [1.2, -0.3], colour: '#14233b', size: 0.2 });
  if (box.x < 0 || box.y < 0 || box.x + box.w > k.w || box.y + box.h > k.h) throw new Error('outside');
  const d = x.getImageData(box.x, box.y, box.w, box.h).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200) n++;
  if (n < 0.05 * d.length / 4) throw new Error('cannot be read');
  const dark = x.getImageData(70, 143, 1, 1).data; const far = x.getImageData(160, 160, 1, 1).data; if (dark[2] >= far[2]) throw new Error('no shadow');
  const h = k.hop(0.5, 0, 1); if (Math.abs(h.up - 1) > 0.01 || k.hop(2, 0, 1).up !== 0) throw new Error('hop');
  k.finish(x);
}`);
    const { lines } = await look(dir, 'yazi', { times: ['0', '0.5'] });
    assert.match(lines[0], /yazi {2}1\.00s/);
  });
  // Not everything is paper: metal bends the light in bands, wood has a grain, glass lets through what lies behind it.
  test('things are made of what they are made of, and what is no stuff is said', async () => {
    const dir = await project('say.mp4');
    await edit(dir, 'canvas 320x180');
    await write(dir, 'maden', `export const film = { seconds: 1 };
export function draw(x, t, k) {
  const spread = (a, b, w, h) => { const d = x.getImageData(a, b, w, h).data; let [low, high] = [255, 0]; for (let i = 0; i < d.length; i += 4) { low = Math.min(low, d[i]); high = Math.max(high, d[i]); } return high - low; };
  k.stuff(x, (p) => p.rect(0, 0, k.w, k.h), 'wood', { lift: 0 });
  if (spread(100, 20, 60, 60) < 12) throw new Error('no grain');
  k.stuff(x, (p) => p.arc(70, 90, 50, 0, 7), 'brass', { round: true });
  if (spread(35, 55, 70, 70) < 90) throw new Error('no gleam');
  const was = x.getImageData(240, 90, 1, 1).data[0];
  x.fillStyle = '#ff0000'; x.fillRect(220, 70, 50, 50);
  k.stuff(x, (p) => p.rect(200, 50, 90, 90), 'glass');
  const [r, g] = x.getImageData(255, 110, 1, 1).data; if (r < 120 || g > 140) throw new Error('not to be seen through: ' + [r, g]);
  // The wheel has a hole and gaps between its spokes, wherever the canvas stands, and is as large as was said.
  const gear = k.gear(0, 0, 40, { teeth: 12, spokes: 4 });
  if (x.isPointInPath(gear, 0, 0)) throw new Error('no hole');
  let n = 0; let was2 = null; for (let a = 0; a < 720; a++) { const on = x.isPointInPath(gear, Math.cos(a / 114.6) * 20, Math.sin(a / 114.6) * 20); if (was2 !== null && on !== was2) n++; was2 = on; }
  if (Math.round(n / 2) !== 4) throw new Error('spokes: ' + n);
  if (!x.isPointInPath(gear, 33, 0) || x.isPointInPath(gear, 41, 0)) throw new Error('its size');
  x.save(); x.translate(160, 100); x.scale(0.5, 0.5); k.stuff(x, gear, 'steel', { round: true }); x.restore();
  for (const s of ['gold', 'copper', 'steel', 'iron', 'leather', 'stone', 'cloth', 'enamel', 'plastic', 'rubber']) k.stuff(x, new Path2D('M0 0H20V20H0Z'), s, { turn: t });
  k.figure(x, { stuff: 'copper' });
  const [before] = x.getImageData(5, 170, 1, 1).data; k.lamp(x, { at: [0.8, 0.2] }); if (x.getImageData(5, 170, 1, 1).data[0] >= before) throw new Error('no dark');
  k.say(x, 'sessiz', { edge: false });
}`);
    await look(dir, 'maden', { times: ['0', '0.5'] });
    await write(dir, 'peynir', 'export const film = { seconds: 1 }; export function draw(x, t, k) { k.stuff(x, (p) => p.rect(0, 0, 9, 9), "cheese"); }');
    await refused(look(dir, 'peynir', { times: ['0'] }), /no such stuff: "cheese"; there are brass gold/);
  });
  // Somebody with a body, a face, arms and legs, large enough without being told so; what the shape is called wrongly is said.
  test('a figure is large, stands on its feet and is known by its shapes', async () => {
    const dir = await project('say.mp4');
    await edit(dir, 'canvas 320x180');
    await write(dir, 'biri', `export const film = { seconds: 1 };
export function draw(x, t, k) {
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, k.w, k.h);
  for (const shape of ['loaf', 'round', 'box', 'drop', 'tall']) for (const mood of ['open', 'wide', 'happy', 'angry', 'sad', 'shut']) k.figure(x, { shape, mood, arms: 'up', walk: 0.3 });
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, k.w, k.h);
  const b = k.figure(x, { at: [0.5, 0.8], colour: '#c03020', shape: (p) => p.rect(-0.45, -1, 0.9, 1) });
  const d = x.getImageData(0, 0, k.w, k.h).data; let [top, end] = [k.h, 0];
  for (let y = 0; y < k.h; y++) for (let i = 0; i < k.w; i++) { const p = (y * k.w + i) * 4; if (d[p] > 120 && d[p + 1] < 110) { top = Math.min(top, y); end = Math.max(end, y); } }
  if (end - top < 0.35 * k.h) throw new Error('small: ' + (end - top));
  if (Math.abs(b.y - top) > 5 || Math.abs(b.y + b.h - 0.8 * k.h) > 2) throw new Error('elsewhere: ' + JSON.stringify([b, top, end]));
}`);
    await look(dir, 'biri', { times: ['0'] });
    await write(dir, 'kim', 'export const film = { seconds: 1 }; export function draw(x, t, k) { k.figure(x, { shape: "kedi" }); }');
    await refused(look(dir, 'kim', { times: ['0'] }), /no shape "kedi" \(loaf, round/);
  });
  // Whoever writes by eye does not see that the words stand half beside the paper; kurgu does.
  test('words that run over the edge of what they stand on are named, others are not', async () => {
    const dir = await project('say.mp4');
    await edit(dir, 'canvas 320x180');
    await write(dir, 'tasan', `export const film = { seconds: 1 };
export function draw(x, t, k) {
  k.paper(x, '#7fa3b0');
  k.cut(x, (p) => p.rect(0, 120, 320, 60), '#303b45');
  x.save(); x.translate(20, 0); x.rotate(0.05);
  k.cut(x, (p) => p.rect(110, 20, 60, 90), '#f3e9cf');
  if (t > 0.5) k.say(x, 'sıcak ekmek kokusu', { at: [0.4375, 0.4], size: 0.05 });
  k.say(x, 'KAYIP', { at: [0.4375, 0.2], size: 0.08 });
  k.say(x, 'En son görüldüğü yer', { box: [110, 85, 60, 20], size: 0.2 });
  x.restore();
  k.say(x, 'yerde duran uzun bir yazı', { at: [0.5, 0.85], size: 0.06 });
  k.say(x, 'boşlukta', { at: [0.12, 0.3], size: 0.06 });
}`);
    const all = async (fn) => (await fn).lines.join('\n');
    const seen = await all(look(dir, 'tasan', { times: ['0', '0.8'] }));
    assert.match(seen, /over the edge[^\n]*"sıcak ekmek kokusu"/);
    for (const fine of ['KAYIP', 'En son', 'yerde', 'boşlukta']) assert.ok(!seen.includes(fine), fine);
    assert.doesNotMatch(await all(look(dir, 'tasan', { times: ['0'] })), /over the edge/);
    assert.match(await all(make(dir, 'tasan')), /over the edge[^\n]*"sıcak ekmek kokusu"/);
  });
  // Small at first and large when the camera has come closer is large; what counts is the best moment of it.
  test('words that nobody can read are named: too small all the time, or never whole in the picture', async () => {
    const dir = await project('say.mp4');
    await edit(dir, 'canvas 180x320');
    await write(dir, 'kucuk', `export const film = { seconds: 1 };
export function draw(x, t, k) {
  k.paper(x, '#7fa3b0');
  k.say(x, 'ince uzun satır', { box: [10, 10, 60, 5], size: 0.2 });
  k.say(x, 'SKOR ' + k.f, { box: [100, 10, 40, 4], size: 0.2 });
  k.say(x, 'x3', { box: [10, 40, 8, 4], size: 0.2 });
  k.say(x, 'Kırk Yıl Fırını', { at: [0.5, 0.9], size: 0.08 });
  x.save(); x.translate(90, 160); x.scale(0.3 + 2 * t, 0.3 + 2 * t); x.translate(-90, -160);
  k.say(x, 'yaklaşınca okunur', { box: [50, 150, 80, 20], size: 0.07 });
  x.restore();
  x.save(); x.translate(110, 0);
  k.say(x, 'kenardan kesik', { box: [0, 200, 120, 30], size: 0.09 });
  x.restore();
}`);
    const made = (await make(dir, 'kucuk')).lines.join('\n');
    assert.match(made, /too small to be read on a phone[^\n]*"ince uzun satır"/);
    assert.match(made, /never whole in the picture[^\n]*"kenardan kesik"/);
    assert.equal(made.match(/SKOR/g).length, 1, 'a number that counts is one text');
    for (const fine of ['"x3"', 'Kırk', 'yaklaşınca']) assert.ok(!made.includes(fine), `${fine}: ${made}`);
    const seen = (await look(dir, 'kucuk')).lines.join('\n');
    assert.match(seen, /too small[^\n]*"ince uzun satır"/);
    assert.doesNotMatch(seen, /never whole/, 'five moments do not tell');
  });
  test('a hand holds a phone from behind: its fingers lie on the edges and leave the screen free', async () => {
    const dir = await project('say.mp4');
    await edit(dir, 'canvas 320x320');
    await write(dir, 'tut', `export const film = { seconds: 1 };
export function draw(x, t, k) {
  for (const flip of [false, true]) {
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, k.w, k.h);
    k.hand(x, { at: [0.5, 0.45], from: [0.7, 1.2], wide: 0.4, pose: 'hold', flip, skin: '#ff8800', sleeve: '#0000ff', held: (y) => { y.fillStyle = '#00ff00'; y.fillRect(-0.2 * k.w, -0.4 * k.w, 0.4 * k.w, 0.8 * k.w); } });
    const m = x.getTransform(); const { data, width } = x.getImageData(0, 0, x.canvas.width, x.canvas.height);
    const at = (u, v) => { const i = (Math.round(m.d * v * k.h + m.f) * width + Math.round(m.a * u * k.w + m.e)) * 4; return data[i + 1] > 200 && data[i] < 90 ? 'phone' : data[i] > 150 && data[i + 1] < 200 ? 'skin' : 'else'; };
    const row = (u) => Array.from({ length: 60 }, (_, i) => at(u, 0.1 + i / 80));
    if (at(0.5, 0.15) !== 'phone' || row(0.5).slice(0, 55).includes('skin')) throw new Error('the middle is covered: ' + row(0.5));
    for (const u of [0.33, 0.67]) if (row(u).filter((v) => v === 'skin').length < 4) throw new Error('nothing holds it at ' + u + ', flip ' + flip);
  }
}`);
    await look(dir, 'tut', { times: ['0'] });
  });
  test('a hand writes with the point of the pencil where it was asked for, and holds a drawing of its own between its fingers', async () => {
    const dir = await project('say.mp4');
    await edit(dir, 'canvas 320x320');
    await write(dir, 'kart', "export const film = { seconds: 1, clear: true, size: [100, 200] }; export function draw(x, t, k) { x.fillStyle = '#00ff00'; x.fillRect(0, 0, k.w, k.h); }");
    await write(dir, 'yaz', `export const film = { seconds: 1 };
export const uses = { kart: 'kart piece' };
export function draw(x, t, k) {
  const o = x.getTransform(); const near = (a, b) => Math.abs(a - b) < 0.01;
  for (const flip of [false, true]) for (const from of [[1.1, 1], [0.8, -0.2], [-0.2, 0.6]]) {
    let m = null;
    k.hand(x, { at: [0.4, 0.45], from, pose: 'write', flip, held: (y) => { m = y.getTransform(); } });
    if (!near(m.e, o.a * 0.4 * k.w + o.e) || !near(m.f, o.d * 0.45 * k.h + o.f)) throw new Error('writes elsewhere');
    if (m.a * m.d - m.b * m.c <= 0) throw new Error('what it holds is seen in a mirror');
    // The other end of the pencil lies back over the hand: nearer to where the arm comes from than its point.
    const arm = [(from[0] - 0.4) * k.w, (from[1] - 0.45) * k.h];
    if (-m.c * arm[0] - m.d * arm[1] <= 0) throw new Error('the pencil points away from the hand');
  }
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, k.w, k.h);
  k.hand(x, { at: [0.5, 0.45], from: [0.6, 1.2], wide: 0.4, pose: 'hold', skin: '#ff8800', held: (y) => k.piece(y, 'kart', { x: 0, y: 0, mid: true, h: 0.8 }) });
  const { data, width } = x.getImageData(0, 0, x.canvas.width, x.canvas.height);
  const at = (u, v) => { const i = (Math.round(o.d * v * k.h) * width + Math.round(o.a * u * k.w)) * 4; return [data[i], data[i + 1]]; };
  if (at(0.5, 0.07)[1] < 200 || at(0.5, 0.07)[0] > 90 || at(0.5, 0.02)[0] < 200) throw new Error('the card is not in the middle of the hand');
  if (!Array.from({ length: 60 }, (_, i) => at(0.67, 0.1 + i / 80)).some(([r, g]) => r > 150 && g < 200)) throw new Error('no finger lies over the card');
}`);
    await look(dir, 'yaz', { times: ['0'] });
  });
  // What it holds is where it was asked for, and its arm never ends in the middle of the picture.
  test('a hand holds a thing where it should be, and its arm comes from outside', async () => {
    const dir = await project('say.mp4');
    await edit(dir, 'canvas 320x180');
    await write(dir, 'el', `export const film = { seconds: 1 };
export function draw(x, t, k) {
  const see = (px, py) => [...x.getImageData(Math.round(px * k.w), Math.round(py * k.h), 1, 1).data];
  for (const pose of ['open', 'point', 'pinch', 'grip', 'hold']) for (const flip of [false, true]) for (const from of [[0.9, 0.9], [0.5, 0.6], [-0.2, 0.4]]) {
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, k.w, k.h);
    let there = null;
    const held = (y, L) => { const m = y.getTransform(); there = [m.e, m.f, m.b, m.a > 0, m.d > 0]; };
    k.hand(x, { at: [0.5, 0.3], from, pose, flip, held, size: 0.3, sleeve: '#0000ff', skin: '#d99a72' });
    const [px, py, slant, right, up] = there; const o = x.getTransform();
    if (Math.abs(px - (o.a * 0.5 * k.w + o.e)) > 0.5 || Math.abs(py - (o.d * 0.3 * k.h + o.f)) > 0.5) throw new Error(pose + ' holds it elsewhere: ' + there);
    if (Math.abs(slant) > 1e-6 || !right || !up) throw new Error(pose + ' holds it askew: ' + there);
    const { data, width, height } = x.getImageData(0, 0, x.canvas.width, x.canvas.height); let edge = 0;
    for (let i = 0; i < width * height; i++) { const [cx, cy] = [i % width, Math.floor(i / width)]; if ((cx < 1 || cy < 1 || cx >= width - 1 || cy >= height - 1) && data[i * 4] < 90 && data[i * 4 + 2] > 120) edge++; }
    if (edge < 5) throw new Error(pose + ' has an arm that ends in the picture');
  }
}`);
    await look(dir, 'el', { times: ['0'] });
    for (const [n, what, why] of [['pat', "{ pose: 'fist' }", /no pose "fist" \(open, point, pinch, grip, write, hold/], ['en', "{ pose: 'hold', wide: 0 }", /k\.hand: wide/], ['yer', '{ at: 0.5 }', /k\.hand: at/]]) {
      await write(dir, n, `export const film = { seconds: 1 }; export function draw(x, t, k) { k.hand(x, ${what}); }`);
      await refused(look(dir, n, { times: ['0'] }), why);
    }
  });
  // A picture that is only pushed about shows a black edge.
  test('a blow shakes the picture and never opens its edge', async () => {
    const dir = await project('say.mp4');
    await edit(dir, 'canvas 320x180');
    await write(dir, 'sars', `export const film = { seconds: 2 };
let moved = false;
export function draw(x, t, k) {
  const plain = x.getTransform();
  k.shake(x, t, 0.5, { size: 0.08 });
  const m = x.getTransform(); if (t < 0.5 || t > 1.4) { if (m.e !== plain.e || m.f !== plain.f || m.a !== plain.a) throw new Error('shakes at ' + t); } else if (Math.abs(m.f) > 0.5) moved = true;
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, k.w, k.h);
  const [a, b] = [x.getImageData(0, 0, k.w, k.h).data, k.w * k.h * 4];
  for (let i = 0; i < b; i += 4) if (a[i] < 250 || a[i + 3] < 250) throw new Error('an edge at ' + t);
  if (t > 1.5 && !moved) throw new Error('nothing moved');
}`);
    await look(dir, 'sars', { times: ['0.2', '0.5', '0.54', '0.58', '0.62', '0.7', '0.8', '1.9'] });
  });
  // Words on a sign, a paper or a bag: they stay on it, however long they are and wherever it is moved.
  test('words are fitted into the thing they stand on', async () => {
    const dir = await project('say.mp4');
    await edit(dir, 'canvas 320x180');
    await write(dir, 'ilan', `export const film = { seconds: 1 };
export function draw(x, t, k) {
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, k.w, k.h);
  const [a, b, w, h] = [90, 40, 120, 60];
  for (const text of ['sıcak ekmek kokusu', 'BULUNDUBULUNDUBULUNDU', 'Şğ\\nen son görüldüğü yer bizim mahalle, dokuzu beş geçe']) {
    x.save(); x.translate(10, 5);
    const r = k.say(x, text, { box: [a, b, w, h], size: 0.4, colour: '#000000' });
    x.restore();
    if (r.x < a || r.y < b || r.x + r.w > a + w + 0.01 || r.y + r.h > b + h + 0.01) throw new Error('says it is outside: ' + JSON.stringify(r));
    const m = x.getTransform(); const [sx, sy] = [m.a, m.d];
    const d = x.getImageData(0, 0, x.canvas.width, x.canvas.height); let ink = 0;
    for (let i = 0; i < d.data.length; i += 4) if (d.data[i] < 128) { const [px, py] = [(i / 4) % d.width / sx - 10, Math.floor(i / 4 / d.width) / sy - 5]; ink++; if (px < a - 1 || px > a + w + 1 || py < b - 1 || py > b + h + 1) throw new Error(text + ' runs over at ' + px + ', ' + py); }
    if (ink < 60) throw new Error('nothing is written');
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, k.w, k.h);
  }
}`);
    await look(dir, 'ilan', { times: ['0'] });
    await write(dir, 'bozuk', "export const film = { seconds: 1 }; export function draw(x, t, k) { k.say(x, 'a', { box: [0, 0, 0, 10] }); }");
    await refused(look(dir, 'bozuk', { times: ['0'] }), /k\.say: box/);
  });
  // One place in one drawing still needs shots: far, near, along. The edge of what is drawn never comes into the picture.
  test('a camera shows the place from far and from near, jumps and travels, and never leaves it', async () => {
    const dir = await project('say.mp4');
    await edit(dir, 'canvas 320x180');
    await write(dir, 'kamera', `export const film = { seconds: 4 };
const shots = [[0, [0.5, 0.5], 1], [1, [0, 1], 2], [2, [0.75, 0.5], 1.5, 0.8]];
const at = (x, t, k) => { let m; k.camera(x, t, shots, () => { m = x.getTransform(); }); return m; };
const near = (a, b, what) => { if (Math.abs(a - b) > 0.02) throw new Error(what + ': ' + a + ', not ' + b); };
export function draw(x, t, k) {
  const plain = x.getTransform();
  near(at(x, 0, k).a / plain.a, 1, 'begins far');
  near(at(x, 1, k).a / plain.a, 2, 'jumps near');
  near(at(x, 2, k).a, at(x, 1.999, k).a, 'travels from where it was');
  near(at(x, 2.8, k).a / plain.a, 1.5, 'arrives');
  if (!(at(x, 2.4, k).a < at(x, 2, k).a)) throw new Error('is not on its way');
  if (!(at(x, 0.9, k).a > plain.a)) throw new Error('is quite still');
  k.camera(x, t, shots, () => { x.fillStyle = '#ffffff'; x.fillRect(0, 0, k.w, k.h); });
  const m = x.getTransform(); if (m.a !== plain.a || m.e !== plain.e || m.f !== plain.f) throw new Error('the words after it are moved too');
  const [a, b] = [x.getImageData(0, 0, k.w, k.h).data, k.w * k.h * 4];
  for (let i = 0; i < b; i += 4) if (a[i] < 250 || a[i + 3] < 250) throw new Error('an edge at ' + t);
}`);
    await look(dir, 'kamera', { times: ['0', '0.9', '1', '1.5', '2.2', '2.8', '3.9'] });
    for (const [shots, why] of [['[]', /k\.camera: .*shots/], ['[[0, [0.5, 0.5], 0.5]]', /k\.camera: .*1 .*8/], ['[[2, [0.5, 0.5], 1], [1, [0.5, 0.5], 1]]', /k\.camera: .*after/]]) {
      await write(dir, 'yanlis', `export const film = { seconds: 1 }; export function draw(x, t, k) { k.camera(x, t, ${shots}, () => {}); }`);
      await refused(look(dir, 'yanlis', { times: ['0'] }), why);
    }
  });
  test('sounds are heard at their second, and one that is not there is named', async () => {
    const dir = await project('say.mp4');
    await write(dir, 'sesler', `export const film = { seconds: 12 }; const all = ['hop', 'land', 'coin', 'thud', 'creak', 'crunch', 'paper', 'win', 'lose', 'meow'];
export function sound(a, k) { all.forEach((n, i) => k.sfx(a, n, i + 0.1)); k.tune(a, 'C4 - G4:2', { from: 10.1, beat: 0.2 }); }`);
    await make(dir, 'sesler');
    const pcm = ffmpegNow(['-i', join(dir, 'cizim', 'sesler.wav'), '-ac', '1', '-ar', '8000', '-f', 's16le', '-']);
    const peak = (from, to) => { let m = 0; for (let i = Math.round(from * 8000); i < to * 8000; i++) m = Math.max(m, Math.abs(pcm.readInt16LE(i * 2))); return m / 32768; };
    for (let i = 0; i < 11; i++) { assert.ok(peak(i, i + 0.09) < 0.01, `${i} begins too early`); assert.ok(peak(i + 0.1, i + 0.9) > 0.05, `${i} is not heard: ${peak(i + 0.1, i + 0.9)}`); }
    await write(dir, 'yok', 'export const film = { seconds: 1 }; export function sound(a, k) { k.sfx(a, "vuu", 0); }');
    await refused(make(dir, 'yok'), /no sound "vuu" \(hop, land/);
  });
  test('the sound of a place lies under a scene without a hole, and never as loud as what happens in it', async () => {
    const dir = await project('say.mp4');
    await write(dir, 'yer', `export const film = { seconds: 12 }; const all = ['wind', 'street', 'night', 'room', 'rain', 'fire'];
export function sound(a, k) { all.forEach((n, i) => k.bed(a, n, { from: i * 2, to: i * 2 + 1.5 })); }`);
    await make(dir, 'yer');
    const pcm = ffmpegNow(['-i', join(dir, 'cizim', 'yer.wav'), '-ac', '1', '-ar', '16000', '-f', 's16le', '-']);
    const level = (from, to) => { let [n, sum] = [0, 0]; for (let i = Math.round(from * 16000); i < to * 16000; i++) { sum += (pcm.readInt16LE(i * 2) / 32768) ** 2; n++; } return 10 * Math.log10(sum / n + 1e-10); };
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 15; j++) { const v = level(i * 2 + j / 10 + 0.005, i * 2 + (j + 1) / 10 - 0.005); assert.ok(v > -48 && v < -20, `${i} at ${j / 10}: ${v.toFixed(1)} dB`); }
      assert.ok(level(i * 2 + 1.55, i * 2 + 1.95) < -70, `${i} goes on after its end`);
    }
    await write(dir, 'yok', 'export const film = { seconds: 1 }; export function sound(a, k) { k.bed(a, "deniz"); }');
    await refused(make(dir, 'yok'), /k\.bed: no place "deniz" \(wind, street/);
  });
  // Its colours were chosen and its shaking was written: advice for a camera spoiled films that were drawn.
  test('review does not tell a drawing to hold still, or to have other colours', async () => {
    const dir = await project('say.mp4');
    await write(dir, 'soluk', `export const film = { seconds: 3 }; export function draw(x, t, k) { x.fillStyle = '#5f8a5c'; x.fillRect(0, 0, k.w, k.h);
  x.translate(6 * k.noise(t * 9), 6 * k.noise(t * 9, 5)); for (let i = 0; i < 60; i++) { x.fillStyle = i % 2 ? '#6a9666' : '#557d52'; x.fillRect(k.w * (0.5 + 0.5 * k.noise(i, 3)), k.h * (0.5 + 0.5 * k.noise(i, 8)), 40, 30); } }`);
    await make(dir, 'soluk');
    await edit(dir, 'add soluk');
    const { lines } = await review(openProject(dir));
    assert.doesNotMatch(lines.join('\n'), /flat|leans|pale|shaky|trembles|blurred|steady/);
  });
});

describe('the command', { concurrency: 3, skip }, () => {
  const kurgu = (dir) => (...args) => new Promise((done) => { execFile(process.execPath, [join(ROOT, 'bin', 'kurgu.mjs'), ...args], { cwd: dir, windowsHide: true, encoding: 'utf8' }, (e, out, err) => done({ code: e?.code ?? 0, out, err })); });

  test('writes a drawing and shows it, also after a change', async () => {
    const dir = await project('say.mp4');
    await edit(dir, 'canvas 320x180');
    const run = kurgu(dir);
    assert.match((await run('draw')).out, /no drawing yet/);
    const first = await run('draw', 'sahne', RED);
    assert.equal(first.code, 0, first.err);
    assert.match(first.out, /sahne {2}1\.00s {2}320x180[\s\S]*\.jpg/);
    assert.match((await run('draw', 'sahne', 'swap', '#c83214', '#1432c8')).out, /\.jpg/);
    assert.match((await run('draw', 'sahne', 'code')).out, /#1432c8/);
    assert.match((await run('draw', 'sahne', 'swap', '#1432c8', '-c')).out, /\.jpg/);
    assert.match((await run('draw', 'sahne', 'swap', '-c', '#1432c8')).out, /\.jpg/);
    // Several places at once: all of them, or none.
    assert.match((await run('draw', 'sahne', 'swap', '#1432c8', '#111111', '#111111', '#1432c8')).out, /\.jpg/);
    // The moments one wants to see after it; the others are drawn all the same, for what breaks there.
    const at = await run('draw', '--at', '0,0.2', 'sahne', 'swap', '#1432c8', '#1432c8');
    assert.match(at.out, /the moments asked for/);
    const breaks = await run('draw', '--at', '0', 'sahne', 'swap', 'export function draw(x, t, k) {', 'export function draw(x, t, k) { if (t > 0) yok3();');
    assert.match(breaks.err, /yok3[\s\S]*not kept/);
    assert.match((await run('draw', '--at', '0', 'sahne')).err, /--at/);
    assert.match((await run('draw', 'sahne', 'swap', '#1432c8', '#222222', 'yok', 'x')).err, /^error: change 2 of 2: that is not in the code[\s\S]*None of them was made/);
    assert.match((await run('draw', 'sahne', 'code')).out, /#1432c8/);
    assert.match((await run('draw', 'dik', 'like', 'sahne', '180x320')).out, /dik {2}1\.00s {2}180x320[\s\S]*\.jpg/);
  });

  test('a change that breaks the code is not kept, spaces do not matter, and what was broken before may be mended step by step', async () => {
    const dir = await project('say.mp4');
    await edit(dir, 'canvas 320x180');
    const run = kurgu(dir);
    await run('draw', 'sahne', RED);
    const bad = await run('draw', 'sahne', 'swap', 'export function draw(x, t, k) {', RED);
    assert.equal(bad.code, 1);
    assert.match(bad.err, /not kept[\s\S]*write the whole code anew/);
    assert.equal(readFileSync(join(dir, 'cizim', 'sahne.js'), 'utf8'), RED);
    assert.equal((await run('draw', 'sahne', 'swap', 'x.fillStyle  =\n "#c83214";', 'x.fillStyle = "#1432c8";')).code, 0);
    assert.match(readFileSync(join(dir, 'cizim', 'sahne.js'), 'utf8'), /\{ x\.fillStyle = "#1432c8"; x\.fillRect/);
    await run('draw', 'bozuk', RED.replace('x.fillStyle', 'yok1(); yok2(); x.fillStyle'));
    assert.match((await run('draw', 'bozuk', 'swap', 'yok1();', '')).err, /yok2/);
    assert.equal((await run('draw', 'bozuk', 'swap', 'yok2();', '')).code, 0);
  });

  test('makes it and lists it', async () => {
    const dir = await project('say.mp4');
    await edit(dir, 'canvas 320x180');
    const run = kurgu(dir);
    writeFileSync(join(dir, 'x.js'), RED);
    assert.match((await run('draw', 'sahne', '-f', 'x.js')).out, /\.jpg/);
    assert.match((await run('draw', 'sahne', 'make')).out, /a source now/);
    assert.match((await run('draw')).out, /sahne {2}1\.00s, made/);
  });

  test('says what is wrong', async () => {
    const dir = await project('say.mp4');
    const run = kurgu(dir);
    const said = await Promise.all([run('draw', 'sahne', 'export const film = {'), run('draw', 'sahne', 'mak'), run('draw', 'yok'), run('draw', 'yok', 'swap', 'a')]);
    for (const [i, like] of [/^error: the code is not right in line 1/m, /usage: kurgu draw/, /no drawing "yok"/, /usage: kurgu draw yok swap/].entries()) { assert.match(said[i].err, like); assert.equal(said[i].code, 1); }
  });

  // What is see-through lies over the clip; the clip is seen where nothing is drawn.
  test('a see-through drawing lies over a clip', async () => {
    const dir = await project('say.mp4');
    await edit(dir, 'canvas 320x180');
    await write(dir, 'ust', 'export const film = { seconds: 1, clear: true };\nexport function draw(x, t, k) { x.fillStyle = "#c83214"; x.fillRect(0, 0, k.w / 2, k.h); }');
    await make(dir, 'ust');
    await edit(dir, 'add say 0-1; over ust 0-1 pos=center size=100');
    const run = kurgu(dir);
    const without = await run('look', 'say', '0.5', '--out', 'a.png');
    const over = await run('look', 'tl', '0.5', '--out', 'b.png');
    assert.equal(without.code + over.code, 0, without.err + over.err);
    const right = (f) => dot(dir, f, 0, 'iw*0.9', 'ih/2');
    near(right('b.png'), right('a.png'), 12);
    near(dot(dir, 'b.png', 0, 'iw*0.2', 'ih/2'), [200, 50, 20, 255], 12);
  });
});
