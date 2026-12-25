// Single colours, the curve, colours for the dark and the bright part, ready looks and tables from
// other programs: the mathematics, the operation, and what comes out in pictures.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cube } from '../src/cube.mjs';
import { edit } from '../src/edit.mjs';
import { formatShow } from '../src/format.mjs';
import { HELP } from '../src/help.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { parseOps } from '../src/ops.mjs';
import { openProject } from '../src/project.mjs';
import { renderFinal, renderPreview } from '../src/render.mjs';
import { applyOps, emptyState, fromJson, toJson } from '../src/timeline.mjs';
import { grade, LOOKS, toneOf } from '../src/tone.mjs';
import { colours, ff, tempDir } from './helpers.mjs';

const far = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
const near = (got, want, by, why = '') => assert.ok(far(got, want) <= by, `${why} got ${got.map((x) => x.toFixed(3))}, wanted ${want.map((x) => x.toFixed(3))}`);
const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const spread = (c) => Math.max(...c) - Math.min(...c);
const [SKY, SKIN, LEAF] = [[0.35, 0.55, 0.85], [0.8, 0.6, 0.5], [0.3, 0.55, 0.25]];
const GREYS = [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1].map((v) => [v, v, v]);

describe('one colour at a time', () => {
  test('it changes and the others stay', () => {
    const dark = grade({ 'blue.light': -60 });
    assert.ok(luma(dark(SKY)) < luma(SKY) - 0.08, `${dark(SKY)}`);
    const rose = grade({ 'pink.light': -100 })([0.8, 0.32, 0.59]);
    assert.ok(Math.min(...rose) / Math.max(...rose) > 0.25, `darker is not stronger: ${rose}`);
    for (const c of [SKIN, LEAF, ...GREYS]) near(dark(c), c, 0.004, 'blue.light');
    const pale = grade({ 'orange.saturation': -100 });
    assert.ok(spread(pale(SKIN)) < 0.5 * spread(SKIN), `${pale(SKIN)}`);
    for (const c of [SKY, LEAF, ...GREYS]) near(pale(c), c, 0.004, 'orange.saturation');
    const dry = grade({ 'green.hue': -100 })(LEAF);
    assert.ok(dry[0] / dry[1] > 0.85 && LEAF[0] / LEAF[1] < 0.6, `towards yellow: ${dry}`);
    const cool = grade({ 'green.hue': 100 })(LEAF);
    assert.ok(cool[2] > cool[0] + 0.1, `towards aqua: ${cool}`);
  });

  test('round all the colours nothing jumps', () => {
    const wheel = (h) => [5, 3, 1].map((n) => { const k = (n + h / 60) % 6; return 0.8 - 0.8 * 0.6 * Math.max(0, Math.min(k, 4 - k, 1)); });
    for (const tone of [{ 'red.light': 100, 'pink.light': -100, 'orange.light': -100 }, { 'blue.hue': 100, 'aqua.hue': -100 }, { 'green.saturation': 100, 'yellow.saturation': -100, 'aqua.saturation': -100 }]) {
      const to = grade(tone);
      for (let h = 0; h < 360; h += 0.05) assert.ok(far(to(wheel(h)), to(wheel(h + 0.05))) < 0.015, `${JSON.stringify(tone)} at ${h}`);
    }
  });

  test('strong settings stay colours', () => {
    for (const c of [SKY, SKIN, LEAF, [1, 0, 0], [0, 0, 1], [0, 1, 0], [1, 1, 0]]) for (const v of [-100, 100]) {
      const all = grade(Object.fromEntries(['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'pink'].flatMap((n) => ['hue', 'saturation', 'light'].map((k) => [`${n}.${k}`, v]))))(c);
      assert.ok(all.every((x) => x >= 0 && x <= 1), `${c} -> ${all}`);
    }
  });
});

describe('curve and tints', () => {
  test('the curve goes through its points, without swinging over', () => {
    const grey = (curve) => (v) => grade({ curve })([v, v, v])[0];
    near([0.25, 0.75, 0, 1].map(grey('25:15,75:85')), [0.15, 0.85, 0, 1], 1e-6);
    near([0, 1].map(grey('0:8,100:92')), [0.08, 0.92], 1e-6);
    near([0.1, 0.3, 0.6].map(grey('50:50')), [0.1, 0.3, 0.6], 1e-6);
    let last = -1;
    for (let v = 0; v <= 1; v += 0.01) { const y = grey('20:60,40:61,80:62')(v); assert.ok(y >= last - 1e-9 && y <= 1, `${v}`); last = y; }
  });

  test('the dark and the bright part take a colour each and stay as light as they are', () => {
    const both = grade({ shadowtint: 'blue:60', highlighttint: 'orange:60' });
    const [dark, bright] = [0.2, 0.8].map((v) => both([v, v, v]));
    assert.ok(dark[2] > dark[0] + 0.03 && bright[0] > bright[2] + 0.03, `${dark} ${bright}`);
    near([luma(dark), luma(bright)], [0.2, 0.8], 0.03);
    for (const c of [[0, 0, 0], [1, 1, 1]]) near(both(c), c, 0.01);
    near(grade({ shadowtint: 'blue:60' })([0.95, 0.95, 0.95]), [0.95, 0.95, 0.95], 0.01, 'the bright part has none of it');
    const own = grade({ shadowtint: '#0000ff:60' })([0.2, 0.2, 0.2]);
    assert.ok(own[2] > own[0] + 0.03, `${own}`);
  });
});

describe('looks', () => {
  test('each keeps the order of greys, half of it is half way, nothing of it is nothing', () => {
    assert.ok(Object.keys(LOOKS).length >= 12);
    for (const name of Object.keys(LOOKS)) {
      const [whole, half, none] = [name, `${name}:50`, `${name}:0`].map((look) => grade({ look }));
      let last = -1;
      for (let v = 0; v <= 1.001; v += 0.02) {
        const y = luma(whole([v, v, v]));
        assert.ok(y >= last - 1e-6, `${name} at ${v}`);
        last = y;
      }
      assert.ok([...GREYS, SKY, SKIN, LEAF].some((c) => far(whole(c), c) > 0.03), `${name} does something`);
      for (const c of [SKY, SKIN, LEAF, ...GREYS]) {
        near(none(c), c, 1e-9, name);
        near(half(c), c.map((v, i) => (v + whole(c)[i]) / 2), 1e-6, name);
      }
    }
  });

  test('a clip is put right first and gets the look after that', () => {
    const [first, then] = [grade({ light: 30, warmth: 20 }), grade({ look: 'film' })];
    for (const c of [SKY, SKIN]) near(grade({ light: 30, warmth: 20, look: 'film' })(c), then(first(c)), 1e-6);
  });
});

describe('tables from other programs', () => {
  const table = (size, of, head = '') => { const s = Array.from({ length: size }, (_, i) => i / (size - 1)); return `${head}LUT_3D_SIZE ${size}\n${s.flatMap((b) => s.flatMap((g) => s.map((r) => of([r, g, b]).map((v) => v.toFixed(6)).join(' ')))).join('\n')}\n`; };

  test('they are read as they are written, between their points too', () => {
    const same = cube(table(5, (c) => c, '# made by hand\nTITLE "same"\n\n'));
    const swap = cube(table(9, ([r, g, b]) => [b, r, g]));
    const line = cube(`LUT_1D_SIZE 3\r\n0 0 0\r\n0.7 0.5 0.3\r\n1 1 1\r\n`);
    const wide = cube(table(3, (c) => c.map((v) => v * 2), 'DOMAIN_MIN 0 0 0\nDOMAIN_MAX 2 2 2\n'));
    for (const c of [SKY, SKIN, LEAF, ...GREYS]) {
      near(same(c), c, 1e-5);
      near(swap(c), [c[2], c[0], c[1]], 1e-5);
      near(wide(c), c, 1e-5);
    }
    near(line([0.5, 0.25, 0.75]), [0.7, 0.25, 0.65], 1e-6);
    // Some programs put a mark at the beginning that says how the text is stored.
    for (const head of ['\uFEFF', '\u00EF\u00BB\u00BF']) near(cube(table(3, ([r, g, b]) => [b, r, g], head))(SKY), [SKY[2], SKY[0], SKY[1]], 1e-5);
  });

  test('what is not one is told so', () => {
    for (const [text, why] of [['', /no size/], ['LUT_3D_SIZE 3\n0 0 0\n', /1 of its 27 colours/], ['LUT_3D_SIZE 999\n', /size/], ['LUT_3D_SIZE 2\n' + 'a b c\n'.repeat(8), /line 2/]]) assert.throws(() => cube(text), why, text.slice(0, 30));
  });
});

test('what the help shows is taken as it stands there', () => {
  const shown = [...HELP.do.matchAll(/look='[^']*'\S*/g)].map(([x]) => x.replace(/\.$/, ''));
  assert.ok(shown.length);
  for (const x of shown) assert.match(parseOps(`color c1 ${x}`)[0].set.look, /\.cube/, x);
});

describe('in the operation', () => {
  const SOURCES = { a: { kind: 'video', audio: true, dur: 20 } };
  const seen = [];
  const ctx = { sourceIds: ['a'], source: (id) => SOURCES[id] && { ...SOURCES[id], w: 1920, h: 1080, frames: (f) => 20 * f }, nonsilent: () => [], checkFont() {}, checkLook: (x) => seen.push(x) };
  const start = applyOps({ ...emptyState(), canvas: { w: 1920, h: 1080, fps: 30, fit: 'cover' } }, 'add a 0-2 4-6', ctx).state;

  test('they are written like the other settings, listed, kept and taken off', () => {
    const ops = 'color c1 blue.light=-20 orange.saturation=15 curve=25:20,75:82 shadowtint=teal:30 highlighttint=#ffcc88:20 look=film:60';
    const { state, lines } = applyOps(start, ops, ctx);
    const want = { 'orange.saturation': 15, 'blue.light': -20, curve: '25:20,75:82', shadowtint: 'aqua:30', highlighttint: '#ffcc88:20', look: 'film:60' };
    assert.deepEqual(toneOf(state.clips[0]), want);
    assert.match(lines[0], /^color c1 .*look=film:60$/);
    assert.match(formatShow({ name: 'x', version: 1, sources: SOURCES, state }).join('\n'), /^c1 .*orange\.saturation=15 blue\.light=-20 curve=25:20,75:82 shadowtint=aqua:30 highlighttint=#ffcc88:20 look=film:60$/m);
    assert.deepEqual(seen, ['film']);
    const json = JSON.parse(JSON.stringify(toJson(state)));
    assert.deepEqual(toneOf(fromJson(json, SOURCES).clips[0]), want);
    assert.equal(toneOf(applyOps(state, 'color c1 off', ctx).state.clips[0]), null);
    assert.deepEqual(Object.keys(toneOf(applyOps(state, 'color c1 look=off curve=off shadowtint=off highlighttint=off blue.light=0', ctx).state.clips[0])), ['orange.saturation']);
    assert.equal(toneOf(applyOps(start, 'color c1 look=film', ctx).state.clips[0]).look, 'film', 'all of it needs no number');
    assert.equal(toneOf(applyOps(start, 'color c1 look=film:100', ctx).state.clips[0]).look, 'film');
  });

  test('mistakes are named', () => {
    for (const [ops, why] of [
      ['color c1 blue.dark=3', /unknown option "blue\.dark"/], ['color c1 blue.light=200', /blue\.light must be between -100 and 100/],
      ['color c1 curve=20', /curve needs points such as 25:20,75:82/], ['color c1 curve=60:50,40:30', /curve.*left to right/], ['color c1 curve=60:150', /curve.*0 and 100/],
      ['color c1 shadowtint=blau:20', /shadowtint.*red, orange, yellow, green, aqua, blue, purple, pink.*#/], ['color c1 shadowtint=blue:200', /shadowtint.*0 and 100/],
      ['color c1 look=filme', /no look "filme".*film.*\.cube/s], ['color c1 look=film:300', /look.*0 and 100/],
    ]) assert.throws(() => parseOps(ops), why, ops);
  });
});

describe('in pictures', { concurrency: 2 }, () => {
  const ROUND = 5;
  const HEX = { mavi: '5080c0', ten: 'c89878' };
  const rgb = (hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const by = (tone, hex, cubeOf) => grade(tone, cubeOf)(rgb(hex).map((v) => v / 255)).map((v) => v * 255);
  const at = (file, t) => colours(file, 1, 1, `trim=start=${t},setpts=PTS-STARTPTS,crop=iw/4:ih/4`)[0];
  async function make() {
    const dir = tempDir();
    for (const [name, hex] of Object.entries(HEX)) {
      ff(['-f', 'lavfi', '-i', `color=0x${hex}:s=640x360:r=30:d=2,format=gbrp`, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '1', '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', join(dir, `${name}.mp4`)]);
      await ingestFile(dir, join(dir, `${name}.mp4`));
    }
    return dir;
  }

  test('preview and final show what is calculated, on clips and on small pictures over them', async () => {
    const dir = await make();
    const tones = [{ look: 'cinema:80', light: 10 }, { 'orange.light': -40, 'orange.hue': -30 }, { curve: '20:10,80:92', shadowtint: 'blue:50' }];
    const say = (tone) => Object.entries(tone).map(([k, v]) => `${k}=${v}`).join(' ');
    const { p } = await edit(dir, `canvas 1280x720; ${tones.map((tone, i) => `add ${i % 2 ? 'ten' : 'mavi'} 0-1; color c${i + 1} ${say(tone)}`).join('; ')}; add mavi 0-1; over ten 0-1 at=3 pos=center size=60; color o1 look=noir`);
    for (const file of [(await renderPreview(p)).file, (await renderFinal(p, { encoder: 'x264' })).file]) {
      tones.forEach((tone, i) => near(at(file, i + 0.5), by(tone, i % 2 ? HEX.ten : HEX.mavi), ROUND, `${say(tone)} in ${file}`));
      near(at(file, 3.5), by({ look: 'noir' }, HEX.ten), ROUND, `the overlay in ${file}`);
    }
    assert.equal((await renderPreview(openProject(dir))).encoded, 0, 'nothing is drawn twice');
  });

  test('a table that lies in the folder is a look; it is read again when it changes, and missed when it is gone', async () => {
    const dir = await make();
    const table = (of) => { const s = [0, 0.5, 1]; return `LUT_3D_SIZE 3\n${s.flatMap((b) => s.flatMap((g) => s.map((r) => of([r, g, b]).join(' ')))).join('\n')}\n`; };
    writeFileSync(join(dir, 'Benim Rengim.cube'), table(([r, g, b]) => [b, g, r]));
    const { p } = await edit(dir, "canvas 1280x720; add mavi 0-1; color c1 look='benim rengim.cube'");
    const [r, g, b] = rgb(HEX.mavi);
    near(at((await renderPreview(p)).file, 0.5), [b, g, r], ROUND);
    writeFileSync(join(dir, 'Benim Rengim.cube'), table(([r, , b]) => [r, r, b]));
    near(at((await renderPreview(openProject(dir))).file, 0.5), [r, r, b], ROUND);
    await assert.rejects(edit(dir, 'color c1 look=yok.cube'), /no file "yok\.cube".*Benim Rengim\.cube/s);
    rmSync(join(dir, 'Benim Rengim.cube'));
    await assert.rejects(renderPreview(openProject(dir)), /Benim Rengim\.cube.*missing|no file "Benim Rengim\.cube"/i);
    writeFileSync(join(dir, 'bozuk.cube'), 'hello');
    await assert.rejects(edit(dir, 'color c1 look=bozuk.cube'), /bozuk\.cube: no size/);
    assert.ok(readdirSync(join(dir, '.kurgu', 'tone')).length >= 2);
  });
});

describe('effects, in pictures', { concurrency: 2 }, () => {
  // Grey with a soft step in the middle, a hard one at three quarters and a small lamp in the dark.
  const scene = ['-f', 'lavfi', '-i', "color=gray:s=1280x720:r=30:d=1,format=gray,geq=lum='if(lt(X,960),90+60/(1+exp((640-X)/12)),200)'", '-f', 'lavfi', '-i', 'color=0x282828:s=1280x720:r=30:d=1,drawbox=x=600:y=320:w=80:h=80:color=white:t=fill'];
  const code = ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '4', '-pix_fmt', 'yuv420p', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709'];
  async function make(ops) {
    const dir = tempDir();
    ff([...scene, '-map', '0:v', ...code, join(dir, 'duvar.mp4'), '-map', '1:v', ...code, join(dir, 'lamba.mp4')]);
    for (const f of ['duvar', 'lamba']) await ingestFile(dir, join(dir, `${f}.mp4`));
    const { p } = await edit(dir, `canvas 1280x720; ${ops}`);
    return { dir, p, files: [(await renderPreview(p)).file, (await renderFinal(p, { encoder: 'x264' })).file] };
  }
  // The middle line of the picture at a moment, as so many greys from left to right.
  const line = (file, t, n = 64) => colours(file, n, 1, `trim=start=${t},setpts=PTS-STARTPTS,crop=iw:ih/20`).map(([r]) => r);
  const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
  const rough = (list) => Math.sqrt(mean(list.map((v) => (v - mean(list)) ** 2)));

  test('sharpen lifts edges, blur softens them, clarity deepens slow changes', async () => {
    const { files } = await make('add duvar 0-0.5 0-0.5 0-0.5 0-0.5; color c2 sharpen=80; color c3 blur=60; color c4 clarity=80');
    for (const file of files) {
      const [plain, sharp, soft, clear] = [0.2, 0.7, 1.2, 1.7].map((t) => line(file, t, 320));
      const over = (l) => Math.max(...l.slice(240, 250)) - 200;
      assert.ok(over(sharp) > over(plain) + 5, `the bright side of the edge rises: ${over(plain)} -> ${over(sharp)} in ${file}`);
      const steps = (l) => l.slice(230, 250).filter((v) => v > 158 && v < 192).length;
      assert.ok(steps(soft) >= steps(plain) + 4, `the edge gets wide: ${steps(plain)} -> ${steps(soft)} in ${file}`);
      const depth = (l) => mean(l.slice(166, 172)) - mean(l.slice(148, 154));
      assert.ok(depth(clear) > depth(plain) + 5, `${depth(plain)} -> ${depth(clear)} in ${file}`);
      for (const l of [sharp, clear]) assert.ok(Math.abs(mean(l.slice(0, 60)) - mean(plain.slice(0, 60))) < 4, 'where nothing changes, nothing changes');
    }
  });

  test('vignette darkens the corners or lifts them, glow spreads light, grain is alive and changes no colour', async () => {
    const { files, p } = await make('add duvar 0-0.5 0-0.5 0-0.5; color c1 vignette=70; color c2 vignette=-70; color c3 grain=60; add lamba 0-0.5 0-0.5; color c5 glow=80');
    for (const file of files) {
      const corner = (t) => colours(file, 1, 1, `trim=start=${t},setpts=PTS-STARTPTS,crop=iw/12:ih/12:0:0`)[0][0];
      const middle = (t) => colours(file, 1, 1, `trim=start=${t},setpts=PTS-STARTPTS,crop=iw/12:ih/12`)[0][0];
      assert.ok(corner(0.2) < 0.6 * 90 && corner(0.7) > 1.2 * 90, `${corner(0.2)} ${corner(0.7)} in ${file}`);
      assert.ok(Math.abs(middle(0.2) - middle(0.7)) < 5, 'the middle stays');
      const wall = (t) => colours(file, 200, 100, `trim=start=${t},setpts=PTS-STARTPTS,crop=200:100:10:10`).map(([r]) => r);
      const [one, two] = [wall(1.1), wall(1.3)];
      assert.ok(rough(one) > 3 && Math.abs(mean(one) - 90) < 3, `${rough(one)} around ${mean(one)} in ${file}`);
      assert.ok(mean(one.map((v, i) => Math.abs(v - two[i]))) > 2, 'other grain in every frame');
      const near = (t) => mean(line(file, t, 64).slice(35, 38));
      assert.ok(near(2.2) > near(1.7) + 8, `beside the lamp: ${near(1.7)} -> ${near(2.2)} in ${file}`);
      assert.ok(Math.abs(line(file, 2.2)[0] - 40) < 4, 'far from it nothing');
    }
    assert.equal((await renderPreview(openProject(p.dir))).encoded, 0);
  });

  test('a look brings its own effects, also where it goes from one clip to the next', async () => {
    const { files } = await make('add duvar 0-0.7; add duvar 0.2-0.9; color c1 look=noir; color all sharpen=10; fade c2 0.3');
    for (const file of files) assert.ok(colours(file, 1, 1, 'crop=iw/12:ih/12:0:0')[0][0] < 78, file);
    // A small picture over the clips has them as well: here its corners become lighter.
    const small = await make('add lamba 0-0.5; over duvar 0-0.5 pos=center size=50; color o1 vignette=-70');
    for (const file of small.files) {
      const at = (x) => colours(file, 1, 1, `crop=iw/24:ih/24:iw*${x}:ih*${x}`)[0][0];
      assert.ok(at(0.255) > 1.2 * 90 && Math.abs(at(0.1) - 40) < 5, `${at(0.255)} in its corner and ${at(0.1)} beside it in ${file}`);
    }
    for (const [ops, why] of [['color c1 grain=-5', /grain must be between 0 and 100/], ['color c1 vignette=-120', /vignette must be between -100 and 100/]]) assert.throws(() => parseOps(ops), why);
  });
});
