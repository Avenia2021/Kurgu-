import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ensureSource, expandInputs, ingestFile, makeId, readScenes } from '../src/ingest.mjs';
import { edit } from '../src/edit.mjs';
import { openProject, sourceProblems } from '../src/project.mjs';
import { deriveCanvas } from '../src/timeline.mjs';
import { colours, ff, frameIds, media, probeJson, seq, tempDir } from './helpers.mjs';

test('source names are ASCII, start with a letter and never clash', () => {
  const used = new Set();
  const id = (n) => { const r = makeId(n, used); used.add(r); return r; };
  assert.equal(id('Çekim İlk Gün.MP4'), 'cekim_ilk_gun');
  assert.equal(id('ışık.mov'), 'isik');
  assert.equal(id('20241201_123.mp4'), 'v20241201_123');
  assert.equal(id('cekim.mp4'), 'cekim');
  assert.equal(id('cekim.mov'), 'cekim_2');
  assert.equal(id('c1.mp4'), 'src_c1');
  assert.equal(id('con.mp4'), 'src_con');
  assert.equal(id('tl.mp4'), 'src_tl');
  assert.equal(id('日本.mp4'), 'src');
  assert.ok(id(`${'uzun '.repeat(20)}.mp4`).length <= 24);
  // The date phones put in every name says little; the time behind it tells the files apart.
  assert.equal(id('VID_20260714_183012.mp4'), 'vid_183012');
  assert.equal(id('VID_20260715_183012.mp4'), 'vid_183012_2');
  assert.equal(id('PXL_20260714_183012345.mp4'), 'pxl_183012345');
  assert.equal(id('20260714_183012.mp4'), 'v183012');
  assert.equal(id('WhatsApp Video 2026-07-14 at 18.30.12.mp4'), 'whatsapp_video_183012');
  assert.equal(id('Ekran Kaydı 2026-07-14 183012.mp4'), 'ekran_kaydi_183012');
  assert.equal(id('IMG_20260714.jpg'), 'img_20260714');
});

test('the canvas follows the first video at a standard rate', () => {
  const c = (w, h, fps) => { const r = deriveCanvas({ w, h, fps }); return `${r.w}x${r.h}@${r.fps}`; };
  assert.equal(c(1920, 1080, 29.97), '1920x1080@30');
  assert.equal(c(1080, 1920, 23.976), '1080x1920@24');
  assert.equal(c(1279, 719, 59.94), '1280x720@60');
  assert.equal(c(1920, 1080, 15), '1920x1080@30');
  assert.equal(c(1920, 1080, 240), '1920x1080@60');
  assert.equal(c(1920, 1080, 29.3), '1920x1080@30');
});

test('scene changes are certain frames, hours into a recording, too', () => {
  const file = join(tempDir(), 'scenes.txt');
  writeFileSync(file, 'frame:0    pts:0       pts_time:0\nlavfi.scene_score=0.000000\nframe:1    pts:41      pts_time:0.683333\nlavfi.scene_score=0.512\nframe:2    pts:648001  pts_time:10800\nlavfi.scene_score=0.400000\n');
  assert.deepEqual(readScenes(file, 60).map((t) => Math.round(t * 60 * 1000) / 1000), [41, 648001]);
  assert.deepEqual(readScenes(`${file}.no`, 60), []);
});

