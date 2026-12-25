// Clips that play faster or slower than they were filmed.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { check } from '../src/check.mjs';
import { edit } from '../src/edit.mjs';
import { formatShow } from '../src/format.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { parseOps } from '../src/ops.mjs';
import { paced, pacedLevels, pacedMeta } from '../src/pace.mjs';
import { planSegments } from '../src/plan.mjs';
import { openProject, overruns } from '../src/project.mjs';
import { keep } from '../src/stretch.mjs';
import { openView, realCuts } from '../src/view.mjs';
import { renderFinal, renderPreview } from '../src/render.mjs';
import { applyOps, clipStarts, duration, emptyState, fromJson, toJson } from '../src/timeline.mjs';
import { ff, frameIds, oneScene, seq, tempDir } from './helpers.mjs';

const F = 30;
const SOURCES = {
  cekim: { kind: 'video', audio: true, dur: 60, w: 1920, h: 1080, fps: 30 },
  hizli: { kind: 'video', audio: false, dur: 20, w: 1920, h: 1080, fps: 120 },
  foto: { kind: 'image', audio: false, dur: 10, w: 1600, h: 1200 },
  muzik: { kind: 'audio', audio: true, dur: 120 },
};
const ctx = { sourceIds: Object.keys(SOURCES), source: (id) => SOURCES[id] && { ...SOURCES[id], frames: (f) => Math.round(SOURCES[id].dur * f) }, nonsilent: () => [[30, 90], [150, 240]], checkFont() {} };
const start = { ...emptyState(), canvas: { w: 1920, h: 1080, fps: F, fit: 'cover' } };
const run = (ops, from = start) => applyOps(from, ops, ctx);
const one = (s) => { const [{ raw, ...rest }] = parseOps(s); return rest; };
// What every clip shows of its source, how fast, and where on the timeline.
const rows = (s) => {
  const at = clipStarts(s);
  return toJson(s).clips.map((c, i) => `${c.id} ${c.src} ${c.in}-${c.out} x${c.speed ?? 1} at ${at[i] / F}-${(at[i] + s.clips[i].out - s.clips[i].in) / F}`);
};
const project = (state) => ({ name: 'x', version: 1, sources: SOURCES, state });

test('a clip plays faster or slower and takes less or more of the timeline', () => {
  const s = run('add cekim 10-14 20-22; speed c1 2').state;
  assert.deepEqual(rows(s), ['c1 cekim 10-14 x2 at 0-2', 'c2 cekim 20-22 x1 at 2-4']);
  assert.deepEqual(rows(run('speed c2 0.5', s).state), ['c1 cekim 10-14 x2 at 0-2', 'c2 cekim 20-22 x0.5 at 2-6']);
  assert.deepEqual(rows(run('speed c1..c2 4x', s).state), ['c1 cekim 10-14 x4 at 0-1', 'c2 cekim 20-22 x4 at 1-1.5']);
  assert.deepEqual(rows(run('add foto 0-3; speed all 1.25', s).state), ['c1 cekim 10-14 x1.25 at 0-3.2', 'c2 cekim 20-22 x1.25 at 3.2-4.8', 'c3 foto 0-3 x1 at 4.8-7.8']);
  const back = run('speed c1 1', s);
  assert.deepEqual(rows(back.state)[0], 'c1 cekim 10-14 x1 at 0-4');
  assert.ok(!('speed' in back.state.clips[0]));
  assert.ok(back.touched.has('c1'));
});

test('a wrong speed is explained', () => {
  const s = run('add cekim 10-14; add foto 0-3').state;
  assert.deepEqual(one('speed c1 0.5x'), { op: 'speed', ids: ['c1'], speed: 0.5 });
  for (const [text, why] of [
    ['speed c1', /usage: speed <clip\|all>/], ['speed c1 0', /speed must be between 0\.1 and 100/], ['speed c1 200', /speed must be between 0\.1 and 100/],
    ['speed c1 fast', /bad speed "fast"/], ['speed c2 2', /c2 shows a photo, which has no speed.*trim c2 out=/], ['speed c9 2', /no clip "c9"/],
    ['add foto 0-2 speed=2', /foto is a photo, which has no speed/],
  ]) assert.throws(() => run(text, s), why, text);
});

