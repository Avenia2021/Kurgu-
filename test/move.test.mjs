// Views that move over a picture, and titles that come and go softly.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { formatShow } from '../src/format.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { parseOps } from '../src/ops.mjs';
import { pieceKey, planSegments } from '../src/plan.mjs';
import { openProject } from '../src/project.mjs';
import { openView } from '../src/view.mjs';
import { renderFinal, renderPreview } from '../src/render.mjs';
import { applyOps, emptyState, fromJson, toJson } from '../src/timeline.mjs';
import { ff, ingestAll, probeJson, seq, tempDir } from './helpers.mjs';

const F = 30;
const SOURCES = { foto: { kind: 'image', audio: false, dur: 10, w: 1600, h: 1200 }, genis: { kind: 'video', audio: false, dur: 10, w: 1920, h: 1080 } };
const META = { foto: { frames: 300, scenes: [], silences: [] }, genis: { frames: 300, scenes: [], silences: [] } };
const ctx = { sourceIds: Object.keys(SOURCES), source: (id) => SOURCES[id] && { ...SOURCES[id], frames: (f) => 10 * f }, checkFont() {} };
const start = { ...emptyState(), canvas: { w: 1920, h: 1080, fps: F, fit: 'cover' } };
const run = (ops, from = start) => applyOps(from, ops, ctx);
const one = (s) => { const [{ raw, ...rest }] = parseOps(s); return rest; };
const looks = (s) => s.clips.map(({ id, x, y, zoom }) => [id, x, y, zoom]);

test('a view moves when a framing value names two ends', () => {
  assert.deepEqual(one('fit c1 zoom=1..1.2 x=30%..70%'), { op: 'fit', ids: ['c1'], zoom: '1..1.2', x: '30%..70%' });
  assert.deepEqual(one('fit c1 cover y=-1..0.5'), { op: 'fit', ids: ['c1'], fit: 'cover', y: '-1..0.5' });
  assert.deepEqual(one('add foto 0-3 zoom=1.2..1').set, { zoom: '1.2..1' });
  assert.deepEqual(one('fit c1 zoom=1.2..1.2'), { op: 'fit', ids: ['c1'], zoom: 1.2 });
  for (const [text, why] of [
    ['fit c1 zoom=1..9', /zoom must be between 1 and 5/], ['fit c1 x=30%..0.5', /both ends must be percentages or both numbers/], ['fit c1 zoom=1..', /bad zoom/],
    ['fit c1 contain x=20%..60%', /a percentage has no meaning/],
  ]) assert.throws(() => parseOps(text), why, text);
  assert.deepEqual(one('fit c1 blur zoom=1..1.3 x=60%'), { op: 'fit', ids: ['c1'], fit: 'blur', zoom: '1..1.3', x: '60%' });
});

test('titles take a time to come and go', () => {
  assert.deepEqual(one(`text 'a' 0-2 fade=0.3`).set, { fade: 0.3 });
  const s = run(`add foto 0-4; text 'a' 0-2 fade=0.3; text 'b' 2-3 fade=1; settext t2 fade=0`).state;
  assert.deepEqual(s.texts.map((t) => t.fade), [0.3, undefined]);
  assert.throws(() => parseOps(`text 'a' 0-2 fade=9`), /fade must be between 0 and 5/);
  assert.match(formatShow({ name: 'x', version: 1, sources: SOURCES, state: s }).join('\n'), /^t1 .*"a" +bottom fade=0\.3$/m);
});

test('both survive the project file, and a bad value is explained', () => {
  const s = run(`add foto 0-3 zoom=1..1.2 x=40%..60%; text 'a' 0-2 fade=0.3`).state;
  const json = JSON.parse(JSON.stringify(toJson(s)));
  assert.deepEqual([json.clips[0].zoom, json.clips[0].x, json.texts[0].fade], ['1..1.2', '40%..60%', 0.3]);
  assert.deepEqual(fromJson(json, SOURCES), s);
  const bad = (change, why) => { const j = structuredClone(json); change(j); assert.throws(() => fromJson(j, SOURCES), why); };
  bad((j) => { j.clips[0].zoom = '1..7'; }, /clip c1: zoom must be between 1 and 5/);
  bad((j) => { j.clips[0].x = '40%..2'; }, /clip c1: x must be between -1 and 1, or a percentage/);
  bad((j) => { j.texts[0].fade = -1; }, /text t1: fade must be between 0 and 5/);
  assert.match(formatShow({ name: 'x', version: 1, sources: SOURCES, state: s }).join('\n'), /^c1 .*x=40%\.\.60% zoom=1\.\.1\.2$/m);
});

