// Pictures that lie over the clips: a logo, a small window, other footage while someone speaks.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { check } from '../src/check.mjs';
import { edit } from '../src/edit.mjs';
import { formatShow, showJson } from '../src/format.mjs';
import { pauseSpans, talkSpans } from '../src/hearing.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { parseOps } from '../src/ops.mjs';
import { spot } from '../src/over.mjs';
import { pieceKey, planSegments } from '../src/plan.mjs';
import { openProject } from '../src/project.mjs';
import { renderFinal, renderPreview } from '../src/render.mjs';
import { applyOps, emptyState, fromJson, toJson } from '../src/timeline.mjs';
import { openView } from '../src/view.mjs';
import { colours, ff, frameIds, oneScene, seq, tempDir } from './helpers.mjs';

const F = 30;
const SOURCES = {
  cekim: { kind: 'video', audio: true, dur: 60, w: 1920, h: 1080, fps: 30 },
  drone: { kind: 'video', audio: false, dur: 20, w: 1920, h: 1080, fps: 30 },
  kamera: { kind: 'video', audio: true, dur: 30, w: 1280, h: 720, fps: 30 },
  foto: { kind: 'image', audio: false, dur: 10, w: 1600, h: 1200 },
  logo: { kind: 'image', audio: false, dur: 10, w: 400, h: 200, alpha: true },
  muzik: { kind: 'audio', audio: true, dur: 120 },
};
const ctx = { sourceIds: Object.keys(SOURCES), source: (id) => SOURCES[id] && { ...SOURCES[id], frames: (f) => Math.round(SOURCES[id].dur * f) }, nonsilent: () => [], checkFont() {} };
const start = { ...emptyState(), canvas: { w: 1920, h: 1080, fps: F, fit: 'cover' } };
const run = (ops, from = start) => applyOps(from, ops, ctx);
const LOOK = ['pos', 'size', 'opacity', 'fit', 'x', 'y', 'zoom', 'fade', 'vol', 'mute'];
const rows = (s) => toJson(s).overs.map(({ id, src, in: from, start: a, end = 'end', ...look }) => {
  assert.deepEqual(Object.keys(look).filter((k) => !LOOK.includes(k)), []);
  return `${id} ${src} from ${from} at ${a}-${end}${Object.keys(look).length ? ` ${JSON.stringify(look, LOOK)}` : ''}`;
});
const base = run('add cekim 0-20; split 5 10').state;

test('something else is seen for a while, and the answer says where', () => {
  const { state, lines } = run('over drone 3-7 at=12', base);
  assert.deepEqual(rows(state), ['o1 drone from 3 at 12-16']);
  assert.deepEqual(lines, ['o1 drone 3.00-7.00 over 12.00-16.00, fills the frame']);
  const small = run('over kamera 0-5 at=2 pos=bottomright; over kamera at=1 zoom=1..1.2 x=60% fade=0.3', base);
  assert.deepEqual(rows(small.state), ['o1 kamera from 0 at 2-7 {"pos":"bottomright","mute":true}', 'o2 kamera from 0 at 1-31 {"x":"60%","zoom":"1..1.2","fade":0.3,"mute":true}']);
  assert.equal(small.lines[0], 'o1 kamera 0.00-5.00 over 2.00-7.00, bottomright 480x270; without its sound (unmute o1 brings it in)');
  assert.deepEqual(rows(run('over kamera 0-5 vol=-6; over kamera 0-5 vol=0', base).state), ['o1 kamera from 0 at 0-5 {"vol":-6}', 'o2 kamera from 0 at 0-5']);
});

test('a logo stays to the end of the video, however long that gets', () => {
  const { state, lines } = run('over logo pos=topright size=12% opacity=80%', base);
  assert.deepEqual(rows(state), ['o1 logo from 0 at 0-end {"pos":"topright","size":12,"opacity":80}']);
  assert.deepEqual(lines, ['o1 logo over 0.00-end, topright 230x116']);
  assert.deepEqual(rows(run('add cekim 30-40; add cekim 50-52 at start; rm c1; cut 0-1; move c2 end', state).state), rows(state));
  assert.deepEqual(rows(run('over logo size=15; over logo; over logo at=5 pos=top; over foto 0-3 at=5 pos=30%,40%', base).state), [
    'o1 logo from 0 at 0-end {"pos":"topright","size":15}', 'o2 logo from 0 at 0-end {"pos":"center","size":100}',
    'o3 logo from 0 at 5-end {"pos":"top"}', 'o4 foto from 0 at 5-8 {"pos":"30%,40%"}',
  ]);
  assert.deepEqual(rows(run('over logo 0-25 pos=top', base).state), ['o1 logo from 0 at 0-25 {"pos":"top"}'], 'a photo can stand as long as you like');
});

