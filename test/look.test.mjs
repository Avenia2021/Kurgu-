import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { clip } from '../src/clip.mjs';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { imageTokens, look, sheetLayout } from '../src/look.mjs';
import { openProject } from '../src/project.mjs';
import { renderPreview } from '../src/render.mjs';
import { openView } from '../src/view.mjs';
import { colours, ff, frameIds, ingestAll, media, probeJson, seq, tempDir } from './helpers.mjs';

async function project(files, ops) {
  const dir = tempDir(files);
  await ingestAll(dir, files, ingestFile);
  if (ops) await edit(dir, ops);
  return openProject(dir);
}
const size = (file) => { const [s] = probeJson(file, '-show_entries', 'stream=width,height').streams; return [s.width, s.height]; };
// The source frame shown in cell k. Its whole picture is read, so nothing may be drawn over it.
const cell = (r, k, axis) => {
  const { cw, ch, cols, bar } = r.layout;
  return frameIds(r.file, { vf: `crop=${cw}:${ch}:${4 + (k % cols) * (cw + 4)}:${4 + Math.floor(k / cols) * (ch + bar + 4) + bar}`, axis })[0];
};

test('sheets always fit what an agent can see', () => {
  for (const aspect of [16 / 9, 9 / 16, 1, 4 / 5, 21 / 9, 4 / 3]) {
    for (let n = 1; n <= 48; n++) {
      const l = sheetLayout(n, aspect, { maxW: 1568 });
      const at = `n=${n} aspect=${aspect.toFixed(2)} ${JSON.stringify(l)}`;
      assert.ok(l.W <= 1568 && l.H <= 1568, at);
      assert.ok(l.cols * l.rows >= n && l.cols * (l.rows - 1) < n, at);
      assert.ok(l.cw % 2 === 0 && l.ch % 2 === 0, at);
      assert.ok(Math.abs(l.cw / l.ch - aspect) < aspect * 0.05, at);
    }
  }
  const { cols, rows, W, H } = sheetLayout(16, 16 / 9, { maxW: 1568 });
  assert.deepEqual([cols, rows, W, H], [4, 4, 1564, 996]);
  for (const aspect of [16 / 9, 9 / 16]) for (const n of [4, 6, 8, 12, 16, 24, 36, 48]) {
    const l = sheetLayout(n, aspect, { maxW: 1568 });
    assert.ok(imageTokens(l.W, l.H, 'claude') < 2500, `n=${n} costs ${imageTokens(l.W, l.H, 'claude')}`);
  }
});

test('token estimate follows the 28 px grid', () => {
  assert.equal(imageTokens(1564, 892, 'claude'), 56 * 32);
  assert.equal(imageTokens(960, 540, 'claude'), 35 * 20);
  assert.equal(imageTokens(960, 540, 'gemini'), null);
});

