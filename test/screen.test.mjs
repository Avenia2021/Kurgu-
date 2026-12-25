// Two or more pictures side by side, and someone in front of a green wall put somewhere else.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { parseOps } from '../src/ops.mjs';
import { panel } from '../src/over.mjs';
import { readProject } from '../src/project.mjs';
import { renderFinal, renderPreview } from '../src/render.mjs';
import { colours, ff, tempDir } from './helpers.mjs';

const one = (s) => { const [{ raw, ...rest }] = parseOps(s); return rest; };
// A video of three upright stripes, or of a disc before a wall.
const stripes = (cols, o) => ff(['-f', 'lavfi', '-i', `color=c=${cols[0]}:s=600x360:r=30:d=4`, '-vf', `drawbox=x=200:w=200:h=360:t=fill:color=${cols[1]},drawbox=x=400:w=200:h=360:t=fill:color=${cols[2]}`, '-pix_fmt', 'yuv420p', '-crf', '12', o]);
const disc = (o) => ff(['-f', 'lavfi', '-i', 'color=c=0x2f9a4a:s=640x360:r=30:d=4', '-vf', "format=gbrp,geq=r='if(lt(hypot(X-320\\,Y-180)\\,90)\\,220\\,r(X\\,Y)+8*sin(X/40))':g='if(lt(hypot(X-320\\,Y-180)\\,90)\\,60\\,g(X\\,Y)+12*sin(X/40))':b='if(lt(hypot(X-320\\,Y-180)\\,90)\\,50\\,b(X\\,Y)+8*sin(X/40))'", '-pix_fmt', 'yuv420p', '-crf', '14', o]);
async function begun(files, ops) {
  const dir = tempDir();
  for (const [name, make] of Object.entries(files)) { make(join(dir, name)); await ingestFile(dir, join(dir, name)); }
  if (ops) await edit(dir, ops);
  return dir;
}
const both = async (dir) => [await renderPreview(await readProject(dir)), await renderFinal(await readProject(dir))].map(({ file }) => file);
const at = (file, W, H, frame) => { const px = colours(file, W, H, `trim=start_frame=${frame},setpts=PTS-STARTPTS`); return (x, y) => px[y * W + x]; };
const isA = (c, [r, g, b], by = 40) => Math.abs(c[0] - r) < by && Math.abs(c[1] - g) < by && Math.abs(c[2] - b) < by;
const [RED, LIME, BLUE, WHITE, BLACK] = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 255], [0, 0, 0]];

describe('parts of the frame', () => {
  test('lie side by side in a wide video, above each other in a high one, four in the corners', () => {
    const W = { w: 1920, h: 1080 };
    const [a, b] = [panel('1/2', W), panel('2/2', W)];
    assert.ok(a.x === 0 && a.y === 0 && a.h === 1080 && b.x + b.w === 1920 && a.w === b.w && b.x - a.w > 0 && b.x - a.w < 20, JSON.stringify([a, b]));
    const [c, d] = [panel('1/2', { w: 1080, h: 1920 }), panel('2/2', { w: 1080, h: 1920 })];
    assert.ok(c.w === 1080 && c.y === 0 && d.y + d.h === 1920 && c.h === d.h);
    assert.deepEqual([1, 2, 3, 4].map((k) => { const p = panel(`${k}/4`, W); return [p.x > 0, p.y > 0]; }), [[false, false], [true, false], [false, true], [true, true]]);
    for (const n of [2, 3, 4, 6, 9]) for (let k = 1; k <= n; k++) assert.ok(Object.values(panel(`${k}/${n}`, W)).every((v) => v % 2 === 0));
  });
  test('in the language', () => {
    assert.equal(one('over kamera 3-7 at=2 part=2/2').set.part, '2/2');
    assert.deepEqual([one('fit c1 part=1/2 x=30%')].map(({ part, x }) => [part, x])[0], ['1/2', '30%']);
    assert.equal(one('fit c1 part=off').part, 0);
    for (const wrong of ['over k part=3/2', 'over k part=0/2', 'over k part=1/5', 'fit c1 part=left']) assert.throws(() => parseOps(wrong), /1\/2/, wrong);
  });
});

describe('a split screen', () => {
  test('shows the middle of each, or what is asked for, in the preview as in the final, and the sound of the clip', async () => {
    const dir = await begun({ 'a.mp4': (o) => stripes(['red', 'white', 'red'], o), 'b.mp4': (o) => stripes(['blue', 'lime', 'white'], o) }, 'canvas 640x360 fps=30; add a 0-3; fit c1 part=1/2; over b 0-1 at=1 part=2/2; over b 1-2 at=2 part=2/2 x=10%');
    for (const file of await both(dir)) {
      const [alone, two, moved] = [10, 45, 75].map((f) => at(file, 64, 36, f));
      assert.ok(isA(alone(16, 18), WHITE) && isA(alone(48, 18), BLACK), `${alone(16, 18)} ${alone(48, 18)}`);
      assert.ok(isA(two(16, 18), WHITE) && isA(two(48, 18), LIME), `${two(16, 18)} ${two(48, 18)}`);
      // Of a picture of 600 the part shows 317, so it takes in some of the stripe on either side.
      assert.ok(isA(two(2, 18), RED) && isA(two(34, 18), BLUE), `${two(2, 18)} ${two(34, 18)}`);
      assert.ok(isA(moved(36, 18), BLUE), `${moved(36, 18)}`);
    }
    await edit(dir, 'fit c1 part=off');
    const whole = at((await both(dir))[1], 64, 36, 10);
    assert.ok(isA(whole(2, 18), RED) && isA(whole(32, 18), WHITE) && isA(whole(61, 18), RED));
  });
});