describe('ingest', { concurrency: 3 }, () => {
test('ingest makes an all-intra proxy with the right frames, sound and analysis', async () => {
  const dir = tempDir(['say.mp4']);
  const r = await ingestFile(dir, join(dir, 'say.mp4'));
  assert.equal(r.id, 'say');
  const p = openProject(dir);
  assert.deepEqual(p.state.canvas, { w: 640, h: 360, fps: 30, fit: 'cover' });
  assert.equal(p.sources.say.path, 'say.mp4');
  assert.equal(p.sources.say.dur, 6);
  assert.deepEqual([r.meta.frames, r.meta.proxy.w, r.meta.proxy.h], [180, 960, 540]);
  const proxy = p.at('src', 'say', 'proxy.mp4');
  assert.deepEqual(frameIds(proxy), seq(0, 180));
  const { packets } = probeJson(proxy, '-show_entries', 'packet=flags');
  assert.equal(packets.length, 180);
  assert.ok(packets.every((x) => x.flags.startsWith('K')));
  const bytes = statSync(p.at('src', 'say', 'audio.pcm')).size;
  assert.ok(Math.abs(bytes / 4 - 288000) < 2100, `${bytes / 4} samples`);
  assert.deepEqual(r.meta.silences.map(([a, b]) => [Math.round(a), Math.round(b)]), [[1, 2], [3, 4], [5, 6]]);
  assert.ok(Math.abs(r.meta.audio.peak - -10.5) < 1, `peak ${r.meta.audio.peak}`);
});

test('dark stretches are found, a night scene is not one', async () => {
  const dir = tempDir(['karanlik.mp4', 'gece.mp4']);
  const dark = async (f) => (await ingestFile(dir, join(dir, f))).meta.dark;
  assert.deepEqual(await dark('karanlik.mp4'), [[0, 1], [3, 4]]);
  assert.deepEqual(await dark('gece.mp4'), []);
});

const near = (got, want, name) => assert.ok(got.every((v, i) => Math.abs(v - want[i]) < 25), `${name}: ${got} instead of ${want}`);

test('a photo that was taken upright keeps its shape', async () => {
  const dir = tempDir(['yan.jpg']);
  const { source, meta } = await ingestFile(dir, join(dir, 'yan.jpg'), { dur: 1 });
  assert.deepEqual([source.w, source.h, meta.proxy.w, meta.proxy.h], [600, 800, 540, 720]);
  const rows = colours(openProject(dir).at('src', 'yan', 'proxy.mp4'), 1, 8);
  rows.forEach((c, i) => near(c, i < 2 ? [255, 0, 0] : [48, 96, 192], `row ${i}`));
});

test('see-through parts of a picture are black, whatever colour hides under them', async () => {
  const dir = tempDir(['saydam.png']);
  await ingestFile(dir, join(dir, 'saydam.png'), { dur: 1 });
  const [left, right] = colours(openProject(dir).at('src', 'saydam', 'proxy.mp4'), 2, 1);
  near(left, [255, 255, 255], 'left');
  near(right, [0, 0, 0], 'right');
});

test('the second ingest is free, a changed or forced file is read again', async () => {
  const dir = tempDir(['sessiz.mp4']);
  const file = join(dir, 'sessiz.mp4');
  assert.equal((await ingestFile(dir, file)).reused, false);
  assert.equal((await ingestFile(dir, file)).reused, true);
  assert.equal((await ingestFile(dir, file, { force: true })).reused, false);
  copyFileSync(media('say.mp4'), file);
  utimesSync(file, new Date(), new Date(Date.now() - 5000));
  const again = await ingestFile(dir, file);
  assert.deepEqual([again.id, again.reused, again.meta.frames], ['sessiz', false, 180]);
  assert.equal(openProject(dir).sources.sessiz.dur, 6);
  rmSync(openProject(dir).cache, { recursive: true });
  assert.equal((await ensureSource(openProject(dir), 'sessiz')).frames, 180);
  rmSync(file);
  assert.equal((await ensureSource(openProject(dir), 'sessiz')).frames, 180);
  rmSync(openProject(dir).cache, { recursive: true });
  await assert.rejects(ensureSource(openProject(dir), 'sessiz'), /source file of "sessiz" is missing/);
});

test('silent video, music with cover art, still, long sound and rotated video', async () => {
  const dir = tempDir(['sessiz.mp4', 'muzik.mp3', 'foto.jpg', 'uzunses.mp4', 'dik.mp4']);
  const get = async (f, o) => (await ingestFile(dir, join(dir, f), o)).meta;
  const [quiet, music, photo, longer, tall] = [await get('sessiz.mp4'), await get('muzik.mp3'), await get('foto.jpg', { dur: 4 }), await get('uzunses.mp4'), await get('dik.mp4')];
  const p = openProject(dir);
  assert.equal(quiet.audio, null);
  assert.ok(!existsSync(p.at('src', 'sessiz', 'audio.pcm')));
  assert.deepEqual([music.kind, music.proxy, Math.round(music.dur)], ['audio', null, 8]);
  assert.deepEqual([photo.kind, photo.frames, photo.proxy.w, photo.proxy.h, photo.audio], ['image', 120, 720, 540, null]);
  assert.deepEqual([longer.frames, longer.dur], [60, 2]);
  assert.deepEqual([tall.proxy.w, tall.proxy.h], [540, 960]);
  assert.equal(p.state.canvas.w, 640);
});

test('scene changes are found, and a picture without any is fine', async () => {
  const dir = tempDir(['duragan.mp4', 'sahne.mp4']);
  const still = await ingestFile(dir, join(dir, 'duragan.mp4'));
  assert.deepEqual([still.meta.frames, still.meta.scenes], [60, []]);
  const cut = await ingestFile(dir, join(dir, 'sahne.mp4'));
  assert.deepEqual([cut.meta.frames, cut.meta.scenes], [60, [1]]);
});

test('awkward file names all work', async () => {
  const dir = tempDir();
  mkdirSync(join(dir, 'alt klasör'));
  const files = ["Ayşe'nin videosu %100 [son] (1).mp4", 'alt klasör/2024 & 2025 #1;x.mp4', 'alt klasör/a.mp4', 'a.mp4'];
  if (process.platform !== 'win32') files.push('a:b.mp4');
  const ids = [];
  for (const f of files) {
    copyFileSync(media('sessiz.mp4'), join(dir, f));
    ids.push((await ingestFile(dir, join(dir, f))).id);
  }
  copyFileSync(media('foto.jpg'), join(dir, 'kare %d.jpg'));
  ids.push((await ingestFile(dir, join(dir, 'kare %d.jpg'))).id);
  assert.deepEqual(ids.slice(0, 4), ['ayse_nin_videosu_100_son', 'v2024_2025_1_x', 'a', 'a_2']);
  assert.equal(ids.at(-1), 'kare_d');
  assert.equal(openProject(dir).sources.a.path, 'alt klasör/a.mp4');
});

test('several files ingested at once all land in the project', async () => {
  const dir = tempDir(['say.mp4', 'sessiz.mp4', 'r60.mp4', 'foto.jpg']);
  await Promise.all(['say.mp4', 'sessiz.mp4', 'r60.mp4', 'foto.jpg'].map((f) => ingestFile(dir, join(dir, f))));
  assert.deepEqual(Object.keys(openProject(dir).sources).sort(), ['foto', 'r60', 'say', 'sessiz']);
});

test('folders and patterns expand to media files, bad input is explained', async () => {
  const dir = tempDir(['say.mp4', 'foto.jpg']);
  copyFileSync(media('say.mp4'), join(dir, 'notlar.txt'));
  assert.deepEqual(expandInputs([dir]).map((f) => f.slice(dir.length + 1)), ['foto.jpg', 'say.mp4']);
  assert.deepEqual(expandInputs([join(dir, '*.mp4')]).map((f) => f.slice(dir.length + 1)), ['say.mp4']);
  assert.throws(() => expandInputs([join(dir, '*.mov')]), /no files match/);
  assert.throws(() => expandInputs([join(dir, 'yok.mp4')]), /no such file/);
  assert.deepEqual(expandInputs([join(dir, 'notlar.txt')]).length, 1);
  const { writeFileSync } = await import('node:fs');
  writeFileSync(join(dir, 'bozuk.mp4'), 'bu bir video değil');
  await assert.rejects(ingestFile(dir, join(dir, 'bozuk.mp4')), (e) => /cannot read .*bozuk\.mp4/.test(e.message) && !e.message.includes('\n'));
});
});

