import test from 'node:test';
import assert from 'node:assert/strict';
import { fitFilter, previewSize } from '../src/picture.mjs';
import { inParts, pieceKey, planSegments } from '../src/plan.mjs';
import { applyOps, duration, emptyState } from '../src/timeline.mjs';
import { ff } from './helpers.mjs';

const F = 30;
const ctx = { sourceIds: ['a', 'b'], source: () => ({ kind: 'video', audio: true, frames: (f) => 100 * f }), checkFont() {} };
const state = (ops, canvas = {}) => applyOps({ ...emptyState(), canvas: { w: 1920, h: 1080, fps: F, fit: 'cover', ...canvas } }, ops, ctx).state;
const show = (s) => planSegments(s).map((g) => `${g.src}:${g.in / F}-${g.out / F}@${g.at / F}${g.texts.length ? `[${g.texts.map((t) => t.id)}]` : ''}`);

test('one segment per clip, split where a text starts or ends', () => {
  assert.deepEqual(show(state(`add a 10-20; add b 0-5; text 'x' 2-4; text 'y' 3-12`)),
    ['a:10-12@0', 'a:12-13@2[t1]', 'a:13-14@3[t1,t2]', 'a:14-20@4[t2]', 'b:0-2@10[t2]', 'b:2-5@12']);
});

test('segments always add up to the timeline', () => {
  const s = state(`add a 0-3 5-9.5; add b 1-2; text 'x' 0-1; text 'y' 0.5-20; text 'z' 8.4-8.5; cut 2.2-2.9`);
  const segs = planSegments(s);
  let at = 0;
  for (const g of segs) { assert.equal(g.at, at); assert.ok(g.out > g.in); at += g.out - g.in; }
  assert.equal(at, duration(s));
});

test('a split without a change does not cost a segment, a different look does', () => {
  assert.deepEqual(show(state('add a 0-10; split 3 7')), ['a:0-10@0']);
  assert.deepEqual(show(state('add a 0-10; split 3; vol c2 -6')), ['a:0-10@0']);
  assert.deepEqual(show(state('add a 0-10; split 3; fit c2 contain')), ['a:0-3@0', 'a:3-10@3']);
  assert.deepEqual(show(state('add a 0-10; split 3; fit c2 zoom=1.2')), ['a:0-3@0', 'a:3-10@3']);
  assert.deepEqual(show(state('add a 0-3 4-5')), ['a:0-3@0', 'a:4-5@3']);
});

test('a long stretch is drawn in parts, which begin at places that stay when the clip is cut elsewhere', () => {
  const spans = (from, to) => inParts({ src: 'a', in: from, out: to, at: 1000, texts: [] }).map((s) => [s.in, s.out, s.at]);
  assert.deepEqual(spans(0, 900), [[0, 300, 1000], [300, 600, 1300], [600, 900, 1600]]);
  assert.deepEqual(spans(100, 1040), [[100, 300, 1000], [300, 600, 1200], [600, 1040, 1500]], 'what would be left over goes along');
  assert.deepEqual(spans(200, 900), [[200, 600, 1000], [600, 900, 1400]], 'also at the beginning');
  assert.deepEqual(spans(100, 500), [[100, 500, 1000]]);
  const mix = { mix: { via: 'fade', of: 900 }, in: 0, out: 900, at: 0, texts: [] };
  assert.deepEqual(inParts(mix), [mix], 'a fade is short');
});

test('the preview keeps the canvas shape with a short side of 540', () => {
  assert.deepEqual(previewSize({ w: 1920, h: 1080 }), { w: 960, h: 540 });
  assert.deepEqual(previewSize({ w: 1080, h: 1920 }), { w: 540, h: 960 });
  assert.deepEqual(previewSize({ w: 1080, h: 1080 }), { w: 540, h: 540 });
  assert.deepEqual(previewSize({ w: 1080, h: 1350 }), { w: 540, h: 676 });
});

