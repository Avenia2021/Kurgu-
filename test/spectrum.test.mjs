import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { look } from '../src/look.mjs';
import { readProject } from '../src/project.mjs';
import { colours, ff, probeJson, tempDir } from './helpers.mjs';
import { RATE, speech } from './speaker.mjs';

// Files that hold nothing but the sound of an expression in t.
async function sounds(files, { video, ops } = {}) {
  const dir = tempDir();
  for (const [name, expr, d = 4] of files) {
    const file = join(dir, video ? `${name}.mp4` : `${name}.wav`);
    ff([...(video ? ['-f', 'lavfi', '-i', `testsrc2=s=320x180:r=30:d=${d}`] : []), '-f', 'lavfi', '-i', `aevalsrc='${expr}':s=48000:d=${d}`, ...(video ? ['-pix_fmt', 'yuv420p', '-shortest', '-b:a', '256k'] : ['-c:a', 'pcm_s16le']), file]);
    await ingestFile(dir, file);
  }
  if (ops) await edit(dir, ops);
  return { dir, p: await readProject(dir) };
}
const tone = (hz, amp, from = 0, to = 99) => `${amp}*sin(2*PI*${hz}*t)*between(t,${from},${to})`;
const [LOW, HIGH] = [60, 12000];
const heightOf = (hz, H) => Math.round(H * (1 - Math.log(hz / LOW) / Math.log(HIGH / LOW)));
// How bright the picture is where a frequency is at a time, both given as in the sound.
function brightness(r, [from, to]) {
  const { W, H } = r.spectrum;
  return (t, hz) => {
    const [x, y] = [Math.round(((t - from) / (to - from)) * W), heightOf(hz, H)];
    return Math.max(...colours(r.file, 1, 6, `crop=6:12:${x - 3}:${Math.max(0, y - 6)}`).map((c) => (c[0] + c[1] + c[2]) / 3));
  };
}