test('the answer tells the new length, and what will look or sound odd', () => {
  const s = run('add cekim 10-14 20-22; add hizli 0-2').state;
  const say = (ops, from = s) => run(ops, from).lines[0];
  assert.equal(say('speed c1 1.5'), 'c1 plays at 1.5x: 4.00s -> 2.67s');
  assert.equal(say('speed c1 1', run('speed c1 2', s).state), 'c1 plays at 1x: 2.00s -> 4.00s');
  assert.equal(say('speed c1..c2 2'), 'c1..c2 play at 2x: the timeline 8.00s -> 5.00s');
  assert.equal(say('speed c1 8'), 'c1 plays at 8x: 4.00s -> 0.50s; its sound is hard to follow at that speed, silence it with: mute c1');
  assert.equal(say('speed c1 8', run('mute c1', s).state), 'c1 plays at 8x: 4.00s -> 0.50s');
  assert.equal(say('speed c1 0.5'), 'c1 plays at 0.5x: 4.00s -> 8.00s; every picture shows 2 times, cekim has only 30 a second');
  assert.equal(say('speed c3 0.25'), 'c3 plays at 0.25x: 2.00s -> 8.00s', 'a camera with 120 pictures a second has enough of them');
});

test('titles and music keep to the picture they were on', () => {
  const r = run(`add cekim 10-14 20-22; text 'a' 1-3; text 'b' 4-5; text 'c' 0-6; music muzik at=2; music muzik; speed c1 2`);
  assert.deepEqual(toJson(r.state).texts.map((t) => [t.start, t.end]), [[0.5, 1.5], [2, 3], [0, 4]]);
  assert.deepEqual(toJson(r.state).music.map((m) => m.at), [1, 0]);
  assert.match(r.lines.at(-1), /followed the picture: t1 1\.00-3\.00 -> 0\.50-1\.50/);
});

test('a source can be added at a speed', () => {
  assert.deepEqual(rows(run('add cekim 10-14 20-21 speed=2').state), ['c1 cekim 10-14 x2 at 0-2', 'c2 cekim 20-21 x2 at 2-2.5']);
  assert.deepEqual(rows(run('add hizli speed=4').state), ['c1 hizli 0-20 x4 at 0-5']);
  assert.ok(!('speed' in run('add cekim 0-1 speed=1').state.clips[0]));
  const r = run('add cekim nonsilent speed=1.25');
  assert.deepEqual(rows(r.state), ['c1 cekim 1-3 x1.25 at 0-1.6', 'c2 cekim 5-8 x1.25 at 1.6-4']);
  assert.match(r.lines[0], /2 clips, 5\.00s kept, 55\.00s of silence dropped; at 1\.25x they last 4\.00s/);
});

test('trim counts in the source, split and cut on the timeline', () => {
  const s = run('add cekim 10-14 speed=2').state;
  const longer = run('trim c1 out+=2', s);
  assert.deepEqual(rows(longer.state), ['c1 cekim 10-16 x2 at 0-3']);
  assert.equal(longer.lines[0], 'trimmed c1 10.00-14.00 -> 10.00-16.00');
  assert.deepEqual(rows(run('trim c1 in=12', s).state), ['c1 cekim 12-14 x2 at 0-1']);
  assert.deepEqual(rows(run('trim c1 in-=1', s).state), ['c1 cekim 9-14 x2 at 0-2.5']);
  assert.throws(() => run('trim c1 out=70', s), /cekim is 60\.00s long; 70\.00 is past its end/);
  assert.throws(() => run('trim c1 in-=11', s), /in would be -1\.00, before the start of cekim/);
  assert.deepEqual(rows(run('split 1', s).state), ['c1 cekim 10-12 x2 at 0-1', 'c2 cekim 12-14 x2 at 1-2']);
  assert.deepEqual(rows(run('cut 0.5-1', s).state), ['c1 cekim 10-11 x2 at 0-0.5', 'c2 cekim 12-14 x2 at 0.5-1.5']);
  // To the very end, also where the last picture falls between two steps.
  assert.deepEqual(rows(run('speed c1 1; trim c1 in=55 out=60; speed c1 11', s).state), ['c1 cekim 55-59.7667 x11 at 0-0.43333333333333335']);
  assert.equal(overruns(project(run('trim c1 in=55 out=60; speed c1 11', s).state)).length, 0);
});

