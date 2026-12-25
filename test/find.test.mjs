import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { find } from '../src/find.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { readProject } from '../src/project.mjs';
import { film } from './camera.mjs';
import { ff, tempDir } from './helpers.mjs';

// Two films: three places in one, and in the other a new place and then the second of them once more, from a
// little further to the right and in another light.
async function project(photos = {}, ops) {
  const dir = tempDir();
  film(join(dir, 'gezi.mp4'), [{ seed: 1 }, { seed: 2, way: (t) => [t, 0] }, { seed: 3 }]);
  film(join(dir, 'drone.mp4'), [{ seed: 4, seconds: 3 }, { seed: 2, way: () => [3, 1], light: () => 0.75 }]);
  for (const [name, [from, at, vf]] of Object.entries(photos)) ff(['-ss', String(at), '-i', join(dir, `${from}.mp4`), '-vf', vf, '-frames:v', '1', join(dir, name)]);
  await ingestFile(dir, join(dir, 'gezi.mp4'));
  await Promise.all(['drone.mp4', ...Object.keys(photos)].map((f) => ingestFile(dir, join(dir, f))));
  if (ops) await edit(dir, ops);
  return readProject(dir);
}
const rows = (lines) => lines.filter((l) => /^ +\d+ /.test(l)).map((l) => { const [n, src, span, like] = l.trim().split(/ {2,}/); return { n: +n, src, span: span === '-' ? null : span.split('-').map(Number), like: +like }; });
const near = (span, a, b) => assert.ok(Math.abs(span[0] - a) <= 0.26 && Math.abs(span[1] - b) <= 0.26, `${span} is not ${a}-${b}`);

