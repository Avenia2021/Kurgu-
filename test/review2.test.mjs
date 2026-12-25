// Faults that an outside review of 0.13.0 found, one test for each.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check } from '../src/check.mjs';
import { edit } from '../src/edit.mjs';
import { formatBeats } from '../src/format.mjs';
import { voiceNotes } from '../src/hearing.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { openProject } from '../src/project.mjs';
import { renderPreview } from '../src/render.mjs';
import { captionsOf } from '../src/speech.mjs';
import { applyOps, emptyState, toJson } from '../src/timeline.mjs';
import { ff, ingestAll, media, tempDir } from './helpers.mjs';

const BIN = fileURLToPath(new URL('../bin/kurgu.mjs', import.meta.url));
const kurgu = (dir, ...args) => execFileSync(process.execPath, [BIN, ...args], { cwd: dir, encoding: 'utf8' });

// ---- without files

const F = 30;
const row = (n, f) => Array.from({ length: n }, (_, i) => f(i));
// Beats at 0.5, 1.1, 1.7 ...
const sarki = { sure: 1, bpm: 100, beats: row(300, (i) => 0.5 + 0.6 * i), accents: row(300, (i) => (i % 4 ? 0 : 2)) };
const SOURCES = {
  a: { kind: 'video', audio: true, fps: 30, dur: 60 }, b: { kind: 'video', audio: true, fps: 30, dur: 60 },
  foto: { kind: 'image', audio: false, dur: 10 }, sarki: { kind: 'audio', audio: true, dur: 180 },
};
const ctx = {
  sourceIds: Object.keys(SOURCES), checkFont() {}, scenes: () => [], beats: (id) => (id === 'sarki' ? sarki : null),
  source: (id) => SOURCES[id] && { ...SOURCES[id], frames: (f) => Math.round(SOURCES[id].dur * f) },
};
const start = { ...emptyState(), canvas: { w: 1920, h: 1080, fps: F, fit: 'cover' } };
const run = (ops, state = start) => applyOps(state, ops, ctx);
const ends = ({ state }) => { let at = 0; return state.clips.map((c) => { at += c.out - c.in; return Math.round((at / F) * 100) / 100; }); };

test('beat leaves a clip alone at whose end the music begins, however often it runs', () => {
  for (const at of [3, 3.2]) {
    const once = run(`add foto 0-3; add foto 0-2.9; add foto 0-3; music sarki at=${at}; beat all`);
    assert.equal(ends(once)[0], 3, `music at ${at}`);
    assert.equal(once.state.music[0].at, Math.round(at * F));
    const twice = run('beat all', once.state);
    assert.deepEqual(ends(twice), ends(once), `music at ${at}, again`);
  }
  // Music that began before the end of the clip is there to go by.
  assert.deepEqual(ends(run('add foto 0-3; music sarki at=2; beat all')), [3.1]);
});

test('beat does not show the same moment twice where a take was only split', () => {
  const r = run('add a 0-9; split 3 6; music sarki; beat all');
  const clips = toJson(r.state).clips;
  assert.deepEqual(clips.map((c) => [c.in, c.out]), [[0, 2.9], [2.9, 5.9], [5.9, 8.9]]);
  // The middle one is slowed down; it still goes on where the one before it stops.
  const slow = toJson(run('add a 0-9; split 3 6; speed c2 0.5; music sarki; beat all').state).clips;
  for (const i of [1, 2]) assert.ok(Math.abs(slow[i].in - slow[i - 1].out) < 0.034, JSON.stringify(slow));
});

