import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { paced } from '../src/pace.mjs';
import { compare } from '../src/compare.mjs';
import { asksSources, edit } from '../src/edit.mjs';
import { formatShow } from '../src/format.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { inParts, roomFor } from '../src/plan.mjs';
import { readProject } from '../src/project.mjs';
import { renderFinal, renderPreview } from '../src/render.mjs';
import { back, both, stepsOf, watch } from '../src/shake.mjs';
import { heldBy, holdFilter, steadied, trembling } from '../src/steady.mjs';
import { still } from '../src/still.mjs';
import { applyOps, emptyState, fromJson, toJson } from '../src/timeline.mjs';
import { filmed } from './camera.mjs';
import { ff, tempDir } from './helpers.mjs';

// A hand that holds a camera: it sways slowly and trembles.
const sine = (a, f, p = 0) => (t) => a * Math.sin(2 * Math.PI * f * t + p);
const sum = (...waves) => (t) => waves.reduce((s, w) => s + w(t), 0);
const [across, down] = [sum(sine(3, 0.15), sine(0.8, 0.9, 1), sine(0.35, 3.1), sine(0.15, 6.3, 2)), sum(sine(1, 0.2, 2), sine(0.6, 1.3), sine(0.3, 4.2, 0.5))];
const hand = (t) => [across(t), down(t)];

// The steps of a camera that goes this way, in percent of the longer side, and is turned meanwhile, in degrees.
const going = (way, turn = () => 0, fps = 30, frames = 300) => {
  const at = (k) => { const a = (turn(k / fps) * Math.PI) / 180; const [x, y] = way(k / fps); return [Math.cos(a), Math.sin(a), -x / 100, -y / 100]; };
  return (k) => (k > 0 && k < frames ? both(back(at(k - 1)), at(k)) : null);
};
const WIDE = { fps: 30, w: 1920, h: 1080 };
const plan1 = (steps, a, b, most, size = WIDE) => steadied([{ steps, a, b }], most, size);
// What is measured of a recording.
const camera = async (p, name, a, b) => { await watch(p, [[name, a, b]]); return stepsOf(p, name, a, b); };
// What is seen of a picture never lies outside of it.
const inside = (step, zoom, { w, h }) => [[-1, -1], [1, -1], [-1, 1], [1, 1]].every(([i, j]) => {
  const [u, v] = [(i * w) / Math.max(w, h) / 2, (j * h) / Math.max(w, h) / 2];
  const [x, y] = [step[0] * (u / zoom) - step[1] * (v / zoom) + step[2], step[1] * (u / zoom) + step[0] * (v / zoom) + step[3]];
  return Math.abs(x) <= Math.abs(u) + 1e-6 && Math.abs(y) <= Math.abs(v) + 1e-6;
});
// The steps that are seen when each frame is read by what heldBy says.
const after = (steps, held, from) => (k) => (k > from ? both(both(held[k - from - 1], steps(k)), back(held[k - from])) : null);

