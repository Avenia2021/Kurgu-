// A spot taken out of a photo or a film: covered with what goes on beside it.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { patchFor } from '../src/heal.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { parseOps } from '../src/ops.mjs';
import { readProject } from '../src/project.mjs';
import { renderFinal, renderPreview } from '../src/render.mjs';
import { savePhotos } from '../src/save.mjs';
import { colours, ff, tempDir } from './helpers.mjs';

const one = (s) => { const [{ raw, ...rest }] = parseOps(s); return rest; };
// A picture made by a rule: what colour is at x, y.
const picture = (w, h, rule) => { const data = Buffer.alloc(w * h * 3); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rule(x, y).forEach((v, c) => { data[3 * (y * w + x) + c] = Math.max(0, Math.min(255, v)); }); return { w, h, data }; };
const most = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));

test('in the language', () => {
  assert.deepEqual([one('area foto 50%,50% 4%,4% heal').heal, one('area foto 50%,50% 4%,4% heal=30%,20%').set.heal, one('area foto#1 heal=off').set.heal], [true, '30%,20%', 0]);
  assert.throws(() => parseOps('area foto 50%,50% 4%,4% heal=viel'), /heal is written alone/);
  assert.throws(() => parseOps('area foto 50%,50% 4%,4% heal=130%,4%'), /outside the picture/);
});

describe('what covers a spot', () => {
  const spot = { x: 100, y: 60, rw: 8, rh: 8, all: 1.2 };
  const dark = (x, y, cx, cy, r) => Math.hypot(x - cx, y - cy) < r;
  test('lies beside it, is no other spot, and is made as light as the place', () => {
    const p = picture(200, 120, (x, y) => (dark(x, y, 100, 60, 7) || dark(x, y, 125, 60, 7) || dark(x, y, 100, 86, 7) ? [20, 10, 10] : [60 + x / 2, 120, 150 - y / 2]));
    const { x, y, add } = patchFor(p, spot);
    assert.ok(Math.abs(x - 100) >= 17 || Math.abs(y - 60) >= 17, `${x},${y}`);
    for (const [sx, sy] of [[100, 60], [125, 60], [100, 86]]) assert.ok(Math.hypot(x - sx, y - sy) > 15, `${x},${y} touches the spot at ${sx},${sy}`);
    assert.ok(Math.abs(add[0] - (100 - x) / 2) <= 1 && add[1] === 0 && Math.abs(add[2] + (60 - y) / 2) <= 1, `${x},${y} ${add}`);
  });
  test('on a line it comes from the same line', () => {
    const p = picture(200, 120, (x, y) => (dark(x, y, 100, 60, 7) ? [200, 0, 0] : y < 57 + x / 20 ? [120, 160, 220] : [40, 90, 40]));
    const { x, y } = patchFor(p, spot);
    assert.ok(Math.abs((y - 60) - (x - 100) / 20) <= 1.5, `${x},${y}`);
  });
  test('at the edge of the picture it is found within; where there is no room there is none', () => {
    const p = picture(200, 120, () => [90, 90, 90]);
    const { x, y } = patchFor(p, { ...spot, x: 3, y: 2 });
    assert.ok(x > 9 && y > 9 && x < 191 && y < 111);
    assert.equal(patchFor(p, { x: 100, y: 60, rw: 70, rh: 50, all: 1.2 }), null);
  });
});

