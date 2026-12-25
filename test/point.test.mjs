// Arrows, circles and boxes over the picture, and small sounds at a cut: what kurgu itself makes and lays there.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { SOUNDS } from '../src/foley.mjs';
import { formatShow, formatSources } from '../src/format.mjs';
import { talkSpans } from '../src/hearing.mjs';
import { ingestFile, metas } from '../src/ingest.mjs';
import { parseOps } from '../src/ops.mjs';
import { openProject, readProject, removeFolder, undo, withLock } from '../src/project.mjs';
import { renderFinal, renderPreview } from '../src/render.mjs';
import { colours, ff, oneScene, tempDir } from './helpers.mjs';

const one = (s) => { const [{ raw, ...rest }] = parseOps(s); return rest; };
async function begun(files, ops) {
  const dir = tempDir(files);
  for (const f of files) await ingestFile(dir, join(dir, f));
  oneScene(dir, ...files.map((f) => f.split('.')[0]));
  if (ops) await edit(dir, ops);
  return dir;
}
const samples = (file) => { const b = ff(['-i', file, '-map', '0:a', '-ac', '1', '-ar', '48000', '-f', 's16le', '-']); return new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~1))); };
const state = async (dir) => (await readProject(dir)).state;

describe('the language', () => {
  test('of marks', () => {
    assert.deepEqual(one('mark arrow 10%,85% 35%,45% 2-4'), { op: 'mark', mark: { kind: 'arrow', from: [10, 85], to: [35, 45], colour: 'red', thick: 0.8 }, range: '2-4', set: { fade: 0.2 } });
    assert.deepEqual(one('mark circle 50%,40% 20%,30% c2 color=#ffcc00 thick=2 fade=0'), { op: 'mark', mark: { kind: 'circle', at: [50, 40], size: [20, 30], colour: '#ffcc00', thick: 2 }, range: 'c2', set: { fade: 0 } });
    assert.equal(one('mark box 50,40 20,30 1-2').mark.kind, 'box');
    for (const [wrong, says] of [['mark', /usage: mark/], ['mark star 1%,1% 2%,2% 1-2', /arrow, line, circle or box/], ['mark circle 50%,40% 1-2', /usage: mark/], ['mark box 50%,40% 0%,30% 1-2', /between/], ['mark arrow 10%,10% 10%,10% 1-2', /same place/], ['mark box 50%,50% 10%,10% 1-2 color=blurple', /color/], ['mark box 50%,50% 10%,10% 1-2 thick=50', /thick/]]) assert.throws(() => parseOps(wrong), says, wrong);
  });
  test('of sounds', () => {
    assert.deepEqual(one('sound whoosh 3.2'), { op: 'sound', name: 'whoosh', at: ['3.2'], vol: -6 });
    assert.deepEqual(one('sound pop 1 c3 0:05.5 vol=-10'), { op: 'sound', name: 'pop', at: ['1', 'c3', '0:05.5'], vol: -10 });
    for (const [wrong, says] of [['sound', /usage: sound/], ['sound bang 3', /no sound "bang" \(whoosh, pop/], ['sound pop', /usage: sound/], ['sound pop x', /x/]]) assert.throws(() => parseOps(wrong), says, wrong);
  });
});

describe('a mark', () => {
  test('is seen for as long as asked, in its place and its colour, in the preview as in the final', async () => {
    const dir = await begun(['say.mp4'], 'add say 0-4');
    const { lines } = await edit(dir, 'mark box 50%,50% 40%,40% 1-2 color=blue thick=4 fade=0');
    assert.match(lines[0], /^o1 a blue box over 1\.00-2\.00/);
    const [o] = (await state(dir)).overs;
    assert.deepEqual([o.start, o.end], [30, 60]);
    for (const { file } of [await renderPreview(await readProject(dir)), await renderFinal(await readProject(dir))]) {
      // Its left side lies at 30 percent of the width, half way down.
      const at = (t, x, y) => colours(file, 100, 100, `trim=start_frame=${t},setpts=PTS-STARTPTS`)[y * 100 + x];
      const [on, before, after, within] = [at(45, 30, 50), at(20, 30, 50), at(70, 30, 50), at(45, 40, 40)];
      assert.ok(on[2] > 150 && on[0] < 90, `${on}`);
      for (const c of [before, after]) assert.ok(Math.abs(c[2] - c[0]) < 60 || c[2] < 150, `${c}`);
      assert.ok(!(within[2] > 200 && within[0] < 60), `${within}`);
    }
  });

  test('over a clip lasts as long as that is seen, is moved and taken away like any picture, and rides along', async () => {
    const dir = await begun(['say.mp4'], 'add say 0-1; add say 2-4');
    await edit(dir, 'mark arrow 10%,85% 35%,45% c2');
    assert.deepEqual((await state(dir)).overs.map((o) => [o.start, o.end, o.fade]), [[30, 90, 0.2]]);
    await edit(dir, 'setover o1 at=1.5');
    await edit(dir, 'trim c1 out-=0.5');
    assert.deepEqual((await state(dir)).overs.map((o) => [o.start, o.end]), [[30, 90]]);
    const p = await readProject(dir);
    assert.match(formatSources(p).join('\n'), /a red arrow from 10%,85% to 35%,45%, made by kurgu/);
    assert.match(formatShow(p).join('\n'), /o1 .*arrow/);
    await edit(dir, 'rmover o1');
    assert.equal((await state(dir)).overs.length, 0);
    await withLock(dir, 'project', () => undo(openProject(dir, { locked: true })));
    assert.equal((await state(dir)).overs.length, 1);
  });

  test('is drawn anew for another shape of the video, and when its file is gone', async () => {
    const dir = await begun(['say.mp4'], 'add say 0-2; mark circle 50%,50% 40%,40% 0-2 color=lime thick=5 fade=0');
    await edit(dir, 'canvas 9:16');
    removeFolder(join(dir, '.kurgu', 'made'));
    const { file } = await renderFinal(await readProject(dir));
    const c = colours(file, 90, 160, 'trim=start_frame=10,setpts=PTS-STARTPTS');
    // An oval of 40 percent of the width and of the height, whatever the shape: at 30 percent across and at 30 percent down.
    for (const [x, y] of [[27, 80], [45, 48]]) { const [r, g, b] = c[y * 90 + x]; assert.ok(g > 150 && r < 110 && b < 110, `${x},${y}: ${[r, g, b]}`); }
  });

  test('needs a picture under it', async () => {
    const dir = await begun(['say.mp4']);
    await assert.rejects(edit(dir, 'mark box 50%,50% 10%,10% 0-1'), /timeline is empty/);
  });
});

describe('a small sound', () => {
  test('is loudest where it is asked for, at a cut too, and is no music', async () => {
    const dir = await begun(['r60.mp4'], 'add r60 0-1; add r60 2-4');
    const { lines } = await edit(dir, 'sound boom c2; sound pop 2.5 0.2');
    assert.match(lines[0], /^m1 boom at 1\.00/);
    assert.match(lines[1], /^m2 m3 pop at 2\.50 0\.20/);
    const pcm = samples((await renderFinal(await readProject(dir))).file);
    const level = (s) => { let sum = 0; for (let i = Math.round(s * 48000); i < Math.round((s + 0.02) * 48000); i++) sum += pcm[i] ** 2; return Math.sqrt(sum / 960); };
    assert.ok(level(0.9) < 60, `${level(0.9)}`);
    assert.ok(level(1.02) > 1000, `${level(1.02)}`);
    assert.ok(level(2.45) * 3 < level(2.5), `${level(2.45)} ${level(2.5)}`);
    await assert.rejects(edit(dir, 'beat all'), /there is no music/);
  });

  test('stays at its cut when clips before it change, and goes with the moment it belongs to', async () => {
    const dir = await begun(['say.mp4'], 'add say 0-2; add say 3-5; add say 5-6; sound whoosh c2 c3');
    const hits = async () => (await state(dir)).music.map((m) => m.at + m.hit);
    assert.deepEqual(await hits(), [60, 120]);
    await edit(dir, 'trim c1 out-=0.5');
    assert.deepEqual(await hits(), [45, 105]);
    await edit(dir, 'canvas 1920x1080 fps=60');
    assert.deepEqual(await hits(), [90, 210]);
    await edit(dir, 'cut 1-2');
    assert.deepEqual(await hits(), [150]);
    await edit(dir, 'setmusic m2 at=0.5');
    assert.deepEqual(await hits(), [30]);
  });

  test('that begins before the video loses its head, and a riser keeps its end', async () => {
    const dir = await begun(['say.mp4'], 'add say 0-4; sound riser 1; sound whoosh 0');
    const { music } = await state(dir);
    assert.deepEqual(music.map((m) => [m.at, m.at + m.hit]), [[0, 30], [0, 0]]);
    assert.ok(music[0].in > 30 && music[0].out - music[0].in < 40);
    // With room before it again, it has all of itself again.
    await edit(dir, 'add say 4-6; move c2 start');
    const [riser, whoosh] = (await state(dir)).music;
    assert.deepEqual([riser.in, whoosh.in, riser.at + riser.hit, whoosh.at + whoosh.hit], [0, 0, 90, 60]);
    // The voice does not make it step back.
    await edit(dir, 'duck all 12');
    assert.deepEqual((await state(dir)).music.map((m) => m.duck), [undefined, undefined]);
    await assert.rejects(edit(dir, 'duck m1 12'), /m1 is a small sound/);
  });

  test('every one of them can be laid, takes no part in the captions or the talk, and music does not step back for it', async () => {
    const dir = await begun(['r60.mp4', 'say.mp4'], `add r60 0-4; ${Object.keys(SOUNDS).map((n, i) => `sound ${n} ${1 + i * 0.3}`).join('; ')}; music say duck=12`);
    const p = await readProject(dir);
    assert.equal(p.state.music.length, 9);
    await renderPreview(p);
    assert.ok(!p.state.music.at(-1).hit);
    assert.deepEqual(talkSpans({ ...p.state, music: p.state.music.slice(0, 8) }, metas(p), { narrated: true }), []);
    assert.match(formatSources(p).join('\n'), /whoosh .*made by kurgu/);
    assert.ok(readdirSync(join(dir, '.kurgu', 'made')).length >= 8 && existsSync(join(dir, 'kurgu.json')));
  });
});
