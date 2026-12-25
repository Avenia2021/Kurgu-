// What is made of footage, in the rest of the program: when its recording changes or is gone, held still, with
// hidden places, in HDR, from cameras that take many pictures a second.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inTurkish } from '../src/app/turkish.mjs';
import { check } from '../src/check.mjs';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { isLost, overruns, readProject, sourcePath } from '../src/project.mjs';
import { renderFinal, renderPreview } from '../src/render.mjs';
import { repeats } from '../src/repeats.mjs';
import { ingestWords } from '../src/speech.mjs';
import { colours, ff, frameIds, media, oneScene, probeJson, tempDir } from './helpers.mjs';

async function begun(files, ops) {
  const dir = tempDir(files);
  for (const f of files) await ingestFile(dir, join(dir, f));
  oneScene(dir, ...files.map((f) => f.split('.')[0]));
  if (ops) await edit(dir, ops);
  return dir;
}
const said = async (dir, ops) => (await edit(dir, ops)).lines.join('\n');
const clips = async (dir) => (await readProject(dir)).state.clips;

describe('footage of footage', () => {
  test('of cameras that take many pictures a second, to the very end of the file', async () => {
    for (const [rate, n, op] of [['60000/1001', 303, 'reverse c1'], ['60', 301, 'ramp c1 1 2'], ['240', 1206, 'reverse c1']]) {
      const dir = tempDir();
      const file = join(dir, 'hizli.mp4');
      ff(['-f', 'lavfi', '-i', `testsrc2=s=160x90:r=${rate}:d=20`, '-frames:v', String(n), '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', file]);
      await ingestFile(dir, file);
      await edit(dir, 'canvas 160x90 fps=30; add hizli 4-5');
      await edit(dir, op);
      const { file: film } = await renderFinal(await readProject(dir));
      const [c] = await clips(dir);
      const { streams: [s] } = probeJson(film, '-select_streams', 'v', '-count_frames', '-show_streams');
      assert.equal(Number(s.nb_read_frames), c.out - c.in, `${rate} ${n} ${op}`);
    }
  });

  test('a frozen moment of an HDR recording keeps its colours', async () => {
    const dir = tempDir();
    ff(['-f', 'lavfi', '-i', 'gradients=s=320x180:r=30:d=2:c0=0xd03020:c1=0x20b060:c2=0x3050e0:c3=0xe0d0a0:nb_colors=4:speed=0.00001:seed=5', '-vf', 'format=yuv420p10le,setparams=color_primaries=bt2020:color_trc=arib-std-b67:colorspace=bt2020nc:range=tv',
      '-c:v', 'libx265', '-preset', 'ultrafast', '-x265-params', 'log-level=none:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc', join(dir, 'hdr.mp4')]);
    await ingestFile(dir, join(dir, 'hdr.mp4'));
    await edit(dir, 'add hdr 0-2');
    await edit(dir, 'freeze 1 for=0.5');
    const { file } = await renderFinal(await readProject(dir));
    const [film, still] = [25, 35].map((t) => colours(file, 16, 9, `trim=start_frame=${t},setpts=PTS-STARTPTS`));
    film.forEach((c, i) => c.forEach((v, k) => assert.ok(Math.abs(v - still[i][k]) <= 6, `${c} became ${still[i]}`)));
  });

  test('a shorter file in the place of its recording is told, and one that cannot take it is refused', async () => {
    const dir = await begun(['say.mp4'], 'add say 3.5-5');
    await edit(dir, 'reverse c1');
    assert.equal((await readProject(dir)).sources.say_back.audio, true);
    ff(['-i', media('say.mp4'), '-t', '3', '-an', '-c:v', 'copy', join(dir, 'kisa.mp4')]);
    rmSync(join(dir, 'say.mp4'));
    renameSync(join(dir, 'kisa.mp4'), join(dir, 'say.mp4'));
    await ingestFile(dir, join(dir, 'say.mp4'));
    const p = await readProject(dir);
    assert.equal(p.sources.say_back.audio, false);
    assert.match(overruns(p).join('\n'), /^c1 shows 3\.50-5\.00 of "say" backwards, and "say" is only 3\.00s long now/m);
    assert.match((await check(p)).lines.join('\n'), /c1 shows 3\.50-5\.00 of "say"/);
    ff(['-f', 'lavfi', '-i', 'color=red:s=64x64', '-frames:v', '1', join(dir, 'resim.png')]);
    rmSync(join(dir, 'say.mp4'));
    await assert.rejects(ingestFile(dir, join(dir, 'resim.png'), { id: 'say' }), /resim\.png is no video, and c1 is made of "say"/);
  });

  test('without its recording it plays on, and the message names that and nothing from the cache', async () => {
    const dir = await begun(['say.mp4'], 'add say 0-2');
    await edit(dir, 'reverse c1');
    rmSync(join(dir, 'say.mp4'));
    const p = await readProject(dir);
    assert.equal(isLost(p, 'say_back'), false);
    assert.deepEqual([...new Set(frameIds((await renderFinal(p)).file))].slice(0, 3), [59, 58, 57]);
    rmSync(sourcePath(p, 'say_back'));
    assert.equal(isLost(p, 'say_back'), true);
    const { message } = await renderFinal(await readProject(dir), { force: true }).then(() => ({ message: 'it was made' }), (e) => e);
    assert.match(message, /the source file of "say" is missing: .*say\.mp4/);
    assert.match(inTurkish(new Error(message)), /^Dosya yerinde değil: .*say\.mp4/);
  });

  test('is no file of the user: neither read in nor given words', async () => {
    const dir = await begun(['say.mp4'], 'add say 0-2');
    await edit(dir, 'reverse c1');
    const p = await readProject(dir);
    await assert.rejects(ingestFile(dir, sourcePath(p, 'say_back')), /kurgu made .* itself/);
    assert.ok((await readProject(dir)).sources.say_back.made);
    writeFileSync(join(dir, 'x.srt'), '1\n00:00:00,000 --> 00:00:01,000\nMerhaba\n');
    await assert.rejects(async () => ingestWords(dir, join(dir, 'x.srt'), { id: 'say_back' }), /"say"/);
  });

  test('what repeats finds is not its own effect', async () => {
    const dir = await begun(['say.mp4'], 'add say 0-5');
    const plain = (await repeats(await readProject(dir), { names: ['tl'] })).lines.join('\n');
    await edit(dir, 'freeze 2.5');
    await edit(dir, 'ramp 0.5-1.5 1 0.5 1');
    const now = (await repeats(await readProject(dir), { names: ['tl'] })).lines.join('\n');
    assert.equal(now.match(/show the same view/g)?.length ?? 0, plain.match(/show the same view/g)?.length ?? 0, now);
  });
});