// Which part of the source ends up on the canvas, worked out from the filter itself.
function visible({ sw, sh, W, H, ...o }) {
  let [x, y, w, h] = [0, 0, sw, sh];
  let [pw, ph] = [sw, sh];
  let scaled = 0;
  for (const [, name, args] of fitFilter({ sw, sh, W, H, ...o }).matchAll(/(crop|scale)=(\d+(?::\d+)*)/g)) {
    const [a, b, c = 0, d = 0] = args.split(':').map(Number);
    assert.ok([a, b, c, d].every((n) => n % 2 === 0), `odd numbers in ${name}=${args}`);
    if (name === 'scale') { scaled = a * b; [pw, ph] = [a, b]; continue; }
    assert.ok(c + a <= pw && d + b <= ph, `${name}=${args} reaches outside ${pw}x${ph}`);
    [x, y, w, h] = [x + (c * w) / pw, y + (d * h) / ph, (w * a) / pw, (h * b) / ph];
    [pw, ph] = [a, b];
  }
  assert.deepEqual([pw, ph], [W, H]);
  return { x, y, w, h, scaled };
}

test('cover shows the right part of the source and scales little more than that part', () => {
  const sizes = [[1920, 1080], [1080, 1920], [3840, 2160], [2160, 3840], [1280, 720], [960, 540], [540, 960], [4000, 3000], [720, 480], [498, 1080]];
  const canvases = [[1920, 1080], [1080, 1920], [1080, 1080], [1080, 1350], [540, 960], [960, 540], [3840, 2160]];
  for (const [sw, sh] of sizes) for (const [W, H] of canvases) for (const x of [-1, -0.61, 0, 0.3, 1]) for (const y of [-1, 0, 0.77]) for (const zoom of [1, 1.15, 2.5]) {
    const got = visible({ sw, sh, W, H, fit: 'cover', x, y, zoom });
    const k = Math.max(W / sw, H / sh) * zoom;
    const want = { w: W / k, h: H / k, x: ((sw - W / k) * (x + 1)) / 2, y: ((sh - H / k) * (y + 1)) / 2 };
    const name = `${sw}x${sh} on ${W}x${H} at ${x},${y} zoom ${zoom}: ${JSON.stringify(got)} instead of ${JSON.stringify(want)}`;
    for (const key of ['x', 'y', 'w', 'h']) assert.ok(Math.abs(got[key] - want[key]) * k <= 3, name);
    assert.ok(got.scaled <= W * H * (zoom > 1 ? 2 : 1.35), name);
  }
});

test('cropping before scaling draws the same picture as cropping after it', () => {
  const draw = (from, filter) => ff(['-f', 'lavfi', '-i', `testsrc2=s=${from}:r=1:d=1`, '-vf', `format=yuv420p,${filter},format=gray`, '-frames:v', '1', '-f', 'rawvideo', '-']);
  for (const [sw, sh, W, H, w, h, x] of [[1920, 1080, 1080, 1920, 3414, 1920, 0.64], [3840, 2160, 540, 960, 1708, 960, -0.3]]) {
    const plain = `scale=${w}:${h}:flags=bicubic,crop=${W}:${H}:${2 * Math.floor(((w - W) * (x + 1)) / 4)}:0`;
    const [a, b] = [draw(`${sw}x${sh}`, plain), draw(`${sw}x${sh}`, fitFilter({ sw, sh, W, H, fit: 'cover', x }))];
    assert.equal(a.length, W * H);
    assert.equal(b.length, W * H);
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
    assert.ok(sum / a.length < 1, `${sw}x${sh}: the pictures differ by ${(sum / a.length).toFixed(2)} levels on average`);
  }
});

// Red on the left, blue on the right, with a white line along the top and a grid for sharp edges.
const HALVES = "color=red:s=1920x1080:r=1:d=1,drawbox=x=960:w=960:h=1080:color=blue:t=fill,drawbox=w=1920:h=20:color=white:t=fill,drawgrid=w=80:h=80:t=4:color=yellow";
const paint = (filter, w, h) => {
  const raw = ff(['-f', 'lavfi', '-i', HALVES, '-vf', `format=yuv420p,${filter},format=rgb24`, '-frames:v', '1', '-f', 'rawvideo', '-']);
  assert.equal(raw.length, w * h * 3);
  return (x, y) => [...raw.subarray((y * w + x) * 3, (y * w + x) * 3 + 3)];
};
const apart = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));

test('contain with zoom loses a little of the sides and leaves smaller bars', () => {
  const o = { sw: 1920, sh: 1080, W: 1080, H: 1920, fit: 'contain', zoom: 1.5 };
  for (const [x, left] of [[0, 270], [-1, 0], ['100%', 540]]) {
    const got = paint(fitFilter({ ...o, x }), 1080, 1920);
    const want = paint(`scale=1620:912:flags=bicubic,crop=1080:912:${left}:0,pad=1080:1920:0:504:black`, 1080, 1920);
    let off = 0;
    for (let y = 0; y < 1920; y += 7) for (let px = 0; px < 1080; px += 5) off += apart(got(px, y), want(px, y)) / (275 * 216);
    assert.ok(off < 3, `x=${x}: ${off.toFixed(2)} levels apart`);
  }
});

