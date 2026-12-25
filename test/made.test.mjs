// Footage that is made of other footage: backwards, at a speed that changes on the way, one moment that stands still.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { wayOf } from '../src/course.mjs';
import { edit } from '../src/edit.mjs';
import { formatSources } from '../src/format.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { parseOps } from '../src/ops.mjs';
import { readProject, removeFolder, openProject, undo, withLock } from '../src/project.mjs';
import { renderFinal, renderPreview } from '../src/render.mjs';
import { pictured } from '../src/shots.mjs';
import { colours, ff, frameIds, oneScene, seq, tempDir } from './helpers.mjs';

const one = (s) => { const [{ raw, ...rest }] = parseOps(s); return rest; };
const near = (a, b, by, what = '') => assert.ok(Math.abs(a - b) <= by, `${what} ${a} is not ${b}`);
async function begun(files, ops) {
  const dir = tempDir(files);
  for (const f of files) await ingestFile(dir, join(dir, f));
  oneScene(dir, ...files.map((f) => f.split('.')[0]));
  if (ops) await edit(dir, ops);
  return dir;
}
const seen = async (dir) => [await renderPreview(await readProject(dir)), await renderFinal(await readProject(dir))].map(({ file }) => frameIds(file));
const samples = (file) => { const b = ff(['-i', file, '-map', '0:a', '-ac', '1', '-ar', '48000', '-f', 's16le', '-']); return new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~1))); };
const loud = (pcm, a, b) => { let sum = 0; for (let i = Math.round(a * 48000); i < Math.round(b * 48000); i++) sum += pcm[i] ** 2; return Math.sqrt(sum / ((b - a) * 48000)); };
const pitch = (pcm, a, b) => { let n = 0; for (let i = Math.round(a * 48000); i < Math.round(b * 48000) - 1; i++) if (pcm[i] < 0 && pcm[i + 1] >= 0) n++; return n / (b - a); };

describe('the language', () => {
  test('of the three', () => {
    assert.deepEqual(one('reverse c1 c2'), { op: 'reverse', ids: ['c1', 'c2'] });
    assert.deepEqual(one('freeze 5.2'), { op: 'freeze', at: '5.2', long: '2' });
    assert.deepEqual(one('freeze end for=1.5'), { op: 'freeze', at: 'end', long: '1.5' });
    assert.deepEqual(one('ramp c1 1 0.3 1'), { op: 'ramp', id: 'c1', speeds: [1, 0.3, 1] });
    assert.deepEqual(one('ramp 3-5 1 0.3x'), { op: 'ramp', range: '3-5', speeds: [1, 0.3] });
    assert.deepEqual(one('ramp c1 off'), { op: 'ramp', id: 'c1', off: true });
    for (const wrong of ['reverse', 'freeze', 'freeze 1 2', 'freeze x', 'ramp c1', 'ramp c1 2', 'ramp c1 1 200', 'ramp 3-5 off']) assert.throws(() => parseOps(wrong), undefined, wrong);
  });
});

