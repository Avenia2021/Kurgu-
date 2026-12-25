// How a picture that lies over the clips comes and goes, its corners, border and shadow, and how it mixes with what is below.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { formatShow } from '../src/format.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { covers } from '../src/over.mjs';
import { readProject } from '../src/project.mjs';
import { renderFinal, renderPreview } from '../src/render.mjs';
import { applyOps, emptyState, fromJson, toJson } from '../src/timeline.mjs';
import { ff, tempDir } from './helpers.mjs';

const SOURCES = { a: { kind: 'video', audio: false, dur: 20, w: 1920, h: 1080, fps: 30 }, b: { kind: 'video', audio: true, dur: 20, w: 1920, h: 1080, fps: 30 }, logo: { kind: 'image', audio: false, dur: 10, w: 400, h: 200, alpha: true } };
const ctx = { sourceIds: Object.keys(SOURCES), source: (id) => SOURCES[id] && { ...SOURCES[id], frames: (f) => SOURCES[id].dur * f }, nonsilent: () => [], checkFont() {}, checkLook() {} };
const start = applyOps({ ...emptyState(), canvas: { w: 1920, h: 1080, fps: 30, fit: 'cover' } }, 'add a', ctx).state;
const over = (ops) => applyOps(start, ops, ctx).state.overs[0];

describe('in the language', () => {
  test('ways to come and to go, corners, border, shadow, and mixing', () => {
    const o = over('over b 0-4 at=2 size=30% in=left:0.4 out=drop round=20% border=1.5:gold shadow=60 blend=normal');
    assert.deepEqual([o.enter, o.leave, o.round, o.border, o.shadow, o.blend], ['left:0.4', 'drop', 20, '1.5:gold', 60, undefined]);
    assert.deepEqual([over('over b 0-4 size=30% border=gold').border, over('over b 0-4 size=30% border=2').border], ['1:gold', '2:white']);
    const off = over('over b 0-4 size=30% in=left out=pop round=20 border=1 shadow=60 blend=screen; setover o1 in=off out=off round=0 border=off shadow=0 blend=normal');
    for (const k of ['enter', 'leave', 'round', 'border', 'shadow', 'blend']) assert.equal(off[k], undefined, k);
    for (const bad of ['in=type', 'in=left:99', 'round=60', 'border=20', 'border=1:nix', 'shadow=101', 'blend=mix']) assert.throws(() => over(`over b 0-4 size=30% ${bad}`), new RegExp(bad.split('=')[0]), bad);
    for (const k of ['round=20', 'border=1', 'shadow=50']) {
      assert.throws(() => over(`over b 0-4 ${k}`), /small|size=/, k);
      assert.throws(() => over(`over logo 0-4 pos=top ${k}`), /see-through/, k);
    }
    assert.equal(covers(over('over b 0-4')), true);
    assert.equal(covers(over('over b 0-4 blend=screen')), false);
    const { state } = applyOps(start, 'over b 0-4 at=2 size=30% in=left:0.4 round=20 border=1:gold shadow=60 blend=multiply', ctx);
    assert.deepEqual(fromJson(JSON.parse(JSON.stringify(toJson(state))), SOURCES).overs, state.overs);
    assert.match(formatShow({ name: 'x', version: 1, sources: SOURCES, state }).join('\n'), /blend=multiply.*round=20.*border=1:gold.*shadow=60.*in=left:0\.4/);
  });
});

