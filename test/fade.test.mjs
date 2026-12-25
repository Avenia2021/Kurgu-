// Transitions: how they are asked for, where they lie, what is drawn and what is heard.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mixToWav, soundItems } from '../src/audio.mjs';
import { formatShow } from '../src/format.mjs';
import { parseOps } from '../src/ops.mjs';
import { pieceKey, planSegments } from '../src/plan.mjs';
import { footage, quiet } from '../src/spare.mjs';
import { applyOps, duration, emptyState, fromJson, joins, rims, toJson } from '../src/timeline.mjs';

const F = 30;
const SPF = 1600;
const audio = { speech: -20, floor: -60 };
// "a" speaks at 0-2, 4-6 and 7-10 and has a scene change at 4; "b" is wind from start to end.
const META = {
  a: { frames: 300, scenes: [4], silences: [[2, 4], [6, 7]], audio },
  b: { frames: 300, scenes: [], silences: [], audio: { speech: -30, floor: -35 } },
  q: { frames: 300, scenes: [], silences: [], audio: null },
  m: { frames: 0, scenes: [], silences: [], audio: { speech: -12, floor: -14 } },
};
const SOURCES = Object.fromEntries(Object.entries(META).map(([id, m]) => [id, { kind: id === 'm' ? 'audio' : 'video', audio: !!m.audio, dur: id === 'm' ? 60 : 10 }]));
const ctx = { sourceIds: Object.keys(META), source: (id) => SOURCES[id] && { ...SOURCES[id], frames: (f) => SOURCES[id].dur * f }, checkFont() {} };
const start = { ...emptyState(), canvas: { w: 1920, h: 1080, fps: F, fit: 'cover' } };
const run = (ops, from = start) => applyOps(from, ops, ctx);
const state = (ops) => run(ops).state;
const one = (s) => { const [{ raw, ...rest }] = parseOps(s); return rest; };

test('fades are asked for by clip, place, length and style', () => {
  assert.deepEqual(one('fade c2 0.5'), { op: 'fade', ids: ['c2'], seconds: 0.5 });
  assert.deepEqual(one('fade c2..c4 c6 1 black'), { op: 'fade', ids: ['c2..c4', 'c6'], seconds: 1, via: 'black' });
  assert.deepEqual(one('fade start end 1.5 white'), { op: 'fade', ids: ['start', 'end'], seconds: 1.5, via: 'white' });
  assert.deepEqual(one('fade all 0'), { op: 'fade', ids: ['all'], seconds: 0 });
  for (const [text, why] of [
    ['fade c2', /usage: fade <clip\|start\|end\|all> \.\.\. <seconds> \[<style>\]/], ['fade 0.5', /usage: fade/], ['fade c2 black', /usage: fade/],
    ['fade start 1 circle', /start and end come from black or white/],
    ['fade c2 0,5', /use a dot/], ['fade c2 20', /between 0 and 10/], ['fade c2 1 x=2', /unknown option/],
  ]) assert.throws(() => parseOps(text), why, text);
});

