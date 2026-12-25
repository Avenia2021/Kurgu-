// Haze, noise in the dark, skin, one colour that stays, and lamps that flicker.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { effects } from '../src/effects.mjs';
import { formatShow } from '../src/format.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { parseOps } from '../src/ops.mjs';
import { openProject, readProject } from '../src/project.mjs';
import { renderFinal, renderPreview } from '../src/render.mjs';
import { grade } from '../src/tone.mjs';
import { ff, tempDir } from './helpers.mjs';

const [W, H] = [640, 360];
const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const spread = (c) => Math.max(...c) - Math.min(...c);
// The first frame that a picture gives with these filters, as rows of red, green, blue.
function drawn(source, tone, { fine = false } = {}) {
  const start = fine ? 'format=gbrp' : 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p';
  const end = 'scale=in_color_matrix=bt709:in_range=tv:out_range=pc,format=rgb24';
  const own = effects(tone, { W, H }, 't', { fine });
  const px = ff(['-f', 'lavfi', '-i', source, '-frames:v', '1', '-filter_complex', `[0]${[start, own, fine ? 'format=rgb24' : end].filter(Boolean).join(',')}`, '-f', 'rawvideo', '-']);
  return (x, y) => [0, 1, 2].map((i) => px[(y * W + x) * 3 + i] / 255);
}
function part(at, x0, y0, w, h) {
  const all = [];
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) all.push(at(x, y));
  const mean = [0, 1, 2].map((i) => all.reduce((n, c) => n + c[i], 0) / all.length);
  const wide = Math.sqrt(all.reduce((n, c) => n + (luma(c) - luma(mean)) ** 2, 0) / all.length);
  return { mean, wide };
}

test('only one colour stays', () => {
  const [RED, SKY, SKIN, LEAF] = [[0.8, 0.15, 0.12], [0.35, 0.55, 0.85], [0.8, 0.6, 0.5], [0.3, 0.55, 0.25]];
  const red = grade({ only: 'red' });
  assert.ok(spread(red(RED)) > 0.9 * spread(RED), `${red(RED)}`);
  for (const c of [SKY, LEAF, SKIN]) assert.ok(spread(red(c)) < 0.12 && Math.abs(luma(red(c)) - luma(c)) < 0.06, `${c} became ${red(c)}`);
  const both = grade({ only: 'red,blue' });
  assert.ok(spread(both(SKY)) > 0.85 * spread(SKY) && spread(both(LEAF)) < 0.05, `${both(SKY)} ${both(LEAF)}`);
  const half = grade({ only: 'red:50' })(SKY);
  assert.ok(spread(half) > 0.3 * spread(SKY) && spread(half) < 0.7 * spread(SKY), `${half}`);
  assert.deepEqual(parseOps('color c1 only=teal')[0].set, { only: 'aqua' });
  assert.throws(() => parseOps('color c1 only=mud'), /only needs one or more colours/);
});

describe('dehaze', () => {
  const scene = (haze) => `testsrc2=s=${W}x${H}:r=1:d=1,format=gbrp,lutrgb=r='val*${1 - haze}+${haze * 0.92}*255':g='val*${1 - haze}+${haze * 0.94}*255':b='val*${1 - haze}+${haze * 0.96}*255'`;
  test('takes a veil away and leaves a clear picture alone', () => {
    const [veiled, without] = [part(drawn(scene(0.5), {}), 0, 0, W, H), part(drawn(scene(0.5), { dehaze: 100 }), 0, 0, W, H)];
    assert.ok(without.wide > 1.3 * veiled.wide, `${veiled.wide.toFixed(3)} became ${without.wide.toFixed(3)}`);
    const [clear, still] = [part(drawn(scene(0), {}), 0, 0, W, H), part(drawn(scene(0), { dehaze: 60 }), 0, 0, W, H)];
    assert.ok(Math.abs(still.wide - clear.wide) < 0.04 && Math.abs(luma(still.mean) - luma(clear.mean)) < 0.06, `${JSON.stringify(clear)} ${JSON.stringify(still)}`);
  });
  test('grey stays grey, white stays white', () => {
    for (const [v, least] of [[1, 0.97], [0.6, 0.1]]) {
      const [was, c] = [{}, { dehaze: 100 }].map((tone) => part(drawn(`color=c=0x${Math.round(v * 255).toString(16).repeat(3)}:s=${W}x${H}`, tone), 100, 100, 50, 50).mean);
      assert.ok(spread(c) < spread(was) + 0.01 && c[1] >= least, `${v}: ${c}`);
    }
  });
});