test('a clip that is divided goes on moving where it was', () => {
  // A zoom grows by the same factor in every second, so after half of the time it is the root of 3.
  assert.deepEqual(looks(run('add genis 0-4 zoom=1..3; split 2').state), [['c1', undefined, undefined, '1..1.7321'], ['c2', undefined, undefined, '1.7321..3']]);
  assert.deepEqual(looks(run('add genis 0-4 zoom=2 x=30%..70%; split 1').state), [['c1', '30%..40%', undefined, 2], ['c2', '40%..70%', undefined, 2]]);
  // 80% cannot be the middle of a frame that shows everything, so the way there is what counts.
  assert.deepEqual(looks(run('add genis 0-4 zoom=1..2 x=80%; split 2').state), [['c1', '50%..64.645%', undefined, '1..1.4142'], ['c2', '64.645%..75%', undefined, '1.4142..2']]);
  assert.deepEqual(looks(run('add genis 0-4 zoom=1..3; cut 0-2').state), [['c1', undefined, undefined, '1.7321..3']]);
  assert.deepEqual(looks(run('add genis 0-4 zoom=1..3; cut 1-3').state).map((c) => c[3]), ['1..1.3161', '2.2795..3']);
  assert.deepEqual(looks(run('add genis 0-4 zoom=1..3; trim c1 out=2').state).map((c) => c[3]), ['1..3'], 'a shorter clip moves faster');
  // What is not divided keeps its words.
  assert.deepEqual(looks(run('add genis 0-4 zoom=1..2 x=80%; add genis 5-6 8-9; cut 4.2-4.5; rm c3').state)[0], ['c1', '80%', undefined, '1..2']);
});

test('a view moves for as long as the clip is seen, fades included', () => {
  const moves = (ops) => planSegments(run(ops).state, META).map((g) => (g.mix ? [g.mix.left.move, g.mix.right.move] : g.move)).map((m) => JSON.stringify(m ?? null));
  assert.deepEqual(moves('add foto 1-3 zoom=1..1.2'), ['{"from":30,"n":60}']);
  assert.deepEqual(moves(`add foto 1-3 zoom=1..1.2; text 'a' 1-2`), Array(2).fill('{"from":30,"n":60}'));
  assert.deepEqual(moves('add foto 1-3 zoom=1..1.2; add genis 0-2 x=0..1; fade c2 0.4'), ['{"from":30,"n":66}', '[{"from":-54,"n":66},{"from":0,"n":66}]', '{"from":-6,"n":66}']);
  assert.deepEqual(moves('add foto 1-3 zoom=1..1.2; add genis 0-2; fade c2 0.4 black'), ['{"from":30,"n":60}', '{"from":30,"n":60}', 'null', 'null']);
});

test('the answer says when a picture cannot move that way', () => {
  assert.match(run('add genis 0-4; fit c1 x=30%..70%').lines[1], /^fit c1 x=30%\.\.70%; c1 cannot move that way, the picture is seen from edge to edge; zoom in/);
  for (const ops of ['add genis 0-4; fit c1 x=30%..70% zoom=1.3', 'add foto 0-4; fit c1 y=0%..100%', 'add foto 0-4; fit c1 contain x=-1..1', 'add genis 0-4; fit c1 x=30%']) assert.doesNotMatch(run(ops).lines[1], /cannot/, ops);
  assert.match(run(`add foto 0-4; text 'a' 0-1 fade=2`).lines[1], /^t1 0\.00-1\.00 "a" \(comes and goes in 0\.50s each, half of its time\)$/);
});

test('a moving piece is found again only where it moves the same way', () => {
  const key = (ops, i = 0) => pieceKey(planSegments(run(ops).state, META)[i], { w: 960, h: 540, fps: F, sigOf: () => 's', texts: (t) => t.text });
  const base = key('add foto 0-3 zoom=1..1.2');
  assert.equal(base, key('add genis 0-1; add foto 0-3 zoom=1..1.2', 1));
  for (const other of ['add foto 0-3', 'add foto 0-3 zoom=1..1.3', 'add foto 0-2 zoom=1..1.2', 'add foto 0-3 zoom=1..1.2 y=20%']) assert.notEqual(base, key(other), other);
  const title = (range) => key(`add foto 0-3; text 'a' ${range} fade=0.3`, range.startsWith('0-') ? 0 : 1);
  assert.equal(title('1-2'), title('1-2.5'), 'coming in looks the same however long it stays');
  assert.notEqual(title('1-2'), title('1.1-2'));
});