test('the project file keeps seconds of the source', () => {
  for (const speed of [0.1, 0.33, 0.7, 1.1, 1.5, 3, 7.3, 50]) {
    for (const fps of [24, 60]) {
      const s = applyOps({ ...start, canvas: { ...start.canvas, fps } }, `add cekim 3.3-9.7 20-59.9 speed=${speed}; split 0.1; text 'a' 0-0.1; music muzik at=0.1`, ctx).state;
      assert.deepEqual(fromJson(JSON.parse(JSON.stringify(toJson(s))), SOURCES), s, `${speed} at ${fps}`);
    }
  }
  const json = { canvas: start.canvas, clips: [{ id: 'c1', src: 'cekim', in: 4, out: 8, speed: 2 }] };
  assert.equal(duration(fromJson(json, SOURCES)), 60);
  const bad = (clip, why) => assert.throws(() => fromJson({ ...json, clips: [{ ...json.clips[0], ...clip }] }, SOURCES), why);
  bad({ speed: 0 }, /clip c1: "speed" must be a number from 0\.1 to 100/);
  bad({ speed: '2' }, /clip c1: "speed" must be a number from 0\.1 to 100/);
  bad({ src: 'foto' }, /clip c1: a photo has no speed/);
  assert.ok(!('speed' in fromJson({ ...json, clips: [{ ...json.clips[0], speed: 1 }] }, SOURCES).clips[0]));
});

test('the listing shows the speed beside the part of the source', () => {
  const s = run('add cekim 10-14 speed=2').state;
  assert.match(formatShow(project(s)).join('\n'), /^c1  0\.00-2\.00  cekim 10\.00-14\.00  speed=2$/m);
  assert.doesNotMatch(formatShow(project(run('add cekim speed=7').state)).join('\n'), /past the end/);
});

test('a take whose speed changes on the way is still one take', () => {
  for (const ops of ['split 1.1; speed c2 2', 'split 1.1; speed c2 3; speed c1 2', 'split 1.1; speed c2 0.5', 'split 1.1; speed c1 7; speed c2 0.3']) {
    const s = run(`add cekim 10-14; ${ops}`).state;
    assert.deepEqual(realCuts(s), [], ops);
    assert.deepEqual(realCuts(paced(project(s)).state), [], ops);
    assert.throws(() => run('fade c2 0.5', s), /c2 carries on where c1 stops/);
  }
  assert.equal(realCuts(run('add cekim 10-14 15-17; speed c2 2').state).length, 1);
});

test('what is known about a source holds for it at another speed', () => {
  const meta = { kind: 'video', sig: 's', fps: F, frames: 101, dur: 3.3667, scenes: [1], dark: [[1, 2]], silences: [[0, 1], [2, 3]], proxy: { w: 960, h: 540 } };
  const fast = pacedMeta(meta, 2);
  assert.deepEqual([fast.frames, fast.scenes, fast.dark, fast.silences, fast.sig, fast.proxy.w], [51, [0.5], [[0.5, 1]], [[0, 0.5], [1, 1.5]], 's', 960]);
  assert.equal(pacedMeta(meta, 0.5).frames, 202);
  // Frame 41 of the source is first seen when a clip that skips every other frame shows its frame 21.
  assert.deepEqual(pacedMeta({ ...meta, scenes: [1.36667] }, 2).scenes, [21 / F]);
  const levels = Float32Array.from([-20, -20, -60, -60, -20, -60]);
  assert.deepEqual([...pacedLevels(levels, 2)].map(Math.round), [-20, -60, -23]);
  assert.deepEqual([...pacedLevels(levels, 0.5)], [...levels].flatMap((x) => [x, x]));
});