test('what cannot be laid over is explained', () => {
  for (const [text, why] of [
    ['over', /usage: over <source>/], ['over muzik', /"muzik" has no picture/], ['over yok', /no source "yok"/],
    ['over foto', /say how long foto fills the frame, e\.g\. over foto 0-3 at=12.*or give it a place.*pos=topright size=20%/],
    ['over drone 3-30', /drone.*20\.00s long/], ['over drone 0-2 pos=left size=0', /size must be between 1 and 100/],
    ['over drone 0-2 pos=links', /pos must be full, topleft, top,.*or a place such as 70%,20%/], ['over drone 0-2 pos=120%,10%', /pos .*between 0% and 100%/],
    ['over logo opacity=0.5', /opacity must be between 5 and 100, in percent/], ['over drone 0-2 pos=top zoom=2', /zoom belongs to a picture that fills the frame/],
    ['over drone 0-2 speed=2', /unknown option "speed"/], ['setover o3 at=2', /no overlay "o3"/], ['rmover', /usage: rmover/], ['over drone 0-2; setover o1', /usage: setover/],
  ]) assert.throws(() => run(text, base), why, text);
});

test('who names it like a clip is told how to change it', () => {
  const { state } = run("over drone 3-7 at=12; text 'a' 0-2; music muzik", base);
  for (const [ops, why] of [
    ['fit o1 x=30%', /: o1 is an overlay, not a clip; change it with "setover o1 \.\.\.", take it away with "rmover o1"$/], ['rm c1 o1', /rmover o1/], ['trim o1 out=5', /setover o1/],
    ['fade o1 0.5', /setover o1/], ['rm t1', /: t1 is a text, not a clip; .*settext t1.*rmtext t1/], ['duck o1 5', /: o1 is an overlay, not music/], ['rmmusic c1', /: c1 is a clip, not music; .*rm c1/],
    ['setover c1 at=3', /: c1 is a clip, not an overlay/], ['rm o7', /no clip "o7"/],
  ]) assert.throws(() => run(ops, state), (e) => why.test(e.message), ops);
});

test('it can be changed and taken away', () => {
  const { state } = run('over kamera 3-7 at=12; over logo pos=top', base);
  const after = (ops) => rows(run(ops, state).state);
  assert.equal(after('setover o1 at=13 pos=70%,20% size=30%')[0], 'o1 kamera from 3 at 13-17 {"pos":"70%,20%","size":30,"mute":true}');
  assert.equal(after('setover o1 10-12 vol=-3')[0], 'o1 kamera from 10 at 12-14 {"vol":-3}');
  assert.equal(after('setover o1 pos=left; setover o1 pos=full zoom=1.5')[0], 'o1 kamera from 3 at 12-16 {"zoom":1.5,"mute":true}');
  assert.equal(after('unmute o1')[0], 'o1 kamera from 3 at 12-16');
  assert.equal(after('vol o1 -6')[0], 'o1 kamera from 3 at 12-16 {"vol":-6}', 'who sets its level wants to hear it');
  assert.equal(after('setover o2 at=4')[1], 'o2 logo from 0 at 4-end {"pos":"top"}');
  assert.deepEqual(after('rmover o1'), ['o2 logo from 0 at 0-end {"pos":"top"}']);
  assert.deepEqual(after('rmover o1..o2'), []);
  assert.deepEqual(after('clear'), []);
  assert.equal(run('over drone 0-1', run('rmover all', state).state).state.overs[0].id, 'o3');
});

test('it stays with the picture it was laid over', () => {
  const { state } = run('over drone 3-7 at=12', base);
  const after = (ops) => rows(run(ops, state).state)[0];
  assert.equal(after('add cekim 30-32 at start'), 'o1 drone from 3 at 14-18');
  assert.equal(after('cut 1-3'), 'o1 drone from 3 at 10-14');
  assert.equal(after('cut 13-14'), 'o1 drone from 3 at 12-15', 'it runs on and is over earlier');
  assert.equal(after('move c3 start'), 'o1 drone from 3 at 2-6');
  assert.equal(after('speed c3 2'), 'o1 drone from 3 at 11-13');
  assert.equal(after('speed c3 0.5'), 'o1 drone from 3 at 14-18', 'there is no more of it than was asked for');
  assert.equal(after('canvas fps=60'), 'o1 drone from 3 at 12-16');
  const gone = run('cut 11-17', state);
  assert.deepEqual(rows(gone.state), []);
  assert.match(gone.lines.join('\n'), /followed the picture: o1 removed/);
  assert.match(run('cut 1-3', state).lines.join('\n'), /followed the picture: o1 12\.00-16\.00 -> 10\.00-14\.00/);
});