describe('a calm way', { concurrency: true }, () => {
  test('is found for a trembling hand, with no more cut off than allowed', () => {
    const steps = going(hand, sum(sine(0.4, 0.7), sine(0.25, 2.9, 1)));
    const plan = plan1(steps, 60, 240, 10);
    assert.ok(plan.zoom > 1.01 && plan.zoom <= 1.1, `zoom ${plan.zoom}`);
    const held = heldBy(steps, 60, 240, plan, WIDE);
    assert.equal(held.length, 180);
    assert.ok(held.every((s) => inside(s, plan.zoom, WIDE)));
    const [was, is] = [trembling(steps, 60, 240, 30), trembling(after(steps, held, 60), 61, 240, 30)];
    assert.ok(was > 0.35 && is < 0.02, `${was} -> ${is}`);
    // It is told as well.
    assert.ok(Math.abs(plan.was - was) < 1e-9 && Math.abs(plan.is - is) < 0.02, `${plan.was} -> ${plan.is}`);
  });

  test('is the same for every part of a clip', () => {
    const steps = going(hand);
    const plan = plan1(steps, 60, 240, 10);
    const whole = heldBy(steps, 60, 240, plan, WIDE);
    assert.deepEqual([...heldBy(steps, 60, 137, plan, WIDE), ...heldBy(steps, 137, 240, plan, WIDE)], whole);
  });

  test('goes where the camera was turned to on purpose', () => {
    // It looks to the left, turns to the right for two seconds, and looks there.
    const pan = (t) => 60 * Math.min(1, Math.max(0, (t - 3) / 2)) ** 2 * (3 - 2 * Math.min(1, Math.max(0, (t - 3) / 2)));
    const steps = going((t) => [pan(t) + across(t) / 3, down(t) / 3]);
    const plan = plan1(steps, 0, 300, 10);
    const held = heldBy(steps, 0, 300, plan, WIDE);
    const gone = (of, from, to) => { let x = 0; for (let k = from + 1; k <= to; k++) x += of(k)[2]; return x; };
    assert.ok(Math.abs(gone(after(steps, held, 0), 60, 180) - gone(steps, 60, 180)) < 0.02);
    assert.ok(held.every((s) => inside(s, plan.zoom, WIDE)));
  });

  test('begins and ends with the recording, and with each of its scenes', () => {
    // A pan from the first frame to the last, and another scene at frame 150.
    const steps = (k) => (k === 150 ? null : going((t) => [20 * t + across(t) / 4, down(t) / 4])(k));
    const plan = plan1(steps, 0, 300, 10);
    const held = heldBy(steps, 0, 300, plan, WIDE);
    // At its ends the picture is not pulled towards where the camera went.
    for (const k of [0, 149, 150, 299]) assert.ok(Math.hypot(held[k][2], held[k][3]) < 0.012, `${k}: ${held[k]}`);
  });

  test('gives way softly where more would have to be cut off', () => {
    // One hard knock in a calm shot.
    const steps = going((t) => [across(t) / 8 + 9 * Math.exp(-(((t - 5) / 0.12) ** 2)), 0]);
    const plan = plan1(steps, 0, 300, 5);
    assert.ok(plan.zoom <= 1.05);
    const held = heldBy(steps, 0, 300, plan, WIDE);
    assert.ok(held.every((s) => inside(s, plan.zoom, WIDE)));
    const hardest = (of, from) => Math.max(...Array.from({ length: 298 - from }, (_, k) => Math.abs(of(k + from + 2)[2] - of(k + from + 1)[2])));
    assert.ok(hardest(after(steps, held, 0), 1) <= hardest(steps, 1) * 1.02);
    // Far from the knock it is as calm as without it.
    assert.ok(trembling(after(steps, held, 0), 1, 90, 30) < 0.02);
  });

  test('is not looked for where the camera stands on a table', () => {
    const plan = plan1(going(() => [0, 0]), 0, 300, 10);
    assert.ok(plan.was < 0.01);
    assert.ok(plan.zoom < 1.001);
  });

  test('is one for all the parts of a recording that follow each other, or the picture would jump in size at each cut', () => {
    const steps = going((t) => (t < 4 ? [across(t) / 6, 0] : hand(t)));
    const [calm, wild] = [plan1(steps, 0, 100, 10), plan1(steps, 150, 290, 10)];
    const all = steadied([{ steps, a: 0, b: 100 }, { steps, a: 150, b: 290 }], 10, WIDE);
    assert.ok(calm.zoom < wild.zoom);
    assert.equal(all.zoom, wild.zoom);
    assert.equal(all.over, wild.over);
  });
});

// ---- the operation