const [W, H] = [320, 180];
const film = (file) => {
  const raw = ff(['-i', file, '-map', '0:v:0', '-vf', `scale=${W}:${H}:in_color_matrix=bt709,format=rgb24`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-']);
  return (f, x, y) => [...raw.subarray((f * W * H + y * W + x) * 3, (f * W * H + y * W + x) * 3 + 3)];
};
const near = (a, b, by, what) => a.forEach((v, k) => assert.ok(Math.abs(v - b[k]) <= by, `${what}: ${a} instead of ${b}`));
async function two(ops, { ground = '0x406080', top = '0xc02020' } = {}) {
  const dir = tempDir();
  for (const [name, colour] of [['alt', ground], ['ust', top]]) {
    ff(['-f', 'lavfi', '-i', `color=${colour}:s=640x360:r=30:d=3`, '-vf', 'format=gbrp,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709', '-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '4', join(dir, `${name}.mp4`)]);
    await ingestFile(dir, join(dir, `${name}.mp4`));
  }
  await edit(dir, `canvas ${W}x${H} fps=30; add alt 0-3; ${ops}`);
  return dir;
}
const RED = [0xc0, 0x20, 0x20];
const BLUE = [0x40, 0x60, 0x80];

describe('as it is drawn', { concurrency: 2 }, () => {
  test('a small one comes from the left and grows away, a large one pushes in from the side', async () => {
    const dir = await two('over ust 0-2 at=0.5 pos=center size=30 in=left:0.5 out=pop:0.5');
    const redAt = (seen, f) => { const list = Array.from({ length: W }, (_, x) => x).filter((x) => seen(f, x, H / 2)[0] > seen(f, x, H / 2)[2]); return list.length ? [list[0], list.at(-1)] : null; };
    for (const render of [renderPreview, renderFinal]) {
      const seen = film((await render(await readProject(dir))).file);
      const rest = redAt(seen, 45);
      assert.ok(Math.abs(rest[0] - 112) <= 2 && Math.abs(rest[1] - 207) <= 2, String(rest));
      near(seen(14, 150, 90), BLUE, 4, 'before it is there');
      const early = redAt(seen, 15 + 8);
      assert.ok(early[0] < rest[0] - 1 && early[1] < rest[1] - 1, `${early} against ${rest}`);
      assert.deepEqual(redAt(seen, 32), rest);
      const going = redAt(seen, 75 - 5);
      assert.ok(!going || going[1] - going[0] < rest[1] - rest[0] - 4, String(going));
      near(seen(76, 150, 90), BLUE, 4, 'when it is gone');
    }
    await edit(dir, 'rmover o1; over ust 0-2 at=0.5 in=right:0.5');
    const seen = film((await renderPreview(await readProject(dir))).file);
    const part = redAt(seen, 15 + 4);
    assert.ok(part[0] > 20 && part[1] >= W - 2, String(part));
    near(seen(19, 5, 90), BLUE, 4, 'what is not covered yet');
    near(seen(40, 5, 90), RED, 4, 'the whole frame');
  });
  test('corners are round, a border goes around them, and a shadow lies below', async () => {
    const dir = await two('over ust 0-3 pos=center size=50 round=25 border=3:white shadow=80');
    for (const render of [renderPreview, renderFinal]) {
      const seen = film((await render(await readProject(dir))).file);
      // 160x90 in the middle: from 80,45 to 240,135; the border is 5.4 wide.
      near(seen(40, 160, 90), RED, 6, 'the middle');
      assert.ok(seen(40, 81, 46)[0] < 0x60, `the corner is empty: ${seen(40, 81, 46)}`);
      assert.ok(Math.min(...seen(40, 77, 90)) > 200, `the border: ${seen(40, 77, 90)}`);
      const below = seen(40, 160, 144);
      assert.ok(below[2] < BLUE[2] - 25, `the shadow: ${below}`);
      near(seen(40, 5, 5), BLUE, 4, 'far away');
    }
  });
  test('light and dark mix as they should', async () => {
    const WANTED = {
      screen: (x, y) => 1 - (1 - x) * (1 - y), multiply: (x, y) => x * y, add: (x, y) => Math.min(1, x + y), darken: Math.min, lighten: Math.max,
      overlay: (x, y) => (x < 0.5 ? 2 * x * y : 1 - 2 * (1 - x) * (1 - y)),
      softlight: (x, y) => (y < 0.5 ? x - (1 - 2 * y) * x * (1 - x) : x + (2 * y - 1) * ((x <= 0.25 ? ((16 * x - 12) * x + 4) * x : Math.sqrt(x)) - x)),
    };
    const dir = await two('over ust 0-3 pos=center size=50');
    // As they are in these films, which is not to the dot what was asked for.
    const plain = film((await renderPreview(await readProject(dir))).file);
    const [ground, top] = [plain(40, 5, 5), plain(40, 160, 90)];
    const [a, b] = [ground, top].map((c) => c.map((v) => v / 255));
    for (const [name, mixed] of Object.entries(WANTED)) {
      await edit(dir, `setover o1 blend=${name}`);
      const seen = film((await renderPreview(await readProject(dir))).file);
      near(seen(40, 160, 90), a.map((x, k) => 255 * mixed(x, b[k])), 6, name);
      near(seen(40, 5, 5), ground, 3, `${name}, beside it`);
    }
    await edit(dir, 'setover o1 blend=screen pos=full opacity=50');
    const seen = film((await renderFinal(await readProject(dir))).file);
    near(seen(40, 160, 90), a.map((x, k) => 255 * (x + WANTED.screen(x, b[k])) / 2), 6, 'half of it');
  });
});