describe('backwards', () => {
  test('a clip runs from its last picture to its first, its sound too, and forwards again', async () => {
    const dir = await begun(['say.mp4'], 'add say 0-0.5; add say 1.5-3; add say 5-5.5; text "Sona" 0.6-1');
    const { lines } = await edit(dir, 'reverse c2');
    assert.match(lines[0], /^c2 runs backwards: say 1\.50-3\.00/);
    const p = await readProject(dir);
    assert.notEqual(p.state.clips[1].src, 'say');
    assert.equal(p.state.texts[0].start, 18);
    const right = [...seq(0, 15), ...seq(45, 90).reverse(), ...seq(150, 165)];
    const [preview, final] = await seen(dir);
    assert.deepEqual(preview.slice(0, 15), right.slice(0, 15));
    assert.deepEqual(final, right);
    assert.deepEqual(preview, right);
    // It is heard from 2 to 3, so backwards at the beginning.
    const pcm = samples((await renderFinal(p)).file);
    assert.ok(loud(pcm, 0.6, 1.4) > 1000 && loud(pcm, 1.6, 1.95) < 50, `${loud(pcm, 0.6, 1.4)} ${loud(pcm, 1.6, 1.95)}`);
    await edit(dir, 'reverse c2');
    const { src, in: from, out } = (await readProject(dir)).state.clips[1];
    assert.deepEqual([src, from, out], ['say', 45, 90]);
  });

  test('in slow motion with all the pictures the camera took', async () => {
    const dir = await begun(['say.mp4', 'r60.mp4'], 'add r60 1-2 speed=0.5; reverse c1');
    const [preview, final] = await seen(dir);
    assert.equal(final.length, 60);
    assert.deepEqual(final, seq(60, 120).reverse());
    assert.deepEqual(preview, final);
  });

  test('more of it is there on both sides, and what was made before serves again', async () => {
    const dir = await begun(['say.mp4'], 'add say 2-3; reverse c1; trim c1 out+=0.5');
    assert.deepEqual((await seen(dir))[1], seq(45, 90).reverse());
    await edit(dir, 'add say 1.5-2.5; reverse c2');
    assert.equal(Object.keys((await readProject(dir)).sources).length, 2);
    assert.deepEqual((await seen(dir))[1].slice(45), seq(45, 75).reverse());
  });

  test('the made file is made again when it is gone, and when the frame rate changes', async () => {
    const dir = await begun(['say.mp4'], 'add say 1-2; reverse c1');
    removeFolder(join(dir, '.kurgu', 'made'));
    removeFolder(join(dir, '.kurgu', 'src'));
    assert.deepEqual((await seen(dir))[1], seq(30, 60).reverse());
    await edit(dir, 'canvas fps=60');
    const [, final] = await seen(dir);
    assert.equal(final.length, 60);
    assert.deepEqual([final[0], final.at(-1)], [59, 30]);
  });

  test('what is no use backwards is told', async () => {
    const dir = await begun(['say.mp4', 'foto.jpg'], 'add foto 0-1; add say 0-1');
    await assert.rejects(edit(dir, 'reverse c1'), /c1 shows a photo, which looks the same backwards/);
    await assert.rejects(edit(dir, 'reverse c9'), /no clip "c9"/);
    assert.deepEqual(Object.keys((await readProject(dir)).sources), ['say', 'foto']);
  });

  test('it is no footage of its own where all footage is meant', async () => {
    const dir = await begun(['say.mp4'], 'add say 0-1; reverse c1; freeze 0.5 for=1');
    const p = await readProject(dir);
    assert.equal(Object.keys(p.sources).length, 3);
    assert.deepEqual(pictured(p), ['say']);
    const told = formatSources(p).join('\n');
    assert.match(told, /say 0\.00-3\.00 backwards/);
  });

  test('a place that is followed stays on what it was on', async () => {
    const dir = await begun(['top.mp4'], 'add top 0.2-1.6; area c1 28%,50% 12%,20% light=-100 at=0.1 follow');
    const before = (await readProject(dir)).state.clips[0].areas[0].path;
    await edit(dir, 'reverse c1');
    const p = await readProject(dir);
    const { path } = p.state.clips[0].areas[0];
    const { from, to } = p.sources[p.state.clips[0].src].made;
    assert.ok(path.every(([t], i) => !i || t > path[i - 1][0]));
    const at = (way, t) => { const i = Math.max(1, way.findIndex(([s]) => s >= t)); const [a, b] = [way[i - 1], way[i]]; return a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0]); };
    for (const t of [0.4, 0.8, 1.3]) near(at(path, to - from - t - 1 / 30 + from), at(before, t), 0.6, `at ${t}`);
  });
});