describe('steady', { concurrency: true }, () => {
  const sources = { a: { kind: 'video', audio: true, w: 1920, h: 1080, fps: 30, frames: () => 900 }, b: { kind: 'video', audio: false, w: 1920, h: 1080, fps: 30, frames: () => 900 }, foto: { kind: 'image', w: 1200, h: 800, frames: () => 150 } };
  const looked = [];
  const found = { over: 1, zoom: 1.0413, was: 0.42, is: 0.012 };
  const ctxOf = (answer = () => found) => ({ sourceIds: Object.keys(sources), source: (id) => sources[id], steadied: (s, items, most) => { looked.push([items.map((c) => c.id).join(' '), most]); return answer(items); } });
  const start = applyOps(emptyState(), 'add a 0-4; add a 6-10; add b 0-3; add foto 0-2; add a 12-15; over b 4-6 at=1 pos=topleft size=30', ctxOf()).state;
  const run = (ops, { from = start, answer } = {}) => { looked.length = 0; return { ...applyOps(from, ops, ctxOf(answer)), looked: [...looked] }; };
  const of = (s, id) => [...s.clips, ...s.overs].find((c) => c.id === id);

  test('is written down with what it takes, and told in the numbers of shots', () => {
    const { state, lines, looked: asked } = run('steady c1');
    assert.deepEqual(of(state, 'c1').steady, { most: 10, over: 1, zoom: 1.0413 });
    assert.equal(of(state, 'c2').steady, undefined);
    assert.deepEqual(asked, [['c1', 10]]);
    assert.equal(lines[0], 'steady c1: 30 -> 98 of 100, shown 4.1% closer');
    assert.deepEqual(run('steady c1 5').looked, [['c1', 5]]);
    assert.deepEqual(run('steady c1 7.5%').looked, [['c1', 7.5]]);
    assert.equal(of(run('steady c1 off', { from: state }).state, 'c1').steady, undefined);
    assert.equal(run('steady c1 off', { from: state }).lines[0], 'steady c1 off: as filmed');
  });

  test('takes parts of one recording that follow each other together, and leaves photos alone', () => {
    const { state, lines, looked: asked } = run('steady all');
    assert.deepEqual(asked, [['c1 c2', 10], ['c3', 10], ['c5', 10]]);
    assert.equal(of(state, 'c4').steady, undefined);
    assert.equal(of(state, 'o1').steady, undefined);
    assert.equal(lines[0], 'steady c1 c2: 30 -> 98 of 100, shown 4.1% closer; c3: 30 -> 98 of 100, shown 4.1% closer; c5: 30 -> 98 of 100, shown 4.1% closer');
    assert.deepEqual(run('steady o1').looked, [['o1', 10]]);
    assert.throws(() => run('steady c4'), /c4 shows a photo; nothing trembles in it/);
    assert.throws(() => run('rm c1..c3; rm c5; steady all'), /there is no clip with a video/);
  });

  test('leaves what is calm as it is, and says where nothing can be done', () => {
    const calm = run('steady c1 c3', { answer: ([c]) => (c.id === 'c1' ? { over: 1.5, zoom: 1.0005, was: 0.01, is: 0 } : null) });
    assert.equal(of(calm.state, 'c1').steady, undefined);
    assert.equal(of(calm.state, 'c3').steady, undefined);
    assert.equal(calm.lines[0], 'steady c1: calm already, left as filmed; c3: nothing in it to hold on to, left as filmed');
    const much = run('steady c1 3', { answer: () => ({ over: 0.35, zoom: 1.03, was: 0.9, is: 0.31 }) });
    assert.equal(much.lines[0], 'steady c1: 0 -> 48 of 100, shown 3% closer; calmer only if more of the edge may go: steady c1 10');
    // More than that does not help.
    assert.match(run('steady c1 30', { answer: () => ({ over: 0.35, zoom: 1.3, was: 2, is: 0.4 }) }).lines[0], /^steady c1: 0 -> 33 of 100, shown 30% closer$/);
  });

  test('is looked at again when the clip plays at another speed or shows another part of its picture', () => {
    const { state } = run('steady c1 c2 6');
    assert.deepEqual(run('speed c1 2', { from: state }).looked, [['c1', 6]]);
    assert.deepEqual(run('fit c1 c2 crop=10%,10%,80%,80%', { from: state }).looked, [['c1 c2', 6]]);
    assert.deepEqual(run('fit c1 zoom=1.2', { from: state }).looked, []);
    assert.deepEqual(run('trim c1 out=3; split 1; move c2 start', { from: state }).looked, []);
    const over = run('steady o1', {}).state;
    assert.deepEqual(run('setover o1 straighten=3', { from: over }).looked, [['o1', 10]]);
    assert.deepEqual(run('setover o1 size=40', { from: over }).looked, []);
    // Both halves of a clip keep it as it is.
    const halves = run('split 1', { from: state }).state;
    assert.deepEqual(halves.clips.slice(0, 2).map((c) => c.steady), [of(state, 'c1').steady, of(state, 'c1').steady]);
  });

  test('comes back from the file as it was, and nonsense is refused', () => {
    const { state } = run('steady c1 c3 6; steady o1');
    const json = toJson(state);
    assert.deepEqual(json.clips[0].steady, { most: 6, over: 1, zoom: 1.0413 });
    assert.deepEqual(fromJson(json, sources), state);
    for (const [steady, why] of [[true, /clip c1: "steady" must hold/], [{ most: 6, over: 1 }, /"zoom"/], [{ most: 6, over: 9, zoom: 1.1 }, /"over"/], [{ most: 60, over: 1, zoom: 1.1 }, /"most"/], [{ most: 6, over: 1, zoom: 0.9 }, /"zoom"/]]) {
      assert.throws(() => fromJson({ ...json, clips: [{ ...json.clips[0], steady }] }, sources), why, JSON.stringify(steady));
    }
    assert.throws(() => fromJson({ ...json, clips: [{ ...json.clips[3], steady: { most: 6, over: 1, zoom: 1.1 } }] }, sources), /clip c4: a photo/);
    for (const [ops, why] of [['steady', /usage: steady/], ['steady c1 40', /between 1 and 30/], ['steady c1 0', /between 1 and 30/], ['steady t1', /t1/]]) assert.throws(() => run(ops), why, ops);
  });
});

