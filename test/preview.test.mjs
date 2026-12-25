import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ingestFile } from '../src/ingest.mjs';
import { edit } from '../src/edit.mjs';
import { openProject, sourceProblems } from '../src/project.mjs';
import { renderPreview } from '../src/render.mjs';
import { colours, ff, frameIds, media, oneScene, probeJson, seq, tempDir } from './helpers.mjs';

async function project(files, ops) {
  const dir = tempDir(files);
  for (const f of files) await ingestFile(dir, join(dir, f));
  await edit(dir, ops);
  return dir;
}
const md5 = (file, ...pre) => ff([...pre, '-i', file, '-map', '0:v', '-f', 'framemd5', '-']).toString().split('\n').filter((l) => l && l[0] !== '#').map((l) => l.split(',').at(-1).trim());
const facts = (file) => {
  const { streams, packets } = probeJson(file, '-show_entries', 'stream=codec_type,width,height,duration,nb_frames,r_frame_rate:packet=pts,stream_index');
  return { v: streams.find((s) => s.codec_type === 'video'), a: streams.find((s) => s.codec_type === 'audio'), pts: packets.filter((x) => x.stream_index === 0).map((x) => x.pts) };
};
// Loudness of each half second.
function levels(file) {
  const raw = ff(['-i', file, '-map', '0:a', '-ac', '1', '-ar', '8000', '-f', 's16le', '-']);
  const s = new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  return Array.from({ length: Math.floor(s.length / 4000) }, (_, i) => Math.sqrt(s.subarray(i * 4000, (i + 1) * 4000).reduce((n, x) => n + x * x, 0) / 4000));
}