describe('the picture of a sound', { concurrency: 2 }, () => {
  test('shows what is heard when, and how high it is', async () => {
    const { p } = await sounds([['ses', `${tone(1000, 0.3, 0, 1)}+${tone(200, 0.3, 2, 3)}+${tone(5000, 0.1, 3, 4)}`]]);
    const r = await look(p, { target: 'ses', sound: true });
    const at = brightness(r, [0, 4]);
    for (const [t, hz] of [[0.5, 1000], [2.5, 200], [3.5, 5000]]) assert.ok(at(t, hz) > 65, `${t}s ${hz} Hz: ${at(t, hz)}`);
    for (const [t, hz] of [[0.5, 4000], [1.5, 1000], [1.5, 200], [2.5, 1000], [3.5, 500]]) assert.ok(at(t, hz) < 45, `${t}s ${hz} Hz: ${at(t, hz)}`);
    const [s] = probeJson(r.file, '-show_entries', 'stream=width,height').streams;
    assert.deepEqual([s.width, s.height], [r.w, r.h]);
    assert.match(r.file, /ses_0\.00-4\.00_sound\.jpg$/);
    assert.match(r.lines[1], /^\d+x\d+ .*\| ses 0\.00-4\.00, from 60 Hz at the bottom to 12 kHz, over its wave$/);
    assert.match(r.lines.join('\n'), /^loud parts -1\d dB, quiet parts -\d+ dB, peak -13 dB$/m);
    assert.match(r.lines.join('\n'), /^silence: 1\.0\d-2\.00 \(green\)$/m);
    assert.doesNotMatch(r.lines.join('\n'), /hum|distorted/);
    // A part of it.
    const part = await look(p, { target: 'ses', when: '2-3', sound: true });
    assert.ok(brightness(part, [2, 3])(2.5, 200) > 110);
  });

  test('sides that are each other\'s opposite do not cancel out, and what is too high is not drawn lower down', async () => {
    const hum = '+0.01*sin(2*PI*50*t)+0.01*sin(2*PI*100*t)';
    const { p } = await sounds([['ters', `${tone(1000, 0.3)}${hum}|-1*(${tone(1000, 0.3)}${hum})`], ['tiz', tone(16000, 0.3)]]);
    const turned = await look(p, { target: 'ters', sound: true });
    assert.ok(brightness(turned, [0, 4])(2, 1000) > 65);
    assert.match(turned.lines.join('\n'), /^hum: 50 Hz/m);
    const high = brightness(await look(p, { target: 'tiz', sound: true }), [0, 4]);
    for (const hz of [4000, 8000]) assert.ok(high(2, hz) < 25, `${hz} Hz: ${high(2, hz)}`);
  });

  test('a hum is exactly what the wall gives, and never stops: notes and drums are none', async () => {
    const chord = [97.999, 146.832, 195.998, 246.942].map((hz) => tone(hz, 0.08)).join('+');
    const { p } = await sounds([
      ['akor', `${chord}+0.001*sin(2*PI*3100*t)`, 5],
      ['davul', '0.5*sin(2*PI*50*t)*exp(-14*mod(t,0.5))+0.002*(random(0)-0.5)', 5],
      ['cinlama', tone(3050, 0.2), 5],
      // A fridge that goes on after three seconds.
      ['dolap', `${tone(440, 0.3, 0.5, 1.5)}+${tone(700, 0.3, 4, 5)}+between(t,3,8)*(0.01*sin(2*PI*50.02*t)+0.01*sin(2*PI*100.04*t))+0.0005*(random(0)-0.5)`, 8],
    ]);
    const hum = async (target, when) => (await look(p, { target, when, sound: true })).lines.find((l) => /^hum/.test(l));
    for (const none of ['akor', 'davul', 'cinlama']) assert.equal(await hum(none), undefined, none);
    const [, from, to] = /^hum at (\d\.\d\d)-(\d\.\d\d): 50 Hz and its multiples stand out by \d+ dB; denoise takes them down$/.exec(await hum('dolap')) ?? [];
    assert.ok(Math.abs(from - 3) < 0.5 && Math.abs(to - 8) < 0.1, `${from}-${to}`);
    // What is asked for may be short; the recording around it tells.
    assert.match(await hum('dolap', '6-6.6'), /^hum: 50 Hz/);
    assert.equal(await hum('dolap', '0-0.6'), undefined);
  });

  test('of a clip it is told what was recorded too loud and what is made too loud here', async () => {
    const voice = '(0.5*sin(2*PI*130*t)+0.35*sin(2*PI*260*t+1)+0.3*sin(2*PI*520*t+2))*(0.5+0.5*sin(2*PI*1.5*t))';
    const { dir, p } = await sounds([['temiz', `0.6*${voice}`], ['asiri', `clip(2*${voice},-1,1)`]], { video: true, ops: 'add temiz 0-2; add asiri 0-2' });
    const lines = async (project, target = 'tl') => (await look(project, { target, sound: true })).lines.join('\n');
    const said = async (ops) => lines((await edit(dir, ops)).p);
    const first = await lines(p);
    assert.match(first, /^distorted, it was recorded too loud \(vol does not mend that\): c2 2\.\d\d-2\.\d\d 2\./m);
    assert.match(await lines(p, 'asiri'), /^distorted for [34]\d% of the time, it was recorded too loud \(vol does not mend that\): 0\.\d\d-/m);
    assert.doesNotMatch(first, /: c1 |too loud here/);
    // It stays distorted when it is quieter, and music does not hide it.
    assert.match(await said('vol c2 -12; music temiz vol=-10'), /^distorted.*: c2 /m);
    const louder = await said('rmmusic all; rm c2; vol c1 15');
    assert.match(louder, /^too loud here by up to \d+ dB, the tops of the waves are cut off: \d\.\d\d-.*; lower the level: c1 has vol 15$/m);
    assert.doesNotMatch(louder, /recorded/);
  });

  test('a hum under the voice and sound that is too loud are told', async () => {
    const voice = `${tone(440, 0.3, 0.5, 1.5)}+${tone(700, 0.3, 2.2, 3.4)}`;
    const { p } = await sounds([
      ['ugultulu', `${voice}+0.004*sin(2*PI*50*t)+0.008*sin(2*PI*100*t)+0.004*sin(2*PI*150*t)`],
      ['amerika', `${voice}+0.004*sin(2*PI*60*t)+0.008*sin(2*PI*120*t)`],
      ['patlak', `clip(${voice}+${tone(300, 3, 2.6, 2.9)},-1,1)`],
    ]);
    const lines = async (target) => (await look(p, { target, sound: true })).lines.join('\n');
    assert.match(await lines('ugultulu'), /^hum: 50 Hz and its multiples stand out by \d+ dB; denoise takes them down$/m);
    assert.match(await lines('amerika'), /^hum: 60 Hz /m);
    p.sources.amerika.path = 'cizim/amerika.mp4';
    assert.doesNotMatch(await lines('amerika'), /hum/, 'in a drawing it was written');
    const loud = await lines('patlak');
    assert.match(loud, /^distorted, it was recorded too loud \(vol does not mend that\): 2\.\d\d-2\.\d\d$/m);
    assert.doesNotMatch(loud, /hum/);
  });

  test('of the timeline: clips and music together, with the cuts, and as it sounds after denoise', async () => {
    const { dir, p } = await sounds([
      ['konusan', `${tone(440, 0.3, 0.5, 1.5)}+${tone(440, 0.3, 2.5, 3.5)}+0.006*sin(2*PI*100*t)+0.006*sin(2*PI*50*t)`],
      ['sarki', tone(3000, 0.05)],
    ], { video: true, ops: 'add konusan 0-1.8 2.2-4; music sarki' });
    const r = await look(p, { target: 'tl', sound: true });
    const at = brightness(r, [0, 3.6]);
    assert.ok(at(1, 440) > 110 && at(1, 3000) > 55 && at(1.75, 3000) > 55, `${at(1, 440)} ${at(1, 3000)} ${at(1.75, 3000)}`);
    const text = r.lines.join('\n');
    assert.match(text, /^cuts: 1\.80 \(c1\|c2\)$/m);
    assert.match(text, /^hum in c1 c2: 50 Hz and its multiples stand out by \d+ dB; denoise c1 c2 takes them down$/m);
    const after = async (ops) => (await look((await edit(dir, ops)).p, { target: 'tl', sound: true })).lines.join('\n');
    assert.match(await after('denoise c1 20'), /^hum in c2: .*; denoise c2 takes them down$/m);
    assert.doesNotMatch(await after('denoise all 20'), /hum/);
    // One that is stronger than that is still heard.
    assert.match(await after('denoise all 3'), /^hum in c1 c2, even after denoise: 50 Hz .* by \d+ dB; denoise c1 c2 20 takes away more$/m);
  });

  test('a hum that nobody heard is not one because everything was made louder', async () => {
    // It lies far under a voice that is quiet itself; level brings both up.
    const dir = tempDir();
    const hum = (t) => 10 ** (-86 / 20) * Math.SQRT2 * [1, 0.7, 0.5].reduce((s, v, k) => s + v * Math.sin(2 * Math.PI * 50 * (k + 1) * t), 0);
    const x = speech(16, { gain: () => 10 ** (-16 / 20), noise: 0.00005 }).map((v, i) => v + hum(i / RATE));
    const pcm = join(dir, 'ses.pcm');
    writeFileSync(pcm, Buffer.from(Int16Array.from(x, (v) => Math.round(v * 32768)).buffer));
    ff(['-f', 'lavfi', '-i', 'color=gray:s=320x180:r=25:d=16', '-f', 's16le', '-ar', String(RATE), '-ac', '1', '-i', pcm, '-pix_fmt', 'yuv420p', '-c:a', 'pcm_s16le', '-shortest', join(dir, 'uzak.mov')]);
    await ingestFile(dir, join(dir, 'uzak.mov'));
    await edit(dir, 'add uzak');
    const hums = async () => (await look(await readProject(dir), { target: 'tl', sound: true })).lines.filter((l) => /^hum/.test(l));
    assert.deepEqual(await hums(), []);
    await edit(dir, 'level all');
    assert.deepEqual(await hums(), []);
  });

  test('where there is nothing to hear, that is said', async () => {
    const dir = tempDir(['sahne.mp4', 'foto.jpg']);
    for (const f of ['sahne.mp4', 'foto.jpg']) await ingestFile(dir, join(dir, f));
    await assert.rejects(look(await readProject(dir), { target: 'sahne', sound: true }), /"sahne" has no sound/);
    await assert.rejects(look(await readProject(dir), { target: 'foto', sound: true }), /"foto" has no sound/);
    await edit(dir, 'add sahne');
    await assert.rejects(look(await readProject(dir), { sound: true }), /the timeline has no sound/);
    await assert.rejects(look(await readProject(dir), { sound: true, strip: true }), /--sound and --strip are two pictures; ask for one/);
  });
});
