// Parts of a picture with settings of their own: a face that is blurred, a dark background, one bright
// place, also where they move with what is filmed.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync, rmSync, truncateSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { track } from '../src/follow.mjs';
import { drawAreas, writeMasks } from '../src/mask.mjs';
import { edit } from '../src/edit.mjs';
import { formatShow } from '../src/format.mjs';
import { shapedPlace, unshapedPlace } from '../src/geometry.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { parseOps } from '../src/ops.mjs';
import { openProject, undo, withLock } from '../src/project.mjs';
import { renderFinal, renderPreview } from '../src/render.mjs';
import { savePhotos } from '../src/save.mjs';
import { applyOps, emptyState, fromJson, toJson } from '../src/timeline.mjs';
import { spot } from '../src/over.mjs';
import { grade } from '../src/tone.mjs';
import { colours, ff, tempDir } from './helpers.mjs';

const round = (list) => list.map((v) => Math.round(v * 1000) / 1000 + 0);

describe('places before and after a picture is turned and cut', () => {
  const size = { w: 1600, h: 900 };
  test('a place goes where the picture shows it', () => {
    assert.deepEqual(round(shapedPlace(size, { turn: 90 }, [0.1, 0.2, 0.3, 0.4])), [0.8, 0.1, 0.4, 0.3]);
    assert.deepEqual(round(shapedPlace(size, { turn: 270 }, [0.1, 0.2, 0.3, 0.4])), [0.2, 0.9, 0.4, 0.3]);
    assert.deepEqual(round(shapedPlace(size, { flip: 'h', crop: '50%,0%,50%,50%' }, [0.1, 0.2, 0.1, 0.1])), [0.8, 0.4, 0.2, 0.2]);
    assert.deepEqual(round(shapedPlace(size, null, [0.1, 0.2, 0.3, 0.4])), [0.1, 0.2, 0.3, 0.4]);
  });
  test('and back again', () => {
    for (const shape of [{ turn: 90, flip: 'v', straighten: 7, crop: '10%,20%,60%,70%' }, { turn: 270, straighten: -20 }, { turn: 180, flip: 'hv' }, null]) {
      const place = [0.3, 0.6, 0.2, 0.1];
      assert.deepEqual(round(unshapedPlace(size, shape, shapedPlace(size, shape, place))), place, JSON.stringify(shape));
    }
  });
});