test('the project file keeps it, and a wrong one is explained', () => {
  const { state } = run("over drone 3-7 at=12 fade=0.5; over logo pos=topright size=12%; text 'a' 0-2", base);
  const json = JSON.parse(JSON.stringify(toJson(state)));
  assert.deepEqual(json.overs, [{ id: 'o1', src: 'drone', in: 3, start: 12, end: 16, fade: 0.5 }, { id: 'o2', src: 'logo', in: 0, start: 0, pos: 'topright', size: 12 }]);
  assert.deepEqual(fromJson(json, SOURCES), state);
  const { overs, ...old } = json;
  assert.deepEqual(fromJson(old, SOURCES).overs, [], 'a project from before has none');
  for (const [change, why] of [
    [{ end: 11 }, /overlay o1: "start" must be before "end"/], [{ end: undefined }, /overlay o1: "end" must be a number of seconds/], [{ src: 'muzik' }, /overlay o1: "muzik" has no picture/],
    [{ pos: 'links' }, /overlay o1: pos must be/], [{ size: 300 }, /overlay o1: size must be/], [{ fade: 'x' }, /overlay o1: .*fade/], [{ zoom: 9 }, /overlay o1: zoom must be/],
  ]) assert.throws(() => fromJson({ ...json, overs: [{ ...json.overs[0], ...change }] }, SOURCES), why, JSON.stringify(change));
});

test('the listing shows what lies where', () => {
  const p = (s) => ({ name: 'x', version: 1, sources: SOURCES, state: s });
  const { state } = run('over kamera 3-7 at=12; over logo pos=topright size=12% opacity=80%; over drone 0-1 at=30', base);
  const list = formatShow(p(state)).filter((l) => /^o\d/.test(l));
  assert.deepEqual(list, ['o1  12.00-16.00  kamera 3.00-7.00  muted', 'o2  0.00-end     logo              topright size=12% opacity=80%', 'o3  30.00-31.00  drone 0.00-1.00   (never shows: past the end)']);
  assert.deepEqual(formatShow(p(state), { from: 0, to: 5 }).filter((l) => /^o\d/.test(l)).length, 1);
  assert.equal(JSON.parse(showJson(p(state))).overs.length, 3);
});

test('a small picture keeps its shape and a distance from the edge', () => {
  const at = (look, W = 1920, H = 1080, sw = 400, sh = 200) => { const { w, h, x, y } = spot({ sw, sh, W, H }, look); return [w, h, x, y]; };
  assert.deepEqual(at({ pos: 'topright', size: 12 }), [230, 116, 1646, 44]);
  assert.deepEqual(at({ pos: 'bottomleft', size: 25 }), [480, 240, 44, 796]);
  assert.deepEqual(at({ pos: 'center', size: 100 }), [1920, 960, 0, 60]);
  assert.deepEqual(at({ pos: 'right' }), [480, 240, 1396, 420]);
  assert.deepEqual(at({ pos: '70%,20%', size: 10 }), [192, 96, 1248, 168]);
  assert.deepEqual(at({ pos: '99%,1%', size: 10 }), [192, 96, 1728, 0], 'never over the edge');
  assert.deepEqual(at({ pos: 'left', size: 50 }, 1920, 1080, 1080, 1920), [608, 1080, 44, 0], 'no higher than the frame');
  // Phone apps cover the top and bottom of a full-screen vertical video.
  assert.deepEqual(at({ pos: 'topright', size: 20 }, 1080, 1920), [216, 108, 820, 288]);
  assert.deepEqual(at({ pos: 'bottom', size: 20 }, 1080, 1920), [216, 108, 432, 1428]);
});

// ---- the plan

const isStill = (id) => SOURCES[id].kind === 'image';
const META = Object.fromEntries(Object.entries(SOURCES).map(([id, s]) => [id, { frames: Math.round(s.dur * F), scenes: [] }]));
const plan = (ops, from = start) => planSegments(run(ops, from).state, META, isStill);
const show = (g) => `${g.mix ? 'mix' : g.src}:${g.in / F}-${g.out / F}@${g.at / F}${(g.overs ?? []).map((o) => ` +${o.src}${o.delta === undefined ? '' : `:${(g.in + o.delta) / F}`}${o.soft ? ` ${o.soft.way}` : ''}`).join('')}`;