test('a transition can be written, used, changed and taken away again', () => {
  const melt = 'mix(a(x, y), b(x, y), smooth(t))';
  assert.deepEqual(one(`transition Erime '${melt}'`), { op: 'transition', name: 'erime', formula: melt });
  assert.deepEqual(one('transition erime off'), { op: 'transition', name: 'erime', formula: null });
  for (const [text, why] of [['transition erime', /usage: transition/], [`transition c2 '${melt}'`, /2 to 24 letters/], [`transition all '${melt}'`, /2 to 24 letters/]]) assert.throws(() => parseOps(text), why, text);
  const r = run(`add a 0-2 5-8; transition erime '${melt}'; fade c2 0.5 erime`);
  assert.deepEqual(r.lines.slice(-2), ['transition erime written; use it: fade <clip> 0.6 erime', 'c1 > c2: erime of 0.50s at 1.77-2.27']);
  const [, seg] = planSegments(r.state, META, () => false);
  assert.equal(seg.mix.formula, melt);
  // What it shows depends on the formula, not on its name.
  const again = run(`transition erime 'mix(a(x, y), b(x, y), t)'`, r.state);
  assert.equal(again.lines.at(-1), 'transition erime written anew, seen at c2');
  assert.match(run("transition erken 't > x / 3 ? b(x, y) : a(x, y)'").lines.at(-1), /^transition erken written; use it: .*; it is over after 3\d% of its time/);
  const key = (s) => pieceKey(planSegments(s, META, () => false)[1], { w: 640, h: 360, fps: F, sigOf: (id) => id, texts: (t) => t });
  assert.notEqual(key(r.state), key(again.state));
  assert.deepEqual(fromJson(JSON.parse(JSON.stringify(toJson(r.state))), SOURCES), r.state);
  assert.match(formatShow({ name: 'p', version: 1, state: r.state, sources: SOURCES }).at(-1), /^transition erime  'mix\(a/);
  assert.throws(() => run('transition erime off', r.state), /c2 comes in with erime; .* fade c2 0\.5 dissolve/);
  assert.equal(run('fade c2 0.5; transition erime off', r.state).state.transitions, undefined);
  for (const [text, why] of [["transition zoom 'a(x, y)'", /kurgu brings along/], ["transition kotu 'a(x, y)'", /at t = 1/], ["transition kotu 'process.exit()'", /not understand/], ['transition yok off', /no transition "yok"/], ['fade c2 0.5 wobble', /no style "wobble"; there are erime, dissolve, black, .*kurgu help transitions/]]) assert.throws(() => run(text, r.state), why, text);
  const json = toJson(r.state);
  assert.throws(() => fromJson({ ...json, transitions: { erime: 'x' } }, SOURCES), /transition erime: the formula must end/);
  assert.throws(() => fromJson({ ...json, transitions: undefined }, SOURCES), /no style "erime"/);
});

test('a fade lies across its cut and takes at most half of a clip', () => {
  const at = (ops) => joins(state(ops)).map((j) => [j.left.id, j.right.id, j.at, j.before, j.after, j.via]);
  assert.deepEqual(at('add a 0-2 5-8; fade c2 0.5'), [['c1', 'c2', 60, 7, 8, 'dissolve']]);
  assert.deepEqual(at('add a 0-0.4 5-8 1-1.2; fade c2 2 black; fade c3 2'), [['c1', 'c2', 12, 6, 30, 'black'], ['c2', 'c3', 102, 30, 3, 'dissolve']]);
  assert.equal(duration(state('add a 0-2 5-8; fade c2 0.5')), 5 * F, 'the timeline keeps its length');
  assert.deepEqual(at('add a 0-2 5-8 1-2; fade all 0.4').map((j) => j.slice(0, 2)), [['c1', 'c2'], ['c2', 'c3']]);
  assert.deepEqual(at('add a 0-2 5-8 1-2; fade all 0.4; fade c2 0'), [['c2', 'c3', 150, 6, 6, 'dissolve']]);
  assert.deepEqual(at('add a 0-4; split 2; fade all 1; add b 0-1; fade all 1').map((j) => j[1]), ['c3'], 'a take that runs on has no cut to fade');
});

test('what was done is told, also when a clip is too short for it', () => {
  const said = (ops) => run(ops).lines.at(-1);
  assert.equal(said('add a 0-2 5-8; fade c2 0.5'), 'c1 > c2: dissolve of 0.50s at 1.77-2.27');
  assert.equal(said('add a 0-0.4 5-8; fade c2 2 black'), 'c1 > c2: black of 1.20s at 0.20-1.40 (a clip gives at most half of itself)');
  assert.equal(said('add a 0-2 5-8 1-2; fade all 0.4 wipeleft'), 'wipeleft of 0.40s at 2 cuts');
  assert.equal(said('add a 0-2 5-8 1-1.2; fade all 0.4'), 'dissolve of 0.40s at 2 cuts; less at c3 (a clip gives at most half of itself)');
  assert.equal(said('add a 0-2 5-8; fade all 0.4; fade all 0'), 'no fade at 1 cut');
  assert.equal(said('add a 0-2 5-8; fade start 1'), 'the video comes from black in 1.00s');
  assert.equal(said('add a 0-2 5-8; fade start end 1 white'), 'the video comes from white in 1.00s; it goes to white in 1.00s');
  assert.equal(said('add a 0-1; fade end 2'), 'the video goes to black in 0.50s (at most half of it)');
  assert.equal(said('add a 0-4; fade all 1'), 'no cuts to fade yet');
  assert.equal(said('fade end 1'), 'the video goes to black in 1.00s');
  assert.equal(said('add a 0-2; fade end 1; fade start end 0'), 'the video starts without a fade; it ends without a fade');
  for (const [ops, why] of [
    ['add a 0-2 5-8; fade c1 1', /c1 is the first clip; to come from black: fade start 1/],
    ['add a 0-4; split 2; fade c2 1', /c2 carries on where c1 stops, so there is no cut to fade/],
    ['add a 0-4; fade c7 1', /no clip "c7"/],
  ]) assert.throws(() => run(ops), why, ops);
});

test('a fade belongs to the clip that comes in', () => {
  const fades = (s) => s.clips.map((c) => [c.id, c.fade, c.via].filter((x) => x !== undefined).join(' '));
  assert.deepEqual(fades(state('add a 0-2 5-8 1-2; fade c2 0.5 black; fade c3 1; move c3 before c2')), ['c1', 'c3 1', 'c2 0.5 black']);
  assert.deepEqual(fades(state('add a 0-2 5-8; fade c2 0.5; split 3')), ['c1', 'c2 0.5', 'c3']);
  assert.deepEqual(fades(state('add a 0-2 5-8; fade c2 0.5; cut 3-4')), ['c1', 'c2 0.5', 'c3']);
  assert.deepEqual(fades(state('add a 0-2 5-8; fade c2 0.5; cut 2-3')), ['c1', 'c2 0.5']);
  assert.deepEqual(fades(state('add a 0-2 5-8; fade c2 0.5 black; fade c2 1')), ['c1', 'c2 1']);
  assert.deepEqual(joins(state('add a 0-2 5-8; fade c2 0.5; move c2 start')), []);
});

test('the video as a whole comes and goes', () => {
  assert.deepEqual(rims(state('add a 0-4; fade start 1; fade end 0.5 white')), { start: { n: 30, via: 'black' }, end: { n: 15, via: 'white' } });
  assert.deepEqual(rims(state('add a 0-1; fade start end 3')), { start: { n: 15, via: 'black' }, end: { n: 15, via: 'black' } });
  assert.deepEqual(rims(state('add a 0-4')), {});
  assert.deepEqual(rims(state('fade end 1; add a 0-4')), { end: { n: 30, via: 'black' } });
  assert.deepEqual(rims(state('add a 0-4; fade start 1; clear; add a 0-4')), {});
});

test('fades survive the project file, and a bad one is explained', () => {
  const s = state('add a 0-2 5-8; fade c2 0.5 black; fade end 2');
  const json = JSON.parse(JSON.stringify(toJson(s)));
  assert.deepEqual([json.clips[1].fade, json.clips[1].via, json.ends], [0.5, 'black', { end: { fade: 2 } }]);
  assert.deepEqual(fromJson(json, SOURCES), s);
  assert.equal('ends' in toJson(state('add a 0-2')), false, 'a project without them looks as before');
  const bad = (change, why) => { const j = structuredClone(json); change(j); assert.throws(() => fromJson(j, SOURCES), why); };
  bad((j) => { j.clips[1].fade = '1s'; }, /clip c2: "fade" must be a number of seconds from 0 to 10/);
  bad((j) => { j.clips[1].via = 'wobble'; }, /clip c2: "via": there is no style "wobble"; there are dissolve, black/);
  bad((j) => { j.ends.end.fade = -1; }, /ends: "end" needs "fade", a number of seconds from 0 to 10/);
  bad((j) => { j.ends.end.via = 'circle'; }, /ends: "via" must be black or white/);
  bad((j) => { j.ends = [1]; }, /"ends" must hold "start", "end" or both/);
  assert.deepEqual(rims(run('canvas fps=60', s).state), { end: { n: 120, via: 'black' } }, 'seconds stay seconds');
});

// ---- the picture

const show = (g) => {
  const side = (s) => `${s.src} ${s.at} [${s.lo},${s.hi})`;
  const what = g.mix ? `${g.mix.via} ${g.in}-${g.out}/${g.mix.of}: ${side(g.mix.left)} ${side(g.mix.right)}` : `${g.src} ${g.in}-${g.out}`;
  const ramp = (name, r) => (r ? ` ${name} ${r.color} ${r.way} ${r.from}+${r.n}` : '');
  return `@${g.at} ${what}${ramp('dip', g.dip)}${ramp('veil', g.veil)}${g.texts.length ? ` ${g.texts.map((t) => t.id)}` : ''}`;
};
const plan = (ops) => planSegments(state(ops), META).map(show);

test('a dissolve uses the footage around the cut', () => {
  assert.deepEqual(plan('add a 0-2 5-8; fade c2 0.5'), ['@0 a 0-53', '@53 dissolve 0-15/15: a 53 [53,68) a 143 [143,158)', '@68 a 158-240']);
  // Where the scene or the file ends there is nothing more to show, so the picture stands still.
  assert.deepEqual(plan('add a 3-4 4.1-5 ; fade c2 0.4')[1], '@24 dissolve 0-12/12: a 114 [114,120) a 117 [120,129)');
  assert.deepEqual(plan('add b 9-10 0-1; fade c2 0.4')[1], '@24 dissolve 0-12/12: b 294 [294,300) b -6 [0,6)');
});

test('black and white need nothing beyond the clips', () => {
  assert.deepEqual(plan('add a 0-2 5-8; fade c2 0.5 black'), ['@0 a 0-53', '@53 a 53-60 dip black out 53+7', '@60 a 150-158 dip black in 150+8', '@68 a 158-240']);
});

test('the fades of the whole video lie over everything, cuts and titles too', () => {
  assert.deepEqual(plan(`add a 0-0.5 5-8; fade start 1; fade end 0.5; text 'x' 3-3.5`),
    ['@0 a 0-15 veil black in 0+30', '@15 a 150-165 veil black in 135+30', '@30 a 165-225', '@90 a 225-240 veil black out 225+15 t1']);
  assert.deepEqual(plan('add a 0-1 5-8; fade c2 1; fade start 1 white'),
    ['@0 a 0-15 veil white in 0+30', '@15 dissolve 0-15/30: a 15 [15,45) a 135 [135,165) veil white in -15+30', '@30 dissolve 15-30/30: a 15 [15,45) a 135 [135,165)', '@45 a 165-240']);
});

test('titles change in the middle of a fade without disturbing it', () => {
  assert.deepEqual(plan(`add a 0-2 5-8; fade c2 0.5; text 'x' 1.9-2.1`).slice(1, 4).map((x) => x.replace(/:.*\)/, '')), ['@53 dissolve 0-4/15', '@57 dissolve 4-10/15 t1', '@63 dissolve 10-15/15']);
  const s = state(`add a 0-3 5-9.5; add b 1-2 4-4.1; fade all 0.7; fade c3 1 black; fade start end 2; text 'x' 0-4; text 'y' 2.9-8; canvas fps=25`);
  let at = 0;
  for (const g of planSegments(s, META)) { assert.equal(g.at, at); assert.ok(g.out > g.in); at += g.out - g.in; }
  assert.equal(at, duration(s));
});