describe('preview', { concurrency: 3 }, () => {
  test('cuts are copied: exact frames, untouched picture, even timing, sound in step', async () => {
    const dir = await project(['say.mp4'], 'add say 0.5-1.5 4-5 2.2333-2.9');
    const r = await renderPreview(openProject(dir));
    assert.deepEqual([r.copied, r.cached, r.encoded, r.fresh, r.frames], [3, 0, 0, false, 80]);
    const want = [...seq(15, 45), ...seq(120, 150), ...seq(67, 87)];
    assert.deepEqual(frameIds(r.file), want);
    const all = md5(openProject(dir).at('src', 'say', 'proxy.mp4'));
    assert.deepEqual(md5(r.file), want.map((i) => all[i]));
    const { v, a, pts } = facts(r.file);
    assert.deepEqual([v.width, v.height, v.nb_frames, v.r_frame_rate], [960, 540, '80', '30/1']);
    assert.deepEqual(pts, seq(0, 80).map((i) => i * 512));
    assert.ok(Math.abs(a.duration - 80 / 30) < 0.03);
    const [tone1, quiet1, tone2, tone3, tone4] = levels(r.file);
    assert.ok(tone1 > 3000 && quiet1 < 300 && tone2 > 3000 && tone3 > 3000 && tone4 > 3000, levels(r.file).join());
    assert.equal((await renderPreview(openProject(dir))).fresh, true);
  });

  test('a text only redraws the frames it covers', async () => {
    const dir = await project(['say.mp4'], `add say 0-2 3-5; text 'Ankara\\'da %100; a:b, [c] \\\\ "d" ğüşiöç' 0.5-1 box=1; text 'ÜST' 0.8-2.5 pos=top color=gold`);
    const p = openProject(dir);
    const r = await renderPreview(p);
    assert.deepEqual([r.frames, r.copied, r.encoded], [120, 2, 4]);
    const want = [...seq(0, 60), ...seq(90, 150)];
    const all = md5(p.at('src', 'say', 'proxy.mp4'));
    const got = md5(r.file);
    got.forEach((h, i) => assert.equal(h === all[want[i]], !(i >= 15 && i < 75), `frame ${i}`));
    assert.deepEqual(facts(r.file).pts, seq(0, 120).map((i) => i * 512));
  });

  test('the sound is made again only when something is heard differently', async () => {
    const dir = await project(['say.mp4'], 'add say 0-2 3-5');
    const at = (f) => openProject(dir).at('seg', f);
    const tracks = () => readdirSync(at('.')).filter((f) => f.endsWith('.m4a')).map((f) => `${f} ${statSync(at(f)).mtimeMs}`);
    const first = await renderPreview(openProject(dir));
    const before = tracks();
    assert.equal(before.length, 1);
    await edit(dir, `text 'x' 0-1; fit c2 contain`);
    const second = await renderPreview(openProject(dir));
    assert.deepEqual([second.fresh, second.clipped, tracks()], [false, first.clipped, before]);
    await edit(dir, 'vol c2 -20');
    assert.ok(levels((await renderPreview(openProject(dir))).file).at(-1) < 1500);
    assert.equal(tracks().length, 2);
  });

  test('reframing draws once; shorter or split clips reuse the drawn piece', async () => {
    const dir = await project(['dikine.mp4'], 'canvas 1080x1920; add dikine 1-4');
    const first = await renderPreview(openProject(dir));
    assert.deepEqual([first.encoded, first.frames], [1, 90]);
    assert.deepEqual([facts(first.file).v.width, facts(first.file).v.height], [540, 960]);
    assert.deepEqual(frameIds(first.file, { axis: 'y' }), seq(30, 120));
    await edit(dir, 'trim c1 in+=0.5; cut 1-1.5');
    const second = await renderPreview(openProject(dir));
    assert.deepEqual([second.encoded, second.cached], [0, 2]);
    assert.deepEqual(frameIds(second.file, { axis: 'y' }), [...seq(45, 75), ...seq(90, 120)]);
    await edit(dir, 'trim c1 in-=1');
    assert.equal((await renderPreview(openProject(dir))).encoded, 1);
  });

  test('a zoomed clip is drawn, not copied, and shows the middle larger', async () => {
    const dir = await project(['say.mp4'], 'add say 1-2 3-4; fit c1 zoom=2');
    const r = await renderPreview(openProject(dir));
    assert.deepEqual([r.copied, r.encoded], [1, 1]);
    // Of the twelve bars the middle six fill the frame.
    const raw = ff(['-i', r.file, '-vf', 'scale=6:1:flags=area,format=gray', '-frames:v', '30', '-f', 'rawvideo', '-']);
    const seen = seq(0, 30).map((f) => seq(0, 6).reduce((v, b) => v | ((raw[f * 6 + b] > 125) << b), 0));
    assert.deepEqual(seen, seq(30, 60).map((f) => (f >> 3) & 63));
    assert.deepEqual(frameIds(r.file).slice(30), seq(90, 120));
  });

  test('a long clip is drawn in parts: the same frames, and each part is kept for itself', async () => {
    const dir = await project(['uzun.mp4'], 'add uzun 1-31.5; color c1 contrast=5');
    const shares = [];
    const first = await renderPreview(openProject(dir), { progress: (x) => shares.push(x) });
    assert.deepEqual([first.frames, first.encoded, first.pieces], [915, 3, 3]);
    assert.deepEqual(frameIds(first.file), seq(30, 945));
    assert.deepEqual(facts(first.file).pts, seq(0, 915).map((i) => i * 512));
    assert.ok(shares.length > 1 && shares.at(-1) === 1 && shares.every((x, i) => x > (shares[i - 1] ?? 0) && x <= 1), `${shares}`);
    // Cut elsewhere, and longer: only what was never drawn is new.
    await edit(dir, 'trim c1 in=5; trim c1 out=45');
    const second = await renderPreview(openProject(dir));
    assert.deepEqual([second.cached, second.encoded], [3, 2]);
    assert.deepEqual(frameIds(second.file), seq(150, 1350));
  });

  test('through a fade both clips keep running, frame by frame', async () => {
    const dir = await project(['dikine.mp4'], 'add dikine 1-2 3-4; fade c2 0.5 wipeleft');
    oneScene(dir, 'dikine');
    const r = await renderPreview(openProject(dir));
    assert.deepEqual([r.frames, r.copied, r.encoded], [60, 2, 1]);
    const strip = (x) => frameIds(r.file, { axis: 'y', vf: `crop=20:ih:${x}:0` });
    assert.deepEqual(strip('0'), [...seq(30, 68), ...seq(98, 120)], 'the clip that goes stays on the left to the last moment');
    assert.deepEqual(strip('iw-20'), [...seq(30, 53), ...seq(83, 120)], 'the one that comes enters on the right');
    assert.deepEqual(facts(r.file).pts, seq(0, 60).map((i) => i * 512));
    // A title in the middle needs only its own part drawn; drawn in parts, a fade shows the same.
    const whole = strip('iw-20');
    await edit(dir, `text '.' 1-1.1 pos=top size=20`);
    for (const drawn of [1, 3]) {
      const s = await renderPreview(openProject(dir), { force: true });
      assert.deepEqual([s.frames, s.copied, s.encoded, s.cached], [60, 2, drawn, 3 - drawn]);
      assert.deepEqual(frameIds(s.file, { axis: 'y', vf: 'crop=20:ih:iw-20:0' }), whole);
      rmSync(join(dir, '.kurgu', 'seg'), { recursive: true });
    }
  });

  test('a fade never shows what comes after the scene', async () => {
    // Red until 1.0 s, then blue.
    const dir = await project(['sahne.mp4'], 'add sahne 0.5-1 1.2-2; fade c2 0.4');
    const { file } = await renderPreview(openProject(dir));
    const red = seq(0, 39).map((i) => colours(file, 1, 1, `select='eq(n,${i})'`)[0][0]);
    const want = seq(0, 39).map((i) => (i < 9 ? 254 : i >= 21 ? 0 : 254 * (1 - (i - 8) / 13)));
    red.forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 9, `frame ${i}: ${v} instead of ${want[i].toFixed(0)}`));
  });

  test('through black, from black and to white: the picture goes, titles over a cut stay', async () => {
    const dir = await project(['duragan.mp4'], `add duragan 0-1 1.2-2; fade c2 0.4 black; fade start 0.5; fade end 0.5 white; text 'XXXXXXXX' 0.7-1.3 pos=center size=300`);
    const { file, frames } = await renderPreview(openProject(dir));
    assert.equal(frames, 54);
    const grey = (vf) => [...ff(['-i', file, '-vf', `${vf},format=gray`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-'])];
    const corner = grey('crop=40:40:10:10,scale=1:1:flags=area');
    const full = corner[18];
    const part = (i) => (i < 15 ? i / 15 : i < 24 ? 1 : i < 30 ? (30 - i) / 7 : i < 36 ? (i - 29) / 7 : 1);
    corner.forEach((v, i) => { const want = i < 39 ? full * part(i) : full + ((255 - full) * (i - 38)) / 15; assert.ok(Math.abs(v - want) < 4, `frame ${i}: ${v} instead of ${want.toFixed(0)}`); });
    const title = grey('crop=600:120:180:210,scale=1:1:flags=area');
    assert.ok(Math.abs(title[29] - title[22]) < 45 && title[29] > 100, `the title is as bright at the cut: ${title.slice(20, 40)}`);
  });

  test('the sound of a video that goes to black goes, too', async () => {
    const dir = await project(['ugultu.mp4'], 'add ugultu 0-1 1.5-2.5; fade c2 0.4; fade end 0.5');
    const { file } = await renderPreview(openProject(dir));
    const [a, b, c, d] = levels(file);
    assert.ok(Math.abs(a / b - 1) < 0.15 && Math.abs(c / b - 1) < 0.15 && d < 0.75 * c, levels(file).join());
    const raw = ff(['-i', file, '-map', '0:a', '-ac', '1', '-ar', '8000', '-f', 's16le', '-']);
    const last = new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)).subarray(15600, 16000);
    assert.ok(Math.max(...last.map(Math.abs)) < 0.2 * c * 4, `${Math.max(...last.map(Math.abs))}`);
  });

  test('sources of other shapes, rates and kinds share one timeline', async () => {
    const dir = await project(['say.mp4', 'r60.mp4', 'r23976.mp4', 'sessiz.mp4', 'foto.jpg', 'muzik.mp3', 'uzunses.mp4'],
      'add say 0-1; add r60 1-2; add r23976 1-2; add sessiz 2-end; add foto 0-1; add uzunses; music muzik vol=-12');
    const r = await renderPreview(openProject(dir));
    assert.equal(r.frames, 210);
    const ids = frameIds(r.file);
    assert.equal(ids.length, 210);
    assert.deepEqual(ids.slice(0, 30), seq(0, 30));
    assert.deepEqual(ids.slice(90, 120), seq(60, 90));
    ids.slice(30, 60).forEach((v, i) => assert.ok(Math.abs(v - (60 + i * 2)) <= 1, `r60 ${i}: ${v}`));
    ids.slice(60, 90).forEach((v, i) => assert.ok(Math.abs(v - (30 + i) * 0.8) <= 1, `r23976 ${i}: ${v}`));
    const sound = levels(r.file);
    assert.ok(sound.slice(0, -1).every((l) => l > 700) && sound.at(-1) < 700 && sound.at(-1) > 100, `music under everything, fading at the end: ${sound.map(Math.round)}`);
  });

  test('colour tags of phone and HDR video do not break the join', async () => {
    const dir = tempDir(['say.mp4']);
    ff(['-i', media('say.mp4'), '-t', '1', '-an', '-vf', 'format=yuv420p10le,setparams=color_primaries=bt2020:color_trc=arib-std-b67:colorspace=bt2020nc:chroma_location=topleft', '-c:v', 'libx265', '-preset', 'ultrafast', '-x265-params', 'log-level=error', '-tag:v', 'hvc1', join(dir, 'hdr.mp4')]);
    await ingestFile(dir, join(dir, 'say.mp4'));
    const { meta } = await ingestFile(dir, join(dir, 'hdr.mp4'));
    assert.equal(meta.probe.hdr, 'hlg');
    await edit(dir, 'add say 0-0.5; add hdr 0-0.5; add say 1-1.5');
    const r = await renderPreview(openProject(dir));
    assert.deepEqual([r.copied, r.encoded], [3, 0]);
    assert.deepEqual(frameIds(r.file), [...seq(0, 15), ...seq(0, 15), ...seq(30, 45)]);
  });

  test('changing the canvas rate rebuilds what depends on it', async () => {
    const dir = await project(['say.mp4'], 'add say 1-2; canvas fps=25');
    const r = await renderPreview(openProject(dir));
    assert.deepEqual([r.frames, facts(r.file).v.r_frame_rate], [25, '25/1']);
    frameIds(r.file).forEach((v, i) => assert.ok(Math.abs(v - (30 + i * 1.2)) <= 1, `${i}: ${v}`));
  });

  test('a piece with a different stream header is noticed and remade', async () => {
    const dir = await project(['say.mp4'], `add say 0-1; text 'a' 0.5-1`);
    const p = openProject(dir);
    await renderPreview(p);
    const piece = readdirSync(p.at('seg')).find((f) => f.endsWith('.mp4'));
    ff(['-i', media('sessiz.mp4'), '-frames:v', '15', '-vf', 'scale=960:540', '-c:v', 'libx264', '-preset', 'medium', '-g', '1', '-video_track_timescale', '15360', p.at('seg', piece)]);
    const r = await renderPreview(p, { force: true });
    assert.deepEqual(frameIds(r.file).slice(0, 15), seq(0, 15));
    assert.equal(md5(r.file).length, 30);
    ff(['-v', 'error', '-xerror', '-i', r.file, '-f', 'null', '-']);
  });

  test('a preview open in a player does not stop the next one', { skip: process.platform !== 'win32' }, async () => {
    const dir = await project(['sessiz.mp4'], 'add sessiz 0-1');
    const { file } = await renderPreview(openProject(dir));
    const player = spawn('powershell', ['-NoProfile', '-Command', `$f=[IO.File]::Open($env:LOCKED,'Open','Read','Read'); 'open'; Start-Sleep 30`], { env: { ...process.env, LOCKED: file } });
    await new Promise((res) => { player.stdout.once('data', res); });
    try {
      await edit(dir, 'add sessiz 1-2');
      const r = await renderPreview(openProject(dir));
      assert.notEqual(r.file, file);
      assert.match(r.file, /preview-2\.mp4$/);
      assert.equal(frameIds(r.file).length, 60);
      assert.equal((await renderPreview(openProject(dir))).file, r.file);
    } finally { player.kill(); }
    await new Promise((res) => { player.once('close', res); });
    await edit(dir, 'add sessiz 2-3');
    assert.equal((await renderPreview(openProject(dir))).file, file);
    assert.ok(!existsSync(join(dir, '.kurgu', 'preview-2.mp4')));
  });

  test('an empty timeline and a vanished source are explained', async () => {
    const dir = await project(['sessiz.mp4'], 'add sessiz 0-1; clear');
    await assert.rejects(renderPreview(openProject(dir)), /timeline is empty/);
    await assert.rejects(edit(dir, 'add yok 0-1'), /no source "yok" \(sources: sessiz\)/);
  });

  test('the proxy follows a source that was replaced on disk', async () => {
    const dir = await project(['sessiz.mp4'], 'add sessiz 0-1');
    await renderPreview(openProject(dir));
    copyFileSync(media('foto.jpg'), join(dir, 'x.jpg'));
    ff(['-i', media('say.mp4'), '-ss', '2', '-t', '3', '-c:v', 'libx264', '-preset', 'ultrafast', '-an', join(dir, 'sessiz.mp4')]);
    assert.ok(statSync(join(dir, 'sessiz.mp4')).size > 0);
    const r = await renderPreview(openProject(dir));
    assert.equal(r.fresh, false);
    assert.deepEqual(frameIds(r.file), seq(60, 90));
  });

  test('a source replaced by a shorter one is noticed and the project stays usable', async () => {
    const dir = await project(['say.mp4'], 'add say 0-1 2-5');
    assert.deepEqual(sourceProblems(openProject(dir)), []);
    ff(['-i', media('say.mp4'), '-t', '1.5', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', join(dir, 'say.mp4')]);
    assert.match(sourceProblems(openProject(dir)).join(), /file of "say" changed.*kurgu ingest "say\.mp4"/);
    await ingestFile(dir, join(dir, 'say.mp4'));
    assert.deepEqual(sourceProblems(openProject(dir)), []);
    await assert.rejects(renderPreview(openProject(dir)), /c2 shows "say" from 2\.00 on, but that is only 1\.50s long; trim or remove it/);
    const { p } = await edit(dir, 'rm c2');
    assert.equal((await renderPreview(p)).frames, 30);
    rmSync(join(dir, 'say.mp4'));
    assert.match(sourceProblems(p).join(), /file of "say" is missing/);
    assert.equal((await renderPreview(p)).frames, 30);
  });

  test('music in the finished file is lower exactly while the clips speak', async () => {
    const dir = await project(['say.mp4', 'sessiz.mp4', 'muzik.mp3'], 'add say 0-1; add sessiz 0-3; add say 2-3; music muzik duck=12 fade=0');
    const { file } = await renderPreview(openProject(dir));
    const raw = ff(['-i', file, '-map', '0:a', '-af', 'aformat=sample_fmts=s16:sample_rates=48000:channel_layouts=mono', '-f', 's16le', '-']);
    const pcm = new Int16Array(raw.buffer, raw.byteOffset, raw.length >> 1);
    // How strong the 220 Hz of the music is in half a second; the clips sound at 440 Hz.
    const music = (sec) => {
      let [re, im] = [0, 0];
      for (let i = 0; i < 24000; i++) {
        const [x, w] = [pcm[Math.round(sec * 48000) + i], (2 * Math.PI * 220 * i) / 48000];
        re += x * Math.cos(w);
        im += x * Math.sin(w);
      }
      return 20 * Math.log10(Math.hypot(re, im));
    };
    const pause = music(2.2);
    for (const sec of [0.3, 4.2]) assert.ok(Math.abs(pause - music(sec) - 12) < 0.5, `${(pause - music(sec)).toFixed(1)} dB lower at ${sec}`);
  });
});
