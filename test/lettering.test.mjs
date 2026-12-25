// Titles that are more than letters: an outline, a shadow and a box of any colour, a number that counts, a name with a bar beside it.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { formatShow } from '../src/format.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { counted } from '../src/moving.mjs';
import { openProject } from '../src/project.mjs';
import { renderFinal, renderPreview } from '../src/render.mjs';
import { applyOps, emptyState, fromJson, toJson } from '../src/timeline.mjs';
import { ff, tempDir } from './helpers.mjs';

const ctx = { sourceIds: ['a'], source: () => ({ kind: 'video', audio: false, dur: 20, w: 1920, h: 1080, frames: (f) => 20 * f }), nonsilent: () => [], checkFont() {} };
const doing = (ops, from = applyOps({ ...emptyState(), canvas: { w: 1920, h: 1080, fps: 30, fit: 'cover' } }, 'add a', ctx).state) => applyOps(from, ops, ctx);
const text = (ops) => doing(ops).state.texts[0];

describe('in the language', () => {
  test('outline, shadow and box', () => {
    assert.deepEqual(['outline', 'shadow', 'box'].map((k) => text("text 'a' 0-2 outline=4:red shadow=50 box=#E06030:80")[k]), ['4:red', 50, '#e06030:80']);
    assert.equal(text("text 'a' 0-2 box=1").box, true);
    assert.equal(text("text 'a' 0-2 box=white").box, 'white');
    assert.equal(text("text 'a' 0-2 outline=off").outline, '0');
    assert.equal(text("text 'a' 0-2 outline=gold").outline, '7:gold');
    const { state } = doing("text 'a' 0-2 outline=4 box=red shadow=20; settext t1 outline=auto box=0 shadow=0");
    assert.deepEqual(['outline', 'shadow', 'box'].map((k) => state.texts[0][k]), [undefined, undefined, undefined]);
    for (const bad of ['outline=40', 'outline=3:nix', 'shadow=200', 'box=nix']) assert.throws(() => text(`text 'a' 0-2 ${bad}`), /outline|shadow|box/, bad);
    assert.equal(applyOps(doing('fade all 0').state, 'text \'a\' 0-1', ctx).state.texts.length, 1);
  });
  test('a number that counts stands where the # is', () => {
    const { state, lines } = doing("text '# parça' 1-5 count=0..1200:2");
    assert.equal(state.texts[0].count, '0..1200:2');
    assert.match(lines[0], /"# parça" counts from 0 to 1\.200/);
    assert.throws(() => doing("text 'parça' 1-5 count=0..1200"), /#/);
    assert.throws(() => doing("text '#' 1-5 count=12"), /count/);
    assert.equal(doing("text '#' 1-5 count=0..5; settext t1 count=off").state.texts[0].count, undefined);
    assert.equal(counted('0..1200', 0), '0');
    assert.equal(counted('0..1200', 1), '1.200');
    assert.equal(counted('0..12.5', 1), '12,5');
    assert.equal(counted('0..12.5', 0), '0,0');
    assert.equal(counted('1990..2024', 1), '2024');
    assert.equal(counted('100..-20', 1), '-20');
    const list = Array.from({ length: 21 }, (_, i) => Number(counted('0..900', i / 20)));
    assert.ok(list.every((v, i) => !i || v >= list[i - 1]) && list[10] > 600, 'it runs quickly and slows down');
  });
  test('a name has a bar and maybe a line below', () => {
    const { state, lines } = doing("name 'Ayşe Yılmaz' 'Üretim müdürü' 3-7 bar=#e06030; name 'Ali' 8-10 side=right");
    assert.deepEqual(state.texts.map((t) => [t.text, t.bar, t.side, t.pos]), [['Ayşe Yılmaz\nÜretim müdürü', '#e06030', undefined, 'bottom'], ['Ali', '#f2a33a', 'right', 'bottom']]);
    assert.match(lines[0], /^t1 3\.00-7\.00 "Ayşe Yılmaz \/ Üretim müdürü"/);
    assert.throws(() => doing("name 'Ali' 0-2 in=rise"), /in/);
    assert.throws(() => doing("name 'Ali' 0-2; settext t1 in=rise"), /by itself/);
    assert.throws(() => doing("name 'Ali'"), /usage/);
    assert.equal(doing("name 'Ali' 0-2; settext t1 bar=off").state.texts[0].bar, undefined);
    const back = fromJson(JSON.parse(JSON.stringify(toJson(state))), { a: { kind: 'video', dur: 20, w: 1920, h: 1080 } });
    assert.deepEqual(back.texts, state.texts);
    assert.match(formatShow({ name: 'x', version: 1, sources: { a: { kind: 'video', dur: 20, w: 1920, h: 1080, fps: 30 } }, state }).join('\n'), /bar=#e06030/);
  });
});

const [W, H] = [640, 360];
function grids(file, n) {
  const raw = ff(['-i', file, '-map', '0:v:0', '-vf', `select='eq(n,${n})',scale=${W}:${H}:in_color_matrix=bt709,format=rgb24`, '-frames:v', '1', '-f', 'rawvideo', '-']);
  // Where the dots of a kind lie, and how many there are.
  return (is) => {
    let [l, t, r, b, many] = [W, H, -1, -1, 0];
    for (let i = 0; i < W * H; i++) if (is(raw[i * 3], raw[i * 3 + 1], raw[i * 3 + 2])) { const [x, y] = [i % W, Math.floor(i / W)]; [l, t, r, b, many] = [Math.min(l, x), Math.min(t, y), Math.max(r, x), Math.max(b, y), many + 1]; }
    return { l, t, r, b, many };
  };
}
const [white, red, green] = [(r, g, b) => r > 190 && g > 190 && b > 190, (r, g, b) => r > 150 && g < 90 && b < 90, (r, g, b) => g > 90 && r < 90 && b < 90];

describe('as it is drawn', { concurrency: 2 }, () => {
  const dark = async (ops) => {
    const dir = tempDir();
    ff(['-f', 'lavfi', '-i', `color=0x303030:s=${W}x${H}:r=30:d=3`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', join(dir, 'koyu.mp4')]);
    await ingestFile(dir, join(dir, 'koyu.mp4'));
    await edit(dir, `add koyu; ${ops}`);
    return { dir, seen: async (n) => grids((await renderPreview(openProject(dir))).file, n), final: async (n) => grids((await renderFinal(openProject(dir), { out: join(dir, 'son.mp4'), encoder: 'x264' })).file, n) };
  };
  test('the colours of a box and an outline are the ones that were asked for, in the preview and in the finished file', async () => {
    const { seen, final } = await dark("text 'IIII' 0-3 size=60 pos=center box=#c02020:100 outline=10:#20a020");
    for (const look of [await seen(45), await final(45)]) {
      const [box, edge, ink] = [look(red), look(green), look(white)];
      assert.ok(box.many > 1500 && edge.many > 400 && ink.many > 300, JSON.stringify([box, edge, ink]));
      assert.ok(box.l < edge.l && edge.l < ink.l && ink.r < edge.r && edge.r < box.r, JSON.stringify([box, edge, ink]));
    }
  });
  test('a number runs up and stays, and a name comes from its bar and goes back to it', async () => {
    const { dir, seen } = await dark("text '#' 0-3 size=60 pos=center count=0..888:1");
    const [first, last, after] = [await seen(0), await seen(40), await seen(80)].map((look) => look(white));
    assert.ok(last.many > 2 * first.many, JSON.stringify([first, last]));
    assert.ok(Math.abs(last.many - after.many) < 30, JSON.stringify([last, after]));
    await edit(dir, "rmtext all; name 'Ayşe' 'Üretim' 0-3 bar=#d02020");
    const shot = async (n) => { const look = await seen(n); return { bar: look(red), ink: look(white) }; };
    const [early, mid, late] = [await shot(2), await shot(45), await shot(88)];
    assert.ok(mid.bar.many > 100 && mid.bar.r < mid.ink.l && mid.bar.l > 0.03 * W && mid.bar.b < 0.95 * H, JSON.stringify(mid));
    assert.ok(mid.ink.t >= mid.bar.t && mid.ink.b <= mid.bar.b, JSON.stringify(mid));
    assert.ok(early.bar.many > 10 && early.bar.many < 0.9 * mid.bar.many && early.ink.many < 0.4 * mid.ink.many, JSON.stringify([early, mid]));
    assert.ok(late.ink.many < 0.4 * mid.ink.many, JSON.stringify([late, mid]));
    await edit(dir, 'settext t2 side=right');
    const right = await shot(45);
    assert.ok(right.bar.l > right.ink.r && right.bar.r < 0.97 * W, JSON.stringify(right));
  });
});
