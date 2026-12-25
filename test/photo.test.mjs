// Photos with settings of their own: whatever shows one shows it as it was edited, and it can be saved
// at its full size.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { edit } from '../src/edit.mjs';
import { formatShow } from '../src/format.mjs';
import { developedSize } from '../src/geometry.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { look } from '../src/look.mjs';
import { parseOps } from '../src/ops.mjs';
import { openProject, undo, withLock } from '../src/project.mjs';
import { probe } from '../src/probe.mjs';
import { renderFinal, renderPreview } from '../src/render.mjs';
import { savePhotos } from '../src/save.mjs';
import { applyOps, emptyState, fromJson, toJson } from '../src/timeline.mjs';
import { grade } from '../src/tone.mjs';
import { colours, ff, tempDir } from './helpers.mjs';

const BIN = fileURLToPath(new URL('../bin/kurgu.mjs', import.meta.url));

describe('the operation', () => {
  const image = { kind: 'image', audio: false, dur: 10, w: 4000, h: 3000 };
  const SOURCES = { a: { kind: 'video', audio: true, dur: 20, w: 1920, h: 1080 }, gol: image, dag: image };
  const dull = Array.from({ length: 64 }, (_, i) => Array(3).fill(0.3 + (0.3 * i) / 63));
  const asked = [];
  const ctx = { sourceIds: Object.keys(SOURCES), source: (id) => SOURCES[id] && { ...SOURCES[id], frames: (f) => SOURCES[id].dur * f }, nonsilent: () => [], checkFont() {}, checkLook() {}, pixels: (items) => { asked.push(items); return dull; }, spot: () => [0.6, 0.5, 0.4] };
  const empty = { ...emptyState(), canvas: { w: 1920, h: 1080, fps: 30, fit: 'cover' } };
  const photos = (ops, from = empty) => applyOps(from, ops, ctx).state.photos;

  test('a photo keeps settings of its own; what is normal again is not kept', () => {
    const { state, lines } = applyOps(empty, 'photo gol crop=10%,0%,80%,100% light=20 look=film frame=5:white; photo gol light=0 vibrance=10; photo dag turn=90', ctx);
    assert.deepEqual(state.photos, { gol: { crop: '10%,0%,80%,100%', look: 'film', frame: '5:white', vibrance: 10 }, dag: { turn: 90 } });
    assert.match(lines[0], /^photo gol crop=10%,0%,80%,100% light=20 look=film frame=5:white: 3500x3300$/);
    assert.match(lines[2], /3000x4000/);
    assert.deepEqual(photos('photo gol off; photo dag turn=0', state), {});
    assert.deepEqual(photos('photo all light=5'), { gol: { light: 5 }, dag: { light: 5 } });
  });

  test('it is written down, read again and listed', () => {
    const { state } = applyOps(empty, 'photo gol crop=0%,0%,50%,50% warmth=-10 blue.light=5', ctx);
    const json = JSON.parse(JSON.stringify(toJson(state)));
    assert.deepEqual(json.photos, state.photos);
    assert.deepEqual(fromJson(json, SOURCES).photos, state.photos);
    assert.equal(toJson(empty).photos, undefined);
    assert.throws(() => fromJson({ photos: { gol: { light: 500 } } }, SOURCES), /photo gol: light must be between/);
    assert.throws(() => fromJson({ photos: { gol: { zoom: 2 } } }, SOURCES), /photo gol: unknown "zoom"/);
    assert.throws(() => fromJson({ photos: { a: { light: 5 } } }, SOURCES), /photo a: .*not a photo/);
    for (const raw of [null, 5, 'x', []]) assert.throws(() => fromJson({ photos: { gol: raw } }, SOURCES), /photo gol: its settings must be written as/);
    assert.match(formatShow({ name: 'x', version: 1, sources: SOURCES, state }).join('\n'), /^photo gol {2}2000x1500 {2}crop=0%,0%,50%,50% warmth=-10 blue\.light=5$/m);
  });

  test('auto and grey measure the photo as it was taken, but only the part that is left', () => {
    const { state, lines } = applyOps(empty, 'photo gol crop=0%,0%,50%,50% light=-40; photo gol auto; photo dag grey=40%,30%', ctx);
    assert.ok(state.photos.gol.contrast > 5, JSON.stringify(state.photos));
    assert.notEqual(state.photos.gol.light, -40);
    const [item] = asked.at(-1);
    assert.equal(item.src, 'gol');
    assert.equal(item.crop, '0%,0%,50%,50%');
    assert.equal(item.photo, undefined, 'without the settings it has');
    assert.match(lines[1], /^photo auto: gol .*contrast=/);
    assert.ok(state.photos.dag.warmth < 0);
    assert.match(lines[2], /^photo dag warmth=-\d+.*: what is at 40%,30% is grey now$/);
  });

  test('settings go from one photo to others, as they are or so that they look alike', () => {
    const { state, lines } = applyOps(empty, 'photo gol look=film light=10 crop=0%,0%,50%,50%; photo all same=gol', ctx);
    assert.deepEqual(state.photos.dag, state.photos.gol);
    assert.match(lines[1], /^photo dag same as gol/);
    const like = applyOps(state, 'photo dag off; photo dag like=gol', ctx).state.photos.dag;
    assert.equal(like.look, 'film');
    assert.equal(like.crop, undefined, 'alike in colour, not in shape');
    assert.deepEqual(applyOps(empty, 'add a 0-1 2-3 4-5; color c1 look=film light=10; fit c1 turn=90; color c2 c3 same=c1', ctx).state.clips.map((c) => [c.look, c.light, c.turn]), [['film', 10, 90], ['film', 10, undefined], ['film', 10, undefined]]);
  });

  test('what has see-through parts gets no effects, and that is told', () => {
    const more = { ...SOURCES, logo: { ...image, w: 400, h: 400, alpha: true } };
    const clear = { ...ctx, sourceIds: Object.keys(more), source: (id) => more[id] && { ...more[id], frames: (f) => more[id].dur * f } };
    const { state, lines } = applyOps(empty, 'photo gol light=10 blur=30; photo logo same=gol; add a 0-2; color c1 light=10 blur=30; over logo pos=left; color o1 same=c1; over a 0-1 pos=right size=20; color o2 same=c1', clear);
    assert.deepEqual(state.photos.logo, { light: 10 });
    assert.deepEqual(state.overs.map((o) => [o.light, o.blur]), [[10, undefined], [10, 30]]);
    assert.match(lines[1], /logo without blur, because of the see-through parts/);
    assert.match(lines[5], /o1 without blur, because of the see-through parts/);
    assert.doesNotMatch(lines[7], /without/);
    for (const [ops, why] of [['photo logo blur=20', /logo shows logo|logo has see-through parts/], ['color o1 blur=20', /o1 shows logo, which has see-through parts/]]) assert.throws(() => applyOps(state, ops, clear), why);
    assert.equal(applyOps(state, 'add logo 0-1; color c2 blur=20', clear).state.clips[1].blur, 20, 'on a clip there is nothing behind it');
  });

  test('a clip that shows the photo is framed by its size as edited', () => {
    const { lines } = applyOps(empty, 'photo gol crop=0%,0%,30%,100%; over gol 0-2 pos=center size=20', ctx);
    assert.match(lines[1], /center 384x960|center 384x958/);
  });

  test('mistakes are named', () => {
    for (const [ops, why] of [
      ['photo a light=5', /"a" is a video; what it shows is set for each clip, with color, fit and area/], ['photo yok light=5', /no photo "yok" \(photos: gol, dag\)/], ['photo gol', /usage: photo/],
      ['photo gol light=5 like=dag', /usage: photo/], ['photo gol frame=80', /frame must be between 0 and 40/], ['photo gol frame=5:zzz', /frame.*bad color/], ['photo gol same=gol', /gol cannot be made like itself/], ['photo gol zoom=2', /unknown option "zoom"/],
    ]) assert.throws(() => applyOps(empty, ops, ctx), why, ops);
    assert.throws(() => applyOps({ ...empty }, 'photo all light=5', { ...ctx, sourceIds: ['a'], source: (id) => (id === 'a' ? ctx.source('a') : undefined) }), /there is no photo here/);
  });

  test('sizes', () => {
    const size = (photo) => { const { w, h } = developedSize({ w: 4000, h: 3000 }, photo); return `${w}x${h}`; };
    assert.equal(size(undefined), '4000x3000');
    assert.equal(size({ light: 4 }), '4000x3000');
    assert.equal(size({ turn: 90, crop: '0%,0%,50%,50%', frame: '10' }), '1800x2300');
  });
});