test('what is named besides all counts, too, or is an error', () => {
  const s = run('add a 0-2; add b 0-2 speed=0.5; music sarki').state;
  assert.deepEqual([run('vol all m1 -6', s).state].flatMap((x) => [...x.clips, ...x.music].map((i) => i.vol)), [-6, -6, -6]);
  assert.equal(run('mute all m1', s).state.music[0].mute, true);
  assert.deepEqual(run('denoise all m1', s).state.music[0].denoise, 12);
  for (const op of ['vol all x9 -9', 'mute all c9', 'fit all c9 zoom=1.2', 'color all c9 light=5', 'fade all c9 0.5', 'speed all c9 2', 'beat all c9', 'denoise all c9', 'rmmusic all m9', 'duck all m9 10']) assert.throws(() => run(op, s), /no (clip|music) "|c9|x9|m9/, op);
  assert.throws(() => run('speed all * 1.1', s), /\*1\.1/);
  assert.throws(() => run('beat all 4', s), /every=4/);
});

test('beats are listed as far as the video goes', () => {
  const p = { sources: SOURCES, state: run('add foto 0-3; music sarki').state };
  assert.match(formatBeats(p, sarki, { m: p.state.music[0], all: true }).at(-1), /\(5, .*: 0\.50\S* 1\.10\S* 1\.70\S* 2\.30\S* 2\.90\S*$/);
});

// ---- with files

async function project(files, ops) {
  const dir = tempDir(files);
  await ingestAll(dir, files, ingestFile);
  if (ops) await edit(dir, ops);
  return openProject(dir);
}
function pcm(file) {
  const buf = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', '48000', '-f', 's16le', '-'], { maxBuffer: 1 << 28 });
  return new Int16Array(buf.buffer, buf.byteOffset, buf.length >> 1);
}
const level = (x, a, b) => { let sum = 0; const [i, n] = [Math.round(a * 48_000), Math.round(b * 48_000)]; for (let k = i; k < n; k++) sum += (x[k] / 32768) ** 2; return 10 * Math.log10(Math.max(1e-12, sum / (n - i))); };

describe('second review, with files', { concurrency: 4 }, () => {
  test('noise is taken from a sound without pictures, and the sound stays', async () => {
    const dir = tempDir(['sessiz.mp4', 'r60.mp4']);
    ff(['-i', media('fan.mp4'), '-vn', '-ar', '44100', '-c:a', 'pcm_s16le', join(dir, 'anlatim.wav')]);
    for (const f of ['sessiz.mp4', 'anlatim.wav', 'r60.mp4']) await ingestFile(dir, join(dir, f));
    // Also after the canvas got another frame rate than when the sound was read in.
    for (const canvas of ['canvas fps=30', 'canvas fps=25']) {
      await edit(dir, `clear; ${canvas}; add r60 0-5; music anlatim`);
      const plain = pcm((await renderPreview(openProject(dir))).file);
      await edit(dir, `denoise ${openProject(dir).state.music[0].id}`);
      const clean = pcm((await renderPreview(openProject(dir))).file);
      for (const t of [0.1, 2.1, 4.1]) assert.ok(Math.abs(level(clean, t, t + 0.8) - level(plain, t, t + 0.8)) < 2.5, `${canvas}: voice at ${t}: ${level(plain, t, t + 0.8)} -> ${level(clean, t, t + 0.8)}`);
      for (const t of [1.2, 3.2]) assert.ok(level(clean, t, t + 0.6) < level(plain, t, t + 0.6) - 8, `${canvas}: pause at ${t}: ${level(plain, t, t + 0.6)} -> ${level(clean, t, t + 0.6)}`);
    }
  });

  test('the note about uneven voices does not take every sound for a voice', async () => {
    const dir = tempDir(['say.mp4']);
    // Soft knocks, 45 dB below the other sound.
    ff(['-f', 'lavfi', '-i', 'color=gray:s=320x180:r=30:d=6', '-f', 'lavfi', '-i', "aevalsrc='0.0008*sin(2*PI*300*t)*lt(mod(t,1),0.4)':s=48000:c=stereo:d=6", '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'pcm_s16le', join(dir, 'sokak.mov')]);
    for (const f of ['say.mp4', 'sokak.mov']) await ingestFile(dir, join(dir, f));
    for (const ops of ['add say 0-6; add sokak 0-3', 'clear; add sokak 0-6; add say 0-3']) {
      await edit(dir, ops);
      assert.deepEqual(voiceNotes(openProject(dir)).filter((n) => /equally loud/.test(n)), [], ops);
    }
  });

  test('noise is looked for where the clips are, not in the whole recording', async () => {
    const dir = tempDir();
    // Speaks all the time in turns of a second; from 12 s on a fan runs.
    ff(['-f', 'lavfi', '-i', 'color=gray:s=320x180:r=30:d=24', '-f', 'lavfi', '-i', "aevalsrc='0.25*sin(2*PI*220*t)*lt(mod(t,2),1.2)':s=48000:c=mono:d=24", '-f', 'lavfi', '-i', 'anoisesrc=c=pink:a=0.12:r=48000:d=12', '-filter_complex', '[2]adelay=12000:all=1[n];[1][n]amix=inputs=2:normalize=0[a]', '-map', '0:v', '-map', '[a]', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'pcm_s16le', join(dir, 'fan.mov')]);
    await ingestFile(dir, join(dir, 'fan.mov'));
    const noise = async (ops) => { await edit(dir, `clear; ${ops}`); return voiceNotes(openProject(dir)).filter((n) => /noise in/.test(n)); };
    assert.deepEqual(await noise('add fan 0-10'), []);
    // Only the second of these two clips.
    const [late] = await noise('add fan 0-10 13-23');
    assert.match(late, /noise in fan lies only \d+ dB under the voice; denoise c3 takes it down/);
    // Cutting out the pauses does not make a noise of what is left.
    assert.deepEqual(await noise('add fan 0-1.2 2-3.2 4-5.2 6-7.2'), []);
  });

  test('a moving sticker does not decide the shape of the video', () => {
    const dir = tempDir(['say.mp4']);
    copyFileSync(media('bant.mov'), join(dir, 'aa bant.mov'));
    ff(['-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=10:d=1', join(dir, 'ab cikartma.gif')]);
    assert.match(kurgu(dir, 'ingest', '.'), /^canvas 640x360@30 cover, taken from say;/m);
  });

  test('check tells all that is wrong after a source got shorter, before it is read in again', async () => {
    const p = await project(['uzun.mp4'], 'add uzun 0-4 5-8 9-12');
    await edit(p.dir, 'add uzun 20-21');
    ff(['-i', media('uzun.mp4'), '-t', '7', '-c:v', 'libx264', '-preset', 'ultrafast', '-y', join(p.dir, 'uzun.mp4')]);
    const { warnings, lines } = await check(openProject(p.dir));
    for (const c of ['c2 runs', 'c3 lies', 'c4 lies']) assert.ok(warnings.some((w) => w.includes(c)), `${c}: ${warnings.join(' | ')}`);
    assert.ok(lines.length);
  });

  test('music past the end of its file is named', async () => {
    const p = await project(['sessiz.mp4', 'muzik.mp3'], 'add sessiz 0-3; music muzik 5-7');
    p.sources.muzik.dur = 4;
    const { overruns } = await import('../src/project.mjs');
    assert.match(overruns(p).join('\n'), /^m1 lies past the end of "muzik", which is 4\.00s long/m);
  });

  test('words are found again when the video moves a second time', async () => {
    const dir = tempDir();
    copyFileSync(media('say.mp4'), join(dir, 'vid.mp4'));
    writeFileSync(join(dir, 'vid.srt'), '1\n00:00:00,500 --> 00:00:02,000\nMerhaba dostlar\n');
    await ingestFile(dir, join(dir, 'vid.mp4'));
    await edit(dir, 'add vid 0-4; captions');
    renameSync(join(dir, 'vid.mp4'), join(dir, 'tatil 1.mp4'));
    await ingestFile(dir, join(dir, 'tatil 1.mp4'), { id: 'vid' });
    assert.equal(captionsOf(openProject(dir)).length, 1);
    mkdirSync(join(dir, 'alt'));
    for (const f of ['tatil 1.mp4', 'vid.srt']) renameSync(join(dir, f), join(dir, 'alt', f));
    await ingestFile(dir, join(dir, 'alt', 'tatil 1.mp4'), { id: 'vid' });
    assert.equal(captionsOf(openProject(dir)).length, 1);
  });
});