test('what fills the frame takes the place of the picture, so nothing has to be drawn', () => {
  assert.deepEqual(plan('add cekim 0-10; over drone 3-5 at=4').map(show), ['cekim:0-4@0', 'drone:3-5@4', 'cekim:6-10@6']);
  assert.deepEqual(plan('add cekim 0-5 20-25; over drone 3-5 at=4').map(show), ['cekim:0-4@0', 'drone:3-5@4', 'cekim:21-25@6'], 'a cut under it is not seen');
  assert.deepEqual(plan('add cekim 0-5 20-25; fade c2 1; over drone 3-5 at=4').map(show), ['cekim:0-4@0', 'drone:3-5@4', 'cekim:21-25@6']);
  assert.deepEqual(plan('add cekim 0-5 20-25; fade c2 1; over drone 3-5 at=5').map(show), ['cekim:0-4.5@0', 'mix:0-0.5@4.5', 'drone:3-5@5', 'cekim:22-25@7']);
  assert.deepEqual(plan('add cekim 0-5 20-25; fade c2 1 black; over drone 3-5 at=4').some((g) => g.dip), false);
  assert.deepEqual(plan('add cekim 0-10; over drone 3-6 at=8').map(show), ['cekim:0-8@0', 'drone:3-5@8'], 'the video does not get longer');
  const [, seg] = plan("add cekim 0-10; over foto 0-4 at=4 zoom=1..1.2 x=60%; text 'a' 4-8; fade end 1");
  assert.deepEqual([seg.move, seg.zoom, seg.x, seg.texts.length], [{ from: 0, n: 120 }, '1..1.2', '60%', 1]);
});

test('one that comes softly, one that is see-through and small ones are painted', () => {
  assert.deepEqual(plan('add cekim 0-10; over drone 3-5 at=4 fade=0.5').map(show), ['cekim:0-4@0', 'cekim:4-4.5@4 +drone:3 in', 'drone:3.5-4.5@4.5', 'cekim:5.5-6@5.5 +drone:4.5 out', 'cekim:6-10@6']);
  assert.deepEqual(plan('add cekim 0-10; over drone 3-5 at=4 opacity=50%').map(show), ['cekim:0-4@0', 'cekim:4-6@4 +drone:3', 'cekim:6-10@6']);
  assert.deepEqual(plan('add cekim 0-5 20-25; over kamera 1-9 at=1 pos=left').map(show), ['cekim:0-1@0', 'cekim:1-5@1 +kamera:1', 'cekim:20-24@5 +kamera:5', 'cekim:24-25@9']);
  assert.deepEqual(plan('add cekim 0-10; over logo pos=top; over drone 3-5 at=4').map(show), ['cekim:0-4@0 +logo', 'drone:3-5@4 +logo', 'cekim:6-10@6 +logo'], 'small ones lie on top');
  assert.deepEqual(plan('add cekim 0-10; split 5; over logo pos=top').map(show), ['cekim:0-10@0 +logo'], 'an unbroken picture stays one piece');
});

test('a drawn piece is used again only for the same picture', () => {
  const key = (ops, i = 0) => pieceKey(plan(ops)[i], { w: 960, h: 540, fps: F, sigOf: (id) => id, texts: (t) => t.text });
  const small = key('add cekim 0-10; over kamera 1-11 pos=left');
  assert.equal(key('add cekim 3-10; over kamera 4-11 pos=left'), small, 'the same moments of both');
  for (const ops of ['add cekim 0-10', 'add cekim 0-10; over kamera 2-12 pos=left', 'add cekim 0-10; over kamera 1-11 pos=right', 'add cekim 0-10; over kamera 1-11 pos=left size=30', 'add cekim 0-10; over kamera 1-11 pos=left opacity=50'])
    assert.notEqual(key(ops), small, ops);
  assert.equal(key('add cekim 0-10; over logo pos=top'), key('add cekim 20-30 0-10; over logo pos=top', 1), 'a logo looks the same at any time');
});

test('its sound counts like that of a clip', () => {
  const metas = { cekim: { audio: { floor: -60, speech: -20, thr: -45, peak: -3 }, silences: [[2, 8]] }, kamera: { audio: { floor: -60, speech: -20, thr: -45, peak: -3 }, silences: [[0, 1], [3, 30]] } };
  const s = (ops) => run(`add cekim 0-10; over kamera 0-6 at=3${ops}`).state;
  const sec = (spans) => spans.map((x) => x.map((f) => f / F));
  assert.deepEqual(sec(talkSpans(s(''), (id) => metas[id])), [[0, 2], [8, 10]]);
  assert.deepEqual(sec(talkSpans(s(' vol=0'), (id) => metas[id])), [[0, 2], [4, 6], [8, 10]]);
  assert.deepEqual(sec(pauseSpans(s(''), (id) => metas[id])), [[2, 8]]);
  assert.deepEqual(sec(pauseSpans(s(' vol=0'), (id) => metas[id])), [[2, 4], [6, 8]]);
});

