// Pictures put right before they are framed: turned upright, mirrored, straightened, cut at the edges.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { formatShow } from '../src/format.mjs';
import { mirrored, reshape, shapedPlace, shapeOf, turned } from '../src/geometry.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { parseOps } from '../src/ops.mjs';
import { openProject } from '../src/project.mjs';
import { renderFinal, renderPreview } from '../src/render.mjs';
import { applyOps, emptyState, fromJson, toJson } from '../src/timeline.mjs';
import { colours, ff, tempDir } from './helpers.mjs';

describe('the sizes', () => {
  const size = { sw: 1920, sh: 1080 };
  test('a quarter turn changes width and height, cutting keeps even sizes, the rest keeps them', () => {
    const of = (shape) => { const { sw, sh } = reshape(size, shape); return `${sw}x${sh}`; };
    assert.equal(of(null), '1920x1080');
    assert.equal(of({ turn: 90 }), '1080x1920');
    assert.equal(of({ turn: 270, flip: 'h' }), '1080x1920');
    assert.equal(of({ turn: 180, straighten: 4 }), '1920x1080');
    assert.equal(of({ crop: '10%,0%,33.3%,50%' }), '640x540');
    assert.equal(of({ turn: 90, crop: '0%,0%,50%,25%' }), '540x480', 'what is cut is measured after the turn');
    assert.equal(reshape(size, null).filter, '');
  });

  test('what is cut out never reaches beyond the picture, also where that has an odd size', () => {
    for (const [sw, sh] of [[1601, 901], [1920, 1081], [333, 500], [3, 3]]) for (const crop of ['0%,0%,100%,50%', '0%,10%,100%,90%', '49.99%,0%,50.01%,100%', '95%,95%,5%,5%', '0.1%,0%,99.9%,99.9%']) {
      const [, w, h, x, y] = /crop=(\d+):(\d+):(\d+):(\d+)/.exec(reshape({ sw, sh }, { crop }).filter).map(Number);
      assert.ok(x + w <= sw && y + h <= sh && w % 2 === 0 && h % 2 === 0 && w >= 2 && h >= 2, `${crop} of ${sw}x${sh}: ${w}x${h} at ${x},${y}`);
    }
  });

  test('what a straightened picture shows never leaves the picture, and touches its edge', () => {
    for (const [sw, sh] of [[1920, 1080], [1080, 1920], [800, 800]]) for (const straighten of [-45, -7, 0.5, 12, 45]) {
      const at = [...reshape({ sw, sh }, { straighten }).filter.matchAll(/[xy]\d=(-?[\d.]+)/g)].map((m) => Number(m[1]));
      const out = at.map((v, i) => (i % 2 ? Math.min(v, sh - v) : Math.min(v, sw - v)));
      assert.ok(Math.min(...out) >= -0.01 && Math.min(...out) < 0.51, `${sw}x${sh} by ${straighten}: ${out}`);
    }
  });
});

// Someone who turns or mirrors a picture means the one they see: what was cut off stays cut off, and what
// was straightened stays straight.
describe('turned and mirrored as it is seen', () => {
  const [W, H] = [1920, 1080];
  const SHAPES = [
    null, { turn: 90 }, { turn: 270, flip: 'h' }, { flip: 'v' }, { flip: 'hv' }, { turn: 180, flip: 'h' }, { straighten: 4 }, { crop: '10%,20%,50%,40%' },
    { turn: 90, flip: 'v', straighten: -7.5, crop: '5%,0%,60%,90%' }, { turn: 180, flip: 'hv', straighten: 12, crop: '0%,30%,100%,33.3%' },
  ];
  const near = (a, b, why) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 0.003, `${why}: ${a} instead of ${b}`));
  const PLACE = [0.45, 0.5, 0.1, 0.05];

  test('a place in the picture goes where the turn takes it', () => {
    const cw = ([x, y, w, h]) => [1 - y, x, h, w];
    for (const shape of SHAPES) {
      const seen = shapedPlace({ w: W, h: H }, shape, PLACE);
      const why = JSON.stringify(shape);
      near(shapedPlace({ w: W, h: H }, turned(shape, 90), PLACE), cw(seen), `${why} by 90`);
      near(shapedPlace({ w: W, h: H }, turned(shape, 180), PLACE), cw(cw(seen)), `${why} by 180`);
      near(shapedPlace({ w: W, h: H }, turned(shape, 270), PLACE), cw(cw(cw(seen))), `${why} by 270`);
      const [x, y, w, h] = seen;
      near(shapedPlace({ w: W, h: H }, mirrored(shape, 'h'), PLACE), [1 - x, y, w, h], `${why} left and right`);
      near(shapedPlace({ w: W, h: H }, mirrored(shape, 'v'), PLACE), [x, 1 - y, w, h], `${why} top and bottom`);
    }
  });

  test('four turns, or the same mirror twice, are nothing; two ways to the same picture are written the same', () => {
    for (const shape of SHAPES) {
      const once = turned(shape, 0);
      assert.deepEqual([1, 2, 3, 4].reduce((s) => turned(s, 90), shape), once, JSON.stringify(shape));
      for (const way of ['h', 'v']) assert.deepEqual(mirrored(mirrored(shape, way), way), once, JSON.stringify(shape));
    }
    assert.deepEqual(turned(null, 90), { turn: 90, flip: 0, straighten: 0, crop: 0 });
    assert.deepEqual(turned({ flip: 'hv' }, 0), { turn: 180, flip: 0, straighten: 0, crop: 0 });
    assert.deepEqual(mirrored({ turn: 180 }, 'h'), { turn: 0, flip: 'v', straighten: 0, crop: 0 });
    assert.deepEqual(turned({ crop: '10%,20%,50%,40%' }, 90), { turn: 90, flip: 0, straighten: 0, crop: '40%,10%,40%,50%' });
  });
});

