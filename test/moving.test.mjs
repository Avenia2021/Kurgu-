import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { formatShow } from '../src/format.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { script, ways } from '../src/moving.mjs';
import { openProject, readProject } from '../src/project.mjs';
import { renderFinal, renderPreview } from '../src/render.mjs';
import { captionsOf } from '../src/speech.mjs';
import { colours, ff, ingestAll as readIn, tempDir } from './helpers.mjs';

const ingestAll = (dir, files) => readIn(dir, files, ingestFile);
const canvas = { w: 640, h: 360, fps: 30 };
const laid = (lines) => ({ lines, size: 40, top: 100, step: 48, height: 44, wide: 300 });
const font = { name: 'Arial Bold', scale: 1.117, lift: 0 };
// The entries of a script: layer, from and to in seconds, what is written.
const entries = (text) => [...text.matchAll(/^Dialogue: (\d),(\d):(\d\d):([\d.]+),(\d):(\d\d):([\d.]+),a,,0,0,0,,(.*)$/gm)]
  .map(([, layer, h, m, s, h2, m2, s2, words]) => ({ layer: Number(layer), a: h * 3600 + m * 60 + Number(s), b: h2 * 3600 + m2 * 60 + Number(s2), words }));
// Those of one frame, from the top down.
const high = (e) => Number(/\\pos\([\d.]+,([\d.]+)\)/.exec(e.words)[1]);
const at = (list, f, fps = 30) => list.filter((e) => e.a <= f / fps && e.b > f / fps).sort((x, y) => x.layer - y.layer || high(x) - high(y));
const bare = (s) => s.replace(/\{\\1a&HFF&[^}]*\}[^{]*/g, '').replace(/(?<!\\)\{[^}]*\}/g, '');

