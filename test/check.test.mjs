import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { check } from '../src/check.mjs';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { look } from '../src/look.mjs';
import { openProject } from '../src/project.mjs';
import { formatShow } from '../src/format.mjs';
import { frameIds, ingestAll, media, oneScene, probeJson, seq, tempDir } from './helpers.mjs';

async function project(files, ops) {
  const dir = tempDir(files);
  await ingestAll(dir, files, ingestFile);
  await edit(dir, ops);
  return openProject(dir);
}

// say.mp4 sounds during 0-1, 2-3 and 4-5 and is silent in between.
describe('check', { concurrency: 3 }, () => {
  test('the level of the music next to the clips is told as a number', async () => {
    // The tone in say.mp4 is 0.3 high, the one in muzik.mp3 0.2: 3.5 dB apart.
    const p = await project(['say.mp4', 'muzik.mp3'], 'add say 0-3; music muzik vol=-20');
    const r = await check(p);
    assert.match(r.lines.join('\n'), /note: music m1 plays about 2[34] dB under the clips' own sound while they speak \(0\.00-3\.00\)$/m);
    assert.deepEqual(r.warnings, []);
    const loud = await edit(p.dir, 'vol m1 0');
    const advice = /note: music m1 plays about [34] dB under the clips' own sound while they speak \(0\.00-3\.00\); 15 to 20 is usual: (vol m1 -[12]; duck m1 1[23])$/m.exec(loud.lines.join('\n'));
    assert.ok(advice, loud.lines.join('\n'));
    const same = await edit(p.dir, `text 'x' 0-1`);
    assert.doesNotMatch(same.lines.join('\n'), /music m1/);
    const good = await edit(p.dir, advice[1]);
    assert.match(good.lines.join('\n'), /note: music m1 plays about 1[78] dB under the clips' own sound while they speak \(0\.00-3\.00\), 5 dB under it otherwise$/m);
    const over = await edit(p.dir, 'vol m1 10; duck m1 0');
    assert.match(over.lines.join('\n'), /m1 plays about [67] dB over .* vol m1 -[12]; duck m1 1[23]$/m);
    const muted = await edit(p.dir, 'mute all');
    assert.doesNotMatch(muted.lines.join('\n'), /dB/);
    // Over wind and waves music may be as loud as it likes.
    const q = await project(['ugultu.mp4', 'muzik.mp3'], 'add ugultu; music muzik');
    assert.match((await check(q)).lines.join('\n'), /note: music m1 plays about \d+ dB over the clips' own sound$/m);
    const idle = await edit(q.dir, 'duck m1 12');
    assert.match(idle.lines.join('\n'), /note: music m1 is never lowered: no clip under it holds speech that stands out from its noise$/m);
  });

  test('music next to the words is not compared with them', async () => {
    // Words until 1.0, then a pause and noise without words.
    const p = await project(['say.mp4', 'ugultu.mp4', 'muzik.mp3'], 'add say 0-2; add ugultu; music muzik at=1.2');
    const about = async () => (await check(p)).lines.filter((l) => /music/.test(l)).join('\n');
    assert.match(await about(), /^note: music m1 plays about \d+ dB over the clips' own sound$/);
    const quiet = await edit(p.dir, 'mute c2');
    assert.doesNotMatch([...quiet.lines, ...(await check(quiet.p)).lines].join('\n'), /note: music/);
    // A song that begins before the last word ends is measured on that part only.
    const both = await edit(p.dir, 'setmusic m1 at=0.5 vol=-20');
    assert.match(both.lines.join('\n'), /note: music m1 plays about 2[34] dB under the clips' own sound while they speak \(0\.50-1\.0\d\)$/m);
  });

  test('cuts inside sound are reported with the nearest quiet moment', async () => {
    const p = await project(['say.mp4'], 'add say 0-0.7 2.4-3.5 1.5-3');
    const r = await check(p);
    const text = r.lines.join('\n');
    assert.equal(r.warnings.length, 2, text);
    assert.match(r.warnings[0], /c1 ends inside sound.*trim c1 out=1\.0\d/);
    assert.match(r.warnings[1], /c2 starts inside sound.*trim c2 in=1\.9\d/);
    assert.match(text, /2 cuts, 2 warnings/);
    const fixed = await edit(p.dir, r.warnings.map((w) => /trim c\d \w+=[\d.]+/.exec(w)[0]).join(';'));
    assert.deepEqual((await check(fixed.p)).warnings, []);
  });

  test('the start and the end of the video are judged like cuts', async () => {
    const p = await project(['say.mp4'], 'add say 0.7-2.4');
    const r = await check(p);
    assert.equal(r.lines[0], 'no cuts, 2 warnings');
    assert.match(r.warnings[0], /^0\.00 c1 starts inside sound.*trim c1 in=1\.0\d/);
    assert.match(r.warnings[1], /^1\.70 c1 ends inside sound.*trim c1 out=1\.9\d/);
    assert.deepEqual((await check(p, { when: '0.5-1' })).warnings, []);
    // Where the recording itself begins and ends there is nothing to cut into.
    const whole = await edit(p.dir, 'clear; add say 0-1.5 1.5-end');
    assert.deepEqual((await check(whole.p)).warnings, []);
  });

  test('cuts in a recording that never gets quiet are not called fine', async () => {
    const p = await project(['ugultu.mp4'], 'add ugultu 0.5-1 1.5-2.5');
    const note = /^note: the sound of "ugultu" never gets quiet, so kurgu cannot tell whether a cut in it falls inside a word$/m;
    assert.match((await check(p)).lines.join('\n'), note);
    const muted = await edit(p.dir, 'mute all');
    assert.doesNotMatch((await check(muted.p)).lines.join('\n'), note);
    const whole = await edit(p.dir, 'clear; add ugultu');
    assert.doesNotMatch((await check(whole.p)).lines.join('\n'), note);
  });

  test('a clip that outlasts its source is named wherever the timeline is shown', async () => {
    const dir = tempDir();
    const file = join(dir, 'cekim.mp4');
    copyFileSync(media('say.mp4'), file);
    await ingestFile(dir, file);
    await edit(dir, 'add cekim 0-1 0.5-5 4-5');
    copyFileSync(media('sessiz.mp4'), file);
    await ingestFile(dir, file);
    const p = openProject(dir);
    assert.match(formatShow(p).join('\n'), /^c2 .*\(runs past the end of cekim\)\nc3 .*\(past the end of cekim\)$/m);
    const { warnings } = await check(await edit(dir, 'rm c3').then((r) => r.p));
    assert.deepEqual(warnings, ['c2 runs 2.00s past the end of "cekim", where the picture stands still and the sound stops; trim c2 out=3.00']);
  });

  test('titles drawn over each other are reported', async () => {
    const p = await project(['sessiz.mp4'], `add sessiz; text 'bir' 0-2; text 'iki' 1-3; text 'üç' 1-3 pos=top; text 'dört' 2-3 pos=top`);
    assert.deepEqual((await check(p)).warnings, ['t1 and t2 are drawn over each other at 1.00-2.00', 't3 and t4 are drawn over each other at 2.00-3.00']);
  });

  test('silent, muted and constantly loud sources raise no false alarm', async () => {
    const p = await project(['say.mp4', 'sessiz.mp4', 'muzik.mp3'], 'add say 0-1.5 3.5-5.5; add sessiz 0-1; add say 0-0.5; mute c4; music muzik');
    assert.deepEqual((await check(p)).warnings, []);
  });

  test('the picture shows two frames before and two after each cut', async () => {
    const p = await project(['say.mp4'], 'add say 0-1 3-4 5-6; split 0.5');
    const r = await check(p);
    assert.equal(r.files.length, 1);
    const { cw, ch, cols, bar } = r.layout;
    const [s] = probeJson(r.files[0], '-show_entries', 'stream=width,height').streams;
    assert.deepEqual([s.width, s.height], [r.layout.W, r.layout.H]);
    const shown = seq(0, 8).map((k) => frameIds(r.files[0], { vf: `crop=${cw - 8}:${ch}:${4 + (k % cols) * (cw + 4) + 8}:${4 + Math.floor(k / cols) * (ch + bar + 4) + bar}` })[0]);
    assert.deepEqual(shown, [28, 29, 90, 91, 118, 119, 150, 151]);
  });

  test('a fade is shown from its first to its last moment, and what stands still in it is told', async () => {
    const p = await project(['dikine.mp4', 'sahne.mp4'], 'add dikine 0.5-1.5 3.5-4.5 5.5-6; fade c2 0.5 wipeleft; mute all');
    oneScene(p.dir, 'dikine');
    const r = await check(p);
    assert.match(r.lines[0], /^2 cuts \(1 fade\), no warnings$/);
    const { cw, ch, cols, bar } = r.layout;
    const edge = (k, x) => frameIds(r.files[0], { axis: 'y', vf: `crop=8:${ch}:${4 + (k % cols) * (cw + 4) + x}:${4 + Math.floor(k / cols) * (ch + bar + 4) + bar}` })[0];
    // The clip that goes on the left, the one that comes on the right; then the plain cut.
    assert.deepEqual([0, 1, 2, 3].map((k) => [edge(k, 8), edge(k, cw - 10)]), [[37, 37], [43, 103], [48, 108], [113, 113]]);
    assert.deepEqual([4, 5, 6, 7].map((k) => edge(k, 8)), [133, 134, 165, 166]);
    assert.match(r.lines.at(-1), /blue lines = a fade begins and ends/);
    const q = await edit(p.dir, 'clear; add sahne 0.5-1 1.2-2; fade c5 0.8');
    assert.match((await check(q.p)).lines.join('\n'), /^note: c4 stands still for the last 0\.40s of the fade to c5: its scene ends there$/m);
    assert.match((await look(q.p, { target: 'tl', when: '0.5' })).lines.join('\n'), /at 0\.50/);
  });

  test('very short clips, late texts and lost sources are reported', async () => {
    const p = await project(['sessiz.mp4'], `add sessiz 0-1 2-2.1; text 'geç' 0.5-3; text 'dışarıda' 5-6`);
    const text = (await check(p)).warnings.join('\n');
    assert.match(text, /c2 is only 0\.10s/);
    assert.match(text, /t1 runs past the end/);
    assert.match(text, /t2 never shows/);
  });

  test('many cuts are paged, a range narrows them, no cuts is fine', async () => {
    const many = Array.from({ length: 40 }, (_, i) => `${((i * 7) % 28) / 10}+0.1`).join(' ');
    const p = await project(['sessiz.mp4'], `add sessiz ${many}`);
    const r = await check(p);
    assert.equal(r.files.length, 2);
    assert.match(r.lines.join('\n'), /15 more cuts.*check /);
    // One cut on the last page is drawn no larger than those before it.
    const s = await project(['sessiz.mp4'], `add sessiz ${many.split(' ').slice(0, 14).join(' ')}`);
    const [first, second] = (await check(s)).files.map((f) => probeJson(f, '-show_entries', 'stream=width,height').streams[0]);
    assert.ok(second.width * second.height * 6 < first.width * first.height, `${second.width}x${second.height} after ${first.width}x${first.height}`);
    const part = await check(p, { when: '1-1.5' });
    assert.ok(part.count <= 5 && part.count >= 3 && part.files.length === 1);
    const q = await project(['sessiz.mp4'], 'add sessiz 0-2; split 1');
    const none = await check(q);
    assert.deepEqual([none.files, none.warnings], [[], []]);
    assert.match(none.lines[0], /no cuts/);
  });
});