describe('a moment that stands still', () => {
  test('goes between the two halves, and what lies over the clip keeps its picture', async () => {
    const dir = await begun(['say.mp4'], 'add say 0-3; text "Once" 0.5-1; text "Bak" 1.5-2.5; text "Sonra" 2.5-3; color c1 light=20');
    const { lines } = await edit(dir, 'freeze 2 for=1.5');
    assert.match(lines[0], /^c1 stands still at 2\.00 for 1\.50s: c2/);
    const p = await readProject(dir);
    assert.deepEqual(p.state.clips.map((c) => [c.id, c.out - c.in]), [['c1', 60], ['c2', 45], ['c3', 30]]);
    assert.deepEqual(p.state.texts.map((t) => [t.start, t.end]), [[15, 30], [45, 120], [120, 135]]);
    const [preview, final] = await seen(dir);
    const right = [...seq(0, 60), ...Array(45).fill(60), ...seq(60, 90)];
    assert.deepEqual(final, right);
    assert.deepEqual(preview, right);
  });

  test('in the same colours and at the same place as before and after it', async () => {
    const dir = await begun(['say.mp4'], 'add say 0-3; fit c1 zoom=1..1.6 x=40% y=60%; color c1 light=20 warmth=30 saturation=20; area c1 40%,40% 30%,30% blur=80');
    await edit(dir, 'freeze 1.5 for=1');
    const { file } = await renderFinal(await readProject(dir));
    const at = (t) => colours(file, 16, 9, `trim=start_frame=${t},setpts=PTS-STARTPTS`);
    const [still, after] = [at(60), at(75)];
    const worst = Math.max(...still.flatMap((c, i) => c.map((v, k) => Math.abs(v - after[i][k]))));
    assert.ok(worst <= 6, `${worst}`);
  });

  test('at the end of the video, at a cut, and within slow motion', async () => {
    const dir = await begun(['say.mp4', 'r60.mp4'], 'add say 0-1; add r60 1-2 speed=0.5; fade c2 0.5');
    await edit(dir, 'freeze end for=1');
    assert.deepEqual((await seen(dir))[1].slice(-31), Array(31).fill(119));
    await edit(dir, 'freeze 1.5 for=0.5');
    assert.deepEqual((await seen(dir))[1].slice(44, 62), [74, ...Array(15).fill(75), 75, 76]);
    const cut = await begun(['say.mp4'], 'add say 0-1; add say 3-4; fade c2 0.4; freeze 1 for=1');
    const { clips } = (await readProject(cut)).state;
    assert.deepEqual(clips.map((c) => [c.id, c.fade]), [['c1', undefined], ['c3', 0.4], ['c2', undefined]]);
  });

  test('its length is that of any photo, and undo takes it back', async () => {
    const dir = await begun(['say.mp4'], 'add say 0-2');
    await edit(dir, 'freeze 1 for=12; trim c2 out-=11');
    assert.equal((await seen(dir))[1].length, 90);
    await assert.rejects(edit(dir, 'freeze 9'), /the timeline is 3\.00s long/);
    await assert.rejects(edit(dir, 'freeze 1 for=90'), /for must be between/);
    await withLock(dir, 'project', () => undo(openProject(dir, { locked: true })));
    assert.deepEqual((await readProject(dir)).state.clips.map((c) => c.src), ['say']);
  });

  test('of a clip that is held still it does not jump', async () => {
    const dir = await begun(['titrek.mp4'], 'add titrek; steady c1 10');
    assert.ok((await readProject(dir)).state.clips[0].steady);
    await edit(dir, 'freeze 1 for=0.5');
    const { file } = await renderFinal(await readProject(dir));
    const at = (t) => colours(file, 64, 36, `trim=start_frame=${t},setpts=PTS-STARTPTS`);
    const apart = (a, b) => a.reduce((n, c, i) => n + Math.abs(c[0] - b[i][0]), 0) / a.length;
    const [before, still, after] = [29, 35, 45].map(at);
    assert.ok(apart(still, after) < 4, `${apart(still, after)}`);
    assert.ok(apart(before, still) < 10, `${apart(before, still)}`);
  });
});