test('a drawn fade is found again wherever it moves, and not mistaken for another', () => {
  const key = (ops, i) => pieceKey(planSegments(state(ops), META)[i], { w: 540, h: 960, fps: F, sigOf: (id) => `sig-${id}`, texts: (t) => t.text });
  assert.equal(key('add a 0-2 5-8; fade c2 0.5', 1), key('add a 1-2 5-7; fade c2 0.5', 1));
  assert.equal(key('add a 0-2 5-8; fade c2 0.5', 1), key('add b 0-3; add a 0-2 5-8; fade c3 0.5', 2));
  for (const other of ['add a 0-2 5-8; fade c2 0.6', 'add a 0-2 5-8; fade c2 0.5 wipeleft', 'add a 0-2 5.1-8; fade c2 0.5', 'add a 0-2 5-8; fade c2 0.5; fit c2 zoom=2', 'add b 0-2; add a 5-8; fade c2 0.5']) {
    assert.notEqual(key('add a 0-2 5-8; fade c2 0.5', 1), key(other, 1), other);
  }
  assert.equal(key('add a 0-2 5-8; fade c2 0.5 black', 1), key('add a 1-2 5-7; fade c2 0.5 black', 1));
  assert.notEqual(key('add a 0-2 5-8; fade c2 0.5 black', 1), key('add a 0-2 5-8; fade c2 0.5 white', 1));
  assert.notEqual(key('add a 0-2; fade start 1', 0), key('add a 0-2', 0));
});

