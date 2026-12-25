import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { openProject } from '../src/project.mjs';
import { renderFinal, renderPreview } from '../src/render.mjs';
import { colours, ff, frameIds, ingestAll, media, oneScene, probeJson, seq, tempDir } from './helpers.mjs';
import { spawnSync } from 'node:child_process';

async function project(files, ops, make = () => {}) {
  const dir = tempDir(files);
  const extra = make(dir) ?? [];
  await ingestAll(dir, [...files, ...extra], ingestFile);
  if (ops) await edit(dir, ops);
  return openProject(dir);
}
const loudness = (file) => {
  const { stderr } = spawnSync('ffmpeg', ['-hide_banner', '-nostdin', '-i', file, '-map', '0:a', '-af', 'loudnorm=print_format=json', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = JSON.parse(stderr.slice(stderr.lastIndexOf('{'), stderr.lastIndexOf('}') + 1));
  return { i: Number(m.input_i), tp: Number(m.input_tp) };
};
// Seconds at which a tone starts or stops. Players follow the timestamps, so those must be even too.
const edges = (file) => {
  const pts = probeJson(file, '-select_streams', 'a', '-show_entries', 'packet=pts').packets.map((x) => x.pts);
  assert.deepEqual([...new Set(pts.slice(1).map((t, i) => t - pts[i]))], [1024], 'gaps in the sound');
  const raw = ff(['-i', file, '-map', '0:a', '-af', 'aformat=sample_fmts=s16:sample_rates=48000:channel_layouts=mono', '-f', 's16le', '-']);
  const pcm = new Int16Array(raw.buffer, raw.byteOffset, raw.length >> 1);
  const out = [];
  let on = false;
  for (let i = 0; i + 240 <= pcm.length; i += 240) {
    let peak = 0;
    for (let k = i; k < i + 240; k++) peak = Math.max(peak, Math.abs(pcm[k]));
    if (peak > 1500 !== on) { on = !on; out.push(i / 48000); }
  }
  return out;
};
const facts = (file) => {
  const { streams, packets } = probeJson(file, '-show_entries', 'stream=codec_type,width,height,duration,nb_frames:packet=pts,stream_index');
  return { v: streams.find((s) => s.codec_type === 'video'), a: streams.find((s) => s.codec_type === 'audio'), pts: packets.filter((x) => x.stream_index === 0).map((x) => x.pts) };
};

describe('final', { concurrency: 2 }, () => {
  test('the final shows exactly the frames of the preview, whatever the source rate', async () => {
    const p = await project(['say.mp4', 'r60.mp4', 'r23976.mp4', 'degisken.mkv'],
      `canvas 1280x720 fps=30 fit=contain; add say 0.5-1.5; add r60 1-2.2; add r23976 0.7-1.9; add degisken 0.9-3.1 3.5-4.7; add say 5.9667-end; text 'yazı' 0.2-0.6`);
    const preview = await renderPreview(p);
    const want = frameIds(preview.file);
    for (const encoder of ['x264', 'auto']) {
      const r = await renderFinal(p, { encoder, out: join(p.dir, `${encoder}.mp4`) });
      assert.deepEqual(frameIds(r.file), want, r.encoder);
      const { v, a, pts } = facts(r.file);
      assert.deepEqual([v.width, v.height, Number(v.nb_frames)], [1280, 720, want.length]);
      assert.deepEqual(pts, seq(0, want.length).map((i) => i * 512));
      assert.ok(Math.abs(a.duration - want.length / 30) < 0.04, `${a.duration}`);
      const { i, tp } = loudness(r.file);
      assert.ok(Math.abs(i + 14) < 1 && tp <= -0.8, `${i} LUFS, ${tp} dBTP`);
    }
  });

  test('camcorder files, long pauses and other rates give the frames of the preview, too', async () => {
    const p = await project(['kamera.mts', 'slayt.mp4', 'say.mp4'], `canvas 640x360 fps=25
      add kamera 0-0.2 0.6-1 2.32-2.9 4.44-4.8 5.6-end
      add slayt 0.4-2 3-4.6 7.2-9 10-11.6
      add say 1.56-2.4 3.16-3.6`);
    const want = frameIds((await renderPreview(p)).file);
    const r = await renderFinal(p, { encoder: 'x264' });
    const got = frameIds(r.file);
    const off = want.map((v, i) => [i, v, got[i]]).filter(([, a, b]) => a !== b);
    assert.deepEqual([got.length, off.map(([i, a, b]) => `frame ${i}: ${b} instead of ${a}`)], [want.length, []]);
  });

  test('fades show the same frames in preview and final, whatever the files', async () => {
    const p = await project(['kamera.mts', 'say.mp4', 'slayt.mp4', 'foto.jpg'], `canvas 640x360 fps=25
      add kamera 1-2 3.04-4; add say 1.52-2.4; add slayt 3-4.6; add foto 0-1; fade all 0.4 slideup; fade c4 1 slideup; fade start end 0.2`);
    oneScene(p.dir, 'kamera', 'say', 'slayt');
    const [a, b] = [(await renderPreview(p)).file, (await renderFinal(p, { encoder: 'x264' })).file];
    // The picture that goes moves out at the top, the one that comes enters from below.
    for (const [name, y] of [['top', '0'], ['bottom', 'ih-16']]) {
      const read = (f) => frameIds(f, { vf: `crop=iw:16:0:${y}` }).slice(5, 111 - 5);
      const [x, z] = [read(a), read(b)];
      assert.deepEqual(z.flatMap((v, i) => (v === x[i] ? [] : [`frame ${i + 5}: ${v} instead of ${x[i]}`])), [], name);
      assert.ok(new Set(x).size > 50, `${new Set(x).size} different frames`);
    }
    assert.equal(readdirSync(p.at('final')).some((f) => /tmp|side/.test(f)), false, 'nothing is left behind');
  });

  test('blurred sides and a zoom inside a fade look the same in preview and final', async () => {
    const p = await project(['say.mp4', 'sahne.mp4'], 'canvas 360x640 fit=blur; add say 1-1.6; add sahne 1.2-1.8; fit c2 cover zoom=1.5; fade c2 0.4');
    const small = (f) => [...ff(['-i', f, '-vf', 'scale=12:20:flags=area,format=gray', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-'])];
    const [a, b] = [small((await renderPreview(p)).file), small((await renderFinal(p, { encoder: 'x264' })).file)];
    assert.equal(a.length, 36 * 240);
    for (let i = 0; i < 36; i++) {
      const off = seq(i * 240, i * 240 + 240).reduce((n, k) => n + Math.abs(a[k] - b[k]), 0) / 240;
      assert.ok(off < 4, `frame ${i}: ${off.toFixed(1)} apart`);
    }
  });

  test('a source with narrow pixels shows the same part in preview and final', async () => {
    const p = await project(['genis.mp4'], 'canvas 360x640; add genis 1-1.2 1.5-1.7; fit c2 cover x=0.6 zoom=1.3');
    const [a, b] = [(await renderPreview(p)).file, (await renderFinal(p, { encoder: 'x264' })).file];
    const row = (f, n) => [...ff(['-i', f, '-vf', `select='eq(n,${n})',scale=36:1:flags=area,format=gray`, '-frames:v', '1', '-f', 'rawvideo', '-'])];
    for (const n of [2, 8]) {
      const [x, y] = [row(a, n), row(b, n)];
      const off = x.reduce((s, v, i) => s + Math.abs(v - y[i]), 0) / x.length;
      assert.ok(off < 6, `frame ${n}: ${off.toFixed(1)} apart\n${x}\n${y}`);
    }
  });

  test('a sound that is far too loud is brought down like any other', async () => {
    const p = await project(['say.mp4'], null, (dir) => {
      ff(['-f', 'lavfi', '-i', "aevalsrc='sgn(sin(2*PI*2500*t))':s=48000:c=stereo:d=3", join(dir, 'gur.wav')]);
      return ['gur.wav'];
    });
    await edit(p.dir, 'add say 0-3; mute all; music gur vol=12');
    const r = await renderFinal(openProject(p.dir), { encoder: 'x264' });
    assert.ok(r.loudness > 0, `${r.loudness}`);
    assert.ok(Math.abs(loudness(r.file).i + 14) < 1, `${loudness(r.file).i} LUFS`);
  });

  test('the sound stays with the picture after levelling, steady or uneven', async () => {
    // Tones at 0-1, 2-3, 4-5 of the source; the timeline moves them to known places. The length is
    // no whole tenth of a second, because loudnorm works in blocks of that size. A quiet recording
    // with one loud moment makes it hold the peak down, which is its other way of working.
    for (const levels of ['vol all 0', 'vol all -20; vol c1 0']) {
      const p = await project(['say.mp4'], `add say 0.9-1.1 1.5-2.5 3.5-6 0-5.9667; ${levels}`);
      const r = await renderFinal(p, { encoder: 'x264' });
      const want = [0, 0.1, 0.7, 1.2, 1.7, 2.7, 3.7, 4.7, 5.7, 6.7, 7.7, 8.7];
      const got = edges(r.file);
      assert.equal(got.length, want.length, `${levels}: ${got}`);
      assert.ok(got.every((t, i) => Math.abs(t - want[i]) < 0.012), `${levels}: ${got}`);
      const { i } = loudness(r.file);
      assert.ok(Math.abs(i + 14) < 2, `${levels}: ${i} LUFS`);
      assert.ok(Math.abs(i - r.level) < 0.3, `${levels}: said ${r.level}, measured ${i}`);
    }
  });

  test('a turned phone video and a 10-bit HEVC one keep their orientation and frames', async () => {
    const p = await project(['dik.mp4'], 'add dik 1-2; add hevc 0.5-1', (dir) => {
      ff(['-i', media('say.mp4'), '-t', '2', '-an', '-pix_fmt', 'yuv420p10le', '-c:v', 'libx265', '-preset', 'ultrafast', '-x265-params', 'log-level=error', '-tag:v', 'hvc1', join(dir, 'hevc.mov')]);
      return ['hevc.mov'];
    });
    const landscape = p.state.canvas.w > p.state.canvas.h;
    const axis = landscape ? 'x' : 'y';
    const [a, b] = [await renderPreview(p), await renderFinal(p)];
    assert.deepEqual(frameIds(b.file, { axis }), frameIds(a.file, { axis }));
    const grey = (f, t) => [...ff(['-ss', String(t), '-i', f, '-frames:v', '1', '-vf', 'scale=24:24:flags=area,format=gray', '-f', 'rawvideo', '-'])];
    for (const t of [0.5, 1.2]) {
      const [x, y] = [grey(a.file, t), grey(b.file, t)];
      const off = x.map((v, i) => Math.abs(v - y[i]));
      // The crop may land one or two pixels apart, which only shows in the squares along an edge.
      assert.ok(off.reduce((s, v) => s + v, 0) / off.length < 2 && Math.max(...off) < 40, `picture differs at ${t}: ${off}`);
    }
  });

  test('the second final reuses every piece; one edit redoes one piece', async () => {
    const p = await project(['say.mp4'], `add say 0-1 2-3 4-5`);
    const first = await renderFinal(p);
    assert.deepEqual([first.encoded, first.file], [3, join(p.dir, 'Bitenler', `${basename(p.dir)}_final.mp4`)]);
    const again = await renderFinal(p);
    assert.deepEqual([again.encoded, again.cached, again.file], [0, 3, first.file]);
    const tracks = (dir) => readdirSync(join(dir, '.kurgu', 'final')).filter((f) => f.endsWith('.m4a')).map((f) => `${f} ${statSync(join(dir, '.kurgu', 'final', f)).mtimeMs}`);
    const [track] = tracks(p.dir);
    const { p: titled } = await edit(p.dir, `text 'x' 0-1`);
    const retitled = await renderFinal(titled);
    assert.deepEqual([retitled.encoded, retitled.loudness, retitled.level, retitled.clipped, tracks(p.dir)], [1, first.loudness, first.level, first.clipped, [track]]);
    const { p: q } = await edit(p.dir, 'trim c2 in+=0.5');
    assert.deepEqual([(await renderFinal(q)).encoded, tracks(p.dir).length], [1, 2]);
    const { p: r } = await edit(p.dir, 'trim c3 out-=0.5');
    assert.deepEqual([(await renderFinal(r)).encoded, tracks(p.dir).length], [0, 3], 'what is left of a piece is used as it is');
  });

  test('noisy footage does not blow up the file, clean footage keeps its quality', async () => {
    const p = await project([], '', (dir) => {
      ff(['-f', 'lavfi', '-i', 'color=gray:s=640x360:r=30:d=4', '-vf', 'noise=alls=60:allf=t', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '12', join(dir, 'kar.mp4')]);
      return ['kar.mp4'];
    });
    await edit(p.dir, 'add kar');
    for (const encoder of ['x264', 'auto']) {
      const r = await renderFinal(openProject(p.dir), { encoder, out: join(p.dir, `${encoder}.mp4`) });
      const mbit = (statSync(r.file).size * 8) / 4 / 1e6;
      assert.ok(mbit > 1.5 && mbit < 6, `${r.encoder}: ${mbit.toFixed(1)} Mbit/s for 640x360`);
    }
  });

  test('silence, single frames and music without clips sound', async () => {
    const p = await project(['sessiz.mp4', 'foto.jpg'], 'add sessiz 1-1.0333; add foto 0-0.5; add sessiz 2-2.5');
    const r = await renderFinal(p);
    assert.equal(facts(r.file).v.nb_frames, '31');
    assert.equal(frameIds(r.file)[0], 30);
    assert.ok(facts(r.file).a);
  });

  test('photos held upright and see-through logos look the same in preview and final', async () => {
    const p = await project(['yan.jpg', 'saydam.png'], 'canvas 640x360 fit=contain; add yan 0-0.2; add saydam 0-0.2 fit=cover');
    const files = [(await renderPreview(p)).file, (await renderFinal(p)).file];
    // Upright the photo fills 270 of 640 pixels in the middle, red in the top quarter.
    const part = (vf, want) => files.forEach((f) => {
      const [got] = colours(f, 1, 1, `scale=640:360,${vf}`);
      assert.ok(got.every((x, i) => Math.abs(x - want[i]) < 25), `${basename(f)} ${vf}: ${got} instead of ${want}`);
    });
    part('crop=240:70:200:10', [255, 0, 0]);
    part('crop=240:240:200:100', [48, 96, 192]);
    part('crop=160:340:10:10', [0, 0, 0]);
    part("select='eq(n,8)',crop=300:340:10:10", [255, 255, 255]);
    part("select='eq(n,8)',crop=300:340:330:10", [0, 0, 0]);
  });

  test('a small change in a long clip redoes only what lies around it', async () => {
    const p = await project(['uzun.mp4'], 'add uzun 0-60');
    const made = () => readdirSync(p.at('final')).filter((f) => f.endsWith('.mp4')).map((f) => /_(\d+)-(\d+)\.mp4$/.exec(f).slice(1).map(Number)).map(([a, b]) => b - a);
    const first = await renderFinal(p);
    assert.deepEqual([first.encoded, made().sort()], [3, [600, 600, 600]]);
    const frames = (n) => n.reduce((a, b) => a + b, 0);
    const change = async (ops) => { const before = frames(made()); const { p: next } = await edit(p.dir, ops); const r = await renderFinal(next); return { ...r, drawn: frames(made()) - before }; };
    const titled = await change(`text 'x' 25-26`);
    assert.deepEqual([titled.encoded, titled.drawn], [2, 450], 'the title, and from there to the next part');
    const same = frameIds(titled.file);
    assert.deepEqual([same.slice(0, 740), same.slice(790)], [seq(0, 740), seq(790, 1800)], 'every frame once and in its place');
    assert.equal((await change('rmtext t1')).encoded, 0, 'as it was before');
    const shorter = await change('trim c1 out=47.5');
    assert.deepEqual([shorter.encoded, shorter.frames, frameIds(shorter.file)], [0, 1425, seq(0, 1425)]);
    const cut = await change('trim c1 in=2');
    assert.deepEqual([cut.drawn, frameIds(cut.file)], [540, seq(60, 1425)], 'only the part it begins in');
  });

  test('what appears under its name while it is made is not written over, and what a broken one left goes', async () => {
    const p = await project(['say.mp4'], 'add say 0-1');
    mkdirSync(join(p.dir, 'Bitenler'));
    const at = (name) => join(p.dir, 'Bitenler', name);
    const name = `${basename(p.dir)}_final`;
    const dead = spawnSync(process.execPath, ['-e', '']).pid;
    const left = [`final.${dead}.wav`, `join.${dead}.ffconcat`, `final/abc_0-30.mp4.${dead}.tmp.mp4`, `seg/abc_0-30.mp4.${dead}.side1.mp4`, `times.${dead}.4.txt`];
    const stays = [`final.${process.ppid}.wav`, 'final/abc_0-30.mp4', 'seg/x.mp4'];
    for (const f of ['final', 'seg']) mkdirSync(p.at(f), { recursive: true });
    for (const f of [...left, ...stays]) writeFileSync(p.at(f), 'x');
    const { file } = await renderFinal(p, { progress: (x) => { if (x > 0 && !existsSync(at(`${name}.mp4`))) writeFileSync(at(`${name}.mp4`), 'mine'); } });
    assert.equal(basename(file), `${name}-2.mp4`);
    assert.equal(readFileSync(at(`${name}.mp4`), 'utf8'), 'mine');
    assert.deepEqual([...left, ...stays].filter((f) => existsSync(p.at(f))), stays);
    await edit(p.dir, 'trim c1 in=0.3');
    await assert.rejects(renderFinal(openProject(p.dir), { out: at('benim.mp4'), progress: (x) => { if (x > 0) writeFileSync(at('benim.mp4'), 'mine'); } }), /was not made by kurgu/);
    assert.equal(readFileSync(at('benim.mp4'), 'utf8'), 'mine');
  });

  test('files kurgu did not make are safe, a missing source is named', async () => {
    const p = await project(['say.mp4'], 'add say 0-1');
    const taken = join(p.dir, 'Bitenler', `${basename(p.dir)}_final.mp4`);
    mkdirSync(join(p.dir, 'Bitenler'));
    writeFileSync(taken, 'kullanıcının videosu');
    const r = await renderFinal(p);
    assert.notEqual(r.file, taken);
    assert.equal(statSync(taken).size, Buffer.byteLength('kullanıcının videosu'));
    await assert.rejects(renderFinal(p, { out: taken }), /not made by kurgu/);
    await assert.rejects(renderFinal(p, { out: join(p.dir, 'say.mp4'), force: true }), /source file/);
    await assert.rejects(renderFinal(p, { out: join(p.dir, 'x.avi') }), /\.mp4/);
    renameSync(join(p.dir, 'say.mp4'), join(p.dir, 'baska.mp4'));
    rmSync(p.at('final'), { recursive: true });
    await assert.rejects(renderFinal(p), /source file of "say" is missing/);
    assert.equal((await renderPreview(p)).frames, 30);
    assert.ok(existsSync(taken));
  });
});