test('smooth takes the noise of the dark away and keeps what is drawn', () => {
  const clean = `color=c=0x242a30:s=${W}x${H}:r=1:d=1,drawbox=x=100:y=80:w=200:h=120:c=0x6a5a4a:t=fill`;
  const noisy = `${clean},noise=c0s=12:c0f=t:c1s=8:c1f=t:c2s=8:c2f=t:all_seed=5`;
  const [was, is] = [drawn(noisy, {}), drawn(noisy, { smooth: 60 })];
  assert.ok(part(is, 350, 220, 200, 100).wide < 0.4 * part(was, 350, 220, 200, 100).wide, `${part(is, 350, 220, 200, 100).wide} of ${part(was, 350, 220, 200, 100).wide}`);
  const edge = (at) => luma(part(at, 104, 100, 6, 80).mean) - luma(part(at, 90, 100, 6, 80).mean);
  assert.ok(edge(is) > 0.9 * edge(was), `${edge(is)} of ${edge(was)}`);
});

test('skin is made softer, and nothing else', () => {
  // A face with an eyebrow, beside a shirt of the same roughness.
  const rough = `color=c=0xc89678:s=${W}x${H}:r=1:d=1,drawbox=x=320:y=0:w=320:h=360:c=0x4a6a98:t=fill,noise=c0s=14:c0f=t:all_seed=5,gblur=sigma=1.2:planes=1,drawbox=x=80:y=100:w=100:h=14:c=0x402818:t=fill`;
  const [was, is] = [drawn(rough, {}), drawn(rough, { skin: 80 })];
  const at = { face: [60, 200, 160, 100], shirt: [400, 100, 160, 160] };
  assert.ok(part(is, ...at.face).wide < 0.65 * part(was, ...at.face).wide, `face ${part(is, ...at.face).wide} of ${part(was, ...at.face).wide}`);
  assert.ok(part(is, ...at.shirt).wide > 0.93 * part(was, ...at.shirt).wide, `shirt ${part(is, ...at.shirt).wide} of ${part(was, ...at.shirt).wide}`);
  const brow = (f) => luma(part(f, 100, 90, 60, 6).mean) - luma(part(f, 100, 104, 60, 6).mean);
  assert.ok(brow(is) > 0.85 * brow(was), `brow ${brow(is)} of ${brow(was)}`);
});

test('photos and clips take them, and the way a photo is drawn agrees', { timeout: 120000 }, async () => {
  const [one, two] = [false, true].map((fine) => part(drawn(`testsrc2=s=${W}x${H}:r=1:d=1,format=gbrp,lutrgb=r=val*0.6+90:g=val*0.6+92:b=val*0.6+94`, { dehaze: 70, smooth: 20, skin: 30 }, { fine }), 0, 0, W, H));
  assert.ok(Math.abs(one.wide - two.wide) < 0.01, `${one.wide} ${two.wide}`);
  const dir = tempDir();
  ff(['-f', 'lavfi', '-i', `testsrc2=s=${W}x${H}:r=30:d=1`, '-pix_fmt', 'yuv420p', join(dir, 'a.mp4')]);
  await ingestFile(dir, join(dir, 'a.mp4'));
  await edit(dir, 'add a; color c1 dehaze=40 smooth=30 skin=20 only=red; area c1 30%,30% 20%,20% skin=60 dehaze=20');
  assert.match([formatShow(await readProject(dir))].flat().join('\n'), /dehaze=40 .*smooth=30 .*skin=20|only=red/);
  await renderPreview(openProject(dir));
  await renderFinal(openProject(dir), {});
});