// ---- the sound

test('footage and quiet around an edge', () => {
  const f = (id, frame, way, n) => [footage(META[id], frame, way, n, F), quiet(META[id], frame, way, n, F)];
  assert.deepEqual(f('a', 60, 1, 90), [60, 60], 'the scene changes at 4 s');
  assert.deepEqual(f('a', 120, 1, 10), [0, 0]);
  assert.deepEqual(f('a', 150, -1, 90), [30, 0]);
  assert.deepEqual(f('a', 200, -1, 40), [40, 20]);
  assert.deepEqual(f('a', 75, -1, 40), [40, 15]);
  assert.deepEqual(f('a', 45, 1, 10), [10, 0], 'mid-word');
  assert.deepEqual(f('b', 295, 1, 10), [5, 10], 'wind may fade anywhere');
  assert.deepEqual(f('q', 3, -1, 10), [3, 10]);
});

const calm = (id, frame, way, n, beyond) => Math.min(quiet(META[id], frame, way, n, F), beyond ? footage(META[id], frame, way, n, F) : n);
const items = (ops, talk = []) => soundItems(state(ops), (id) => (id === 'q' ? null : id), talk, calm);
const edges = (ops) => items(ops).map((x) => [x.in, x.out, x.at, x.fadeIn / SPF, x.fadeOut / SPF, !!x.power]);
const SOFT = 0.6;