describe('in pictures', { concurrency: 2 }, () => {
  const [RED, GREEN, BLUE, YELLOW, GREY] = [[200, 60, 50], [60, 160, 70], [50, 80, 200], [210, 190, 70], [128, 128, 128]];
  const hex = (rgb) => `0x${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  // 1200x900 with a square in each corner.
  const card = (file, more = '') => ff(['-f', 'lavfi', '-i', `color=${hex(GREY)}:s=1200x900,format=gbrp`, '-vf', [[0, 0, RED], [900, 0, GREEN], [0, 600, BLUE], [900, 600, YELLOW]].map(([x, y, c]) => `drawbox=x=${x}:y=${y}:w=300:h=300:color=${hex(c)}:t=fill`).join(',') + more, '-frames:v', '1', '-pix_fmt', 'rgb24', file]);
  const film = (file) => ff(['-f', 'lavfi', '-i', 'color=0x305030:s=1280x720:r=30:d=2', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', file]);
  const project = async (more) => {
    const dir = tempDir();
    card(join(dir, 'kart.png'), more);
    film(join(dir, 'film.mp4'));
    for (const f of ['kart.png', 'film.mp4']) await ingestFile(dir, join(dir, f));
    return dir;
  };
  const [ACROSS, DOWN] = [64, 48];
  const seen = (file, t, [x, y], part = '') => { const all = colours(file, ACROSS, DOWN, `trim=start=${t},setpts=PTS-STARTPTS${part}`); return all[Math.round(y * (DOWN - 1)) * ACROSS + Math.round(x * (ACROSS - 1))]; };
  const near = (got, want, why, by = 9) => assert.ok(got.every((v, i) => Math.abs(v - want[i]) <= by), `${why}: ${got}, not ${want.map(Math.round)}`);
  const lit = (rgb, tone) => grade(tone)(rgb.map((v) => v / 255)).map((v) => v * 255);

  test('the timeline, a small picture, a closer look and the saved file all show it as edited', async () => {
    const dir = await project();
    // Its right half, with green above and yellow below, comes to lie at the bottom: yellow at the left.
    const { p } = await edit(dir, "canvas 1280x720; photo kart turn=90 crop=0%,50%,100%,50% light=25 warmth=20; add film 0-1; add kart 0-1 fit=contain; over kart 0-1 at=0 pos=center size=30");
    const tone = { light: 25, warmth: 20 };
    const [left, right] = [lit(YELLOW, tone), lit(GREEN, tone)];
    for (const file of [(await renderPreview(p)).file, (await renderFinal(p, { encoder: 'x264' })).file]) {
      // It is 900x600 now, so there are bars of 100 on both sides of a frame of 720 lines.
      near(seen(file, 1.5, [0.12, 0.95]), left, `clip, left bottom of ${file}`);
      near(seen(file, 1.5, [0.88, 0.95]), right, `clip, right bottom of ${file}`);
      near(seen(file, 1.5, [0.5, 0.05]), lit(GREY, tone), `clip, middle top of ${file}`);
      near(seen(file, 1.5, [0.01, 0.5]), [0, 0, 0], `bars of ${file}`);
      near(seen(file, 0.5, [0.38, 0.62]), left, `overlay in ${file}`, 14);
      near(seen(file, 0.5, [0.62, 0.62]), right, `overlay in ${file}`, 14);
    }
    const [small, big] = [join(dir, 'x.png'), join(dir, 'y.png')];
    await look(p, { target: 'kart', when: '1', out: small });
    near(seen(small, 0, [0.05, 0.95]), left, 'look');
    const hq = await look(p, { target: 'kart', when: '1', hq: true, out: big });
    assert.deepEqual([hq.w, hq.h], [900, 600]);
    near(seen(big, 0, [0.95, 0.95]), right, 'look --hq', 5);

    const { lines } = await savePhotos(p, ['kart'], {});
    const saved = join(dir, 'kart-kurgu.jpg');
    assert.equal(lines[0], saved);
    const { w, h } = await probe(saved);
    assert.deepEqual([w, h], [900, 600]);
    // Every program reads a JPEG by the older colour rules.
    const jpeg = ',scale=in_color_matrix=bt601,format=rgb24';
    near(seen(saved, 0, [0.05, 0.95], jpeg), left, 'saved', 5);
    near(seen(saved, 0, [0.95, 0.95], jpeg), right, 'saved', 5);
  });

  test('taking it back needs nothing new, and what others were edited to stays', async () => {
    const dir = await project();
    const { p } = await edit(dir, 'canvas 1280x720; add kart 0-1');
    await renderPreview(p);
    const plain = readFileSync(p.at('src', 'kart', 'proxy.mp4'));
    const { p: edited } = await edit(dir, 'photo kart saturation=-100');
    assert.equal((await renderPreview(edited)).encoded, 1);
    near(seen(edited.at('preview.mp4'), 0.5, [0.02, 0.05]), lit(RED, { saturation: -100 }), 'grey');
    assert.deepEqual(readFileSync(p.at('src', 'kart', 'proxy.mp4')), plain, 'the small copy of the photo as it was taken stays');
    await withLock(dir, 'project', () => undo(openProject(dir, { locked: true }), 1));
    assert.equal((await renderPreview(openProject(dir))).encoded, 0);
    const files = readdirSync(p.at('src', 'kart', 'edited')).length;
    const { p: again } = await edit(dir, 'photo kart saturation=-100');
    assert.equal((await renderPreview(again)).encoded, 0);
    assert.equal(readdirSync(p.at('src', 'kart', 'edited')).length, files);
  });

  test('a frame, effects and see-through parts', async () => {
    const dir = await project();
    ff(['-f', 'lavfi', '-i', 'color=0xC83C32@1:s=400x400,format=rgba', '-vf', "geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lt(X,200),255,0)'", '-frames:v', '1', join(dir, 'logo.png')]);
    await ingestFile(dir, join(dir, 'logo.png'));
    const { p } = await edit(dir, 'canvas 1280x720; photo kart frame=10:white vignette=60 sharpen=30; photo logo flip=h light=30; add film 0-1; over logo pos=center size=40');
    const { file } = (await savePhotos(p, ['kart'], { longest: 600 })).saved[0];
    const { w, h } = await probe(file);
    assert.deepEqual([w, h], [600, 470], '1200x900 with 90 on every side, 600 wide');
    near(seen(file, 0, [0.02, 0.5]), [255, 255, 255], 'the frame', 3);
    const [middle, side] = [seen(file, 0, [0.5, 0.5]), seen(file, 0, [0.5, 0.1])];
    assert.ok(side[0] < middle[0] - 8, `darker outside: ${side} and ${middle}`);
    assert.throws(() => applyOps(p.state, 'photo logo blur=20', { sourceIds: ['logo'], source: () => ({ kind: 'image', w: 400, h: 400, alpha: true, frames: () => 300 }) }), /logo has see-through parts/);
    for (const film of [(await renderPreview(p)).file, (await renderFinal(p, { encoder: 'x264' })).file]) {
      near(seen(film, 0.5, [0.42, 0.5]), [0x30, 0x50, 0x30], `left of the logo is empty now in ${film}`, 12);
      near(seen(film, 0.5, [0.58, 0.5]), lit([200, 60, 50], { light: 30 }), `right of the logo in ${film}`, 14);
    }
    const out = (await savePhotos(p, ['logo'], {})).saved[0].file;
    assert.match(out, /logo-kurgu\.png$/);
    assert.equal((await probe(out)).alpha, true);
  });

  test('one that could have see-through parts and has none is a photo like any other', async () => {
    const dir = await project(',format=rgba');
    ff(['-i', join(dir, 'kart.png'), '-vf', 'format=rgba', '-frames:v', '1', join(dir, 'dolu.png')]);
    await ingestFile(dir, join(dir, 'dolu.png'));
    const { p } = await edit(dir, 'photo dolu blur=100 light=20; add film 0-1; over dolu pos=center size=40');
    const [{ file }] = (await savePhotos(p, ['dolu'], {})).saved;
    assert.match(file, /dolu-kurgu\.jpg$/);
    // Soft where the red square ended.
    const edge = (f, at) => { const row = colours(f, 64, 48, at); return row.slice(6 * 64 + 10, 6 * 64 + 22).filter(([r, g]) => r - g > 25 && r - g < 115).length; };
    assert.ok(edge(join(dir, 'kart.png')) === 0 && edge(file) >= 2, `${edge(join(dir, 'kart.png'))} ${edge(file)}`);
    await savePhotos(p, ['dolu'], { out: join(dir, 'baska.jpg') });
  });

  test('each has a file of its own, also when two differ only in their ending', async () => {
    const dir = await project();
    card(join(dir, 'kart.jpg'), ',negate');
    await ingestFile(dir, join(dir, 'kart.jpg'));
    const { p } = await edit(dir, 'photo all light=10');
    const save = async (id, how) => { const { saved: [{ file }] } = await savePhotos(p, [id], how); return [basename(file), seen(file, 0, [0.5, 0.5])[0] > 128 ? 'bright' : 'dark']; };
    assert.deepEqual(await save('kart'), ['kart-kurgu.jpg', 'bright']);
    const [name, is] = await save('kart_2');
    assert.deepEqual([name, is], ['kart-kurgu 2.jpg', 'bright']);
    const all = () => readdirSync(dir).filter((f) => /-kurgu/.test(f)).sort();
    await save('kart_2');
    await save('kart');
    assert.deepEqual(all(), ['kart-kurgu 2.jpg', 'kart-kurgu.jpg'], 'saved again, each goes where it was');
    // Someone puts a file of theirs there while the photo is being made.
    const made = savePhotos(p, ['kart'], { out: join(dir, 'son.jpg') });
    const soon = setInterval(() => { if (existsSync(join(dir, 'son.jpg'))) return; writeFileSync(join(dir, 'son.jpg'), 'mine'); }, 1);
    await assert.rejects(made, /son\.jpg exists and was not made by kurgu/).finally(() => clearInterval(soon));
    assert.equal(readFileSync(join(dir, 'son.jpg'), 'utf8'), 'mine');
  });

  test('when the file of one is missing the others are saved, and it is named', async () => {
    const dir = await project();
    for (const n of ['a', 'b']) { card(join(dir, `${n}.png`)); await ingestFile(dir, join(dir, `${n}.png`)); }
    rmSync(join(dir, 'a.png'));
    const p = openProject(dir);
    const { saved, lost } = await savePhotos(p, ['all'], {});
    assert.deepEqual([saved.map((s) => s.id), lost.length], [['kart', 'b'], 1]);
    assert.match(lost[0], /^a was not saved: the source file of "a" is missing/);
    await assert.rejects(savePhotos(p, ['a'], {}), /the source file of "a" is missing/);
    const { status, stdout, stderr } = spawnSync(process.execPath, [BIN, 'photo', 'all'], { cwd: dir, encoding: 'utf8' });
    assert.equal(status, 1);
    assert.match(stdout, /b-kurgu\.jpg/);
    assert.match(stderr, /^error: a was not saved: the source file of "a" is missing/);
  });

  test('a small photo that stays to the end is measured like any other', async () => {
    const dir = await project();
    const { p } = await edit(dir, 'canvas 1280x720; add film 0-1; over kart pos=center size=40; color o1 auto; color o1 like=c1; color c1 like=o1');
    assert.equal(p.state.overs[0].end, Infinity);
  });

  test('several are saved into a folder; what kurgu did not make is not written over', async () => {
    const dir = await project();
    card(join(dir, 'iki.jpg'));
    await ingestFile(dir, join(dir, 'iki.jpg'));
    const { p } = await edit(dir, 'photo all light=10');
    const { saved } = await savePhotos(p, ['all'], { out: join(dir, 'hazir') + '/' });
    assert.deepEqual(saved.map((s) => s.file.replace(/\\/g, '/').split('/').slice(-2).join('/')).sort(), ['hazir/iki.jpg', 'hazir/kart.jpg']);
    writeFileSync(join(dir, 'benim.jpg'), 'x');
    await assert.rejects(savePhotos(p, ['kart'], { out: join(dir, 'benim.jpg') }), /--force/);
    await assert.rejects(savePhotos(p, ['film'], {}), /"film" is a video/);
    await assert.rejects(savePhotos(p, ['kart', 'iki'], { out: join(dir, 'tek.jpg') }), /one file .*2 photos/);
    assert.ok(!existsSync(join(dir, 'tek.jpg')));
  });
});
