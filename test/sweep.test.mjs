// The view follows something in the picture, or comes close at once and goes back.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { openProject } from '../src/project.mjs';
import { renderFinal, renderPreview } from '../src/render.mjs';
import { lookAt } from '../src/sweep.mjs';
import { applyOps, emptyState, fromJson, toJson } from '../src/timeline.mjs';
import { ff, tempDir } from './helpers.mjs';

const sources = { film: { kind: 'video', dur: 10, w: 1920, h: 1080, fps: 30, audio: false }, foto: { kind: 'image', dur: 10, w: 1920, h: 1080 } };
const ctx = { sourceIds: Object.keys(sources), source: (id) => sources[id] && { ...sources[id], frames: (f) => Math.round(sources[id].dur * f) }, nonsilent: () => [], checkFont() {}, follow: () => ({ path: [[0, 20, 50, 1], [5, 20, 50, 1], [10, 80, 50, 1]], lost: [], seen: 0 }) };
// Every frame of a video as a coarse grid of [r, g, b], row by row.
function grids(file, w, h) {
  const raw = ff(['-i', file, '-map', '0:v:0', '-vf', `scale=${w}:${h}:flags=area:in_color_matrix=bt709,format=rgb24`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-']);
  return Array.from({ length: raw.length / (w * h * 3) }, (_, f) => Array.from({ length: w * h }, (_, i) => [...raw.subarray((f * w * h + i) * 3, (f * w * h + i) * 3 + 3)]));
}
const doing = (ops, from = emptyState(), more = {}) => applyOps(from, ops, { ...ctx, ...more });

describe('a way of its own', () => {
  test('goes smoothly from one place to the next, and never past one', () => {
    const path = [[1, 50, 50, 1], [1.2, 70, 40, 2], [3, 70, 40, 2], [3.2, 50, 50, 1]];
    assert.deepEqual(lookAt(path, 0), { x: '50%', y: '50%', zoom: 1 });
    assert.deepEqual(lookAt(path, 2), { x: '70%', y: '40%', zoom: 2 });
    const zooms = Array.from({ length: 21 }, (_, i) => lookAt(path, 1 + i * 0.01).zoom);
    zooms.forEach((z, i) => assert.ok(!i || z >= zooms[i - 1], `it goes back at ${i}`));
    assert.ok(zooms[1] - 1 < 0.02 && Math.abs(zooms[10] - Math.SQRT2) < 0.01, zooms.join(' '));
  });
});

describe('punch', () => {
  test('comes close for a while and goes back to how it was framed', () => {
    const { state, lines } = doing('canvas 1920x1080 fps=30; add film; punch 4-6 60%,30% 1.5');
    const [c] = state.clips;
    assert.deepEqual(c.path.map(([t, x, y, z]) => [t, x, y, z]), [[4, 50, 50, 1], [4.25, 60, 33.33, 1.5], [5.75, 60, 33.33, 1.5], [6, 50, 50, 1]]);
    assert.match(lines.at(-1), /^punch c1 to 60%,30% 1\.5x from 4\.00 to 6\.00/);
    // The same again somewhere else leaves the first one alone; over the same time it takes its place.
    const two = doing('punch 7-8 20%,50% 2 ease=0.1', state).state;
    assert.equal(two.clips[0].path.length, 8);
    assert.equal(doing('punch 4-6 50%,50% 1.2', two).state.clips[0].path.length, 8);
    // It is written down and read back, stays with what is seen, and goes off.
    const back = fromJson(JSON.parse(JSON.stringify(toJson(two))), sources);
    assert.deepEqual(back.clips[0].path, two.clips[0].path);
    const parts = doing('split 5; rm c1', two).state;
    assert.deepEqual(parts.clips[0].path, two.clips[0].path);
    assert.equal(doing('punch c1 off', two).state.clips[0].path, undefined);
    assert.equal(doing('fit c1 zoom=1.2', two).state.clips[0].path, undefined);
  });
  test('over a cut it goes on in the next clip, at once if ease=0, and photos can do it, too', () => {
    const { state } = doing('canvas 1920x1080 fps=30; add film 0-5; add foto 0-5; punch 4-6 60%,40% 1.5; punch 8-9 50%,50% 1.3 ease=0');
    const [a, b] = state.clips;
    assert.deepEqual(a.path.map(([t, , , z]) => [t, z]), [[4, 1], [4.25, 1.5]]);
    assert.deepEqual(b.path.map(([t, , , z]) => [t, z]).slice(0, 3), [[0, 1.5], [0.75, 1.5], [1, 1]]);
    assert.equal(lookAt(b.path, 89 / 30).zoom, 1);
    assert.equal(lookAt(b.path, 90 / 30).zoom, 1.3);
    assert.equal(lookAt(b.path, 119 / 30).zoom, 1.3);
    assert.equal(lookAt(b.path, 120 / 30).zoom, 1);
  });
  test('starts from where the clip is framed, and a clip that shows all of itself cannot', () => {
    const { state } = doing('canvas 1080x1920 fps=30; add film; fit c1 x=30%; punch c1 40%,50% 1.5');
    assert.equal(state.clips[0].path[0][1], 30);
    assert.throws(() => doing('canvas 1080x1920 fps=30; add film; fit c1 blur; punch 4-6 60%,30%'), /cover/);
    assert.throws(() => doing('canvas 1920x1080 fps=30; add film; punch 4-6 60%,30% 0.5'), /between/);
    assert.throws(() => doing('canvas 1920x1080 fps=30; add film; punch c1 off'), /no way of its own/);
    // Backwards the way goes backwards.
    const turned = doing('canvas 1920x1080 fps=30; add film; punch 4-5 60%,30% 1.5; reverse c1', emptyState(), { made: (w) => { sources.film_back = { ...sources.film, made: w }; return 'film_back'; } }).state.clips[0];
    assert.ok(Math.abs(turned.path[0][0] - 5) < 0.05 && Math.abs(turned.path.at(-1)[0] - 6) < 0.05, JSON.stringify(turned.path));
  });
});

describe('fit follow=', () => {
  test('keeps what is named in the middle as far as the picture goes, and calmly', () => {
    const { state, lines } = doing('canvas 1080x1920 fps=30; add film; fit c1 follow=50%,50% at=2');
    const { path } = state.clips[0];
    // The frame takes in 31.6% of the width: it cannot come nearer to the edge than half of that.
    assert.ok(Math.abs(lookAt(path, 1).x.slice(0, -1) - 20) < 0.5, lookAt(path, 1).x);
    assert.ok(Math.abs(lookAt(path, 7.5).x.slice(0, -1) - 50) < 1.5, lookAt(path, 7.5).x);
    assert.match(lines.at(-1), /follows what is at 50%,50%/);
    assert.equal(doing('fit c1 follow=off', state).state.clips[0].path, undefined);
    // Without room at the sides it has to come closer.
    const wide = doing('canvas 1920x1080 fps=30; add film; fit c1 follow=50%,50%');
    assert.equal(lookAt(wide.state.clips[0].path, 5).zoom, 1.3);
    assert.match(wide.lines.at(-1), /1\.3x closer/);
    assert.equal(lookAt(doing('canvas 1920x1080 fps=30; add film; fit c1 follow=50%,50% zoom=2').state.clips[0].path, 5).zoom, 2);
    assert.throws(() => doing('canvas 1920x1080 fps=30; add foto 0-3; fit c1 follow=50%,50%'), /photo/);
    assert.throws(() => doing('canvas 1920x1080 fps=30; add film; fit c1 follow=50%,50% x=20%'), /follow/);
  });
});

describe('as it is drawn', () => {
  const quarter = ([l, t]) => [['red', 'green'], ['blue', 'white']][t][l];
  test('the view is where it should be, in the preview and in the finished file, and a thing that moves stays in the middle', async () => {
    const dir = tempDir();
    ff(['-f', 'lavfi', '-i', 'color=red:s=160x90:r=30:d=3,format=yuv420p', '-f', 'lavfi', '-i', 'color=green:s=160x90:r=30:d=3', '-f', 'lavfi', '-i', 'color=blue:s=160x90:r=30:d=3', '-f', 'lavfi', '-i', 'color=white:s=160x90:r=30:d=3',
      '-filter_complex', '[0][1]hstack[a];[2][3]hstack[b];[a][b]vstack', '-pix_fmt', 'yuv420p', join(dir, 'dort.mp4')]);
    ff(['-f', 'lavfi', '-i', 'color=0x203040:s=640x180:r=30:d=4,format=yuv420p', '-f', 'lavfi', '-i', 'testsrc=s=40x40:r=30:d=4,format=rgb24,geq=r=\'if(lt(mod(X,16),8),255,60)\':g=\'if(lt(mod(Y,16),8),220,40)\':b=20,trim=end_frame=1,loop=-1:1',
      '-filter_complex', '[0][1]overlay=x=\'60+120*t\':y=70:shortest=1', '-t', '4', '-pix_fmt', 'yuv420p', join(dir, 'gezen.mp4')]);
    for (const f of ['dort', 'gezen']) await ingestFile(dir, join(dir, `${f}.mp4`));
    await edit(dir, 'canvas 320x180 fps=30; add dort; punch 1-2 75%,75% 2');
    for (const [name, render] of [['preview', (p) => renderPreview(p)], ['final', (p) => renderFinal(p, { out: join(dir, 'son.mp4') })]]) {
      const { file } = await render(openProject(dir));
      const seen = grids(file, 4, 4);
      const at = (n) => seen[n];
      const mean = (f) => [0, 1, 2].map((k) => f.reduce((s, c) => s + c[k], 0) / f.length);
      assert.ok(mean(at(45)).every((v) => v > 225), `${name}: white alone in the middle of it, not ${mean(at(45))}`);
      for (const n of [10, 80]) assert.ok(Math.abs(mean(at(n))[0] - 127) < 25, `${name}: all four at ${n}, not ${mean(at(n))}`);
      const half = mean(at(34));
      assert.ok(half[1] > 105 && half[1] < 235, `${name}: on the way at 34: ${half}`);
    }
    await edit(dir, 'clear; canvas 180x320 fps=30; add gezen; fit c2 follow=50%,50% at=2');
    const { file } = await renderFinal(openProject(dir), { out: join(dir, 'iz.mp4') });
    // What moves 480 pixels to the right in the film stays near the middle.
    const film = grids(file, 18, 32);
    for (const n of [30, 60, 90]) {
      const row = film[n].slice(16 * 18, 17 * 18).map(([r]) => r);
      const all = row.reduce((s, v) => s + Math.max(0, v - 60), 0);
      const middle = row.reduce((s, v, i) => s + Math.max(0, v - 60) * (i + 0.5), 0) / all;
      assert.ok(Math.abs(middle - 9) < 2, `at ${n} it is at ${middle.toFixed(1)} of 18: ${row}`);
    }
  });
});