describe('texts that move, written down', () => {
  test('every frame has every line once, whatever the frame rate', () => {
    for (const fps of [24, 25, 30, 50, 60]) {
      for (const how of [{ enter: 'rise', leave: 'drop' }, { enter: 'type' }, { enter: 'words', leave: 'pop' }, { leave: 'left' }, { enter: 'pop:3', leave: 'right:3' }]) {
        const t = { start: 100, end: 100 + 2 * fps, rgb: 'ffffff', box: true, ...how };
        const list = entries(script(t, laid(['Merhaba dünya', 'nasılsın']), { ...canvas, fps }, font));
        for (let f = 0; f < 2 * fps; f++) assert.deepEqual(at(list, f, fps).map((e) => e.layer).sort(), [0, 1, 1], `${JSON.stringify(how)} at ${fps}, frame ${f}`);
        // While it stands still nothing is written anew.
        const { come, go } = ways(t, fps, ['Merhaba dünya', 'nasılsın']);
        assert.equal(at(list, come + 1, fps)[0], at(list, 2 * fps - go - 1, fps)[0]);
      }
    }
  });

  test('letter by letter and word by word', () => {
    const type = entries(script({ start: 0, end: 90, rgb: 'ffffff', enter: 'type:1' }, laid(['Çok güzel', 'bir gün']), canvas, font));
    const seen = (f) => at(type, f).map((e) => bare(e.words)).join('|');
    assert.equal(seen(29), 'Çok güzel|bir gü');
    assert.equal(seen(40), 'Çok güzel|bir gün');
    assert.ok(seen(8).length < 7 && 'Çok güzel'.startsWith(seen(8).replace('|', '')), seen(8));
    const words = entries(script({ start: 0, end: 90, rgb: 'ffffff', enter: 'words:1' }, laid(['Çok güzel bir gün']), canvas, font));
    const count = (f) => bare(at(words, f)[0].words).trim().split(/\s+/).filter(Boolean).length;
    const counts = [2, 10, 18, 26, 35].map(count);
    assert.deepEqual(counts, counts.toSorted((x, y) => x - y));
    assert.ok(counts[0] <= 1 && counts.at(-1) === 4, counts.join());
  });

  test('signs that mean something there are only words here', () => {
    const [one] = entries(script({ start: 0, end: 60, rgb: 'ffffff', leave: 'rise' }, laid(['{\\b1}a\\Nb']), canvas, font));
    assert.ok(one.words.endsWith('\\{\\\u2060b1\\}a\\\u2060Nb'), one.words);
  });

  test('the word that is spoken has its colour', () => {
    const said = [{ a: 100.2, text: 'Bugün' }, { a: 112, text: 'hava' }, { a: 121.6, text: 'güzel' }];
    const list = entries(script({ start: 98, end: 150, rgb: 'ffffff', lit: 'ffcc00', said }, laid(['Bugün hava', 'güzel']), canvas, font));
    const lit = (f) => /\{\\1c&H00CCFF&\}([^{]*)/.exec(at(list, f).map((e) => e.words).join(' '))?.[1];
    assert.deepEqual([1, 2, 13, 14, 23, 24, 51].map(lit), [undefined, 'Bugün', 'Bugün', 'hava', 'hava', 'güzel', 'güzel']);
  });
});

const [w, h] = [960, 540]; // of a preview
// The place of what is brighter than half in a frame: left, right, top and bottom edge, and how much there is.
function bright(file, w, h, k, vf = 'format=gray') {
  const all = ff(['-i', file, '-vf', `select=eq(n\\,${k}),${vf}`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
  const box = { l: w, r: -1, t: h, b: -1, n: 0, peak: 0 };
  for (let i = 0; i < w * h; i++) {
    box.peak = Math.max(box.peak, all[i]);
    if (all[i] < 160) continue;
    const [x, y] = [i % w, Math.floor(i / w)];
    Object.assign(box, { l: Math.min(box.l, x), r: Math.max(box.r, x), t: Math.min(box.t, y), b: Math.max(box.b, y), n: box.n + 1 });
  }
  return box;
}

describe('texts that move, drawn', { concurrency: 2 }, () => {
  const dark = async (seconds = 3, size = '640x360') => {
    const dir = tempDir();
    ff(['-f', 'lavfi', '-i', `color=0x202020:s=${size}:r=30:d=${seconds}`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', join(dir, 'koyu.mp4')]);
    await ingestFile(dir, join(dir, 'koyu.mp4'));
    return dir;
  };

  test('at rest it stands where a text without movement stands, in the preview and in the final', async () => {
    const dir = await dark();
    for (const look of ['', ' box=1', ' pos=top font=impact size=50', ' pos=center font=georgia color=yellow', " font='Century Gothic Bold'"]) {
      const words = "add koyu 0-3; text 'Güzel ağaç, şık\\nyağmur' 0-3";
      const { p } = await edit(dir, `clear; ${words}${look}`);
      const { file } = await renderPreview(p);
      const still = bright(file, w, h, 45);
      const { p: moving } = await edit(dir, `clear; ${words}${look} in=rise out=left`);
      const { file: other } = await renderPreview(moving);
      const now = bright(other, w, h, 45);
      for (const k of ['l', 'r', 't', 'b']) assert.ok(Math.abs(now[k] - still[k]) <= 2, `${look}: ${JSON.stringify([still, now])}`);
      assert.ok(Math.abs(now.n / still.n - 1) < 0.12, `${look}: ${JSON.stringify([still, now])}`);
    }
    const p = await readProject(dir);
    const final = await renderFinal(p, { encoder: 'x264', force: true });
    const [a, b] = [bright((await renderPreview(p)).file, w, h, 45), bright(final.file, w, h, 45, `scale=${w}:${h},format=gray`)];
    for (const k of ['l', 'r', 't', 'b']) assert.ok(Math.abs(a[k] - b[k]) <= 2, JSON.stringify([a, b]));
  });

  test('a place of its own, slanted and thicker letters', async () => {
    const dir = await dark();
    const one = async (look, k = 45) => bright((await renderPreview((await edit(dir, `clear; add koyu 0-3; text 'IIII' 0-3 size=60 ${look}`)).p)).file, w, h, k);
    const middle = ({ l, r, t, b }) => [(l + r) / 2 / w, (t + b) / 2 / h];
    for (const how of ['', ' in=rise', ' font=impact italic=1']) {
      const [x, y] = middle(await one(`pos=25%,30%${how}`));
      assert.ok(Math.abs(x - 0.25) < 0.02 && Math.abs(y - 0.3) < 0.03, `${how}: ${x} ${y}`);
    }
    const corner = await one('pos=0%,0%');
    assert.ok(corner.l > 0 && corner.t > 0, JSON.stringify(corner));
    const [plain, leaning, moving] = [await one('font=impact'), await one('font=impact italic=1'), await one('font=impact italic=1 in=rise')];
    assert.ok(leaning.r - leaning.l > plain.r - plain.l + 4 && Math.abs(leaning.t - plain.t) <= 2 && Math.abs(leaning.b - plain.b) <= 2, JSON.stringify([plain, leaning]));
    for (const k of ['l', 'r', 't', 'b']) assert.ok(Math.abs(leaning[k] - moving[k]) <= 1, JSON.stringify([leaning, moving]));
    const [thin, thick] = [await one("font='Ink Free'"), await one("font='Ink Free' bold=1")];
    assert.ok(thick.n > 1.15 * thin.n, JSON.stringify([thin, thick]));
  });

  test('each way to come and to go', async () => {
    const dir = await dark();
    const places = async (how) => {
      const { p } = await edit(dir, `clear; add koyu 0-3; text 'YAZI' 0-3 pos=center size=60 ${how}`);
      const { file } = await renderPreview(p);
      return (k) => bright(file, w, h, k);
    };
    const rise = await places('in=rise:1 out=drop:1');
    const mid = rise(45);
    assert.ok(rise(0).peak < 100 && rise(12).t > mid.t + 3 && rise(20).t <= rise(12).t && Math.abs(rise(12).l - mid.l) <= 1, JSON.stringify([rise(12), mid]));
    assert.ok(rise(78).t > mid.t + 3 && rise(89).peak < 100, JSON.stringify(rise(78)));
    const left = await places('in=left:1 out=right:1');
    assert.ok(left(10).l < left(45).l - 5 && left(80).l > left(45).l + 5 && Math.abs(left(10).t - left(45).t) <= 1, JSON.stringify([10, 45, 80].map(left)));
    const pop = await places('in=pop:1');
    const wide = (x) => x.r - x.l;
    assert.ok(wide(pop(4)) < 0.85 * wide(pop(45)) && wide(pop(16)) > 1.02 * wide(pop(45)), JSON.stringify([4, 16, 45].map((k) => wide(pop(k)))));
    const type = await places('in=type:2');
    assert.ok(type(18).l === type(75).l && type(18).r < type(75).r - 10 && type(5).n < type(18).n, JSON.stringify([type(18), type(75)]));
  });

  test('a cut under it, a dissolve, and a part that is drawn anew do not disturb it', async () => {
    const dir = await dark(6);
    const { p } = await edit(dir, "add koyu 0-3; text 'YAZI' 0.5-2.5 pos=center size=60 in=left:1.2 out=pop:0.8");
    const { file } = await renderPreview(p);
    const want = [16, 25, 34, 45, 60, 70].map((k) => bright(file, w, h, k));
    // The dissolve takes time away, so the text gets its own again.
    for (const ops of ['split 0.8 1.1 2.2', 'trim c2 in=4 out=4.3; fade c2 0.2; settext t1 range=0.5-2.5', "text 'x' 1-1.4 pos=top size=20 color=#404040"]) {
      const { p: cut } = await edit(dir, ops);
      const { file: other } = await renderPreview(cut);
      const got = [16, 25, 34, 45, 60, 70].map((k) => bright(other, w, h, k));
      got.forEach((g, i) => { for (const k of ['l', 'r', 't', 'b']) assert.ok(Math.abs(g[k] - want[i][k]) <= 1, `${ops}, ${i}: ${JSON.stringify([want[i], g])}`); });
    }
  });

  test('settings: shown, kept, taken away, refused', async () => {
    const dir = await dark();
    const { p } = await edit(dir, "add koyu 0-3; text 'Selam' 0-2 in=pop out=drop:0.8");
    assert.match(formatShow(p).join('\n'), /"Selam" +bottom in=pop out=drop:0.8/);
    const saved = JSON.parse(readFileSync(join(dir, 'kurgu.json'), 'utf8')).texts[0];
    assert.deepEqual([saved.enter, saved.leave], ['pop', 'drop:0.8']);
    assert.equal((await readProject(dir)).state.texts[0].leave, 'drop:0.8');
    const { p: less } = await edit(dir, 'settext t1 in=off out=left');
    assert.deepEqual([less.state.texts[0].enter, less.state.texts[0].leave], [undefined, 'left']);
    await assert.rejects(edit(dir, 'settext t1 in=jump'), /in must be rise, drop, left, right, pop, type, words or off/);
    await assert.rejects(edit(dir, 'settext t1 out=type'), /out must be rise, drop, left, right, pop or off/);
    await assert.rejects(edit(dir, 'settext t1 in=rise:50'), /between 0.1 and 10/);
  });
});

describe('captions word by word', { concurrency: 2 }, () => {
  const talk = async () => {
    const dir = tempDir();
    ff(['-f', 'lavfi', '-i', 'color=0x202020:s=640x360:r=30:d=4', '-f', 'lavfi', '-i', "aevalsrc='0.3*sin(2*PI*300*t)*lt(mod(t,0.5),0.35)':s=48000:d=4", '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'pcm_s16le', join(dir, 'konus.mov')]);
    // Words with their own times, one every half second.
    writeFileSync(join(dir, 'konus.json'), JSON.stringify({ segments: [{ start: 0, end: 4, text: 'bir iki üç dört beş altı yedi sekiz', words: 'bir iki üç dört beş altı yedi sekiz'.split(' ').map((word, i) => ({ word, start: i / 2, end: i / 2 + 0.35 })) }] }));
    await ingestAll(dir, ['konus.mov']);
    return dir;
  };

  test('only a few words at a time', async () => {
    const dir = await talk();
    const { p, lines } = await edit(dir, 'add konus; captions words=2 word=yellow in=pop');
    assert.match(lines.join('\n'), /captions: 4 at the bottom/);
    const all = captionsOf(openProject(dir));
    assert.deepEqual(all.map((c) => c.text), ['bir iki', 'üç dört', 'beş altı', 'yedi sekiz']);
    assert.match(formatShow(p).join('\n'), /captions +4 at the bottom, words=2 word=yellow in=pop/);
    const { p: off } = await edit(dir, 'captions words=off word=off in=off');
    assert.deepEqual(off.state.captions, {});
    assert.ok(captionsOf(off).length < 4);
    await assert.rejects(edit(dir, 'captions words=0.5'), /words must be a number from 1 to 12/);
    await assert.rejects(edit(dir, 'captions word=yelow'), /bad color/);
  });

  test('the colour goes from word to word with the voice', async () => {
    const dir = await talk();
    const { p } = await edit(dir, 'add konus; captions words=4 word=yellow size=40');
    const { file } = await renderPreview(p);
    // Where it is yellow: much red, little blue.
    const spot = (f) => {
      const all = ff(['-i', file, '-vf', `select=eq(n\\,${f}),format=rgb24`, '-frames:v', '1', '-f', 'rawvideo', '-']);
      let [n, x] = [0, 0];
      for (let i = 0; i < w * h; i++) if (all[3 * i] > 170 && all[3 * i + 1] > 170 && all[3 * i + 2] < 90) { n++; x += i % w; }
      return n < 20 ? null : x / n;
    };
    const across = [5, 20, 35, 50].map(spot);
    assert.ok(across.every((x, i) => x !== null && (i === 0 || x > across[i - 1] + 15)), across.join());
    // The next words begin on the left again.
    assert.ok(spot(66) !== null && spot(66) < across[1] - 15, `${spot(66)}`);
  });
});