describe('in pictures', { concurrency: 2 }, () => {
  const [W, H] = [128, 72];
  const at = (file, t = 0) => { const px = colours(file, W, H, `trim=start=${t},setpts=PTS-STARTPTS`); return (x, y) => px[Math.floor((y / 100) * H) * W + Math.floor((x / 100) * W)]; };
  const GROUND = 'gradients=s=1280x720:c0=0x506070:c1=0xb0a090:x0=0:y0=0:x1=1280:y1=720';
  const disc = (x, y, r) => `drawbox=x=${x - r}:y=${y - r}:w=${2 * r}:h=${2 * r}:t=fill:color=0x801010`;

  test('a spot is gone from the saved photo, whatever way it was turned, and nothing else has changed', async () => {
    const dir = tempDir();
    // The ground comes out another way each time it is made, so the spots are put on the one that is compared with.
    ff(['-f', 'lavfi', '-i', GROUND, '-frames:v', '1', '-pix_fmt', 'rgb24', join(dir, 'temiz.png')]);
    ff(['-i', join(dir, 'temiz.png'), '-vf', `format=gbrp,${disc(768, 288, 12)},${disc(200, 600, 12)}`, '-frames:v', '1', '-pix_fmt', 'rgb24', join(dir, 'foto.png')]);
    await ingestFile(dir, join(dir, 'foto.png'));
    const { lines } = await edit(dir, 'area foto 60%,40% 3%,5% heal; photo foto flip=h');
    assert.match(lines[0], /^area foto#1 oval 60%,40% 3%,5% heal=\d+(\.\d+)?%,\d+(\.\d+)?%/);
    const [{ file }] = (await savePhotos(await readProject(dir), ['foto'], {})).saved;
    const [was, now, clean] = [at(join(dir, 'foto.png')), at(file), at(join(dir, 'temiz.png'))];
    assert.ok(most(was(60, 40), clean(60, 40)) > 40);
    for (const [x, y] of [[60, 40], [59.3, 39], [60.8, 41.2], [61.8, 40], [58, 40], [20, 20], [90, 70]]) assert.ok(most(now(100 - x - 0.01, y), clean(x, y)) <= 7, `${x},${y}: ${now(100 - x - 0.01, y)} not ${clean(x, y)}`);
    assert.ok(most(now(100 - 15.6, 83.3), clean(15.6, 83.3)) > 40, 'the other spot is still there');
    // It can be read again, and taken back.
    const [a] = (await readProject(dir)).state.photos.foto.areas;
    assert.match(a.heal, /^[\d.]+%,[\d.]+%:-?\d+,-?\d+,-?\d+$/);
    await assert.rejects(edit(dir, 'area foto 50%,50% 90%,90% heal'), /not enough picture around/);
    await assert.rejects(edit(dir, 'area foto 50%,50% 5%,5% outside heal'), /outside/);
    await edit(dir, 'area foto#1 25%,70%');
    assert.notEqual((await readProject(dir)).state.photos.foto.areas[0].heal, a.heal);
  });

  test('in a film it goes along with the spot, in the preview as in the final', async () => {
    const dir = tempDir();
    ff(['-f', 'lavfi', '-i', `${GROUND}:r=30:d=2:speed=0.00001`, '-f', 'lavfi', '-i', 'color=0x801010:s=30x30:r=30:d=2', '-filter_complex', '[0][1]overlay=x=300+4*n:y=345,format=yuv420p', '-c:v', 'libx264', '-crf', '12', join(dir, 'film.mp4')]);
    await ingestFile(dir, join(dir, 'film.mp4'));
    await edit(dir, 'canvas 1280x720 fps=30; add film 0-2');
    const clean = at((await renderFinal(await readProject(dir))).file, 1);
    await edit(dir, 'area c1 34%,50% 4%,7% at=1 follow heal');
    for (const { file } of [await renderPreview(await readProject(dir)), await renderFinal(await readProject(dir))]) for (const t of [0.2, 1, 1.8]) {
      const x = (100 * (315 + 4 * Math.round(30 * t))) / 1280;
      const seen = at(file, t);
      // The ground gets lighter from left to right, and this lies between what is on both sides.
      const [left, here, right] = [x - 6, x, x + 6].map((v) => seen(v, 50));
      here.forEach((v, c) => assert.ok(v >= Math.min(left[c], right[c]) - 8 && v <= Math.max(left[c], right[c]) + 8, `${t}: ${left} | ${here} | ${right}`));
    }
    assert.ok(clean(34, 50)[0] > clean(34, 50)[1] + 60);
    // A moment that stands still keeps what covers it at the same distance.
    const placed = ({ at: a, heal }) => [a, heal.split(':')[0]].map((v) => v.split(',').map(parseFloat));
    await edit(dir, 'freeze 1.8 for=1');
    const [moving, still] = (await readProject(dir)).state.clips.map((c) => placed(c.areas[0]));
    assert.ok(Math.abs(still[0][0] - moving[0][0]) > 4, `${still} ${moving}`);
    for (const i of [0, 1]) assert.ok(Math.abs((still[1][i] - still[0][i]) - (moving[1][i] - moving[0][i])) < 0.5, `${still} ${moving}`);
  });

  test('a photo that is changed afterwards: what covers a spot in its clips goes along', async () => {
    const dir = tempDir();
    ff(['-f', 'lavfi', '-i', 'gradients=s=1200x800:c0=0x904020:c1=0xe0b080:x0=0:y0=0:x1=1200:y1=800', '-vf', `format=gbrp,${disc(720, 320, 20)}`, '-frames:v', '1', '-pix_fmt', 'rgb24', join(dir, 'foto.png')]);
    await ingestFile(dir, join(dir, 'foto.png'));
    await edit(dir, 'canvas 1200x800 fps=30; add foto 0-1; area c1 60%,40% 5%,7% heal=25%,20%');
    const heal = async () => (await readProject(dir)).state.clips[0].areas[0].heal;
    const was = await heal();
    // It has to be looked at for that, even when the small copy is no longer there.
    rmSync(join(dir, '.kurgu', 'src', 'foto'), { recursive: true });
    await edit(dir, 'photo foto look=bw');
    assert.equal((await heal()).split(':')[0], was.split(':')[0]);
    const seen = at((await renderFinal(await readProject(dir))).file);
    for (const [x, y] of [[60, 40], [59, 41]]) { const c = seen(x, y); assert.ok(Math.max(...c) - Math.min(...c) <= 6 && most(c, seen(65, 40)) < 20, `${c} ${seen(65, 40)}`); }
    // What covered it is cut away: another part takes its place. So does the spot itself: nothing is left to do.
    await edit(dir, 'photo foto crop=50%,0%,50%,100%');
    const [x] = (await heal()).split(',').map(parseFloat);
    assert.ok(x >= 0 && x <= 100, `${x}`);
    await edit(dir, 'photo foto crop=0%,0%,30%,100%');
    await edit(dir, 'photo foto crop=off');
    assert.ok(most(at((await renderFinal(await readProject(dir))).file)(60, 40), seen(65, 40)) < 20);
  });

  test('on a logo that is there to the end', async () => {
    const dir = tempDir(['say.mp4']);
    await ingestFile(dir, join(dir, 'say.mp4'));
    ff(['-f', 'lavfi', '-i', 'color=c=0x808080:s=400x400', '-frames:v', '1', join(dir, 'foto.png')]);
    await ingestFile(dir, join(dir, 'foto.png'));
    await edit(dir, 'add say 0-2; over foto pos=topright size=40%; area o1 78%,20% 4%,6% heal; area o1 70%,20% 4%,6% light=20');
    const { overs: [o] } = (await readProject(dir)).state;
    assert.deepEqual([o.areas.length, o.end], [2, Infinity]);
  });
});