test('clips of one source at different speeds count as different pictures', () => {
  const p = paced(project(run('add cekim 0-4; split 2; speed c2 2; add cekim 4-6 speed=2').state));
  assert.deepEqual(p.sources['cekim@2'].of, 'cekim');
  assert.deepEqual(planSegments(p.state).map((g) => [g.src, g.in, g.out, g.at]), [['cekim', 0, 60, 0], ['cekim@2', 30, 90, 60]]);
  assert.equal(paced(p), p, 'asked for twice, done once');
  const plain = project(run('add cekim 0-4').state);
  assert.equal(paced(plain), plain);
});

// ---- in pictures and sound

async function make(files, ops) {
  const dir = tempDir(files);
  await ingestFile(dir, join(dir, files[0]));
  await Promise.all(files.slice(1).map((f) => ingestFile(dir, join(dir, f))));
  oneScene(dir, ...files.map((f) => f.replace(/\..*/, '')));
  if (ops) await edit(dir, ops);
  return openProject(dir);
}
const windows = (p, id) => { const d = p.at('src', id, 'pace'); return existsSync(d) ? readdirSync(d) : []; };
const steps = (from, to, speed) => seq(Math.round((from * F) / speed), Math.round((to * F) / speed)).map((k) => Math.floor(k * speed + 1e-6));

// Seconds at which the tone starts or stops, and how high it is.
function tone(file) {
  const raw = ff(['-i', file, '-map', '0:a', '-ac', '1', '-ar', '48000', '-f', 's16le', '-']);
  const pcm = new Int16Array(raw.buffer, raw.byteOffset, raw.length >> 1);
  const flips = [];
  let on = false;
  for (let i = 0; i + 240 <= pcm.length; i += 240) {
    const loud = pcm.subarray(i, i + 240).some((x) => Math.abs(x) > 1500);
    if (loud !== on) { on = loud; flips.push(i / 48000); }
  }
  // A tone that sets in may flicker for a moment.
  const edges = [];
  for (const t of flips) if (t - (edges.at(-1) ?? -1) < 0.03) edges.pop(); else edges.push(t);
  const hz = (a, b) => { let n = 0; for (let i = Math.round(a * 48000); i < b * 48000; i++) if (pcm[i] < 0 && pcm[i + 1] >= 0) n++; return n / (b - a); };
  return { edges, hz };
}