test('sound without words flows from clip to clip, words are left alone', () => {
  assert.deepEqual(edges('add b 0-2 5-8; fade c2 0.5'), [[0, 68, 0, SOFT, 15, true], [143, 240, 53, 15, SOFT, true]]);
  assert.deepEqual(edges('add a 0-2.5 6.5-8; fade c2 0.5'), [[0, 83, 0, SOFT, 15, true], [188, 240, 68, 15, SOFT, true]]);
  // The next word begins right behind the cut, so nothing of it may be heard.
  assert.deepEqual(edges('add a 0-1.5 4.5-8; fade c2 0.5'), [[0, 45, 0, SOFT, SOFT, false], [135, 240, 45, SOFT, SOFT, false]]);
  // Three quiet frames before the cut: a shorter fade, as much on this side as on the other.
  assert.deepEqual(edges('add a 0-1.5 6.1-8; fade c2 0.5')[1], [180, 240, 42, 6, SOFT, true]);
  assert.deepEqual(edges('add b 9-10 0-1; fade c2 0.4'), [[270, 300, 0, SOFT, SOFT, false], [0, 30, 30, SOFT, SOFT, false]], 'no sound beyond the file');
});

test('at black the sound fades in the pauses, never over a word', () => {
  assert.deepEqual(edges('add b 0-2 5-8; fade c2 1 black'), [[0, 60, 0, SOFT, 15, false], [150, 240, 60, 15, SOFT, false]]);
  assert.deepEqual(edges('add a 0-2.1 6.9-8; fade c2 1 black').map((x) => x.slice(3, 5)), [[SOFT, 3], [3, SOFT]]);
  assert.deepEqual(edges('add a 0-1.5 4.5-8; fade c2 1 black').map((x) => x.slice(3, 5)), [[SOFT, SOFT], [SOFT, SOFT]]);
});