describe('find', { concurrency: 2 }, () => {
  test('the places a photo of the screen comes from, whatever lies around it', async () => {
    // Held upright: the film is a band in the middle, half as large and lighter, with bars and buttons around it.
    const p = await project({ 'ekran.png': ['gezi', 2.9, "scale=360:202,lutyuv=y='min(235,val*1.15+6)',pad=360:780:0:289:color=0x101014,drawbox=x=150:y=700:w=60:h=60:color=white:t=fill"] });
    const r = await find(p, { what: 'ekran' });
    const found = rows(r.lines);
    assert.deepEqual(found.map((x) => x.src), ['gezi', 'drone'], r.lines.join('\n'));
    near(found[0].span, 2, 4);
    near(found[1].span, 3, 5);
    assert.ok(found[0].like > found[1].like && found[1].like >= 60 && found[0].like <= 100);
    assert.match(r.lines[0], /^ekran, looked for in 2 files$/);
    assert.equal(r.lines.at(-2), r.file);
    assert.match(r.lines.at(-1), /^\d+x\d+ ~\d+ tokens \| what was looked for, then the most alike moment of each place; it goes by the view as a whole, not by things or faces in it$/);
    assert.equal(r.layout.cols * r.layout.rows >= 3, true);
  });

  test('a moment of a video: where else that is seen, there or only in the files that are named', async () => {
    const p = await project();
    const r = await find(p, { what: 'gezi', at: '2.5' });
    assert.match(r.lines[0], /^gezi at 2\.50, looked for in 2 files; it lies in gezi 2\.00-4\.00$/);
    const found = rows(r.lines);
    assert.deepEqual(found.map((x) => x.src), ['drone'], r.lines.join('\n'));
    near(found[0].span, 3, 5);
    const back = await find(p, { what: 'drone', at: '4', names: ['gezi'] });
    assert.match(back.lines[0], /^drone at 4\.00, looked for in gezi$/);
    near(rows(back.lines)[0].span, 2, 4);
  });

  test('a picture that shows only a part of it, and one that shows more', async () => {
    const p = await project({ 'yakin.png': ['gezi', 2.9, 'crop=iw*0.6:ih*0.6:iw*0.1:ih*0.3'], 'dar.png': ['gezi', 0.9, 'crop=ih*0.75:ih:iw*0.4:0'] });
    for (const [what, from, to] of [['yakin', 2, 4], ['dar', 0, 2]]) {
      const [first] = rows((await find(p, { what, names: ['gezi', 'drone'] })).lines);
      assert.equal(first?.src, 'gezi', what);
      near(first.span, from, to);
    }
    // The other way round: the film shows a part of the photo.
    const wide = tempDir();
    film(join(wide, 'yakin.mp4'), [{ seed: 5 }, { seed: 2 }], { args: [] });
    ff(['-ss', '3', '-i', join(wide, 'yakin.mp4'), '-frames:v', '1', join(wide, 'genis.png')]);
    ff(['-i', join(wide, 'yakin.mp4'), '-vf', 'crop=iw*0.7:ih*0.7:iw*0.2:ih*0.1', '-c:v', 'libx264', '-preset', 'ultrafast', join(wide, 'parca.mp4')]);
    for (const f of ['parca.mp4', 'genis.png']) await ingestFile(wide, join(wide, f));
    const [first] = rows((await find(await readProject(wide), { what: 'genis' })).lines);
    assert.equal(first?.src, 'parca');
    near(first.span, 2, 4);
  });

  test('photos are found, too, and a moment of the timeline is looked for as it was filmed', async () => {
    const p = await project({ 'kare.png': ['drone', 4.5, 'scale=iw/2:-2'] }, 'add drone 1-5; color c1 saturation=-100 light=40');
    const r = await find(p, { what: 'tl', at: '3.5' });
    assert.match(r.lines[0], /^the timeline at 3\.50, c1 with drone 4\.50, looked for in 3 files; it lies in drone 3\.00-5\.00$/);
    const found = rows(r.lines);
    assert.deepEqual(found.map((x) => x.src).sort(), ['gezi', 'kare'], r.lines.join('\n'));
    assert.equal(found[0].src, 'kare');
    assert.equal(found[0].span, null);
  });

  test('in the very last frames of a film, beside a short scene, and under what lies over the clips', async () => {
    const dir = tempDir();
    film(join(dir, 'son.mp4'), [{ seed: 5 }, { seed: 6, seconds: 0.1 }]); // the last three frames are another scene
    film(join(dir, 'flas.mp4'), [{ seed: 1 }, { seed: 7, seconds: 0.3 }, { seed: 3, seconds: 1 }]);
    ff(['-ss', '1', '-i', join(dir, 'son.mp4'), '-frames:v', '1', join(dir, 'aranan.png')]);
    for (const color of ['black', 'white']) ff(['-f', 'lavfi', '-i', `color=${color}:s=640x360`, '-frames:v', '1', join(dir, `${color}.png`)]);
    for (const f of ['son.mp4', 'flas.mp4', 'aranan.png', 'black.png', 'white.png']) await ingestFile(dir, join(dir, f));
    const p = await readProject(dir);
    const [first] = rows((await find(p, { what: 'aranan', names: ['son'] })).lines);
    assert.equal(first?.src, 'son');
    near(first.span, 0, 2);
    assert.match((await find(p, { what: 'son', at: '1', names: ['son', 'flas'] })).lines[0], /; it lies in son 0\.00-2\.\d\d$/);
    const inside = await find(p, { what: 'flas', at: '2.1', names: ['flas', 'son'] });
    assert.match(inside.lines[0], /; it lies in flas 2\.00-2\.30$/);
    assert.deepEqual(rows(inside.lines), []);
    const { p: tl } = await edit(dir, 'add son 0-2; over flas 0-1 at=0.5');
    assert.match((await find(tl, { what: 'tl', at: '1' })).lines[0], /^the timeline at 1\.00, o1 with flas 0\.50, /);
    // Black is not white.
    assert.deepEqual(rows((await find(p, { what: 'black', names: ['white'] })).lines), []);
  });

  test('when it is nowhere, the nearest is told and shown', async () => {
    const p = await project();
    const r = await find(p, { what: 'gezi', at: '5', names: ['drone'] });
    assert.deepEqual(rows(r.lines), []);
    assert.match(r.lines[1], /^nothing there shows this view; the nearest is drone \d\.\d\d, alike by \d+ of 100$/);
    assert.ok(r.file);
  });

  test('what cannot be looked for', async () => {
    const p = await project({ 'kare.png': ['drone', 4.5, 'scale=iw/2:-2'] });
    await assert.rejects(find(p, {}), /say what to look for: a photo, or a moment of a video, e\.g\. kurgu find kare, or kurgu find gezi 2\.0/);
    await assert.rejects(find(p, { what: 'gezi' }), /at which moment\? e\.g\. kurgu find gezi 3\.0/);
    await assert.rejects(find(p, { what: 'yok' }), /no source "yok" \(known: tl, gezi, drone, kare\)/);
    await assert.rejects(find(p, { what: 'kare', at: '2' }), /"kare" is a photo; leave out the moment/);
    await assert.rejects(find(p, { what: 'kare', names: ['kare'] }), /there is nothing to look in but the picture itself/);
    await assert.rejects(find(p, { what: 'gezi', at: '99' }), /past its end/);
    await assert.rejects(find(p, { what: 'tl', at: '1' }), /the timeline is empty/);
  });
});