describe('the way of the camera from frame to frame', { concurrency: 2 }, () => {
  test('is measured to a small part of a pixel, whoever walks through the picture', async () => {
    const p = await filmed([['cekim', [{ seconds: 3, seed: 5, way: hand, noise: 20, passer: (t) => -10 + 35 * t }]]]);
    const steps = await camera(p, 'cekim', 0, 90);
    // In percent of the longer side; the picture goes to the left when the camera goes to the right.
    const errors = Array.from({ length: 89 }, (_, k) => {
      const [was, is, step] = [hand(k / 30), hand((k + 1) / 30), steps(k + 1)];
      return Math.hypot(...[0, 1].map((c) => step[2 + c] * 100 - (was[c] - is[c])));
    });
    assert.ok(Math.max(...errors) < 0.02, `worst ${Math.max(...errors)}`);
    // Neither turned nor grown.
    for (let k = 1; k < 90; k++) assert.ok(Math.abs(steps(k)[1]) < 0.0004 && Math.abs(steps(k)[0] - 1) < 0.0004, `${k}: ${steps(k)}`);
    // Nothing leads to the first frame, nor to one that is not there.
    assert.equal(steps(0), null);
    assert.equal(steps(90), null);
    // What was measured is kept.
    const kept = readdirSync(p.at('src/cekim/shake'));
    assert.ok(kept.length > 0);
  });

  test('breaks off where another scene begins, and where there is nothing to hold on to', async () => {
    const p = await filmed([['cekim', [{ seconds: 1, seed: 1, way: hand }, { seconds: 1, seed: 2, way: hand }, { seconds: 1, seed: 1, light: () => 0 }]]]);
    const steps = await camera(p, 'cekim', 0, 90);
    assert.equal(steps(30), null);
    assert.equal(steps(60), null);
    assert.ok(steps(29) && steps(31) && steps(59));
    assert.equal(steps(75), null);
  });

  test('is counted in the frames that play when the speed is another one', async () => {
    const p = await filmed([['cekim', [{ seconds: 2, seed: 5, way: hand }]]], { ops: 'add cekim; speed c1 2' });
    const [slow, fast] = [await camera(p, 'cekim', 0, 60), await camera(paced(p), 'cekim@2', 0, 30)];
    for (const k of [1, 12, 29]) for (const c of [2, 3]) assert.ok(Math.abs(fast(k)[c] - slow(2 * k)[c] - slow(2 * k - 1)[c]) < 2e-5, `${k}: ${fast(k)}`);
  });
});