test('the name of a file that is gone is not given to one for which the settings make no sense', async () => {
  const dir = tempDir(['say.mp4', 'foto.jpg', 'sessiz.mp4']);
  for (const f of ['say.mp4', 'foto.jpg']) await ingestFile(dir, join(dir, f));
  await edit(dir, 'photo foto light=20; add say 0-4 speed=2; add foto 0-1');
  for (const f of ['say.mp4', 'foto.jpg']) rmSync(join(dir, f));
  await assert.rejects(ingestFile(dir, join(dir, 'sessiz.mp4'), { id: 'foto' }), /sessiz\.mp4 is no photo, but "foto" has settings of a photo; take them off first \(photo foto off\)/);
  copyFileSync(media('foto.jpg'), join(dir, 'yeni.jpg'));
  await assert.rejects(ingestFile(dir, join(dir, 'yeni.jpg'), { id: 'say' }), /yeni\.jpg cannot take the place of "say": clip c1: a photo has no speed/);
  assert.equal(openProject(dir).sources.say.path, 'say.mp4');
  await edit(dir, 'photo foto off');
  assert.equal((await ingestFile(dir, join(dir, 'sessiz.mp4'), { id: 'foto' })).id, 'foto');
  assert.equal(openProject(dir).state.clips[1].src, 'foto');
});