describe('the operation', () => {
  const SOURCES = { a: { kind: 'video', audio: true, dur: 20 }, logo: { kind: 'image', audio: false, dur: 10 } };
  const ctx = { sourceIds: ['a', 'logo'], source: (id) => SOURCES[id] && { ...SOURCES[id], w: 1920, h: 1080, frames: (f) => SOURCES[id].dur * f }, nonsilent: () => [], checkFont() {} };
  const start = applyOps({ ...emptyState(), canvas: { w: 1920, h: 1080, fps: 30, fit: 'cover' } }, 'add a 0-2 4-6; over logo pos=topright', ctx).state;

  test('fit turns, mirrors, straightens and cuts; a mode leaves that alone', () => {
    const { state } = applyOps(start, 'fit c1 turn=left flip=h straighten=-1.5 crop=0%,12.5%,100%,75%; fit c1 blur; setover o1 turn=180; add a 7-8 turn=90 zoom=1.2; fit c2 turn=90; fit c2 turn=0', ctx);
    assert.deepEqual(shapeOf(state.clips[0]), { turn: 270, flip: 'h', straighten: -1.5, crop: '0%,12.5%,100%,75%' });
    assert.equal(state.clips[0].fit, 'blur');
    assert.equal(shapeOf(state.clips[1]), null);
    assert.equal(state.clips[1].turn, undefined);
    assert.deepEqual(shapeOf(state.clips[2]), { turn: 90 });
    assert.deepEqual(shapeOf(state.overs[0]), { turn: 180 });
    const lines = formatShow({ name: 'x', version: 1, sources: SOURCES, state }).join('\n');
    assert.match(lines, /^c1 .*fit=blur turn=270 flip=h straighten=-1\.5 crop=0%,12\.5%,100%,75%$/m);
    const json = JSON.parse(JSON.stringify(toJson(state)));
    assert.deepEqual(shapeOf(fromJson(json, SOURCES).clips[0]), shapeOf(state.clips[0]));
    assert.throws(() => fromJson({ ...json, clips: [{ ...json.clips[0], turn: 45 }] }, SOURCES), /c1.*turn must be/);
    assert.equal(shapeOf(applyOps(state, 'fit c1 turn=0 flip=off straighten=0 crop=off', ctx).state.clips[0]), null);
    assert.deepEqual(applyOps(state, 'split 1', ctx).state.clips.slice(0, 2).map((c) => shapeOf(c)), [shapeOf(state.clips[0]), shapeOf(state.clips[0])]);
  });

  test('a movement is divided as the turned picture shows it', () => {
    const cut = (more) => applyOps(start, `canvas 1080x1920; fit c1 x=20%..80%${more}; split 1`, ctx).state.clips.slice(0, 2).map((c) => c.x);
    assert.deepEqual(cut(''), ['20%..50%', '50%..80%']);
    assert.notDeepEqual(cut(' turn=90 zoom=1.5'), cut(' zoom=1.5'));
  });

  test('mistakes are named', () => {
    for (const [ops, why] of [
      ['fit c1 turn=45', /turn must be 90, 180, 270/], ['fit c1 flip=x', /flip must be h, v or hv/], ['fit c1 straighten=60', /straighten must be between -45 and 45/],
      ['fit c1 crop=10%', /crop needs four numbers.*left, top, width, height/], ['fit c1 crop=60%,0%,60%,100%', /crop.*reaches past the edge/], ['fit c1 crop=0%,0%,1%,1%', /crop.*at least 5%/],
    ]) assert.throws(() => parseOps(ops), why, ops);
  });
});