// ---- what is drawn

// A film that was made, measured like any other recording.
async function remeasured(file, filter) {
  const dir = tempDir();
  const own = join(dir, 'film.mp4');
  if (filter) ff(['-i', file, '-vf', filter, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '10', '-an', own]); else copyFileSync(file, own);
  await ingestFile(dir, own);
  const p = await readProject(dir);
  return (a, b) => camera(p, 'film', a, b).then((steps) => trembling(steps, a, b, 30));
}
// One frame of a film in grey.
const greyFrame = (file, k, w, h) => ff(['-i', file, '-vf', `select=eq(n\\,${k}),scale=${w}:${h}:flags=area,format=gray`, '-frames:v', '1', '-f', 'rawvideo', '-'], { encoding: 'buffer' });
const unlike = (a, b) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length;

describe('what is held still', { concurrency: 2 }, () => {
  test('is seen calm in the preview and in the final, from the very place that was found for each frame', async () => {
    const p = await filmed([['cekim', [{ seconds: 4, seed: 5, way: hand, noise: 6 }]]]);
    const { p: now, lines } = await edit(p.dir, 'add cekim 0.5-3.5; steady c1');
    assert.match(lines[1], /^steady c1: \d+ -> (9\d|100) of 100, shown \d(\.\d)?% closer$/);
    const [{ file: preview }, { file: final }] = [await renderPreview(now), await renderFinal(now, { encoder: 'x264' })];
    const [before, after, last] = await Promise.all([remeasured(join(p.dir, 'cekim.mp4')), remeasured(preview), remeasured(final)]);
    const [was, is, end] = [await before(15, 105), await after(0, 90), await last(0, 90)];
    assert.ok(was > 0.25 && is < 0.03 && end < 0.03, `${was} -> ${is} and ${end}`);
    // The same picture by hand: each point from where it lies in the film.
    const [w, h, k] = [320, 180, 40];
    const [filmed1, shown, whole] = [greyFrame(join(p.dir, 'cekim.mp4'), 15 + k, w, h), greyFrame(preview, k, w, h), greyFrame(final, k, w, h)];
    const { steady } = now.state.clips[0];
    const [step] = heldBy(stepsOf(now, 'cekim', 0, 120), 15 + k, 16 + k, steady, { fps: 30, w: 16, h: 9 });
    const wanted = Buffer.alloc(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const [u, v] = [(x + 0.5 - w / 2) / w / steady.zoom, (y + 0.5 - h / 2) / w / steady.zoom];
      const [i, j] = [(step[0] * u - step[1] * v + step[2]) * w + w / 2 - 0.5, (step[1] * u + step[0] * v + step[3]) * w + h / 2 - 0.5];
      const [a, b] = [Math.max(0, Math.min(w - 2, Math.floor(i))), Math.max(0, Math.min(h - 2, Math.floor(j)))];
      const [p1, q1, o] = [i - a, j - b, b * w + a];
      wanted[y * w + x] = Math.round((filmed1[o] * (1 - p1) + filmed1[o + 1] * p1) * (1 - q1) + (filmed1[o + w] * (1 - p1) + filmed1[o + w + 1] * p1) * q1);
    }
    const [near, far] = [unlike(shown, wanted), unlike(filmed1, wanted)];
    assert.ok(near < 4 && far > 3 * near, `${near} against ${far}`);
    assert.ok(unlike(whole, wanted) < 4, `${unlike(whole, wanted)}`);
  });

  test('is calm however it is turned, cut, sped up, laid over or faded', async () => {
    const p = await filmed([['cekim', [{ seconds: 6, seed: 5, way: hand }]], ['yan', [{ seconds: 4, seed: 9, way: (t) => hand(t + 3) }]]]);
    const { p: now, lines } = await edit(p.dir, `add cekim 0-2; add yan 0.5-2.5; add cekim 2-6; fit c1 turn=90 flip=h; fit c2 straighten=4 crop=5%,5%,90%,90%; speed c3 2; fade c2 0.6;
      over yan 0-1.6 at=4.2 pos=topleft size=50; steady all; steady o1`);
    assert.equal(lines.filter((l) => l.startsWith('steady ')).length, 2);
    const [{ file: preview }, { file: final }] = [await renderPreview(now), await renderFinal(now, { encoder: 'x264' })];
    const [film1, film2, small, small2] = await Promise.all([remeasured(preview), remeasured(final), remeasured(preview, 'crop=iw/2:ih/2:0:0'), remeasured(final, 'crop=iw/2:ih/2:0:0')]);
    const told = {};
    // c1, c2 behind its fade, c3 before the overlay comes, and the overlay.
    for (const [name, a, b] of [['c1', 0, 50], ['c2', 70, 120], ['c3', 120, 180]]) told[name] = [await film1(a, name === 'c3' ? 126 : b), await film2(a, name === 'c3' ? 126 : b)];
    told.o1 = [await small(127, 174), await small2(127, 174)];
    assert.ok(Object.values(told).flat().every((v) => v < 0.05), JSON.stringify(told));
  });

  // ffmpeg reads the whole list of places anew for every frame: one of a minute would keep it busy for hours.
  test('is drawn from short lists, however long the clip is', async () => {
    const steady = { over: 1, zoom: 1.05, held: (a, b) => Array.from({ length: b - a }, (_, k) => [1, 0, (a + k) / 1e5, 0]) };
    const filters = holdFilter(steady, { w: 640, h: 360 }, { w: 640, h: 360 }, { from: 100, n: 450 }).split(/,(?=perspective)/).slice(1);
    assert.equal(filters.length, 9);
    assert.ok(filters.every((f) => f.length < 12000), `${Math.max(...filters.map((f) => f.length))}`);
    assert.deepEqual(filters.map((f) => /enable='(.*)'/.exec(f)[1]), [...Array.from({ length: 8 }, (_, i) => `between(n,${i * 50},${i * 50 + 49})`), 'gte(n,400)']);

    const p = await filmed([['kisa', [{ seconds: 2, seed: 5, way: hand }]]]);
    ff(['-stream_loop', '7', '-i', join(p.dir, 'kisa.mp4'), '-c', 'copy', join(p.dir, 'uzun.mp4')]);
    await ingestFile(p.dir, join(p.dir, 'uzun.mp4'));
    const { p: now } = await edit(p.dir, 'add uzun; steady c1');
    const made = await renderFinal(now, { encoder: 'x264' });
    // In parts of 300 frames, and of fewer where the picture is large: each filter keeps several of them in memory.
    assert.equal(made.pieces, 2);
    const long = { in: 0, out: 480, at: 0, texts: [] };
    assert.deepEqual([[1920, 1080], [3840, 2160], [1080, 1920]].map(([w, h]) => inParts(long, roomFor({ w, h })).length), [2, 3, 2]);
    assert.equal(made.frames, 480);
    const film = await remeasured(made.file);
    // Also where one part goes over into the next.
    assert.ok(await film(270, 330) < 0.1);
  });

  test('is asked for at one frame rate, or it would be measured for ever', async () => {
    const p = await filmed([['cekim', [{ seconds: 3, seed: 5, way: hand }]]], { ops: 'add cekim 0-1; add cekim 1.5-2.5' });
    await assert.rejects(edit(p.dir, 'canvas fps=60; steady c1; canvas fps=30; steady c2'), /steady is measured at one frame rate; give canvas fps= by itself first/);
    assert.equal((await readProject(p.dir)).version, p.version);
    const { p: now } = await edit(p.dir, 'canvas fps=60; steady c1');
    assert.ok(now.state.clips[0].steady);
  });

  test('an area can be tried on it when nothing is measured any more, and the window knows what will take a while', async () => {
    const p = await filmed([['cekim', [{ seconds: 3, seed: 5, way: hand }]]], { ops: 'add cekim 0-2' });
    const { p: now } = await edit(p.dir, 'steady c1');
    rmSync(join(p.dir, '.kurgu', 'src', 'cekim', 'shake'), { recursive: true });
    const { data } = await still(now, { ops: 'area c1 50%,50% 20%,20% light=30 at=1', frame: 30 });
    assert.ok(data.length > 1000);
    for (const ops of ['speed c1 2', 'trim c1 out=3; fit c1 turn=90', 'setover o1 crop=10%,10%,80%,80%', 'area c1 50%,50% 20%,20% light=30']) {
      assert.equal(asksSources(ops, { steady: true }), true, ops);
      assert.equal(asksSources(ops), false, ops);
    }
    assert.equal(asksSources('trim c1 out=3; vol c1 -3', { steady: true }), false);
  });

  test('stands in the timeline and in what changed, and what is drawn stays when a clip is divided', async () => {
    const p = await filmed([['cekim', [{ seconds: 3, seed: 5, way: hand }]]], { ops: 'add cekim' });
    const { p: now } = await edit(p.dir, 'steady c1');
    const closer = `${Number(((now.state.clips[0].steady.zoom - 1) * 100).toFixed(1))}%`;
    assert.match(formatShow(now).join('\n'), new RegExp(`^c1 .* steady=${closer}$`, 'm'));
    assert.ok((await renderPreview(now)).encoded > 0);
    const told = (await compare(now, { from: 1, to: 2 })).lines.join('\n');
    assert.match(told, new RegExp(`c1.*\\+steady=${closer}`), told);
    const { p: halves } = await edit(p.dir, 'split 1.2; rm c2');
    assert.equal((await renderPreview(halves)).encoded, 0);
    assert.match((await compare(await readProject(p.dir), { from: 2, to: 3 })).lines.join('\n'), /c1/);
    const { p: off } = await edit(p.dir, 'steady c1 off');
    assert.match((await compare(off, { from: 3, to: 4 })).lines.join('\n'), new RegExp(`-steady=${closer}`));
  });

  test('an area named by its place in the frame lies on what is seen there', async () => {
    const p = await filmed([['cekim', [{ seconds: 3, seed: 5, way: hand }]]]);
    const { p: now } = await edit(p.dir, 'add cekim; steady c1; area c1 70%,40% 8%,12% box soft=0 light=-100 contrast=0 at=1.4');
    const [w, h] = [640, 360];
    const dark = greyFrame((await renderPreview(now)).file, 42, w, h);
    const plain = greyFrame((await renderPreview((await edit(p.dir, 'area c1 off')).p)).file, 42, w, h);
    let [sx, sy, n] = [0, 0, 0];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (plain[y * w + x] - dark[y * w + x] > 12) { sx += x + 0.5; sy += y + 0.5; n++; }
    assert.ok(n > 500, `${n}`);
    assert.ok(Math.abs(sx / n / w - 0.7) < 0.006 && Math.abs(sy / n / h - 0.4) < 0.01, `${sx / n / w} ${sy / n / h}`);
  });
});