test('a source that moved is found again under its old name', async () => {
  const dir = tempDir(['say.mp4']);
  await ingestFile(dir, join(dir, 'say.mp4'), { id: 'cekim' });
  await edit(dir, 'add cekim 1-2');
  // While the old file is there, the name is taken.
  copyFileSync(media('sessiz.mp4'), join(dir, 'baska.mp4'));
  await assert.rejects(ingestFile(dir, join(dir, 'baska.mp4'), { id: 'cekim' }), /the name "cekim" belongs to say\.mp4/);
  mkdirSync(join(dir, 'ham'));
  renameSync(join(dir, 'say.mp4'), join(dir, 'ham', 'yeni ad.mp4'));
  assert.match(sourceProblems(openProject(dir))[0], /the file of "cekim" is missing: .*; if it moved: kurgu ingest "<new place>" --id cekim$/);
  const r = await ingestFile(dir, join(dir, 'ham', 'yeni ad.mp4'), { id: 'cekim' });
  assert.deepEqual([r.id, r.reused], ['cekim', true]);
  const p = openProject(dir);
  assert.deepEqual([p.sources.cekim.path, p.state.clips.length, sourceProblems(p)], ['ham/yeni ad.mp4', 1, []]);
});

test('a film that holds not one whole picture is told and does not stay in the project', async () => {
  const dir = tempDir(['say.mp4']);
  const whole = join(dir, 'tam.mov');
  ff(['-i', media('say.mp4'), '-c', 'copy', '-movflags', '+faststart', whole]);
  const data = readFileSync(whole);
  writeFileSync(join(dir, 'kesik.mov'), data.subarray(0, data.indexOf('mdat') + 90));
  await assert.rejects(ingestFile(dir, join(dir, 'kesik.mov')), /kesik\.mov/);
  const p = openProject(dir);
  assert.deepEqual([Object.keys(p.sources), p.state.canvas], [[], null]);
  // The next one gives the video its shape, and one that is there already is not lost.
  assert.equal((await ingestFile(dir, whole)).gaveCanvas, true);
  await edit(dir, 'add tam 0-1');
  writeFileSync(whole, data.subarray(0, data.indexOf('mdat') + 90));
  await assert.rejects(ingestFile(dir, whole), /tam\.mov/);
  assert.deepEqual(Object.keys(openProject(dir).sources), ['tam']);
});