// ---- in pictures and sound

async function make(files, ops) {
  const dir = tempDir(files);
  await ingestFile(dir, join(dir, files[0]));
  await Promise.all(files.slice(1).map((f) => ingestFile(dir, join(dir, f))));
  oneScene(dir, ...files.map((f) => f.replace(/\..*/, '')));
  await edit(dir, ops);
  return openProject(dir);
}
// Seconds at which a tone starts or stops.
function edges(file) {
  const raw = ff(['-i', file, '-map', '0:a', '-ac', '1', '-ar', '8000', '-f', 's16le', '-']);
  const pcm = new Int16Array(raw.buffer, raw.byteOffset, raw.length >> 1);
  const out = [];
  for (let i = 0, on = false; i + 80 <= pcm.length; i += 80) {
    const loud = pcm.subarray(i, i + 80).some((x) => Math.abs(x) > 1500);
    if (loud !== on) { on = loud; out.push(i / 8000); }
  }
  return out;
}
const near = (got, want, by = 0.05) => assert.ok(got.length === want.length && got.every((t, i) => Math.abs(t - want[i]) < by), `${got} instead of ${want}`);
const part = ({ w, h, x, y }, W) => `scale=${W}:-2,crop=${w}:${h}:${x}:${y}`;

describe('in pictures', { concurrency: 3 }, () => {
  test('other footage is seen while the sound goes on', async () => {
    const p = await make(['say.mp4', 'r60.mp4'], 'add say 0-4; over r60 1-2 at=1.5');
    const want = [...seq(0, 45), ...seq(0, 30).map((i) => 60 + 2 * i), ...seq(75, 120)];
    const preview = await renderPreview(p);
    assert.deepEqual(frameIds(preview.file), want);
    assert.equal(preview.encoded, 0, 'nothing is drawn, so nothing is encoded');
    const final = await renderFinal(p);
    assert.deepEqual(frameIds(final.file), want);
    for (const { file } of [preview, final]) near(edges(file), [0, 1, 2, 3]);
  });

  test('a small window runs in step with the picture around it, in preview and final', async () => {
    const p = await make(['degisken.mkv', 'kamera.mts', 'say.mp4'], "add degisken 0.5-2.5 3-4; over kamera 1.2-4 at=0.4 pos=topleft size=40%; over say 0.5-1.5 at=1.5 pos=topright size=40% fade=0.2; text 'a' 0-0.5 pos=center size=30");
    const [preview, final] = [await renderPreview(p), await renderFinal(p, { encoder: 'x264' })];
    const low = { vf: 'crop=iw:ih/4:0:ih*0.75' };
    const [a, b] = [frameIds(preview.file, low), frameIds(final.file, low)];
    assert.equal(a.length, 90);
    assert.deepEqual(b, a);
    const { w, h } = p.state.canvas;
    const base = (id) => frameIds(p.at('src', id, 'proxy.mp4'));
    for (const [id, sw, sh, pos, from, to, first] of [['kamera', 640, 360, 'topleft', 12, 90, 36], ['say', 640, 360, 'topright', 51, 69, 21]]) {
      const box = part(spot({ sw, sh, W: w, H: h }, { pos, size: 40 }), w);
      for (const { file } of [preview, final]) assert.deepEqual(frameIds(file, { vf: box }).slice(from, to), base(id).slice(first, first + to - from), `${id} in ${file}`);
    }
    await edit(p.dir, 'split 1');
    assert.deepEqual(frameIds((await renderPreview(openProject(p.dir))).file, low), a);
  });

  test('a small window stays in step over a fade and over a clip at another speed', async () => {
    const p = await make(['say.mp4', 'r60.mp4', 'kamera.mts'], 'add say 0-1.5; add r60 1-4 speed=2; fade c2 0.6 wipeleft; over kamera 0.5-3.5 at=0.2 pos=bottomleft size=30%');
    const { w, h } = p.state.canvas;
    const box = part(spot({ sw: 640, sh: 360, W: w, H: h }, { pos: 'bottomleft', size: 30 }), w);
    const want = frameIds(p.at('src', 'kamera', 'proxy.mp4')).slice(15, 15 + 84);
    for (const { file, frames } of [await renderPreview(p), await renderFinal(p, { encoder: 'x264' })]) {
      assert.equal(frames, 90);
      assert.deepEqual(frameIds(file, { vf: box }).slice(6), want);
      assert.deepEqual(frameIds(file, { vf: 'crop=iw:ih/4:0:0' }).slice(60, 70), seq(0, 10).map((i) => 120 + 4 * i), 'the clip below');
    }
  });

  test('a graphic that moves is see-through, too', async () => {
    const p = await make(['duragan.mp4', 'bant.mov'], 'add duragan 0-1.6; over bant at=0.5 pos=50%,50% size=50%');
    const { w, h } = p.state.canvas;
    const box = spot({ sw: 320, sh: 80, W: w, H: h }, { pos: '50%,50%', size: 50 });
    for (const { file } of [await renderPreview(p), await renderFinal(p)]) {
      const raw = ff(['-i', file, '-vf', `${part(box, w)},scale=${box.w}:1:flags=area:in_color_matrix=bt709,format=rgb24`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-']);
      const red = (f) => { let n = 0; for (let x = 0; x < box.w; x++) if (raw[(f * box.w + x) * 3] > 160) n++; return n; };
      for (const n of [1, 10, 25, 32]) assert.ok(Math.abs(red(15 + n) - 8 * n) <= 2, `${red(15 + n)} of ${8 * n} pixels after ${n} frames in ${file}`);
      assert.deepEqual([red(14), red(47)], [0, 8 * 32], 'it is there on time and stays on its last picture');
    }
  });

  test('a photo that fills the frame and moves comes softly without a jump', async () => {
    const p = await make(['duragan.mp4', 'nokta.png'], 'add duragan 0-2; over nokta 0-1.6 at=0.2 zoom=1..1.8 fade=0.5');
    for (const { file } of [await renderPreview(p), await renderFinal(p)]) {
      // Where the middle of the bright disc is, from left to right. The other picture is one colour.
      const raw = ff(['-i', file, '-vf', 'scale=640:360,format=gray', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-']);
      const at = seq(12, 48).map((f) => {
        const row = raw.subarray((f * 360 + 20) * 640, (f * 360 + 21) * 640);
        const all = raw.subarray(f * 360 * 640, (f + 1) * 360 * 640);
        const base = Math.max(...row.subarray(0, 20));
        let [sum, by] = [0, 0];
        for (let i = 0; i < all.length; i++) { const v = Math.max(0, all[i] - base - 6); sum += v; by += v * (i % 640); }
        return by / sum;
      });
      // The picture at 1.13 is 28 of 48 frames on its way: 1.8 to the power of that, away from the middle.
      const middle = 320 + (440 - 320) * 1.8 ** (28.5 / 48);
      assert.ok(Math.abs(at[34 - 12] - middle) < 2, `${at[34 - 12]} instead of ${middle}`);
      const steps = at.slice(1).map((x, i) => x - at[i]);
      assert.ok(steps.every((d) => d > 0.8 && d < 4), `${steps.map((d) => d.toFixed(1))}`);
    }
  });

  test('a logo lies over the whole video, see-through where it is', async () => {
    const p = await make(['duragan.mp4', 'saydam.png'], 'add duragan 0-1.5; over saydam pos=topright size=20%; over saydam 0-1 pos=bottomleft size=20% opacity=50%');
    const { w, h } = p.state.canvas;
    const box = spot({ sw: 400, sh: 400, W: w, H: h }, { pos: 'topright', size: 20 });
    const low = spot({ sw: 400, sh: 400, W: w, H: h }, { pos: 'bottomleft', size: 20 });
    const close = (got, want, by, what) => assert.ok(got.every((v, i) => Math.abs(v - want[i]) <= by), `${what}: ${got} instead of ${want}`);
    for (const { file } of [await renderPreview(p), await renderFinal(p)]) {
      for (const t of ['0', '1.4']) {
        // Two pixels side by side share their colour, so the middle ones are left out.
        const at = (b) => { const all = colours(file, 4, 1, `trim=start=${t},${part(b, w)},crop=iw-12:ih-12`); return [all[0], all[3]]; };
        const [left, right] = at(box);
        close(left, [255, 255, 255], 6, 'the logo');
        close(right, [64, 96, 128], 6, 'the video behind it');
        close(at(low)[0], t === '0' ? [160, 176, 192] : [64, 96, 128], 7, 'the faint one, gone after a second');
      }
    }
  });

  test('it comes and goes softly', async () => {
    const p = await make(['duragan.mp4', 'saydam.png', 'sahne.mp4'], 'add duragan 0-0.5 0.2-1.7; over saydam 0-1.5 at=0.2 pos=left size=20% fade=0.4; over sahne 1.2-1.8 at=1.2 fade=0.2');
    const { w, h } = p.state.canvas;
    const box = spot({ sw: 400, sh: 400, W: w, H: h }, { pos: 'left', size: 20 });
    for (const { file } of [await renderPreview(p), await renderFinal(p)]) {
      const raw = ff(['-i', file, '-vf', `${part({ ...box, w: box.w / 2 }, w)},crop=iw-12:ih-12,scale=1:1:flags=area,format=gray`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-']);
      const rise = [...raw.subarray(4, 20)];
      assert.ok(rise[0] < 110 && rise.at(-1) > 230 && rise.every((v, i) => !i || v >= rise[i - 1] - 1), `${rise}`);
      assert.ok(rise.filter((v) => v > 115 && v < 225).length >= 8, `in small steps: ${rise}`);
      const blue = ff(['-i', file, '-vf', 'crop=40:40:iw-60:ih-60,scale=1:1:flags=area,format=rgb24', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-']);
      const at = (f) => [...blue.subarray(f * 3, f * 3 + 3)];
      assert.ok(at(45)[2] > 235 && at(45)[0] < 20, `fills the frame at 1.5: ${at(45)}`);
      assert.ok(at(38)[2] > 140 && at(38)[2] < 235, `on its way at 1.27: ${at(38)}`);
      assert.ok(Math.abs(at(58)[2] - 128) < 8, `gone at 1.93: ${at(58)}`);
    }
  });

  test('its own sound comes only when asked for', async () => {
    const p = await make(['sessiz.mp4', 'say.mp4'], 'add sessiz; over say 1.5-3.5 at=0.5 pos=left');
    assert.deepEqual(edges((await renderPreview(p)).file), []);
    await edit(p.dir, 'unmute o1');
    const q = openProject(p.dir);
    for (const { file } of [await renderPreview(q), await renderFinal(q)]) near(edges(file), [1, 2]);
  });

  test('single moments of a long clip are drawn with what lies over them', async () => {
    const p = await make(['uzun.mp4', 'say.mp4'], 'add uzun; over say 0-5 at=28 pos=topleft size=40%');
    const view = await openView(p, 'tl');
    const [{ file, frame }] = await view.locate([900]);
    const { w, h } = p.state.canvas;
    assert.equal(frameIds(p.at(file), { vf: part(spot({ sw: 640, sh: 360, W: w, H: h }, { pos: 'topleft', size: 40 }), w) })[frame], 60);
    assert.equal(frameIds(p.at(file), { vf: 'crop=iw:ih/4:0:ih*0.75' })[frame], 900);
    await edit(p.dir, 'over say 0-3 at=40');
    assert.equal((await openView(openProject(p.dir), 'tl')).label(41 * F), 'c1+o2 41.00');
  });

  test('check tells what never shows and which file is missing', async () => {
    const p = await make(['say.mp4', 'saydam.png'], 'add say 0-2; over saydam pos=top; over say 0-1 at=3');
    assert.ok((await check(p)).warnings.includes('o2 never shows: it starts at 3.00, the timeline ends at 2.00'));
    await edit(p.dir, 'rmover o2');
    await check(openProject(p.dir));
    renameSync(join(p.dir, 'saydam.png'), join(p.dir, 'x.png'));
    const q = openProject(p.dir);
    assert.ok((await check(q)).warnings.some((x) => /the source file of "saydam" is missing/.test(x)));
    await assert.rejects(renderFinal(q), /the source file of "saydam" is missing/);
  });

  test('check looks at what is seen: where the other footage begins and ends, not the cut under it', async () => {
    const p = await make(['say.mp4', 'r60.mp4'], 'add say 0-1 2-3 4-5; over r60 0-1 at=0.6; over r60 2-2.7 at=2 fade=0.2');
    const { lines, warnings, files, count, layout } = await check(p);
    assert.equal(lines[0], '2 cuts (1 hidden under another picture), no warnings', `${warnings}`);
    assert.equal(count, 2);
    assert.equal(files.length, 1);
    assert.equal(layout.cols * layout.rows, 16, 'where o1 begins and ends, o2 begins with the cut and ends');
  });

  test('a few frames of another scene at an edge are told, with the way to lose them', async () => {
    const p = await make(['say.mp4', 'sahne.mp4'], 'add sahne 0-1.1; add sahne 0.9-1.8 speed=2; add say 0-3; over sahne 0.4-1.2 at=2; over sahne 0.2-1.5 at=3');
    const meta = (id) => p.at('src', id, 'meta.json');
    writeFileSync(meta('sahne'), JSON.stringify({ ...JSON.parse(readFileSync(meta('sahne'), 'utf8')), scenes: [1] }));
    assert.deepEqual((await check(p)).lines.filter((l) => /another scene/.test(l)), [
      'note: c1 ends with 0.10s of another scene; trim c1 out=1.00',
      'note: c2 begins with 0.03s of another scene; trim c2 in=1.00',
      'note: o1 ends with 0.20s of another scene; setover o1 0.40-1.00',
    ]);
    // Where one take goes on over a split nothing flashes by.
    await edit(p.dir, 'trim c1 out=1.00; trim c2 in=1.00; setover o1 0.40-1.00; add sahne; split 5.3');
    assert.deepEqual((await check(openProject(p.dir))).lines.filter((l) => /another scene/.test(l)), []);
    // Times as ffmpeg writes them, in six digits: frame 41 is 1.36667, a little late.
    writeFileSync(meta('sahne'), JSON.stringify({ ...JSON.parse(readFileSync(meta('sahne'), 'utf8')), scenes: [1.36667] }));
    await edit(p.dir, 'clear; add sahne 0-1.5; add sahne 0-1.5 speed=2');
    assert.deepEqual((await check(openProject(p.dir))).lines.filter((l) => /another scene/.test(l)), [
      'note: c6 ends with 0.13s of another scene; trim c6 out=1.37', 'note: c7 ends with 0.07s of another scene; trim c7 out=1.40',
    ]);
    // Two halves of a very short shot: one of them is too much, not both.
    writeFileSync(meta('sahne'), JSON.stringify({ ...JSON.parse(readFileSync(meta('sahne'), 'utf8')), scenes: [1] }));
    await edit(p.dir, 'clear; add sahne 0.8-1.2');
    assert.deepEqual((await check(openProject(p.dir))).lines.filter((l) => /another scene/.test(l)), ['note: c8 ends with 0.20s of another scene; trim c8 out=1.00']);
    await edit(p.dir, 'add sahne 0-1.5; add sahne 0-1.5 speed=2');
    // In footage that flickers all the time no change is another scene.
    writeFileSync(meta('sahne'), JSON.stringify({ ...JSON.parse(readFileSync(meta('sahne'), 'utf8')), scenes: [0.1, 0.4, 0.8, 1.2, 1.4] }));
    assert.deepEqual((await check(openProject(p.dir))).lines.filter((l) => /another scene/.test(l)), []);
  });

  test('a moment of the clip that is left between other footage and a cut is told', async () => {
    const p = await make(['say.mp4', 'r60.mp4'], 'add say 0-2 3-5; over r60 1-2.9 at=0; over r60 0.5-1.5 at=2.1; over r60 4-4.8 at=3.2');
    const told = async (ops) => { await edit(p.dir, ops); return (await check(openProject(p.dir))).lines.filter((l) => /seen for only/.test(l)); };
    assert.deepEqual(await told('vol c1 -1'), [
      'note: c1 is seen for only 0.10s between o1 and the cut at 2.00; setover o1 1.00-3.00 at=0.00',
      'note: c2 is seen for only 0.10s between the cut at 2.00 and o2; setover o2 0.40-1.50 at=2.00',
      'note: c2 is seen for only 0.10s between o2 and o3; setover o2 0.50-1.60 at=2.10',
    ]);
    assert.deepEqual(await told('setover o1 1.00-3.00 at=0.00; setover o2 0.40-1.60 at=2.00; setover o3 at=3.5'), [], 'it ends and begins with the cut');
    assert.deepEqual(await told('setover o1 1.00-2.90 at=0.00; over r60 0-1 at=1.5'), [], 'another picture hides the rest');
    assert.deepEqual(await told('rmover all; fade c2 0.6; over r60 1-2.8 at=0'), ['note: c1 is seen for only 0.50s between o5 and the cut at 2.00; setover o5 1.00-3.30 at=0.00'], 'a fade belongs to the cut');
  });

  test('a picture with an unused alpha channel is no logo', async () => {
    const dir = tempDir(['say.mp4']);
    ff(['-f', 'lavfi', '-i', 'color=red:s=320x200:d=0.04,format=rgba', '-frames:v', '1', join(dir, 'ekran.png')]);
    await ingestFile(dir, join(dir, 'say.mp4'));
    await ingestFile(dir, join(dir, 'ekran.png'));
    await assert.rejects(edit(dir, 'add say 0-2; over ekran'), /say how long ekran fills the frame/);
  });
});