describe('held still beside a frozen moment', () => {
  const zooms = async (dir) => (await clips(dir)).map((c) => c.steady?.zoom);
  test('all parts of the recording keep one size, whatever comes first', async () => {
    const dir = await begun(['titrek.mp4'], 'add titrek');
    await edit(dir, 'freeze 1 for=0.5');
    await edit(dir, 'steady all 10');
    const [a, b, c] = await zooms(dir);
    assert.ok(a > 1 && a === b && b === c, `${[a, b, c]}`);
    await edit(dir, 'fit c1 c3 straighten=3');
    const [d, e, f] = await zooms(dir);
    assert.ok(d > 1 && d === e && e === f, `${[d, e, f]}`);
    assert.match(await said(dir, 'fit all flip=h'), /steady/);
    const [, still] = await clips(dir);
    assert.ok(still.steady.at);
  });

  test('a hidden place lies on the same thing in all of them', async () => {
    const dir = await begun(['titrek.mp4'], 'add titrek; steady c1 10');
    await edit(dir, 'freeze 1 for=0.5');
    // The frame before the frozen one is the last of c1; its next is the one that was frozen.
    await edit(dir, 'area c2 50%,50% 10%,10% blur=50; area c3 50%,50% 10%,10% at=1.5 blur=50');
    const [, still, next] = await clips(dir);
    const [a, b] = [still, next].map((c) => c.areas[0]);
    const [p, q] = [a, b].map((x) => JSON.stringify(x).match(/[\d.]+%?/g).map(parseFloat));
    p.slice(0, 2).forEach((v, i) => assert.ok(Math.abs(v - q[i]) < 0.02, `${JSON.stringify(a)} ${JSON.stringify(b)}`));
  });

  test('in slow motion backwards the camera is followed picture by picture', async () => {
    const dir = tempDir();
    ff(['-i', media('titrek.mp4'), '-vf', 'fps=60', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '12', join(dir, 'el.mp4')]);
    await ingestFile(dir, join(dir, 'el.mp4'));
    await edit(dir, 'canvas 800x450 fps=30; add el');
    await edit(dir, 'reverse c1');
    const text = await said(dir, 'speed c1 0.5');
    assert.doesNotMatch(text, /every picture shows/);
  });
});

test('a moment is frozen under a picture that hides it: that is told', async () => {
  const dir = await begun(['say.mp4', 'sessiz.mp4'], 'add say 0-4; over sessiz 0-2 at=1');
  assert.match(await said(dir, 'freeze 2'), /o1 hides it/);
});

test('what cannot be made is told in Turkish', () => {
  for (const message of ['c2 shows a photo, which looks the same backwards', 'c1 shows a photo, which stands still; to show it longer: trim c1 out+=2', 'making it gave 12 pictures instead of 30', 'c1 would last 700s; a ramp may last 600s, so take a shorter part, e.g. ramp <from-to> 1 0.1'])
    assert.doesNotMatch(inTurkish(new Error(message)), /photo|pictures|making|would last/, message);
});