describe('the operation', () => {
  const SOURCES = { a: { kind: 'video', audio: true, dur: 20, w: 1920, h: 1080 }, gol: { kind: 'image', audio: false, dur: 10, w: 4000, h: 3000 } };
  const asked = [];
  const ctx = {
    sourceIds: Object.keys(SOURCES), source: (id) => SOURCES[id] && { ...SOURCES[id], frames: (f) => SOURCES[id].dur * f }, nonsilent: () => [], checkFont() {}, checkLook() {},
    follow: (...args) => { asked.push(args); return { path: [[1, 10, 50, 1], [7, 30, 50, 1.2]], lost: [], seen: 3 }; },
  };
  const start = applyOps({ ...emptyState(), canvas: { w: 1920, h: 1080, fps: 30, fit: 'cover' } }, 'add a 2-6; add gol 0-2 fit=blur', ctx).state;
  const list = (ops, from = start) => applyOps(from, ops, ctx).state.clips.map((c) => c.areas);

  test('a clip can have several, each with its place in the picture and what is done there', () => {
    const { state, lines } = applyOps(start, 'area c1 25%,50% 10%,20% blur=60; area c1 50%,50% 100%,40% box outside soft=0 light=-30 saturation=-50', ctx);
    assert.deepEqual(state.clips[0].areas, [{ at: '25%,50%', size: '10%,20%', blur: 60 }, { at: '50%,50%', size: '100%,40%', shape: 'box', outside: true, soft: 0, light: -30, saturation: -50 }]);
    assert.equal(lines[0], 'area c1#1 oval 25%,50% 10%,20% blur=60');
    assert.equal(lines[1], 'area c1#2 box 50%,50% 100%,40% outside soft=0 light=-30 saturation=-50');
    const shown = formatShow({ name: 'x', version: 1, sources: SOURCES, state }).join('\n');
    assert.match(shown, /^c1#1 +oval 25%,50% 10%,20% +blur=60$/m);
    const json = JSON.parse(JSON.stringify(toJson(state)));
    assert.deepEqual(fromJson(json, SOURCES).clips[0].areas, state.clips[0].areas);
    assert.throws(() => fromJson({ ...json, clips: [{ ...json.clips[0], areas: [{ at: '5%' }] }] }, SOURCES), /c1.*area/);
  });

  test('one is changed and taken away by its number, and a split clip keeps them on both sides', () => {
    const two = applyOps(start, 'area c1 25%,50% 10%,20% blur=60; area c1 50%,50% 100%,40% light=-30', ctx).state;
    assert.deepEqual(list('area c1#1 30%,40% pixels=50 blur=0', two)[0][0], { at: '30%,40%', size: '10%,20%', pixels: 50 });
    assert.equal(list('area c1#1 off', two)[0].length, 1);
    assert.equal(list('area c1 off', two)[0], undefined);
    const halves = applyOps(two, 'split 1; area c1#1 blur=10', ctx).state.clips;
    assert.deepEqual(halves.slice(0, 2).map((c) => c.areas[0].blur), [10, 60]);
  });

  test('a place is meant as the frame shows it, and stays on the picture', () => {
    // Twice as close, the frame shows the middle half: its left edge is at a quarter of the picture.
    assert.deepEqual(list('fit c1 zoom=2; area c1 0%,50% 10%,10% blur=5')[0], [{ at: '25%,50%', size: '5%,5%', blur: 5 }]);
    assert.deepEqual(list('fit c1 crop=0%,0%,50%,100%; fit c1 contain; area c1 50%,50% 10%,10% blur=5; fit c1 crop=off')[0], [{ at: '25%,50%', size: '10%,10%', blur: 5 }]);
    assert.throws(() => list('fit c2 contain; area c2 2%,50% 5%,5% blur=5'), /empty at 2%,50%/);
    assert.deepEqual(applyOps(start, 'photo gol crop=0%,0%,50%,50%; area gol 50%,50% 20%,20% light=20', ctx).state.photos.gol.areas, [{ at: '25%,25%', size: '10%,10%', light: 20 }]);
  });

  test('whatever place is named, what is kept can be read again', () => {
    // A wide video in an upright frame: seen as a band, and as a narrow stretch of it.
    const upright = applyOps({ ...emptyState(), canvas: { w: 1080, h: 1920, fps: 30, fit: 'blur' } }, 'add a 2-6 6-8; fit c2 cover; fit c2 zoom=4', ctx).state;
    const { state } = applyOps(upright, 'area c1 50%,45% 40%,90% outside blur=40; area c1 50%,50% 200%,200% blur=5; area c2 50%,50% 0.5%,0.5% blur=80', ctx);
    assert.deepEqual(state.clips[0].areas.map((a) => a.size), ['40%,284.44%', '200%,632.1%']);
    assert.deepEqual(state.clips[1].areas.map((a) => a.size), ['0.04%,0.13%']);
    assert.deepEqual(fromJson(JSON.parse(JSON.stringify(toJson(state))), SOURCES).clips, state.clips);
    // Such as a photo leaves when it is cut after that.
    const json = JSON.parse(JSON.stringify(toJson(state)));
    json.clips[0].areas[0].at = '-12.5%,140%';
    assert.equal(fromJson(json, SOURCES).clips[0].areas[0].at, '-12.5%,140%');
    for (const size of ['0%,5%', '-3%,5%']) { json.clips[0].areas[0].size = size; assert.throws(() => fromJson(json, SOURCES), /c1.*area/); }
  });

  test('one that follows is looked for in the clip from the moment that is named', () => {
    const { state, lines } = applyOps(start, 'area c1 20%,50% 10%,20% at=1 follow blur=60', ctx);
    assert.deepEqual(state.clips[0].areas, [{ at: '20%,50%', size: '10%,20%', blur: 60, path: [[1, 10, 50, 1], [7, 30, 50, 1.2]], seen: 3 }]);
    const [clip, frame, place] = asked[0];
    assert.deepEqual([clip.src, frame, place], ['a', 90, [0.2, 0.5, 0.1, 0.2]]);
    assert.match(lines[0], /^area c1#1 oval 20%,50% 10%,20% blur=60, follows what is there: from 10%,50% to 30%,50%$/);
    // Other settings leave the way alone. Another place is followed, too: nothing that was hidden may come out
    // because someone put the place right.
    assert.deepEqual(list('area c1#1 blur=20', state)[0][0].path, state.clips[0].areas[0].path);
    asked.length = 0;
    const again = applyOps(state, 'area c1#1 40%,40% at=0.5', ctx);
    assert.deepEqual(asked.map(([c, k, place]) => [c.id, k, place]), [['c1', 75, [0.4, 0.4, 0.1, 0.2]]]);
    assert.ok(again.state.clips[0].areas[0].path);
    assert.match(again.lines[0], /follows what is there/);
    const lost = applyOps(start, 'area c1 20%,50% 10%,20% follow blur=60', { ...ctx, follow: () => ({ path: [[1, 10, 50, 1], [7, 10, 50, 1.1]], lost: [[1, 2.5], [3, 6]] }) }).lines[0];
    assert.match(lost, /lost from 0\.00 to 0\.50, 1\.00 to 4\.00/);
  });

  // Followed in "a" from 1 to 7 seconds, which is one more on both sides than c1 shows.
  const followed = () => {
    const state = structuredClone(start);
    state.clips[0].areas = [{ at: '20%,50%', size: '10%,20%', blur: 60, seen: 3, path: [[1, 10, 50, 1], [7, 30, 50, 1.2]] }];
    return state;
  };
  const further = (ops, from = followed()) => {
    const calls = [];
    const go = (clip, area, seconds) => { calls.push([clip.id, area.path, seconds.map((v) => Math.round(v * 100) / 100)]); return { path: [[0, 5, 50, 1], ...area.path, [12, 40, 50, 1]], lost: [[8, 9]] }; };
    return { ...applyOps(from, ops, { ...ctx, followOn: go }), calls };
  };

  test('when more of a clip is shown, it is followed further', () => {
    const { state, lines, calls } = further('trim c1 out=10.5');
    assert.deepEqual(calls, [['c1', [[1, 10, 50, 1], [7, 30, 50, 1.2]], [2, 10.47]]]);
    assert.equal(state.clips[0].areas[0].path.length, 4);
    // c1 begins at 2 seconds of its source, so 8 seconds there are 6 on the timeline.
    assert.match(lines.join('\n'), /^c1#1 was followed on, as more of c1 is seen now; lost from 6\.00 to 7\.00: look there/m);
    for (const ops of ['trim c1 out=6.9', 'trim c1 in=1.1', 'split 1', 'color c1 light=5', 'speed c1 2']) assert.deepEqual(further(ops).calls, [], ops);
    assert.deepEqual(further('trim c1 in=0').calls.map(([, , s]) => s), [[0, 5.97]]);
    // Twice as fast from the same second on it is through before that.
    assert.deepEqual(further('speed c1 2; trim c1 in=0').calls.map(([, , s]) => s), [[0, 5.93]]);
    // Where one clip goes over into the next, more of both is seen than their ends say.
    const long = further('trim c1 out=6.8; add a 10-18; fade c3 3', { ...followed(), clips: [followed().clips[0]] });
    assert.deepEqual(long.calls.map(([id, , s]) => [id, s]), [['c1', [2, 8.27]]]);
  });

  test('the same goes for a picture over the clips, and nothing is looked for behind the end of its source', () => {
    const from = applyOps(followed(), 'over a 1-3 at=0 fit=cover', ctx).state;
    from.overs[0].areas = [{ at: '20%,50%', size: '10%,20%', blur: 60, seen: 2, path: [[0, 10, 50, 1], [4, 30, 50, 1]] }];
    assert.deepEqual(further('setover o1 1-9', from).calls.map(([id, , s]) => [id, s]), [['o1', [1, 8.97]]]);
    from.clips[0].areas[0].path.push([19.97, 30, 50, 1]);
    assert.deepEqual(further('trim c1 out=20', from).calls, []);
  });

  test('when a photo is cut or turned later, what was marked in the clips that show it stays marked', () => {
    const { state } = applyOps(start, 'area c2 50%,50% 20%,20% blur=50; over gol 0-1 at=0; area o1 25%,75% 10%,10% blur=50', ctx);
    const marked = (s) => [s.clips[1].areas[0], s.overs[0].areas[0]].map((a) => [a.at, a.size]);
    const places = (ops, from = state) => { const s = applyOps(from, ops, ctx).state; return [s, ...marked(s)]; };
    const [clip, over] = marked(state);
    const [half, inHalf, overHalf] = places('photo gol crop=50%,0%,50%,100%');
    const [x, y, w, h] = [...clip[0].split(','), ...clip[1].split(',')].map(parseFloat);
    assert.deepEqual(inHalf, [`${(x - 50) * 2}%,${y}%`, `${w * 2}%,${h}%`]);
    assert.ok(parseFloat(overHalf[0]) < 0, 'what is cut off is out of the picture, and comes back with it');
    assert.deepEqual(places('photo gol crop=off', half).slice(1), [clip, over]);
    const [turned, onItsSide] = places('photo gol turn=90');
    assert.deepEqual(onItsSide, [`${100 - y}%,${x}%`, `${h}%,${w}%`]);
    assert.deepEqual(places('photo gol off', turned).slice(1), [clip, over]);
    // With a frame around it the picture is smaller than the whole. That of 3000 has 300 on every side.
    const [framed, inFrame] = places('photo gol frame=10');
    const near = (got, want) => got.join().split(',').forEach((v, i) => assert.ok(Math.abs(parseFloat(v) - want[i]) < 0.02, `${got}, not ${want}`));
    near(inFrame, [((x / 100) * 4000 + 300) / 46, ((y / 100) * 3000 + 300) / 36, (w * 40) / 46, (h * 30) / 36]);
    near(places('photo gol frame=off', framed)[1], [x, y, w, h]);
    assert.deepEqual(places('photo gol light=20').slice(1), [clip, over]);
  });

  test('a place in a small picture is meant as the frame shows it, too', () => {
    // Half as wide as the frame, its top left corner is at 480,270 of 1920x1080.
    const { state } = applyOps(start, 'over a 1-3 at=0 pos=center size=50; area o1 50%,40% 10%,10% blur=50', ctx);
    assert.deepEqual(state.overs[0].areas, [{ at: '50%,30%', size: '20%,20%', blur: 50 }]);
    assert.throws(() => applyOps(state, 'area o1 10%,50% 10%,10% blur=5', ctx), /o1 is not at 10%,50%: it lies from 25%,25% to 75%,75%/);
    // It keeps them when it becomes small, and so it keeps what makes all of it soft.
    const { state: large } = applyOps(start, 'over a 1-3 at=0; area o1 50%,50% 10%,10% blur=50; color o1 blur=30', ctx);
    const { overs: [small] } = applyOps(large, 'setover o1 pos=topright size=60', ctx).state;
    assert.deepEqual([small.areas, small.blur], [large.overs[0].areas, 30]);
    assert.equal(applyOps(state, 'color o1 blur=30', ctx).state.overs[0].blur, 30);
  });

  test('so many over each other cannot be drawn', () => {
    const many = (n, at) => Array.from({ length: n }, (_, i) => `area c1 ${at(i)} 10%,20% blur=5`).join('; ');
    assert.throws(() => list(many(13, () => '50%,50%')), /13 areas of c1 lie over each other/);
    assert.equal(list(many(12, () => '50%,50%'))[0].length, 12);
    assert.equal(list(many(40, (i) => `${10 + 20 * (i % 5)}%,${6 + 12 * Math.floor(i / 5)}%`).replaceAll('10%,20%', '4%,4%'))[0].length, 40);
  });

  test('mistakes are named', () => {
    for (const [ops, why] of [
      ['area c1 20%,50% 10%,20%', /say what is to be done there/], ['area c1#1 blur=0', /c1 has no area 1/], ['area c1 20%,50% 0%,20% blur=5', /at least/], ['area a 20%,50% 10%,20% blur=5', /"a" is a video/], ['area yok 20%,50% 10%,20% blur=5', /no photo "yok"/], ['area c1 blur=5', /usage: area/], ['area c1#3 blur=5', /c1 has no area 3/], ['area gol 20%,50% 10%,20% follow blur=5', /gol is a photo/],
      ['area c1 20%,50% 10%,20% blur=5 round', /unexpected "round"/], ['area c1 20%,50% 10%,20% vignette=5', /unknown option "vignette"/], ['area c1 20,50 10,20 blur=5', /usage: area/], ['area c1 20%,50% 10%,20% at=30 follow blur=5', /c1 runs from 0\.00 to 4\.00/],
    ]) assert.throws(() => applyOps(start, ops, ctx), why, ops);
    assert.equal(parseOps('area c1 20%,50% 10%,20% blur=5')[0].op, 'area');
  });
});

describe('following', () => {
  // A square of a pattern of its own on a ground of another, on a curve, getting larger.
  const [W, H, N] = [320, 180, 60];
  const noise = (x, y, s) => { const v = Math.sin(x * 12.9898 + y * 78.233 + s) * 43758.5453; return v - Math.floor(v); };
  const at = (k) => ({ x: 0.2 + 0.6 * (k / N), y: 0.5 + 0.2 * Math.sin(k / 9), k: 1 + 0.4 * (k / N) });
  const frame = (k) => {
    const buf = new Uint8Array(W * H);
    const { x, y, k: s } = at(k);
    const side = 30 * s;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const [u, v] = [(i - x * W) / side + 0.5, (j - y * H) / side + 0.5];
      buf[j * W + i] = u >= 0 && u < 1 && v >= 0 && v < 1 ? 40 + 200 * noise(Math.floor(u * 6), Math.floor(v * 6), 1) : 90 + 60 * noise(i >> 3, j >> 3, 2);
    }
    return buf;
  };
  const frames = Array.from({ length: N }, (_, k) => frame(k));

  test('what is in the box is found again in both directions, with its size', () => {
    const from = at(20);
    const { places, lost } = track(frames, { w: W, h: H }, 20, [from.x, from.y, 30 / W * from.k, 30 / H * from.k]);
    assert.equal(places.length, N);
    places.forEach((p, k) => {
      const want = at(k);
      assert.ok(Math.abs(p[0] - want.x) < 0.012 && Math.abs(p[1] - want.y) < 0.02, `frame ${k}: ${p}, not ${[want.x, want.y]}`);
      assert.ok(Math.abs(p[2] / (want.k / from.k) - 1) < 0.15, `size in frame ${k}: ${p[2]}, not ${want.k / from.k}`);
    });
    assert.deepEqual(lost, []);
  });

  test('where it is hidden it is told, and found again behind that', () => {
    const wall = frames.map((f, k) => { if (k < 30 || k >= 36) return f; const g = f.slice(); g.fill(20); return g; });
    const { places, lost } = track(wall, { w: W, h: H }, 0, [at(0).x, at(0).y, 30 / W, 30 / H]);
    assert.ok(lost.length === 1 && lost[0][0] >= 29 && lost[0][0] <= 31 && lost[0][1] >= 35 && lost[0][1] <= 38, JSON.stringify(lost));
    assert.ok(Math.abs(places[50][0] - at(50).x) < 0.02, `${places[50]}`);
  });
});

describe('the filters', () => {
  const area = (x, y, more) => ({ place: [x, y, 0.05, 0.05], shape: 'oval', soft: 20, mask: 'mask/a.pgm', tone: { light: 20 }, ...more });
  const drawn = (areas, more) => drawAreas(areas, { W: 1920, H: 1080, tag: 'x', ...more });
  // How many times the picture is divided one after the other: ffmpeg takes twice as long for each.
  const depth = (graph) => graph.match(/\bsplit=/g).length;

  test('places that lie apart are drawn side by side, those that meet one after the other', () => {
    const grid = Array.from({ length: 60 }, (_, i) => area(0.05 + 0.09 * (i % 10), 0.1 + 0.15 * Math.floor(i / 10)));
    assert.equal(depth(drawn(grid)), 1);
    assert.equal(depth(drawn([area(0.5, 0.5), area(0.52, 0.5), area(0.9, 0.5)])), 2);
    assert.equal(depth(drawn([area(0.5, 0.5), area(0.9, 0.5, { outside: true }), area(0.1, 0.5)])), 3, 'all but a place is everywhere');
    // One that moves is wherever it goes meanwhile.
    const way = { path: [[0, 0.1, 0.5, 1], [100, 0.5, 0.5, 1]], fps: 30 };
    assert.equal(depth(drawn([area(0.1, 0.5, way), area(0.5, 0.5)])), 2);
    assert.equal(depth(drawn([area(0.1, 0.5, way), area(0.5, 0.5)], { from: 0, n: 40 })), 1);
    // Behind each other on the same way they never meet, towards each other they do.
    const [behind, against] = [[[0, 0.3, 0.5, 1], [100, 0.7, 0.5, 1]], [[0, 0.5, 0.5, 1], [100, 0.1, 0.5, 1]]].map((path) => area(0.5, 0.5, { path, fps: 30 }));
    assert.equal(depth(drawn([area(0.1, 0.5, way), behind])), 1);
    assert.equal(depth(drawn([area(0.1, 0.5, way), against])), 2);
  });

  test('only the stretch of a way that is seen is written down', () => {
    const path = Array.from({ length: 3000 }, (_, i) => [i * 6, 0.5 + 0.3 * Math.sin(i / 5), 0.5, 1]);
    assert.ok(drawn([area(0.5, 0.5, { path, fps: 30 })], { from: 9000, n: 300 }).length < 60_000);
    // Still where it is before the first point and after the last one.
    assert.doesNotMatch(drawn([area(0.5, 0.5, { path, fps: 30 })], { from: 20_000, n: 300 }), /if\(/);
  });

  test('blocks are as large as the place needs, and no smaller than in a small one', () => {
    const block = (w, h, more) => Number(/pixelize=w=(\d+)/.exec(drawn([area(0.5, 0.5, { place: [0.5, 0.5, w, h], pixels: 80, ...more })], { W: 1280, H: 720 }))[1]);
    // A number plate that is 288 high: a letter there is some 200 high and 60 wide.
    assert.ok(block(0.56, 0.4) >= 63, `${block(0.56, 0.4)}`);
    assert.equal(block(0.05, 0.1), 30);
    assert.equal(block(0.9, 0.9, { outside: true }), 30, 'all but a place: as in the whole picture');
  });

  test('no mask is made larger than it has to be', () => {
    for (const more of [{ place: [0.5, 0.5, 6, 20], soft: 100 }, { place: [0.5, 0.5, 2, 2], soft: 100, path: [[0, 0.5, 0.5, 1], [100, 0.5, 0.5, 4]], fps: 30 }]) {
      for (const [, w, h] of drawn([area(0, 0, more)], { W: 12000, H: 9000, fine: true }).matchAll(/movie=[^;]*scale=(?:w=')?(?:max\(2,)?(\d+)[^;]*?:(?:h=')?(?:max\(2,)?(\d+)/g)) assert.ok(Math.max(w, h) <= 2048, `${w} ${h}`);
    }
  });
});

test('masks that were made long ago make room for new ones', () => {
  const dir = tempDir();
  const at = (...parts) => join(dir, ...parts);
  mkdirSync(at('mask'));
  for (let i = 0; i < 8; i++) { const f = at('mask', `eski${i}.pgm`); writeFileSync(f, ''); truncateSync(f, 10e6); utimesSync(f, 1000 + i, 1000 + i); }
  const area = { shape: 'oval', soft: 20 };
  writeMasks({ at }, [area]);
  const left = readdirSync(at('mask'));
  assert.ok(left.includes(area.mask.slice(5)) && left.includes('eski7.pgm') && !left.includes('eski0.pgm'), left.join(' '));
});

describe('in pictures', { concurrency: 2 }, () => {
  const [ACROSS, DOWN] = [64, 36];
  const seen = (file, t, part = '') => { const all = colours(file, ACROSS, DOWN, `trim=start=${t},setpts=PTS-STARTPTS${part}`); return ([x, y]) => all[Math.round(y * (DOWN - 1)) * ACROSS + Math.round(x * (ACROSS - 1))]; };
  const near = (got, want, why, by = 9) => assert.ok(got.every((v, i) => Math.abs(v - want[i]) <= by), `${why}: ${got}, not ${want.map(Math.round)}`);
  const lit = (rgb, tone) => grade(tone)(rgb.map((v) => v / 255)).map((v) => v * 255);
  const GREY = [120, 120, 120];
  const flat = (file, more = '') => ff(['-f', 'lavfi', '-i', `color=0x787878:s=1280x720:r=30:d=2,format=gbrp${more}`, '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '4', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', file]);

  test('only the place itself changes, or all but the place; the frame may be closer or cut', async () => {
    const dir = tempDir();
    flat(join(dir, 'duz.mp4'));
    ff(['-f', 'lavfi', '-i', 'color=0x787878:s=1200x900', '-frames:v', '1', '-pix_fmt', 'rgb24', join(dir, 'foto.png')]);
    for (const f of ['duz.mp4', 'foto.png']) await ingestFile(dir, join(dir, f));
    const { p } = await edit(dir, `canvas 1280x720; add duz 0-0.5 0.5-1 1-1.5; area c1 25%,50% 20%,20% box soft=0 light=40; area c2 25%,50% 20%,20% outside box soft=0 light=40
      fit c3 zoom=2 x=100%; area c3 25%,50% 20%,20% box soft=0 warmth=60; photo foto light=-20; area foto 75%,25% 20%,20% soft=10 light=40; add foto 0-0.5 fit=contain`);
    const bright = lit(GREY, { light: 40 });
    for (const file of [(await renderPreview(p)).file, (await renderFinal(p, { encoder: 'x264' })).file]) {
      const [one, two, three, photo] = [0.2, 0.7, 1.2, 1.7].map((t) => seen(file, t));
      for (const [x, y] of [[0.17, 0.42], [0.33, 0.58], [0.25, 0.5]]) { near(one([x, y]), bright, `inside in ${file}`); near(two([x, y]), GREY, `inside, left as it was, in ${file}`); near(three([x, y]), lit(GREY, { warmth: 60 }), `closer, in ${file}`); }
      for (const [x, y] of [[0.1, 0.5], [0.25, 0.3], [0.75, 0.5], [0.4, 0.7]]) { near(one([x, y]), GREY, `outside in ${file}`); near(two([x, y]), bright, `all but the place in ${file}`); near(three([x, y]), GREY, `closer, outside, in ${file}`); }
      // The photo is 960 of 1280 wide in the frame.
      near(photo([0.125 + 0.75 * 0.75, 0.25]), lit(lit(GREY, { light: 40 }), { light: -20 }), `in the photo in ${file}`);
      near(photo([0.125 + 0.75 * 0.25, 0.75]), lit(GREY, { light: -20 }), `outside in the photo in ${file}`);
    }
    const [{ file }] = (await savePhotos(p, ['foto'], {})).saved;
    near(seen(file, 0, ',scale=in_color_matrix=bt601,format=rgb24')([0.75, 0.25]), lit(lit(GREY, { light: 40 }), { light: -20 }), 'in the saved photo');
  });

  test('many places in one picture, and two that lie over each other', async () => {
    const dir = tempDir();
    ff(['-f', 'lavfi', '-i', 'color=0x787878:s=1600x900', '-frames:v', '1', '-pix_fmt', 'rgb24', join(dir, 'sinif.png')]);
    await ingestFile(dir, join(dir, 'sinif.png'));
    const spots = Array.from({ length: 40 }, (_, i) => [5 + 10 * (i % 10), 20 + 20 * Math.floor(i / 10)]);
    const { p } = await edit(dir, `${spots.map(([x, y]) => `area sinif ${x}%,${y}% 5%,8% box soft=0 light=40`).join('; ')}; area sinif 30%,95% 20%,8% box soft=0 light=40; area sinif 45%,95% 20%,8% box soft=0 light=-30`);
    const [{ file }] = (await savePhotos(p, ['sinif'], {})).saved;
    const at = seen(file, 0, ',scale=in_color_matrix=bt601,format=rgb24');
    const bright = lit(GREY, { light: 40 });
    for (const [x, y] of spots) { near(at([x / 100, y / 100]), bright, `at ${x},${y}`); near(at([x / 100, y / 100 + 0.09]), GREY, `below ${x},${y}`); }
    near(at([0.27, 0.95]), bright, 'only the first');
    near(at([0.38, 0.95]), lit(bright, { light: -30 }), 'both');
    near(at([0.5, 0.95]), lit(GREY, { light: -30 }), 'only the second');
  });

  test('a place that is large is blurred as much as it takes: nothing written there can be read', async () => {
    const dir = tempDir();
    // Strokes as wide as those of a number plate that is 720 wide and 288 high.
    ff(['-f', 'lavfi', '-i', "color=gray:s=1280x720:r=30:d=0.5,format=gbrp,geq=r='if(lt(mod(X,126),63),230,20)':g='if(lt(mod(X,126),63),230,20)':b='if(lt(mod(X,126),63),230,20)'", '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '6', '-colorspace', 'bt709', join(dir, 'levha.mp4')]);
    await ingestFile(dir, join(dir, 'levha.mp4'));
    const { p } = await edit(dir, 'canvas 1280x720; add levha 0-0.4; area c1 50%,50% 56%,40% box blur=80');
    const row = (file, t) => colours(file, 512, 1, `trim=start=${t},setpts=PTS-STARTPTS,crop=iw*0.4:ih*0.1`).map(([r]) => r);
    for (const file of [(await renderPreview(p)).file, (await renderFinal(p, { encoder: 'x264' })).file]) {
      const soft = row(file, 0.2);
      assert.ok(Math.max(...soft) - Math.min(...soft) < 12, `blurred in ${file}: ${soft}`);
    }
  });

  test('small pictures over the clips keep their places and what makes them soft: a photo, a video, one that is see-through', async () => {
    const dir = tempDir();
    flat(join(dir, 'duz.mp4'));
    ff(['-f', 'lavfi', '-i', 'color=0x787878:s=1200x900', '-frames:v', '1', '-pix_fmt', 'rgb24', join(dir, 'foto.png')]);
    // The right half is see-through; then a video of the same kind.
    const half = "color=0x787878:s=400x400:r=30:d=0.6,format=rgba,geq=r=120:g=120:b=120:a='255*lt(X,200)'";
    ff(['-f', 'lavfi', '-i', half, '-frames:v', '1', join(dir, 'logo.png')]);
    ff(['-f', 'lavfi', '-i', half, '-c:v', 'qtrle', join(dir, 'canli.mov')]);
    ff(['-f', 'lavfi', '-i', 'color=0x141E28:s=1280x720:r=30:d=2', '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '4', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', join(dir, 'arka.mp4')]);
    for (const f of ['arka.mp4', 'duz.mp4', 'foto.png', 'logo.png', 'canli.mov']) await ingestFile(dir, join(dir, f));
    const kinds = { foto: [1200, 900], duz: [1280, 720], logo: [400, 400], canli: [400, 400] };
    const names = Object.keys(kinds);
    // First they fill the frame, those that can; what is marked then stays marked when they get small.
    const { p } = await edit(dir, `canvas 1280x720; add arka 0-2; ${names.map((id, i) => `over ${id} 0-0.5 at=${i / 2} ${i < 2 ? '' : 'pos=center size=50'}`).join('; ')}; ${names.map((_, i) => `area o${i + 1} ${i < 2 ? '30%,50%' : '40%,50%'} 10%,20% box soft=0 light=40 at=${i / 2 + 0.2}`).join('; ')}; setover o1 pos=center size=50; setover o2 pos=center size=50`);
    const bright = lit(GREY, { light: 40 });
    for (const file of [(await renderPreview(p)).file, (await renderFinal(p, { encoder: 'x264' })).file]) names.forEach((id, i) => {
      const [sw, sh] = kinds[id];
      const box = spot({ sw, sh, W: 1280, H: 720 }, { pos: 'center', size: 50 });
      const at = seen(file, i / 2 + 0.2);
      const [x, y] = i < 2 ? [(box.x + 0.3 * box.w) / 1280, (box.y + 0.5 * box.h) / 720] : [0.4, 0.5];
      near(at([x, y]), bright, `marked in ${id}, ${file}`);
      near(at([x, y + 0.2]), GREY, `beside it in ${id}, ${file}`);
      near(at([0.7, 0.5]), i < 2 ? GREY : [20, 30, 40], `to the right in ${id}, ${file}`);
    });
  });

  test('something is followed for as long as the clip lasts, however restless its way', async () => {
    const dir = tempDir();
    ff(['-f', 'lavfi', '-i', 'color=0x787878:s=640x360:r=30:d=12', '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '6', '-colorspace', 'bt709', join(dir, 'uzun.mp4')]);
    await ingestFile(dir, join(dir, 'uzun.mp4'));
    await edit(dir, 'canvas 640x360; add uzun 0-12; area c1 50%,50% 20%,20% box soft=0 light=40; area c1 50%,90% 10%,10% box soft=0 light=-30');
    const file = join(dir, 'kurgu.json');
    const json = JSON.parse(readFileSync(file, 'utf8'));
    const x = (t) => 50 + 25 * Math.sin(t * 2);
    json.clips[0].areas[0].path = Array.from({ length: 721 }, (_, i) => [Number((i / 60).toFixed(3)), Number(x(i / 60).toFixed(2)), 40, 1]);
    writeFileSync(file, JSON.stringify(json));
    const p = openProject(dir);
    for (const film of [(await renderPreview(p)).file, (await renderFinal(p, { encoder: 'x264' })).file]) for (const t of [0.5, 5, 11.5]) {
      const at = seen(film, t);
      near(at([x(t) / 100, 0.4]), lit(GREY, { light: 40 }), `there at ${t} in ${film}`);
      near(at([x(t) / 100 + (x(t) > 50 ? -0.2 : 0.2), 0.4]), GREY, `beside it at ${t} in ${film}`);
      near(at([0.5, 0.9]), lit(GREY, { light: -30 }), `the other at ${t} in ${film}`);
    }
  });

  test('what is followed is read in again when that is gone; without its file only what needs it fails', async () => {
    const dir = tempDir();
    const file = join(dir, 'giden.mp4');
    ff(['-f', 'lavfi', '-i', 'color=0x707070:s=320x180:r=30:d=3', '-f', 'lavfi', '-i', 'testsrc=s=40x40:r=30:d=3', '-filter_complex', "overlay=x='20+n*2':y=70,format=yuv420p", '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '6', file]);
    await ingestFile(dir, file);
    await edit(dir, 'canvas 640x360; add giden 0-0.5; area c1 16.25%,50% 13%,24% box at=0.2 follow blur=60');
    const forget = () => rmSync(join(dir, '.kurgu', 'src'), { recursive: true });
    forget();
    const { p, lines } = await edit(dir, 'trim c1 out=2.5');
    assert.match(lines.join('\n'), /c1#1 was followed on/);
    const [t, x] = p.state.clips[0].areas[0].path.at(-1);
    assert.ok(t > 2.9 && Math.abs(x - (100 * (40 + 2 * 30 * t)) / 320) < 3, `at ${x}% after ${t} s`);
    await withLock(dir, 'project', () => undo(openProject(dir, { locked: true })));
    forget();
    rmSync(file);
    await assert.rejects(edit(dir, 'trim c1 out=2.5'), /something in c1 is followed, and the source file of "giden" is missing/);
    await edit(dir, 'color c1 light=5');
    assert.equal((await edit(dir, 'rm c1')).p.state.clips.length, 0);
  });

  test('what comes closer stays covered: the place grows with it', async () => {
    const dir = tempDir();
    flat(join(dir, 'duz.mp4'));
    await ingestFile(dir, join(dir, 'duz.mp4'));
    await edit(dir, 'canvas 1280x720; add duz 0-2; area c1 50%,50% 20%,20% box soft=0 light=40');
    const file = join(dir, 'kurgu.json');
    const json = JSON.parse(readFileSync(file, 'utf8'));
    json.clips[0].areas[0].path = [[0, 50, 50, 1], [2, 50, 50, 3]];
    writeFileSync(file, JSON.stringify(json));
    const p = openProject(dir);
    const bright = lit(GREY, { light: 40 });
    for (const film of [(await renderPreview(p)).file, (await renderFinal(p, { encoder: 'x264' })).file]) {
      // Its half width is 10 % of the picture at first, 20 % after a second and 30 % at the end.
      for (const [t, half] of [[0.07, 0.1], [1, 0.2], [1.9, 0.29]]) {
        const at = seen(film, t);
        for (const [x, y] of [[0.5 - half + 0.03, 0.5], [0.5 + half - 0.03, 0.5], [0.5, 0.5 - half + 0.04], [0.5, 0.5 + half - 0.04]]) near(at([x, y]), bright, `inside at ${t} in ${film}`);
        for (const [x, y] of [[0.5 - half - 0.03, 0.5], [0.5 + half + 0.03, 0.5], [0.5, 0.5 - half - 0.05], [0.5, 0.5 + half + 0.05]]) near(at([x, y]), GREY, `outside at ${t} in ${film}`);
      }
    }
  });

  test('the right moment is looked at when the canvas is set in the same breath', async () => {
    const dir = tempDir();
    // A second under blue light, then one under yellow light, with a dark square that wanders to the right.
    const wall = (c) => `color=${c}:s=640x360:r=30:d=1`;
    ff(['-f', 'lavfi', '-i', wall('0x646E8C'), '-f', 'lavfi', '-i', wall('0x8C6E64'), '-f', 'lavfi', '-i', 'testsrc=s=60x60:r=30:d=2', '-filter_complex', "[0:v][1:v]concat=n=2[w];[w][2:v]overlay=x='40+n*8':y=150,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '4', '-colorspace', 'bt709', join(dir, 'iki.mp4')]);
    await ingestFile(dir, join(dir, 'iki.mp4'));
    const { p } = await edit(dir, 'canvas 640x360 fps=60; add iki 0-2; add iki 0-2; color c1 grey=50%,10% at=0.6; area c1 40.6%,50% 9.4%,16.7% box at=0.9 follow blur=50');
    const [{ warmth, areas: [{ path }] }] = p.state.clips;
    assert.ok(warmth > 10, `blue light taken out: ${warmth}`);
    const [[t0, x0], [t1, x1]] = [path[0], path.at(-1)];
    const speed = (x1 - x0) / (t1 - t0);
    assert.ok(Math.abs(speed - (100 * 8 * 30) / 640) < 1.5 && Math.abs(t1 - 59 / 30) < 0.05, JSON.stringify(path));
  });

  test('blurred, in blocks, and moving with what is there', async () => {
    const dir = tempDir();
    // Fine stripes, and a square of a pattern that goes from the left to the right.
    const stripes = "geq=r='if(mod(floor(X/4),2),200,40)':g='if(mod(floor(X/4),2),200,40)':b='if(mod(floor(X/4),2),200,40)'";
    ff(['-f', 'lavfi', '-i', 'color=gray:s=1280x720:r=30:d=2,format=gbrp', '-f', 'lavfi', '-i', 'color=gray:s=160x160:r=30:d=2,format=gbrp', '-filter_complex', `[0:v]geq=r='110+20*sin(X/40)*sin(Y/50)':g='110+20*sin(X/40)*sin(Y/50)':b='110+20*sin(X/40)*sin(Y/50)'[g];[1:v]${stripes},drawbox=x=40:y=40:w=80:h=80:color=black:t=fill[s];[g][s]overlay=x='100+n*14':y=280:format=gbrp,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p`,
      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '6', '-colorspace', 'bt709', join(dir, 'giden.mp4')]);
    await ingestFile(dir, join(dir, 'giden.mp4'));
    // At 1 s the square is at 100+30*14 = 520, its middle at 600 of 1280.
    const { p, lines } = await edit(dir, 'canvas 1280x720; add giden 0-1.8; area c1 46.9%,50% 14%,25% box at=1 follow blur=100 saturation=-100');
    assert.match(lines.join('\n'), /follows what is there/);
    assert.ok(openProject(dir).state.clips[0].areas[0].path.length <= 12, 'a straight way needs few points');
    const contrast = (file, t, x0) => { const row = colours(file, 160, 1, `trim=start=${t},setpts=PTS-STARTPTS,crop=160:40:${x0}:285`).map(([r]) => r); return Math.max(...row) - Math.min(...row); };
    for (const file of [(await renderFinal(p, { encoder: 'x264' })).file]) for (const t of [0.2, 1, 1.6]) {
      const x0 = 100 + Math.round(t * 30) * 14;
      assert.ok(contrast(file, t, x0) < 45, `the stripes are gone at ${t}: ${contrast(file, t, x0)}`);
      assert.ok(contrast(join(dir, 'giden.mp4'), t, x0) > 120, 'they were there');
    }
    assert.equal((await renderPreview(p)).encoded, 1);
    // Marked while only a part of it was there, it is covered in the rest, too.
    const { p: short } = await edit(dir, 'trim c1 in=0.9 out=1.2; area c1#1 off; area c1 46.9%,50% 14%,25% box at=0.1 follow blur=100 saturation=-100');
    const [reaches] = short.state.clips[0].areas.map(({ path }) => [path[0][0], path.at(-1)[0]]);
    assert.ok(reaches[0] === 0 && Math.abs(reaches[1] - 59 / 30) < 0.01, `a second more on both sides, here all there is: ${reaches}`);
    const file = join(dir, 'kurgu.json');
    const json = JSON.parse(readFileSync(file, 'utf8'));
    const [area] = json.clips[0].areas;
    area.path = area.path.filter(([t]) => t > 0.7 && t < 1.3);
    if (area.path.length < 2) area.path = [[0.9, 43.59, 50, 1], [1.2, 53.44, 50, 1]];
    writeFileSync(file, JSON.stringify(json));
    const { p: long, lines: told } = await edit(dir, 'trim c1 in=0 out=1.9');
    assert.match(told.join('\n'), /c1#1 was followed on/);
    const covered = (await renderPreview(long)).file;
    for (const t of [0.1, 1, 1.8]) assert.ok(contrast(covered, t, 100 + Math.round(t * 30) * 14) < 45, `covered at ${t}: ${contrast(covered, t, 100 + Math.round(t * 30) * 14)}`);
    assert.deepEqual((await edit(dir, 'trim c1 out=1.8')).lines.length, 1, 'once is enough');
    const { p: blocks } = await edit(dir, 'trim c1 in=0 out=1.8; area c1#1 off; area c1 46.9%,50% 14%,25% box at=1 pixels=60');
    assert.ok(contrast((await renderPreview(blocks)).file, 1, 260) < 200);
  });
});