describe('flicker', () => {
  // How bright every frame is.
  const course = (file, fps) => { const px = ff(['-i', file, '-vf', `fps=${fps},scale=16:9:flags=area,format=gray`, '-f', 'rawvideo', '-']); return Array.from({ length: px.length / 144 }, (_, i) => px.subarray(i * 144, i * 144 + 144).reduce((n, v) => n + v, 0) / 144); };
  // How far a frame is from the mean of its neighbours.
  const uneven = (list) => Math.sqrt(list.slice(2, -2).reduce((n, v, i) => n + (v - (list[i] + list[i + 1] + list[i + 3] + list[i + 4]) / 4) ** 2, 0) / (list.length - 4));
  test('a lamp that flickers burns evenly, and a light that is switched on still goes on', { timeout: 120000 }, async () => {
    const dir = tempDir();
    const lamp = '0.5*(1+0.09*sin(2*PI*7.3*t)+0.03*t)*(1+0.45*gte(t,2))';
    // It goes up and down 7 times a second and becomes brighter all along; the light goes on after two seconds.
    ff(['-f', 'lavfi', '-i', `testsrc2=s=${W}x${H}:r=30:d=4,format=yuv420p,eq=eval=frame:gamma=1.0001:contrast='${lamp}':brightness='((${lamp})-1)*0.4373'`, '-c:v', 'libx264', '-qp', '10', join(dir, 'lamba.mp4')]);
    await ingestFile(dir, join(dir, 'lamba.mp4'));
    await edit(dir, 'add lamba');
    const plain = (await renderFinal(openProject(dir), { out: join(dir, 'once.mp4') })).file ?? join(dir, 'once.mp4');
    const { lines } = await edit(dir, 'flicker c1');
    assert.match(lines.join('\n'), /flicker c1: it went up and down by \d+(\.\d+)?%, now by \d+(\.\d+)?%/);
    await renderFinal(openProject(dir), { out: join(dir, 'sonra.mp4') });
    const [was, is] = [course(plain, 30), course(join(dir, 'sonra.mp4'), 30)];
    assert.ok(uneven(is.slice(0, 58)) < 0.35 * uneven(was.slice(0, 58)), `${uneven(is.slice(0, 58)).toFixed(2)} of ${uneven(was.slice(0, 58)).toFixed(2)}`);
    const mean = (l, a, b) => l.slice(a, b).reduce((n, v) => n + v, 0) / (b - a);
    assert.ok(Math.abs((mean(is, 62, 74) - mean(is, 46, 58)) / (mean(was, 62, 74) - mean(was, 46, 58)) - 1) < 0.15, 'the light goes on as before');
    // Cut in the middle, every frame is as it was.
    await edit(dir, 'split 1; speed c2 1');
    await renderFinal(openProject(dir), { out: join(dir, 'kesik.mp4') });
    course(join(dir, 'kesik.mp4'), 30).forEach((v, i) => assert.ok(Math.abs(v - is[i]) < 0.8, `frame ${i}: ${v} instead of ${is[i]}`));
    assert.match((await edit(dir, 'flicker all off')).lines.join('\n'), /flicker all off/);
  });
  test('what does not flicker is left alone', { timeout: 60000 }, async () => {
    const dir = tempDir();
    ff(['-f', 'lavfi', '-i', `testsrc2=s=${W}x${H}:r=30:d=2`, '-pix_fmt', 'yuv420p', join(dir, 'a.mp4')]);
    await ingestFile(dir, join(dir, 'a.mp4'));
    const { lines } = await edit(dir, 'add a; flicker all');
    assert.match(lines.join('\n'), /nothing flickers/);
    assert.equal((await readProject(dir)).state.clips[0].flicker, undefined);
  });
});