describe('parts of a picture as wide as the frame', () => {
  const wide = (cols, o) => ff(['-f', 'lavfi', '-i', `color=c=${cols[0]}:s=640x360:r=30:d=4`, '-vf', `drawbox=x=320:w=320:h=360:t=fill:color=${cols[1]}`, '-pix_fmt', 'yuv420p', o]);
  test('are seen in the preview, too, and two pieces of one recording stay apart', async () => {
    const dir = await begun({ 'a.mp4': (o) => wide(['red', 'blue'], o) }, 'canvas 640x360 fps=30; add a 0-3; split 1; split 2; fit c1 part=1/2 x=0%; fit c2 part=2/2 x=0%');
    for (const file of await both(dir)) {
      const [left, right, whole] = [15, 45, 75].map((f) => at(file, 64, 36, f));
      assert.ok(isA(left(10, 18), RED) && isA(left(50, 18), BLACK), `${left(10, 18)} ${left(50, 18)}`);
      assert.ok(isA(right(10, 18), BLACK) && isA(right(50, 18), RED), `${right(10, 18)} ${right(50, 18)}`);
      assert.ok(isA(whole(10, 18), RED) && isA(whole(50, 18), BLUE), `${whole(10, 18)} ${whole(50, 18)}`);
    }
  });
  test('go away again where the whole picture is shown otherwise; see-through ones keep theirs', async () => {
    const dir = await begun({ 'a.mp4': (o) => wide(['red', 'blue'], o), 'logo.png': (o) => ff(['-f', 'lavfi', '-i', 'color=c=lime:s=200x200', '-vf', 'format=rgba,pad=400:400:100:100:color=black@0', '-frames:v', '1', o]) },
      'canvas 640x360 fps=30 fit=contain; add a 0-3; fit c1 part=1/2 x=30%; over a 0-1 part=2/2 x=70%; over logo 0-2 part=2/2');
    await edit(dir, 'fit c1 part=off; setover o1 part=off; setover o2 opacity=80');
    const { clips: [c], overs: [o, logo] } = (await readProject(dir)).state;
    assert.deepEqual([c.part, c.x ?? 0, o.part, o.x ?? 0, logo.part, logo.pos], [undefined, 0, undefined, 0, '2/2', undefined]);
    await edit(dir, 'setover o2 part=off');
    assert.equal((await readProject(dir)).state.overs[1].pos, 'center');
    await assert.rejects(edit(dir, 'setover o2 key=green'), /has see-through parts already/);
  });
});

describe('a green wall', () => {
  test('is taken away behind a person, whatever green it is exactly, and what is before it stays', async () => {
    const dir = await begun({ 'kisi.mp4': disc, 'yer.mp4': (o) => stripes(['blue', 'white', 'blue'], o) }, 'canvas 640x360 fps=30; add yer 0-3');
    const { lines } = await edit(dir, 'over kisi 0-2 at=0.5 key=green');
    assert.match(lines.join('\n'), /key/);
    const [o] = (await readProject(dir)).state.overs;
    assert.match(o.key, /^#[0-9a-f]{6}:\d+$/);
    for (const file of await both(dir)) {
      const [before, with_] = [5, 40].map((f) => at(file, 64, 36, f));
      assert.ok(isA(before(32, 18), WHITE));
      assert.ok(isA(with_(32, 18), [220, 60, 50]), `${with_(32, 18)}`);
      for (const [x, y] of [[3, 3], [60, 33], [3, 33], [18, 18]]) assert.ok(isA(with_(x, y), BLUE), `${x},${y}: ${with_(x, y)}`);
      assert.ok(isA(with_(32, 3), WHITE), `${with_(32, 3)}`);
    }
    // Its film can be held still, but what is done to a whole picture would show the wall that is gone.
    await edit(dir, 'steady o1; steady o1 off');
    await edit(dir, 'setover o1 key=off; color o1 blur=60');
    await assert.rejects(edit(dir, 'setover o1 key=green'), /blur.*color o1 blur=0/);
    await edit(dir, 'color o1 blur=0');
    const wall = at((await both(dir))[1], 64, 36, 40)(3, 3);
    assert.ok(wall[1] > wall[0] + 50 && wall[1] > wall[2] + 40, `${wall}`);
  });
  test('where there is none it is told', async () => {
    const dir = await begun({ 'a.mp4': (o) => stripes(['red', 'white', 'red'], o) }, 'add a 0-3');
    await assert.rejects(edit(dir, 'over a 0-1 key=green'), /no green/);
    assert.throws(() => parseOps('over a 0-1 key=red'), /green, blue/);
  });
});