test('with the whole video all of its sound comes and goes, around the words', () => {
  const veils = (ops, talk) => items(ops, talk).map((x) => x.veils);
  const both = [[-2, -1, 0, 30], [240, 300, 301, 302]];
  assert.deepEqual(veils('add b; music m; fade start 1; fade end 2'), [both, both]);
  assert.deepEqual(veils('add a; music m; fade start 1; fade end 2', [[12, 270]])[1], [[-2, -1, 0, 12], [270, 300, 301, 302]]);
  assert.deepEqual(veils('add a; fade start 1; fade end 2', [[0, 300]]), [undefined], 'words from the first to the last moment');
  assert.deepEqual(veils('add b 0-5 0-5; fade end 2').map((v) => v?.length), [undefined, 1]);
});

test('two winds fade into each other without a dip, and out to nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kurgu-fade-'));
  test.after(() => rmSync(dir, { recursive: true, force: true }));
  // Two noises that have nothing to do with each other, as loud as each other.
  const noise = (seed) => Int16Array.from({ length: 480000 * 2 }, () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed / 4294967296 - 0.5) * 20000; });
  writeFileSync(join(dir, 'b.pcm'), Buffer.from(noise(1).buffer));
  const list = soundItems(state('add b 0-4 5-9; fade c2 1; fade end 1'), () => join(dir, 'b.pcm'), [], calm);
  mixToWav({ fps: F, frames: 240, items: list, out: join(dir, 'o.wav') });
  const wav = readFileSync(join(dir, 'o.wav'));
  const s = new Int16Array(wav.buffer.slice(wav.byteOffset + 44, wav.byteOffset + wav.length));
  const level = (a, b) => Math.sqrt(s.subarray(a * SPF * 2, b * SPF * 2).reduce((n, x) => n + x * x, 0) / ((b - a) * SPF * 2));
  const full = level(30, 90);
  for (let f = 100; f < 140; f += 4) assert.ok(Math.abs(level(f, f + 4) / full - 1) < 0.08, `${(level(f, f + 4) / full).toFixed(2)} at ${f}`);
  assert.ok(Math.abs(level(224, 226) / full - 0.5) < 0.05 && level(239, 240) / full < 0.03);
});

// ---- what the agent reads

test('the listing names fades beside their clip and in the first line', () => {
  const p = (ops) => ({ name: 'x', version: 1, sources: SOURCES, state: state(ops) });
  const lines = formatShow(p('add a 0-2 5-8 1-2; fade c2 0.5; fade c3 1 black; fade start 1; fade end 2 white'));
  assert.match(lines[0], / \| fades in 1\.00, out 2\.00 to white$/);
  assert.match(lines[2], /^c2 .* fade=0\.5$/);
  assert.match(lines[3], /^c3 .* fade=1 black$/);
  assert.doesNotMatch(formatShow(p('add a 0-2')).join('\n'), /fade/);
});