describe('look and clip', { concurrency: 3 }, () => {
  test('a sheet shows evenly spaced, correct frames of a source', async () => {
    const p = await project(['say.mp4']);
    const r = await look(p, { target: 'say', n: 9 });
    assert.deepEqual(size(r.file), [r.w, r.h]);
    assert.deepEqual([r.layout.cols, r.layout.rows], [3, 3]);
    assert.deepEqual(seq(0, 9).map((k) => cell(r, k)), seq(0, 9).map((k) => Math.floor((k + 0.5) * 20)));
    assert.match(r.lines.join('\n'), /9 frames of say 0\.00-6\.00/);
    assert.match(r.lines.join('\n'), /~\d+ tokens/);
    const part = await look(p, { target: 'say', when: '2-3', n: 48 });
    assert.deepEqual(seq(0, 30).map((k) => cell(part, k)), seq(60, 90));
  });

  test('one moment gives one large frame; --dense gives consecutive ones', async () => {
    const p = await project(['say.mp4']);
    const one = await look(p, { when: '2.5' });
    const { bar } = one.layout;
    assert.deepEqual(size(one.file), [960, 540 + bar]);
    assert.equal(frameIds(one.file, { vf: `crop=960:540:0:${bar}` })[0], 75);
    const corner = [...ff(['-i', one.file, '-vf', `crop=80:20:0:${bar},scale=1:1:flags=area,format=gray`, '-f', 'rawvideo', '-'])][0];
    assert.ok(corner > 225, `the label covers the corner of the picture: ${corner}`);
    const small = await look(p, { when: '2.5', w: 320 });
    assert.deepEqual(size(small.file), [320, 180 + small.layout.bar]);
    const dense = await look(p, { when: '2', dense: true });
    assert.deepEqual(seq(0, 12).map((k) => cell(dense, k)), seq(54, 66));
    const edge = await look(p, { when: '0', dense: true });
    assert.deepEqual(seq(0, 12).map((k) => cell(edge, k)), seq(0, 12));
    const last = await look(p, { when: '6' });
    assert.equal(frameIds(last.file, { vf: `crop=960:540:0:${last.layout.bar}` })[0], 179);
  });

  test('a photo is shown once, with its size, however it is asked for', async () => {
    const p = await project(['foto.jpg'], 'photo foto turn=90');
    for (const when of [undefined, '0-3', '2']) for (const dense of [false, true]) {
      const r = await look(p, { target: 'foto', when, dense });
      assert.deepEqual(size(r.file), [540, 720 + r.layout.bar]);
      assert.match(r.lines[1], /\| foto, 600x800 as edited$/);
    }
    assert.deepEqual(size((await look(p, { target: 'foto', hq: true })).file), [600, 800]);
  });

  test('all photos at once, each whole and with its name', async () => {
    const dir = tempDir(['say.mp4']);
    const COLOURS = { kirmizi: [200, 50, 40], yesil: [50, 160, 60], mavi: [40, 60, 200] };
    const shapes = { kirmizi: '400x300', yesil: '300x400', mavi: '900x300' };
    for (const [name, rgb] of Object.entries(COLOURS)) ff(['-f', 'lavfi', '-i', `color=0x${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}:s=${shapes[name]}`, '-frames:v', '1', '-pix_fmt', 'rgb24', join(dir, `${name}.png`)]);
    await ingestAll(dir, ['say.mp4', ...Object.keys(COLOURS).map((n) => `${n}.png`)], ingestFile);
    await edit(dir, 'photo mavi turn=90');
    const p = openProject(dir);
    const r = await look(p, { target: 'photos' });
    const { cw, ch, cols, bar } = r.layout;
    const ids = Object.keys(p.sources).filter((id) => id !== 'say');
    const at = (k, x, y) => [...ff(['-i', r.file, '-vf', `crop=8:8:${4 + (k % cols) * (cw + 4) + Math.round(x * (cw - 8))}:${4 + Math.floor(k / cols) * (ch + bar + 4) + bar + Math.round(y * (ch - 8))},scale=1:1:flags=area:in_color_matrix=bt601,format=rgb24`, '-f', 'rawvideo', '-'])];
    const like = (got, want) => got.every((v, i) => Math.abs(v - want[i]) < 14);
    ids.forEach((id, k) => {
      assert.ok(like(at(k, 0.5, 0.5), COLOURS[id]), `${id}: ${at(k, 0.5, 0.5)}`);
      // The cells have the shape of the middle one: a wider photo leaves room above, a narrower one at the sides.
      assert.deepEqual([like(at(k, 0.01, 0.5), COLOURS[id]), like(at(k, 0.5, 0.01), COLOURS[id])], [id !== 'mavi', id !== 'kirmizi'], id);
    });
    assert.match(r.lines[1], /\| 3 photos: /);
    for (const id of ids) assert.ok(r.lines[1].includes(id));
    await assert.rejects(look(await project(['say.mp4']), { target: 'photos' }), /there is no photo here/);
    for (const kind of ['grid', 'hq']) await assert.rejects(look(p, { target: 'photos', [kind]: true }), new RegExp(`--${kind} is for one of them, e\\.g\\. look ${ids[0]} --${kind}`));
    for (const kind of ['sound', 'strip', 'dense']) await assert.rejects(look(p, { target: 'photos', [kind]: true }), new RegExp(`--${kind} is for videos and sounds, not for photos`));
    assert.deepEqual((await look(p, { target: 'photos', when: '2-3' })).lines[1].split('| ')[1], `photos 2 to 3 of 3: ${ids.slice(1).join(' ')}`);
  });

  test('the timeline is shown as edited without rendering all of it', async () => {
    const p = await project(['dikine.mp4'], `canvas 1080x1920; add dikine 1-2 4-6; text 'Merhaba' 2.5-3`);
    const r = await look(p, { target: 'tl', when: '0-2', n: 4 });
    assert.deepEqual(seq(0, 4).map((k) => cell(r, k, 'y')), [37, 52, 127, 142]);
    assert.ok(!existsSync(p.at('preview.mp4')));
    const later = await look(p, { when: '1.5' });
    assert.deepEqual(size(later.file), [540, 960 + later.layout.bar]);
    assert.match(basename(later.file), /^tl-v1_/);
  });

  test('the strip lines up frames, sound, cuts and silence', async () => {
    const p = await project(['dikine.mp4', 'sessiz.mp4', 'muzik.mp3'], 'add dikine 0.5-1.5 4-5');
    const s = await look(p, { target: 'dikine', when: '0-6', strip: true });
    assert.deepEqual(size(s.file), [s.w, s.h]);
    assert.ok(s.w <= 1568 && s.w > 1400);
    for (const sec of [0.1, 0.9, 2.2, 3.7, 5.9]) {
      const frame = frameIds(s.file, { vf: `crop=8:${s.h - 156}:${Math.round((sec / 6) * s.w) - 4}:0`, axis: 'y' })[0];
      assert.ok(Math.abs(frame - sec * 30) <= 12, `at ${sec} stands frame ${frame}`);
    }
    assert.match(s.lines.join('\n'), /silence: 1\.0\d-2\.0\d 3\.0\d-4\.0\d/);
    const t = await look(p, { target: 'tl', strip: true });
    assert.match(t.lines.join('\n'), /cuts: 1\.00 \(c1\|c2\)/);
    for (const target of ['sessiz', 'muzik']) {
      const r = await look(p, { target, strip: true });
      assert.deepEqual(size(r.file), [r.w, r.h]);
    }
    const wave = await look(p, { target: 'muzik' });
    assert.ok(wave.h < 200);
  });

  test('pictures of a strip change exactly where the picture does, and no clip is left out', async () => {
    const p = await project(['dikine.mp4', 'sahne.mp4'], 'add dikine 0-1 4-4.2 2-5.8');
    const t = await look(p, { target: 'tl', strip: true });
    const shows = (sec) => frameIds(t.file, { vf: `crop=8:${t.h - 156}:${Math.round((sec / 5) * t.w) - 4}:0`, axis: 'y' })[0];
    const near = (sec, frame) => assert.ok(Math.abs(shows(sec) - frame) <= 10, `${sec} shows frame ${shows(sec)}, not ${frame}`);
    near(0.96, 26);
    near(1.1, 123);
    near(1.25, 65);
    near(4.9, 170);

    // Red until 1.0, then blue; the file says so with a scene change.
    const s = await look(p, { target: 'sahne', when: '0-1.7', strip: true });
    const colour = (sec) => { const [r, , b] = ff(['-i', s.file, '-vf', `crop=4:40:${Math.round((sec / 1.7) * s.w) - 2}:20,scale=1:1:flags=area,format=rgb24`, '-f', 'rawvideo', '-']); return r > b ? 'red' : 'blue'; };
    assert.deepEqual([0.02, 0.97, 1.03, 1.68].map(colour), ['red', 'red', 'blue', 'blue']);
    assert.match(s.lines.join('\n'), /^scene changes: 1\.00 \(yellow\)$/m);
  });

  test('consecutive frames of a slower file are not shown twice', async () => {
    // One after the other: the first video read in decides the frame rate of the canvas.
    const dir = tempDir(['r60.mp4', 'say.mp4']);
    for (const f of ['r60.mp4', 'say.mp4']) await ingestFile(dir, join(dir, f));
    const p = openProject(dir);
    assert.equal(p.state.canvas.fps, 60);
    const r = await look(p, { target: 'say', when: '2-2.4', dense: true });
    assert.deepEqual(seq(0, 12).map((k) => cell(r, k)), seq(60, 72));
    const at = await look(p, { target: 'say', when: '3', dense: true });
    assert.deepEqual(seq(0, 12).map((k) => cell(at, k)), seq(84, 96));
    const fast = await look(p, { target: 'r60', when: '2', dense: true });
    assert.deepEqual(seq(0, 12).map((k) => cell(fast, k)), seq(114, 126));
  });

  test('a strip is drawn where a clip is a hair longer than the pictures in it are wide', async () => {
    // 150 frames over eight pictures: 19 frames take 199 pixels of the width, and a picture has 196.
    const p = await project(['dikine.mp4', 'sahne.mp4'], 'canvas 1920x1080; add dikine 0-0.6333 1-5.3667');
    const t = await look(p, { target: 'tl', strip: true });
    assert.deepEqual(size(t.file), [t.w, t.h]);
  });

  test('the strip of a timeline shows the pauses of the clips, whatever music plays', async () => {
    const p = await project(['say.mp4', 'sessiz.mp4', 'muzik.mp3'], 'add say 0-3; add sessiz 0-1; add say 4-5; music muzik vol=-3');
    const { file, h, lines } = await look(p, { target: 'tl', strip: true });
    const text = lines.join('\n');
    assert.match(text, /silence: 1\.0\d-2\.0\d 3\.0\d-4\.0\d \(green\)/, text);
    assert.match(text, /blue is the own sound of the clips, orange the music/, text);
    // The wave between the pauses is there, in the pause only its flat line is.
    const blue = (sec) => { const w = size(file)[0]; const raw = ff(['-i', file, '-vf', `crop=20:130:${Math.round((sec / 5) * w)}:${h - 156},format=rgb24`, '-f', 'rawvideo', '-']); let n = 0; for (let i = 0; i < raw.length; i += 3) if (raw[i + 2] > 180) n++; return n; };
    assert.ok(blue(0.5) > 5 * blue(1.5), `${blue(0.5)} against ${blue(1.5)}`);
    // In the pause the music shows, behind the words it is hidden where it is quieter.
    const orange = (sec) => { const w = size(file)[0]; const raw = ff(['-i', file, '-vf', `crop=20:130:${Math.round((sec / 5) * w)}:${h - 156},format=rgb24`, '-f', 'rawvideo', '-']); let n = 0; for (let i = 0; i < raw.length; i += 3) if (raw[i] > 130 && raw[i + 2] < 90) n++; return n; };
    assert.ok(orange(1.5) > 500 && orange(0.5) < orange(1.5) / 2, `${orange(1.5)} and ${orange(0.5)}`);
    const q = await project(['sessiz.mp4', 'muzik.mp3'], 'add sessiz 0-2; music muzik');
    const only = (await look(q, { target: 'tl', strip: true })).lines.join('\n');
    assert.doesNotMatch(only, /silence|blue/, only);
  });

  test('pictures keep the colours of the video', async () => {
    const p = await project(['sahne.mp4'], 'add sahne');
    const about = (file, { strip }) => {
      // As any program shows a JPEG: full range, the older matrix.
      const raw = ff(['-i', file, '-vf', `crop=40:40:${strip ? '20:20' : '200:120'},scale=1:1:flags=area:in_color_matrix=bt601,format=rgb24`, '-f', 'rawvideo', '-']);
      return [...raw];
    };
    const shots = [
      [{ target: 'sahne', when: '0.5' }, [255, 0, 0]], [{ target: 'tl', when: '1.5' }, [0, 0, 255]], [{ target: 'sahne', when: '0.5', hq: true }, [255, 0, 0]],
      [{ target: 'sahne', when: '0-0.9', strip: true }, [255, 0, 0]], [{ target: 'sahne', when: '0.5', out: join(p.dir, 'kare.png') }, [255, 0, 0]],
    ];
    for (const [ask, want] of shots) {
      const got = about((await look(p, ask)).file, ask);
      assert.ok(got.every((v, i) => Math.abs(v - want[i]) < 8), `${JSON.stringify(ask)}: ${got}`);
    }
  });

  test('a look at a long uncut clip draws only the frames it shows', async () => {
    const p = await project(['uzun.mp4'], 'canvas 9:16; add uzun');
    const r = await look(p, { target: 'tl', n: 6 });
    const made = readdirSync(p.at('seg')).map((f) => /_(\d+)-(\d+)\.mp4$/.exec(f).slice(1).map(Number));
    assert.deepEqual([made.length, ...new Set(made.map(([a, b]) => b - a))], [6, 1]);
    assert.ok(existsSync(r.file));
    // Short clips are made whole, so the preview finds them ready.
    const { p: q } = await edit(p.dir, 'clear; add uzun 0-3 10-13');
    await look(q, { target: 'tl', n: 6 });
    assert.equal((await renderPreview(q)).encoded, 0);
  });

  test('--hq shows the very frame that the small copy shows', async () => {
    const p = await project(['kamera.mts', 'slayt.mp4']);
    for (const [id, times] of [['kamera', [0, 0.72, 2.6, 5.9]], ['slayt', [0.2, 3, 7.4, 11]]]) {
      const ids = frameIds(p.at('src', id, 'proxy.mp4'));
      const seen = await Promise.all(times.map(async (t) => frameIds((await look(p, { target: id, when: String(t), hq: true })).file)[0]));
      assert.deepEqual(seen, times.map((t) => ids[Math.round(t * p.state.canvas.fps)]), id);
    }
  });

  test('--hq reads the original file', async () => {
    const p = await project(['r23976.mp4', 'foto.jpg']);
    const r = await look(p, { target: 'r23976', when: '1.5', hq: true });
    assert.deepEqual(size(r.file), [640, 360]);
    assert.ok(Math.abs(frameIds(r.file)[0] - 36) <= 1);
    assert.deepEqual(size((await look(p, { target: 'foto', when: '1', hq: true })).file), [800, 600]);
    await assert.rejects(look(p, { target: 'r23976', when: '1-2', hq: true }), /--hq.*one moment/);
  });

  test('clips are small, sounded and the right length', async () => {
    const p = await project(['say.mp4', 'muzik.mp3'], 'add say 0-1 4-6');
    const facts = (f) => {
      const { streams, format } = probeJson(f, '-show_format', '-show_streams');
      return { kinds: streams.map((s) => s.codec_type).sort().join(), h: streams.find((s) => s.height)?.height, dur: Number(format.duration) };
    };
    const a = await clip(p, { target: 'say', when: '1-3' });
    assert.deepEqual([facts(a.file).kinds, facts(a.file).h], ['audio,video', 360]);
    assert.ok(Math.abs(facts(a.file).dur - 2) < 0.05);
    assert.deepEqual(frameIds(a.file), seq(30, 90));
    const b = await clip(p, { when: '0.5-1.5', h: 240 });
    assert.deepEqual(frameIds(b.file), [...seq(15, 30), ...seq(120, 135)]);
    assert.equal(facts(b.file).h, 240);
    const c = await clip(p, { target: 'muzik', when: '1-3' });
    assert.deepEqual([facts(c.file).kinds, basename(c.file).endsWith('.m4a')], ['audio', true]);
    assert.ok(statSync(a.file).size < 400_000);
  });

  test('--out chooses the file, mistakes are explained', async () => {
    const p = await project(['say.mp4', 'sessiz.mp4']);
    const out = join(p.dir, 'kare.png');
    assert.equal((await look(p, { target: 'say', when: '1', out })).file, out);
    assert.equal((await look(p, { target: 'say', when: '2', out })).file, out);
    await assert.rejects(look(p, { target: 'say', when: '1', out: join(p.dir, 'say.mp4') }), /source file/);
    await assert.rejects(look(p, { target: 'say', when: '1', out: join(p.dir, 'kare.txt') }), /\.jpg or \.png/);
    await assert.rejects(look(p, {}), /say what to look at: (say, sessiz|sessiz, say)/);
    await assert.rejects(look(p, { target: 'tl' }), /timeline is empty/);
    await assert.rejects(look(p, { target: 'yok' }), /no source "yok"/);
    await assert.rejects(look(p, { target: 'say', when: '9' }), /say is 6\.00s long/);
    await assert.rejects(look(p, { target: 'say', n: 80 }), /-n.*48/);
  });
});