test('a title is drawn anew only while it comes and goes', () => {
  const show = (ops) => planSegments(run(ops).state, META).map((g) => `${g.in}-${g.out} ${g.texts.map((t, i) => t.id + (g.soft?.[i] ? `:${g.soft[i].way} ${g.soft[i].from}+${g.soft[i].n}` : '')).join(',')}`.trim());
  assert.deepEqual(show(`add foto 0-3; text 'a' 1-2 fade=0.3`), ['0-30', '30-39 t1:in 30+9', '39-51 t1', '51-60 t1:out 51+9', '60-90']);
  assert.deepEqual(show(`add foto 0-1; text 'a' 0-1 fade=3`), ['0-15 t1:in 0+15', '15-30 t1:out 15+15']);
  assert.deepEqual(show(`add foto 0-2; text 'a' 0-2; text 'b' 0.5-1.5 fade=0.1`), ['0-15 t1', '15-18 t1,t2:in 15+3', '18-42 t1,t2', '42-45 t1,t2:out 42+3', '45-60 t1']);
});

// ---- in pictures

async function project(files, ops) {
  const dir = tempDir(files);
  await ingestAll(dir, files, ingestFile);
  await edit(dir, ops);
  return openProject(dir);
}

// The middle of the disc in every frame, in pixels of a 960 wide (or 540 wide upright) picture.
function track(file) {
  const [{ width, height }] = probeJson(file, '-select_streams', 'v', '-show_entries', 'stream=width,height').streams;
  const k = Math.min(960, width >= height ? 960 : 540) / width;
  const raw = ff(['-i', file, '-vf', 'format=gray', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-']);
  return seq(0, raw.length / width / height).map((f) => {
    let [sum, sx, sy] = [0, 0, 0];
    for (let y = 0, i = f * width * height; y < height; y++) for (let x = 0; x < width; x++, i++) {
      const v = raw[i] - 40;
      if (v > 0) { sum += v; sx += v * x; sy += v * y; }
    }
    return sum ? [(sx / sum) * k, (sy / sum) * k] : null;
  });
}
const mid = (a, b, t) => a + (b - a) * t;
// Where the disc has to be when the window goes from one place to another, both [left, top, width,
// height] in pixels of the photo: its size changes by the same factor from frame to frame.
const way = (from, to, n, W, H, disc = () => [1100, 500]) => seq(0, n).map((i) => {
  const [time, r] = [(i + 0.5) / n, to[2] / from[2]];
  const [l, t, w, h] = from.map((v, j) => mid(v, to[j], r === 1 ? time : (r ** time - 1) / (r - 1)));
  const [x, y] = disc(i);
  return [((x + 0.5 - l) * W) / w - 0.5, ((y + 0.5 - t) * H) / h - 0.5];
});
function near(got, want, off, name) {
  want.forEach((p, i) => { if (p) assert.ok(got[i] && Math.hypot(got[i][0] - p[0], got[i][1] - p[1]) < off, `${name}, frame ${i}: ${got[i]?.map((v) => v.toFixed(2))} instead of ${p.map((v) => v.toFixed(2))}`); });
}
function smooth(got, name) {
  const steps = got.slice(1).map((p, i) => Math.hypot(p[0] - got[i][0], p[1] - got[i][1]));
  steps.slice(1).forEach((s, i) => assert.ok(Math.abs(s - steps[i]) < 0.2, `${name}: jumps at frame ${i + 1}, ${steps[i].toFixed(2)} then ${s.toFixed(2)}`));
}

describe('moving pictures', { concurrency: 3 }, () => {
  test('a photo comes closer evenly, frame by frame, also where it is split or titled', async () => {
    const p = await project(['nokta.png'], 'canvas 1920x1080 fps=30; add nokta 0-2; fit c1 zoom=1..1.5');
    const got = track((await renderPreview(p)).file);
    const want = way([0, 150, 1600, 900], [800 - 1600 / 3, 600 - 300, 3200 / 3, 600], 60, 960, 540);
    near(got, want, 0.4, 'whole');
    smooth(got, 'whole');
    await edit(p.dir, `split 0.8; text '.' 0.3-1.1 size=10 color=black`);
    const again = track((await renderPreview(openProject(p.dir))).file);
    near(again, want, 0.4, 'split');
    smooth(again, 'split');
  });

  test('one moment of a long movement is drawn by itself, and in its place', async () => {
    const dir = tempDir(['nokta.png']);
    await ingestFile(dir, join(dir, 'nokta.png'), { dur: 40 });
    await edit(dir, 'canvas 1920x1080 fps=30; add nokta 0-40 zoom=1..1.5');
    const p = openProject(dir);
    const want = way([0, 150, 1600, 900], [800 - 1600 / 3, 600 - 300, 3200 / 3, 600], 1200, 960, 540);
    const found = await (await openView(p, 'tl')).locate([10, 600, 1190]);
    assert.ok(new Set(found.map((x) => x.file)).size === 3, 'three small pieces');
    [10, 600, 1190].forEach((f, i) => near([track(p.at(found[i].file))[found[i].frame]], [want[f]], 0.4, `at ${f}`));
  });

  test('a view travels across a wide picture in an upright video', async () => {
    const p = await project(['nokta.png'], 'canvas 1080x1920 fps=30; add nokta 0-1.5; fit c1 x=50%..80%');
    const got = track((await renderPreview(p)).file);
    near(got, way([800 - 337.5, 0, 675, 1200], [1600 - 675, 0, 675, 1200], 45, 540, 960).map((v) => (v[0] > 60 && v[0] < 480 ? v : null)), 0.4, 'pan');
  });

  test('the movement goes on through a fade, and over blurred sides', async () => {
    const p = await project(['nokta.png', 'karanlik.mp4'], 'canvas 1920x1080 fps=30; add nokta 0-1.5; add karanlik 0-0.9; fit c1 zoom=1..1.5; fade c2 0.5');
    const got = track((await renderPreview(p)).file).slice(0, 49);
    near(got, way([0, 150, 1600, 900], [800 - 1600 / 3, 600 - 300, 3200 / 3, 600], 53, 960, 540).slice(0, 49), 0.4, 'fade');
    smooth(got, 'fade');
    const q = await project(['nokta.png'], 'canvas 1920x1080 fps=30 fit=blur; add nokta 0-1; fit c1 zoom=1..1.25');
    // The whole photo, 1200 high, with 266.67 pixels of it more on each side.
    const [w, h] = [1200 * (16 / 9), 1200];
    near(track((await renderPreview(q)).file), way([800 - w / 2, 0, w, h], [800 - w / 2.5, 600 - h / 2.5, w / 1.25, h / 1.25], 30, 960, 540), 0.4, 'blur');
  });

  test('the final moves exactly as the preview does', async () => {
    const p = await project(['nokta.png', 'karanlik.mp4'], 'canvas 960x540 fps=25; add nokta 0-1; add karanlik 0-0.8; add nokta 0-1; fit c1 zoom=1..1.3 x=60%; fit c3 zoom=1.4..1.1; fade c2 0.4; fade c3 0.4');
    const [a, b] = [track((await renderPreview(p)).file), track((await renderFinal(p, { encoder: 'x264' })).file)];
    assert.equal(b.length, 70);
    near(b, a.map((v, i) => (i < 27 || i > 43 ? v : null)), 0.5, 'final');
    smooth(b.slice(0, 27), 'final');
  });

  test('a view goes on moving over a frame that is held, in preview and final', async () => {
    // The disc is on screen from the first frame of its file to the last one, so in both fades the
    // file has nothing more to show.
    const p = await project(['karanlik.mp4', 'top.mp4'], 'canvas 640x360 fps=30; add karanlik 0-0.9; add top 0-2; add karanlik 0-0.9; fit c2 zoom=1..1.4 x=40%; fade c2 c3 0.5');
    const want = way([0, 0, 640, 360], [256 - 320 / 1.4, 180 - 180 / 1.4, 640 / 1.4, 360 / 1.4], 75, 960, 540, (i) => [100 + 6 * Math.min(59, Math.max(0, i - 7)), 180]);
    for (const [name, file] of [['preview', (await renderPreview(p)).file], ['final', (await renderFinal(p, { encoder: 'x264' })).file]]) {
      const got = track(file);
      assert.equal(got.length, 114);
      near(got.slice(20, 95), want.map((v, i) => (i < 3 || i > 71 ? null : v)), 0.8, name);
    }
  });

  test('a title comes and goes in even steps and is steady in between', async () => {
    const p = await project(['duragan.mp4'], `add duragan 0-2; text 'XXXXXXXX' 0.5-1.5 pos=center size=300 fade=0.3`);
    for (const [name, r] of [['preview', await renderPreview(p)], ['final', await renderFinal(p, { encoder: 'x264' })]]) {
      const v = [...ff(['-i', r.file, '-vf', 'scale=960:540,crop=600:120:180:210,scale=1:1:flags=area,format=gray', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-'])];
      assert.equal(v.length, 60);
      const [off, on] = [v[5], v[30]];
      assert.ok(on - off > 40, `${name}: ${on} over ${off}`);
      v.forEach((x, i) => {
        const part = i < 15 || i >= 45 ? 0 : i < 24 ? (i - 14) / 10 : i >= 36 ? (45 - i) / 10 : 1;
        assert.ok(Math.abs(x - mid(off, on, part)) < 4, `${name}, frame ${i}: ${x} instead of ${mid(off, on, part).toFixed(0)}`);
      });
    }
  });
});