test('blur shows the whole picture over a soft, darker copy of itself', () => {
  const o = { sw: 1920, sh: 1080, W: 1080, H: 1920 };
  const got = paint(fitFilter({ ...o, fit: 'blur' }), 1080, 1920);
  const whole = paint(fitFilter({ ...o, fit: 'contain' }), 1080, 1920);
  for (const [x, y] of [[110, 800], [380, 1000], [920, 1210], [560, 720]]) assert.ok(apart(got(x, y), whole(x, y)) < 6, `${x},${y}: ${got(x, y)} instead of ${whole(x, y)}`);
  // Above and below: red fading into blue, no black bars, no hard edges, darker than the picture.
  for (const y of [40, 500, 1400, 1880]) {
    const [l, , r] = [got(60, y), got(540, y), got(1020, y)];
    assert.ok(l[0] > 100 && l[0] < 235 && l[0] > 1.5 * l[2], `left at ${y}: ${l}`);
    assert.ok(r[2] > 100 && r[2] < 235 && r[2] > 1.5 * r[0], `right at ${y}: ${r}`);
    for (let x = 8; x < 1080; x += 8) assert.ok(apart(got(x, y), got(x - 8, y)) < 14, `an edge at ${x},${y}`);
  }
  const top = paint(fitFilter({ ...o, fit: 'blur', y: -1 }), 1080, 1920);
  assert.ok(apart(top(400, 100), whole(400, 756)) < 6);
  // The small preview shows the same as the final.
  const small = paint(`${fitFilter({ sw: 960, sh: 540, W: 540, H: 960, fit: 'blur' })}`.replace(/^/, 'scale=960:540,'), 540, 960);
  for (const [x, y] of [[30, 20], [270, 200], [510, 900]]) assert.ok(apart(small(x, y), got(x * 2, y * 2)) < 8, `${x},${y}: ${small(x, y)} and ${got(x * 2, y * 2)}`);
  // Nothing is left to fill when the picture has the shape of the frame.
  assert.doesNotMatch(fitFilter({ sw: 1920, sh: 1080, W: 960, H: 540, fit: 'blur' }), /blur|overlay/);
});

test('contain pads, a picture of the right size is only scaled', () => {
  const f = (o) => fitFilter({ sw: 1920, sh: 1080, W: 1080, H: 1920, ...o }).replace(/:flags.*?setsar=1/, '');
  // Percent names the place in the source picture that comes to the middle, as far as it can.
  for (const [x, same] of [['50%', 0], ['0%', -1], ['100%', 1], ['10%', -1], ['66%', 0.468]]) assert.equal(f({ fit: 'cover', x }), f({ fit: 'cover', x: same }), x);
  assert.equal(f({ fit: 'contain', x: '80%' }), f({ fit: 'contain' }));
  assert.equal(f({ fit: 'contain' }), 'scale=1080:608,pad=1080:1920:0:656:black');
  assert.equal(f({ fit: 'contain', y: -1 }), 'scale=1080:608,pad=1080:1920:0:0:black');
  assert.equal(fitFilter({ sw: 3840, sh: 2160, W: 1920, H: 1080, fit: 'cover' }).includes('crop'), false);
  assert.match(fitFilter({ sw: 1280, sh: 720, W: 1280, H: 720, fit: 'cover', info: { matrix: 'bt709' } }), /in_color_matrix=bt709/);
});

test('the piece key depends on what is drawn, not on where it sits', () => {
  const key = (ops, i = 0) => pieceKey(planSegments(state(ops))[i], { w: 540, h: 960, fps: F, sigOf: () => 's', texts: (t) => t.text + t.pos });
  assert.equal(key('add a 0-5'), key('add a 7-9'));
  assert.equal(key(`add a 0-5; text 'x' 0-5`), key(`add a 1-3; text 'x' 0-2`));
  assert.notEqual(key('add a 0-5'), key('add a 0-5; fit c1 contain'));
  assert.notEqual(key('add a 0-5'), key('add a 0-5; fit c1 zoom=1.2'));
  assert.notEqual(key(`add a 0-5; text 'x' 0-5`), key(`add a 0-5; text 'y' 0-5`));
});