describe('in pictures', { concurrency: 3 }, () => {
  test('preview and final show the same, right frames at any speed', async () => {
    const p = await make(['say.mp4', 'r60.mp4'], 'add say 1-5 speed=2; add say 2-4 speed=1.5; add r60 1-2 speed=0.5; add say 3-4 speed=0.5; add say 0-1');
    // A camera with 60 pictures a second gives every one of them at half speed.
    const want = [...steps(1, 5, 2), ...steps(2, 4, 1.5), ...seq(60, 120), ...steps(3, 4, 0.5), ...seq(0, 30)];
    const preview = await renderPreview(p);
    assert.deepEqual(frameIds(preview.file), want);
    assert.equal(preview.encoded, 0, 'nothing is drawn, so nothing is encoded a second time');
    const final = await renderFinal(p);
    assert.deepEqual(frameIds(final.file), want);
    assert.equal(final.frames, want.length);
  });

  test('a file without an index and one with uneven times', async () => {
    const p = await make(['kamera.mts', 'degisken.mkv'], 'add kamera 1-5 speed=1.5; add kamera 2-3 speed=0.5; add degisken 0.5-5.5 speed=2.5; add degisken 1-3 speed=0.4; add kamera 5-6 speed=0.8');
    const [preview, final] = [frameIds((await renderPreview(p)).file), frameIds((await renderFinal(p)).file)];
    assert.equal(preview.length, duration(p.state));
    assert.deepEqual(final, preview);
    const base = frameIds(p.at('src', 'kamera', 'proxy.mp4'));
    const fps = p.state.canvas.fps;
    assert.deepEqual(preview.slice(0, 40), seq(Math.round(fps / 1.5), Math.round(fps / 1.5) + 40).map((k) => base[Math.floor(k * 1.5 + 1e-6)]));
  });

  test('the sound keeps its pitch and its place', async () => {
    const p = await make(['say.mp4'], 'add say 0-6 speed=2; add say 0-3 speed=0.5');
    for (const file of [(await renderPreview(p)).file, (await renderFinal(p)).file]) {
      const { edges, hz } = tone(file);
      const want = [0, 0.5, 1, 1.5, 2, 2.5, 3, 5, 7, 9];
      assert.equal(edges.length, want.length, `${edges}`);
      edges.forEach((t, i) => assert.ok(Math.abs(t - want[i]) < 0.07, `${t} instead of ${want[i]}`));
      for (const [a, b] of [[0.1, 0.4], [3.2, 4.8]]) assert.ok(Math.abs(hz(a, b) - 440) < 8, `${hz(a, b)} Hz`);
    }
  });

  test('fades, titles, framing and divisions work on it as on any other clip', async () => {
    const ops = `add say 1-4 speed=2; add say 4.2-5.7; fade c2 0.4; text 'a' 0.2-0.6 pos=top size=40; add say 0-2 speed=0.5 zoom=1.5 x=1`;
    const p = await make(['say.mp4'], ops);
    const [preview, final] = [await renderPreview(p), await renderFinal(p)];
    const plain = { vf: 'crop=iw:ih/4:0:ih*0.7' };
    const [a, b] = [frameIds(preview.file, plain), frameIds(final.file, plain)];
    assert.equal(a.length, duration(p.state));
    const calm = (ids) => [...ids.slice(0, 39), ...ids.slice(51, 90)];
    assert.deepEqual(calm(a), [...steps(1, 4, 2).slice(0, 39), ...seq(132, 171)]);
    assert.deepEqual(calm(b), calm(a));
    await edit(p.dir, 'split 0.5 3');
    const again = openProject(p.dir);
    assert.deepEqual(frameIds((await renderPreview(again)).file, plain), a);
  });

  test('what was made for a clip serves it again, until the source changes', async () => {
    const p = await make(['say.mp4'], 'add say 2-4 speed=2; add say 1-2 speed=0.5');
    await renderPreview(p);
    const made = windows(p, 'say');
    assert.equal(made.filter((f) => f.endsWith('.mp4')).length, 2);
    assert.equal(made.filter((f) => f.endsWith('.pcm')).length, 2);
    await edit(p.dir, 'trim c1 in-=1 out+=1; trim c2 out+=0.5; split 1');
    await renderPreview(openProject(p.dir));
    assert.deepEqual(windows(p, 'say'), made);
    await ingestFile(p.dir, join(p.dir, 'say.mp4'), { force: true });
    assert.deepEqual(windows(p, 'say'), []);
    const { file } = await renderPreview(openProject(p.dir));
    assert.equal(frameIds(file).length, duration(openProject(p.dir).state));
  });

  test('a stretch that is ready is used only where all of a clip lies in it', async () => {
    const p = await make(['say.mp4'], 'add say 0-2.5 speed=0.5');
    await renderPreview(p);
    await edit(p.dir, 'trim c1 out=0.5; add say 3.6-5.5 speed=0.5');
    const q = openProject(p.dir);
    const { file } = await renderPreview(q);
    assert.deepEqual(frameIds(file), [...steps(0, 0.5, 0.5), ...steps(3.6, 5.5, 0.5)]);
    assert.ok(Math.abs(tone(file).edges.find((t) => t > 1.1) - (1 + (4 - 3.6) * 2)) < 0.07, 'the tone that begins at 4.0 is heard');
    assert.equal(windows(p, 'say').filter((f) => f.endsWith('.mp4')).length, 2);
  });

  test('a stretch that begins far into a long source is as exact as one at its start', async () => {
    const dir = tempDir(['uzun.mp4']);
    const file = join(dir, 'ders.mp4');
    ff(['-i', join(dir, 'uzun.mp4'), '-f', 'lavfi', '-i', "aevalsrc='0.3*sin(2*PI*440*t)*lt(mod(t,2),1)':s=48000:c=stereo:d=60", '-c:v', 'copy', '-c:a', 'aac', file]);
    await ingestFile(dir, file);
    await edit(dir, 'add ders 55.2-57.8 speed=1.3; add ders 41.2-43.8 speed=0.5');
    const p = openProject(dir);
    const [fast, slow] = [steps(55.2, 57.8, 1.3), steps(41.2, 43.8, 0.5)];
    const [preview, final] = [await renderPreview(p), await renderFinal(p, { encoder: 'x264' })];
    for (const f of windows(p, 'ders')) assert.doesNotMatch(f, /_0-/, 'not from the start of the source');
    assert.deepEqual(frameIds(preview.file), [...fast, ...slow]);
    assert.deepEqual(frameIds(final.file), [...fast, ...slow]);
    // It sounds from 56 to 57 and from 42 to 43.
    const joint = fast.length / F;
    const tones = [0.8 / 1.3, 1.8 / 1.3, joint + 0.8 / 0.5, joint + 1.8 / 0.5];
    const { edges } = tone(preview.file);
    assert.ok(edges.length === 4 && edges.every((t, i) => Math.abs(t - tones[i]) < 0.07), `${edges} instead of ${tones}`);
  });

  test('where the sound of a file has ended there is silence at any speed', async () => {
    const dir = tempDir(['say.mp4']);
    const file = join(dir, 'kisa.mp4');
    ff(['-i', join(dir, 'say.mp4'), '-filter_complex', '[0:a]atrim=end=0.9[a]', '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', file]);
    await ingestFile(dir, file);
    await edit(dir, 'add kisa 0-1 speed=2; add kisa 4-6 speed=2; add kisa 5-6 speed=0.5');
    const { file: made, frames } = await renderPreview(openProject(dir));
    assert.equal(frames, 105);
    assert.equal(tone(made).edges.length, 2);
  });

  test('single moments of a sped clip are found, and its cuts are judged in time of the source', async () => {
    const p = await make(['say.mp4'], 'add say 0.2-0.7 speed=2; add say 2.5-4 speed=0.5');
    const view = await openView(p, 'tl');
    const [{ file, frame }] = await view.locate([5]);
    assert.equal(frameIds(p.at(file))[frame], 16);
    const { warnings } = await check(p);
    const hint = warnings.find((w) => /c1 ends inside sound/.test(w));
    const out = Number(/trim c1 out=([\d.]+)/.exec(hint)?.[1]);
    assert.ok(out > 1 && out < 1.15, `${hint}`);
    await edit(p.dir, `trim c1 out=${out}`);
    assert.ok(!(await check(openProject(p.dir))).warnings.some((w) => /c1 ends inside sound/.test(w)));
  });
});

test('when the cache is full, pictures and sound at another speed leave each other alone', async () => {
  const dir = tempDir(['say.mp4']);
  await ingestFile(dir, join(dir, 'say.mp4'));
  const was = keep.bytes;
  keep.bytes = 1000;
  try {
    for (const ops of ['canvas 640x360 fps=30; add say 0-3 3-6; speed c1 1.15; speed c2 2', 'vol all -3', 'vol all -6', 'denoise all; text t 0-1']) {
      await edit(dir, ops);
      const p = openProject(dir);
      await renderPreview(p);
      const kinds = readdirSync(p.at('src/say/pace')).map((f) => f.replace(/^1-([\d.]+(?:n\d+)?)_.*\./, '$1 '));
      const clean = ops.startsWith('denoise') ? 'n12' : '';
      for (const kind of ['1.15 mp4', '2 mp4', `1.15${clean} pcm`, `2${clean} pcm`]) assert.ok(kinds.includes(kind), `${kind} is missing after "${ops}": ${kinds.join(', ')}`);
    }
  } finally { keep.bytes = was; }
});