describe('a speed that changes on the way', () => {
  test('begins and ends as asked, shows each moment when the way says so, and is taken back', async () => {
    const dir = await begun(['say.mp4'], 'add say 0-1; add say 1-3; add say 3-4; text "Tam orta" 1.9-2.1');
    const { lines } = await edit(dir, 'ramp c2 1 0.25 1');
    assert.match(lines[0], /^c2 goes at 1x, 0\.25x, 1x: 2\.00s -> \d\.\d\ds/);
    const p = await readProject(dir);
    const [, c] = p.state.clips;
    const { made } = p.sources[c.src];
    const way = wayOf(made);
    const right = [...seq(0, 30), ...seq(c.in, c.out).map((k) => Math.floor(way.at(k / 30) * 30 + 0.01)), ...seq(90, 120)];
    const [preview, final] = await seen(dir);
    assert.equal(final.length, right.length);
    assert.ok(final.every((id, i) => Math.abs(id - right[i]) <= 1), JSON.stringify(final));
    assert.deepEqual(preview, final);
    assert.equal(final[30], 30);
    near(final[29 + c.out - c.in], 89, 1);
    // What stood over the middle of it still does.
    const [t] = p.state.texts;
    near(final[Math.round((t.start + t.end) / 2)], 60, 1);
    await edit(dir, 'ramp c2 off');
    const { state } = await readProject(dir);
    assert.deepEqual([state.clips[1].src, state.clips[1].in, state.clips[1].out], ['say', 30, 90]);
    near(state.texts[0].start, 57, 1);
    await edit(dir, 'ramp c2 1 10');
    await edit(dir, 'ramp c2 off');
    assert.deepEqual((await readProject(dir)).state.clips.map((x) => [x.in, x.out]), [[0, 30], [30, 90], [90, 120]]);
  });

  test('the sound keeps its pitch, and stays with the picture', async () => {
    const dir = await begun(['say.mp4'], 'add say 0-4; ramp c1 1 2');
    const p = await readProject(dir);
    const [c] = p.state.clips;
    const way = wayOf(p.sources[c.src].made);
    const pcm = samples((await renderFinal(p)).file);
    // It is heard from 0 to 1 and from 2 to 3.
    const [a, b] = [2, 3].map((s) => way.when(s) - c.in / 30);
    near(pitch(pcm, a + 0.08, b - 0.08), 440, 8);
    near(pitch(pcm, 0.1, 0.8), 440, 8);
    assert.ok(loud(pcm, a - 0.2, a - 0.05) < 200 && loud(pcm, a + 0.05, a + 0.2) > 1000);
    assert.ok(loud(pcm, b + 0.05, b + 0.2) < 200);
  });

  test('of a part of a clip, in seconds of the timeline', async () => {
    const dir = await begun(['say.mp4'], 'add say 0-3');
    await edit(dir, 'ramp 1-2 1 0.5 1');
    const { state } = await readProject(dir);
    assert.equal(state.clips.length, 3);
    assert.deepEqual([state.clips[0].out, state.clips[2].in], [30, 60]);
    const [, final] = await seen(dir);
    assert.ok(final.every((id, i) => !i || (id >= final[i - 1] && id <= final[i - 1] + 1)), JSON.stringify(final));
    await edit(dir, 'add say 4-5');
    await assert.rejects(edit(dir, 'ramp 0.5-1.5 1 2'), /lies over c1 and c2/);
  });

  test('again from what was filmed, and of what runs backwards', async () => {
    const dir = await begun(['say.mp4'], 'add say 1-3; ramp c1 1 0.5; ramp c1 1 3');
    const p = await readProject(dir);
    assert.equal(p.sources[p.state.clips[0].src].made.of, 'say');
    await edit(dir, 'ramp c1 off; reverse c1; ramp c1 1 2');
    const [, final] = await seen(dir);
    assert.equal(final[0], 89);
    assert.ok(final.every((id, i) => !i || id <= final[i - 1]));
    near(final.at(-1), 30, 2);
  });

  test('a file with other light and one that is see-through', async () => {
    const dir = await begun(['say.mp4', 'bant.mov'], 'add bant 0-1');
    await assert.rejects(edit(dir, 'reverse c1'), /see-through/);
    assert.ok(!existsSync(join(dir, '.kurgu', 'made')) || !readdirSync(join(dir, '.kurgu', 'made')).length);
  });
});