test('what is set at percents read off the grid lies between its lines, in a frame of another shape, too', async () => {
  const dir = tempDir();
  ff(['-f', 'lavfi', '-i', 'color=0x606060:s=640x360:r=30:d=1', '-pix_fmt', 'yuv420p', join(dir, 'gri.mp4')]);
  await ingestFile(dir, join(dir, 'gri.mp4'));
  await edit(dir, 'canvas 9:16; add gri 0-1; area c1 30%,60% 20%,20% box soft=0 light=60');
  const r = await look(openProject(dir), { target: 'tl', when: '0.5', grid: true });
  const { cw, ch, bar } = r.layout;
  assert.ok(ch > cw);
  const lightAt = (x, y) => colours(r.file, 1, 1, `crop=4:4:${Math.round((cw * x) / 100) - 2}:${bar + Math.round((ch * y) / 100) - 2}`)[0][0];
  for (const [x, y] of [[22, 55], [38, 55], [22, 68], [38, 68], [35, 52]]) assert.ok(lightAt(x, y) > 130, `inside, ${x} ${y}: ${lightAt(x, y)}`);
  for (const [x, y] of [[18, 55], [42, 55], [18, 68], [42, 68], [35, 48], [35, 72]]) assert.ok(lightAt(x, y) < 110, `outside, ${x} ${y}: ${lightAt(x, y)}`);
});