describe('in pictures', { concurrency: 2 }, () => {
  const [RED, GREEN, BLUE, YELLOW] = [[220, 40, 40], [40, 180, 40], [40, 60, 220], [220, 210, 40]];
  const box = (x, y, [r, g, b]) => `drawbox=x=${x}:y=${y}:w=160:h=160:color=0x${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}:t=fill`;
  const corners = `${box(0, 0, RED)},${box(1120, 0, GREEN)},${box(0, 560, BLUE)},${box(1120, 560, YELLOW)}`;
  const code = ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '4', '-vf', `format=gbrp,${corners},scale=out_color_matrix=bt709:out_range=tv,format=yuv420p`, '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'];
  // The picture at a moment is read once, very small; x and y are places in it from 0 to 1.
  const [ACROSS, DOWN] = [64, 36];
  const read = new Map();
  const seen = (file, t, x, y) => {
    const key = `${file} ${t}`;
    if (!read.has(key)) read.set(key, colours(file, ACROSS, DOWN, `trim=start=${t},setpts=PTS-STARTPTS`));
    return read.get(key)[Math.round(y * (DOWN - 1)) * ACROSS + Math.round(x * (ACROSS - 1))];
  };
  const is = (got, want, why) => assert.ok(got.every((v, i) => Math.abs(v - want[i]) < 30), `${why}: ${got}, not ${want}`);

  test('corners go where they belong, in preview and final', async () => {
    const dir = tempDir();
    ff(['-f', 'lavfi', '-i', 'color=gray:s=1280x720:r=30:d=1', ...code, join(dir, 'yon.mp4')]);
    ff(['-f', 'lavfi', '-i', 'color=gray:s=1280x720,format=rgba', '-vf', `${corners},format=rgba`, '-frames:v', '1', join(dir, 'kart.png')]);
    for (const f of ['yon.mp4', 'kart.png']) await ingestFile(dir, join(dir, f));
    const { p } = await edit(dir, `canvas 1280x720; add yon 0-0.5 turn=180; add yon 0-0.5 flip=h; add yon 0-0.5 turn=90 fit=contain; add yon 0-0.5 crop=50%,0%,50%,50%; add yon 0-0.5
      over kart 0-0.5 at=2 pos=center size=50; setover o1 turn=90 flip=v; over yon 0-0.5 at=2 pos=0%,50% size=30 turn=180`);
    for (const file of [(await renderPreview(p)).file, (await renderFinal(p, { encoder: 'x264' })).file]) {
      const four = (t, want, why, [x0, x1] = [0.02, 0.98]) => [[x0, 0.02], [x1, 0.02], [x0, 0.98], [x1, 0.98]].forEach(([x, y], i) => is(seen(file, t, x, y), want[i], `${why}, corner ${i + 1} in ${file}`));
      four(0.2, [YELLOW, BLUE, GREEN, RED], 'turned round');
      four(0.7, [GREEN, RED, YELLOW, BLUE], 'mirrored');
      // 405 of 1280 pixels wide, in the middle.
      four(1.2, [BLUE, RED, YELLOW, GREEN], 'a quarter to the right', [0.36, 0.64]);
      is(seen(file, 1.2, 0.1, 0.5), [0, 0, 0], 'bars beside it');
      is(seen(file, 1.7, 0.98, 0.02), GREEN, 'the right top quarter');
      is(seen(file, 1.7, 0.02, 0.02), [128, 128, 128], 'the right top quarter');
      is(seen(file, 2.2, 0.36, 0.02), YELLOW, 'the card, turned right and then upside down');
      is(seen(file, 2.2, 0.01, 0.36), YELLOW, 'the small video turned round');
    }
    assert.equal((await renderPreview(openProject(dir))).encoded, 0);
  });

  test('a horizon that falls to the right is level again', async () => {
    const dir = tempDir();
    ff(['-f', 'lavfi', '-i', "color=gray:s=1280x720:r=30:d=1,format=gray,geq=lum='if(gt(Y-360,(X-640)*tan(5*PI/180)),200,50)'", '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '4', '-pix_fmt', 'yuv420p', join(dir, 'ufuk.mp4')]);
    await ingestFile(dir, join(dir, 'ufuk.mp4'));
    const { p } = await edit(dir, 'canvas 1280x720; add ufuk 0-0.5 0-0.5; fit c1 straighten=-5');
    for (const file of [(await renderPreview(p)).file, (await renderFinal(p, { encoder: 'x264' })).file]) {
      // How far down the light part begins, at the left and at the right.
      const edges = (t) => { const all = colours(file, 40, 180, `trim=start=${t},setpts=PTS-STARTPTS`); return [1, 38].map((x) => Array.from({ length: 180 }, (_, y) => all[y * 40 + x][0]).findIndex((v) => v > 125)); };
      const [level, tilted] = [edges(0.2), edges(0.7)];
      assert.ok(Math.abs(level[0] - level[1]) <= 1, `${level} in ${file}`);
      assert.ok(tilted[1] - tilted[0] > 15, 'as filmed');
      for (const [x, y] of [[0, 0], [1, 0]]) assert.ok(seen(file, 0.2, x, y)[0] > 30, 'no empty corner');
    }
  });
});
