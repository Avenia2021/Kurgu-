import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { boardOf, stripOf, waveOf } from '../src/app/board.mjs';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { readProject } from '../src/project.mjs';
import { ff, frameIds, ingestAll as readIn, tempDir } from './helpers.mjs';

const ingestAll = (dir, files) => readIn(dir, files, ingestFile);

describe('what the window draws', { concurrency: 3 }, () => {
  test('every part of the timeline, in whole frames', async () => {
    const dir = tempDir(['say.mp4', 'sessiz.mp4', 'foto.jpg', 'muzik.mp3']);
    await ingestAll(dir, ['say.mp4', 'sessiz.mp4', 'foto.jpg', 'muzik.mp3']);
    await edit(dir, "add say 1-3; add sessiz 0-2 speed=2; add foto 0-3; text 'Merhaba' 0.5-2; over foto pos=topright size=20%; music muzik at=1 vol=-6 duck=10; vol c1 -3; mute c2");
    const b = boardOf(await readProject(dir));
    assert.deepEqual([b.version, b.last, b.total, b.canvas.fps, b.canvas.w, b.canvas.h], [1, 1, 180, 30, 640, 360]);
    assert.deepEqual(b.clips.map((c) => [c.id, c.src, c.name, c.kind, c.start, c.in, c.out, c.speed]), [
      ['c1', 'say', 'say.mp4', 'video', 0, 30, 90, 1],
      ['c2', 'sessiz', 'sessiz.mp4', 'video', 60, 0, 30, 2],
      ['c3', 'foto', 'foto.jpg', 'image', 90, 0, 90, 1],
    ]);
    assert.deepEqual(b.clips.map((c) => [...c.cut, c.film]), [[30, 90, 180], [0, 60, 90], [0, 90, 300]]); // a photo is read in for ten seconds
    assert.deepEqual([b.clips[0].vol, b.clips[1].mute], [-3, true]);
    assert.deepEqual(b.texts.map((t) => [t.id, t.text, t.start, t.end]), [['t1', 'Merhaba', 15, 60]]);
    // A logo without an end lasts as long as the video.
    assert.deepEqual(b.overs.map((o) => [o.id, o.src, o.start, o.end, o.open]), [['o1', 'foto', 0, 180, true]]);
    assert.deepEqual(b.overs.map((o) => o.film), [null]); // and it may stay as long as it likes
    assert.deepEqual(b.music.map((m) => [m.id, m.at, m.in, m.out, m.end, m.vol, m.duck]), [['m1', 30, 0, 240, 180, -6, 10]]);
    // What lies behind the end of the video can still be taken hold of and pulled back.
    await edit(dir, 'music muzik at=9');
    assert.deepEqual(boardOf(await readProject(dir)).music.map((m) => [m.at, m.end]), [[30, 180], [270, 271]]);
    assert.deepEqual(b.sources.map((s) => [s.id, s.name, s.kind, s.audio, s.lost]).sort(), [
      ['foto', 'foto.jpg', 'image', false, false], ['muzik', 'muzik.mp3', 'audio', true, false],
      ['say', 'say.mp4', 'video', true, false], ['sessiz', 'sessiz.mp4', 'video', false, false],
    ]);
    assert.equal(b.captions, null);
    // It has to survive the way to the window.
    assert.deepEqual(JSON.parse(JSON.stringify(b)), b);
  });

  test('captions, a missing file and words that cannot be read', async () => {
    const dir = tempDir(['say.mp4', 'sessiz.mp4']);
    writeFileSync(join(dir, 'say.srt'), '1\n00:00:00,000 --> 00:00:01,000\nBir iki\n\n2\n00:00:02,000 --> 00:00:03,000\nüç dört\n');
    await ingestAll(dir, ['say.mp4', 'sessiz.mp4']);
    await edit(dir, 'add say 0-4; captions');
    const b = boardOf(await readProject(dir));
    assert.deepEqual(b.captions.items.map((c) => c.text), ['Bir iki', 'üç dört']);
    assert.ok(b.captions.items.every((c) => c.start >= 0 && c.end > c.start && c.end <= 120));
    rmSync(join(dir, 'sessiz.mp4'));
    writeFileSync(join(dir, 'say.srt'), 'bu altyazı değil');
    const worse = boardOf(await readProject(dir));
    assert.equal(worse.sources.find((s) => s.id === 'sessiz').lost, true);
    assert.deepEqual(worse.captions.items, []);
    assert.ok(worse.captions.trouble);
  });

  test('what is set for the picture of a piece, of a photo, and which looks lie in the folder', async () => {
    const dir = tempDir(['say.mp4', 'foto.jpg']);
    await ingestAll(dir, ['say.mp4', 'foto.jpg']);
    writeFileSync(join(dir, 'Eski film.cube'), 'LUT_3D_SIZE 2\n0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1\n');
    await edit(dir, `add say 0-1 1-2; over foto pos=topright size=20%; color c1 light=20 look=film:60 grain=10 curve=25:20; fit c1 turn=90 crop=0%,0%,50%,50%
      area c1 50%,50% 20%,20% blur=30; fit c2 zoom=1..1.2; color o1 warmth=-10; photo foto light=5 flip=h frame=4:white; area foto 50%,50% 20%,20% light=10; area foto 20%,20% 10%,10% light=10`);
    const b = boardOf(await readProject(dir));
    const [first, second] = b.clips;
    assert.deepEqual([first.tone, first.shape, first.areas], [{ light: 20, curve: '25:20', look: 'film:60', grain: 10 }, { turn: 90, crop: '0%,0%,50%,50%' }, 1]);
    assert.deepEqual([second.tone, second.shape, second.areas], [undefined, undefined, undefined]);
    assert.deepEqual([first.moves, second.moves], [undefined, true]);
    assert.deepEqual(b.overs[0].tone, { warmth: -10 });
    const [foto, say] = ['foto', 'say'].map((id) => b.sources.find((s) => s.id === id));
    assert.deepEqual([foto.tone, foto.shape, foto.frame, foto.areas, foto.raw], [{ light: 5 }, { flip: 'h' }, '4:white', 2, [800, 600]]);
    assert.deepEqual([say.tone, say.raw], [undefined, undefined]);
    assert.deepEqual(b.looks, ['Eski film.cube']);
    assert.deepEqual(JSON.parse(JSON.stringify(b)), b);
  });

  test('what fills only a part of the frame has the shape of that part', async () => {
    const dir = tempDir(['say.mp4']);
    await ingestFile(dir, join(dir, 'say.mp4'));
    await edit(dir, 'canvas 640x360 fps=30; add say 0-2; add say 2-3; fit c1 part=1/2; over say 0-1 part=4/4');
    const { clips: [a, b], overs: [o] } = boardOf(await readProject(dir));
    assert.ok(a.ratio > 0.85 && a.ratio < 0.89 && b.ratio === undefined && o.ratio > 1.7 && o.ratio < 1.8 && !o.small, `${[a, b, o].map((x) => x.ratio)}`);
  });
  test('which pieces are held still', async () => {
    const dir = tempDir(['titrek.mp4']);
    await ingestAll(dir, ['titrek.mp4']);
    await edit(dir, 'add titrek 0-1 1-2; steady c1');
    const b = boardOf(await readProject(dir));
    assert.deepEqual(b.clips.map((c) => c.steady), [true, undefined]);
    await edit(dir, 'steady c1 off');
    const off = boardOf(await readProject(dir));
    assert.deepEqual(off.clips.map((c) => c.steady), [undefined, undefined]);
    assert.notEqual(off.mark, b.mark);
    assert.notEqual(off.pale, b.pale);
  });

  test('which voices are made clearer', async () => {
    const dir = tempDir(['say.mp4', 'muzik.mp3']);
    await ingestAll(dir, ['say.mp4', 'muzik.mp3']);
    const plain = boardOf((await edit(dir, 'add say 0-1 1-2; music muzik')).p);
    const b = boardOf((await edit(dir, 'voice c2 m1; voice m1 40')).p);
    assert.deepEqual([...b.clips, ...b.music].map((x) => x.voice), [undefined, 70, 40]);
    assert.notEqual(b.mark, plain.mark);
    assert.equal(b.pale, boardOf((await edit(dir, 'color c1 light=10')).p).pale);
  });

  test('a mark that stays as it is while only light and colours change', async () => {
    const dir = tempDir(['say.mp4', 'foto.jpg']);
    await ingestAll(dir, ['say.mp4', 'foto.jpg']);
    await edit(dir, 'add say 0-1 1-2; add foto 0-1; over foto pos=topright size=20%');
    const after = async (ops) => { await edit(dir, ops); return boardOf(await readProject(dir)).pale; };
    const first = boardOf(await readProject(dir)).pale;
    assert.ok(first);
    for (const ops of ['color c1 light=20 look=vivid:60 blue.hue=30 curve=25:20', 'color all warmth=5', 'color o1 warmth=20', 'photo foto light=10', 'color all off']) assert.equal(await after(ops), first, ops);
    // What is done to the picture as a whole belongs to it, also when a look brings it along.
    let last = first;
    for (const ops of ['color c2 blur=10', 'color c1 look=film', 'fit c1 turn=90', 'photo foto flip=h', "text 'Bir' 0-1", 'area c1 50%,50% 20%,20% light=10', 'cut 0.2-0.4']) {
      const now = await after(ops);
      assert.notEqual(now, last, ops);
      last = now;
    }
  });

  test('a note changes neither the film nor a frame of it', async () => {
    const dir = tempDir(['say.mp4']);
    await ingestFile(dir, join(dir, 'say.mp4'));
    const [a, b, c] = [boardOf((await edit(dir, 'add say 0-3')).p), boardOf((await edit(dir, "note 1 'burası uzun'")).p), boardOf((await edit(dir, 'vol c1 -3')).p)];
    assert.deepEqual([b.film, b.pale], [a.film, a.pale]);
    assert.notEqual(b.mark, a.mark);
    assert.notEqual(c.film, b.film);
    assert.deepEqual(b.notes, [{ id: 'n1', at: 30, text: 'burası uzun' }]);
  });

  test('nothing on the timeline yet', async () => {
    const dir = tempDir(['say.mp4']);
    await ingestAll(dir, ['say.mp4']);
    const b = boardOf(await readProject(dir));
    assert.deepEqual([b.total, b.clips, b.texts, b.music, b.overs, b.captions], [0, [], [], [], [], null]);
  });

  test('the strip of a source has the right frame in every cell', async () => {
    const dir = tempDir(['uzun.mp4', 'say.mp4', 'foto.jpg']);
    await ingestAll(dir, ['uzun.mp4', 'say.mp4', 'foto.jpg']);
    const p = await readProject(dir);
    const strips = Object.fromEntries(boardOf(p).sources.map((s) => [s.id, s.strip]));
    // 60 s at 30 frames: at most 240 pictures.
    assert.equal(strips.uzun.every, Math.ceil(strips.uzun.frames / 240));
    assert.equal(strips.say.every, 1);
    assert.equal(strips.foto.n, 1);
    for (const id of ['uzun', 'say']) {
      const { file, n, cols, w, h, every } = await stripOf(p, id);
      assert.deepEqual({ ...strips[id], frames: undefined }, { n, cols, w, h, every, frames: undefined });
      for (const k of [0, 1, cols - 1, cols, n - 1]) {
        const cell = join(dir, `${id}-${k}.png`);
        ff(['-i', file, '-vf', `crop=${w}:${h}:${(k % cols) * w}:${Math.floor(k / cols) * h},scale=640:360:flags=neighbor`, '-frames:v', '1', cell]);
        assert.deepEqual(frameIds(cell), [k * every], `${id}, picture ${k}`);
      }
      // Made once, then kept.
      const again = performance.now();
      assert.equal((await stripOf(p, id)).file, file);
      assert.ok(performance.now() - again < 60);
    }
    assert.match((await stripOf(p, 'foto')).file, /\.jpg$/);
  });

  test('the wave of a source rises where it is loud', async () => {
    const dir = tempDir(['say.mp4', 'sessiz.mp4']);
    await ingestAll(dir, ['say.mp4', 'sessiz.mp4']);
    const p = await readProject(dir);
    const wave = waveOf(p, 'say');
    assert.ok(Math.abs(wave.length - 300) <= 2, `${wave.length}`);
    assert.ok(wave[25] > 180 && wave[75] < 40, `${wave[25]} ${wave[75]}`);
    assert.equal(waveOf(p, 'sessiz').length, 0);
  });
});