test('a grid over one picture tells where things are, in the percent that operations take', async () => {
  const dir = tempDir();
  ff(['-f', 'lavfi', '-i', 'color=0x808080:s=640x360:r=30:d=1', '-pix_fmt', 'yuv420p', join(dir, 'gri.mp4')]);
  await ingestFile(dir, join(dir, 'gri.mp4'));
  const p = openProject(dir);
  const r = await look(p, { target: 'gri', when: '0.5', grid: true });
  assert.match(r.file, /gri_0\.50_grid\.jpg$/);
  assert.match(r.lines[1], /\| gri at 0\.50, with a line every 10%$/);
  const { cw, ch, bar } = r.layout;
  assert.deepEqual([cw, ch], [960, 540]);
  // A row and a column with no label in them: grey but for the lines.
  const line = (vf, n) => colours(r.file, vf === 'x' ? n : 1, vf === 'x' ? 1 : n, vf === 'x' ? `crop=${cw}:2:0:${bar + 240}` : `crop=2:${ch}:430:${bar}`).map(([a, b, c]) => (a + b + c) / 3);
  for (const [axis, n] of [['x', cw], ['y', ch]]) {
    const values = line(axis, n);
    const marked = values.flatMap((v, i) => (Math.abs(v - 128) > 25 ? [i] : []));
    const near = (k) => marked.some((i) => Math.abs(i - (n * k) / 10) <= 2);
    assert.ok([1, 2, 3, 4, 5, 6, 7, 8, 9].every(near), `${axis}: ${marked}`);
    assert.ok(marked.every((i) => Math.abs(((i / n) * 10) - Math.round((i / n) * 10)) < 0.12), `${axis}: ${marked}`);
  }
  // At the edges stand the numbers.
  assert.ok(colours(r.file, 1, 1, `crop=24:16:${Math.round(cw * 0.2) - 12}:${bar + 2}`)[0][0] !== 128);
  // A photo has only one moment. Where a part of it was cut off, crop= still counts in all of it.
  copyFileSync(media('foto.jpg'), join(dir, 'foto.jpg'));
  await ingestFile(dir, join(dir, 'foto.jpg'));
  await ingestFile(dir, media('muzik.mp3'));
  assert.match((await look(openProject(dir), { target: 'foto', grid: true })).lines.join('\n'), /_grid\.jpg\n\d+x\d+ ~\d+ tokens \| foto, \d+x\d+, with a line every 10%$/);
  await edit(dir, 'photo foto crop=10%,0%,80%,60%');
  const note = async () => (await look(openProject(dir), { target: 'foto', grid: true })).lines.at(-1);
  assert.match(await note(), /^note: crop= counts in the whole photo; what is seen here is 10-90% across and 0-60% down of it$/);
  await edit(dir, 'photo foto frame=5');
  assert.match(await note(), /^note: crop= counts in the whole photo; what is seen here inside its frame is 10-90% across and 0-60% down of it$/);
  await edit(dir, 'photo foto crop=off');
  assert.match(await note(), /^note: crop= counts in the photo without its frame$/);
  await assert.rejects(look(openProject(dir), { target: 'muzik', when: '1', grid: true }), /"muzik" has no picture/);
  await assert.rejects(look(p, { target: 'gri', grid: true }), /--grid shows one moment, e\.g\. look gri 0\.5 --grid/);
  await assert.rejects(look(p, { target: 'gri', when: '0.5', grid: true, sound: true }), /--sound and --grid are two pictures; ask for one/);
});

test('a long clip that something is drawn on is seen right in every part of it', async () => {
  // Its picture is made in parts of ten seconds.
  const p = await project(['uzun.mp4'], 'add uzun 0-18; color c1 light=10');
  const seen = await (await openView(p, 'tl')).locate([60, 330, 450]);
  assert.deepEqual(seen.map(({ file, frame }) => frameIds(p.at(file))[frame]), [60, 330, 450]);
  const { file } = await clip(p, { target: 'tl', when: '8-17', h: 180 });
  assert.deepEqual(frameIds(file), seq(240, 510));
});
