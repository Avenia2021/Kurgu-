import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mixToWav } from '../src/audio.mjs';
import { findBeats } from '../src/beat.mjs';
import { edit } from '../src/edit.mjs';
import { wayThrough } from '../src/fitsong.mjs';
import { formatShow } from '../src/format.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { paced } from '../src/pace.mjs';
import { readProject } from '../src/project.mjs';
import { timelineSound } from '../src/render.mjs';
import { duration } from '../src/timeline.mjs';
import { ff, tempDir } from './helpers.mjs';
import { chatter, savePcm, saveWav, song } from './song.mjs';

test('a way through a song in whole bars, as long as is wanted and no longer', () => {
  const file = join(tempDir(), 'song.pcm');
  savePcm(song({ bpm: 97, dur: 60 }).x, file);
  const found = findBeats(file);
  for (const want of [12, 25.4, 40, 75, 170]) {
    const { pieces } = wayThrough(file, found, { from: 0, end: 60, want });
    const long = pieces.reduce((n, [a, b]) => n + b - a, 0);
    assert.ok(long <= want + 0.15 && long > want - 4.2 * (60 / 97), `${want}: ${long}`);
    assert.deepEqual([pieces[0][0], pieces.at(-1)[1]], [0, 60]);
    for (const [i, [a]] of pieces.slice(1).entries()) {
      const bars = ((a - pieces[i][1]) * 97) / 60 / 4;
      assert.ok(Math.abs(bars - Math.round(bars)) < 0.004, `${want}: ${bars}`);
    }
  }
  assert.equal(wayThrough(file, found, { from: 0, end: 60, want: 1.5 }), null);
});

describe('in a project', () => {
  test('it ends with the video, its beats go on without a stumble, and its pieces stay together', async () => {
    const dir = tempDir();
    ff(['-f', 'lavfi', '-i', 'color=gray:s=320x180:r=30:d=31', '-c:v', 'libx264', '-preset', 'ultrafast', join(dir, 'film.mp4')]);
    // 97 beats a minute never lie on whole frames.
    saveWav(song({ bpm: 97, dur: 60 }).x, join(dir, 'muzik.wav'));
    saveWav(chatter(20), join(dir, 'laf.wav'));
    for (const f of ['film.mp4', 'muzik.wav', 'laf.wav']) await ingestFile(dir, join(dir, f));
    const run = (ops) => edit(dir, ops).then((r) => r.lines);
    const state = async () => (await readProject(dir)).state;
    await run('add film 0-30; music muzik vol=-3; eq m1 bass=2');
    assert.match((await run('fitmusic m1'))[0], /^m1 m2: muzik, \d\d\.\d\ds of its middle left out, ends at (2[789]\.\d\d|30\.00) of 30\.00/);
    let { music } = await state();
    assert.deepEqual([music.length, music[1].rest, music[1].vol, music[1].eq, music[1].out > 1790], [2, 'm1', -3, 'bass=2', true]);
    assert.match(formatShow(await readProject(dir)).join('\n'), /m2 .*the rest of m1/);

    const p = paced(await readProject(dir));
    const out = join(dir, 'mix.wav');
    mixToWav({ fps: 30, frames: duration(p.state), items: await timelineSound(p), out });
    const pcm = join(dir, 'mix.pcm');
    ff(['-i', out, '-f', 's16le', '-ac', '2', '-ar', '48000', pcm]);
    const joint = music[1].at / 30;
    const { beats } = findBeats(pcm);
    const near = beats.filter((t) => Math.abs(t - joint) < 4);
    for (const [i, t] of near.slice(1).entries()) assert.ok(Math.abs(t - near[i] - 60 / 97) < 0.03, `${near.map((x) => x.toFixed(3))}`);
    // Nor is there a hole or a bump.
    const s = new Int16Array(readFileSync(pcm).buffer);
    const level = (a, b) => { let sum = 0; for (let i = Math.round(a * 48000); i < Math.round(b * 48000); i++) sum += s[2 * i] ** 2; return 10 * Math.log10(sum / (b - a) / 48000); };
    assert.ok(Math.abs(level(joint - 0.62, joint + 0.62) - level(joint - 3.1, joint + 3.1)) < 2.5);

    // The pictures get shorter: that is told. Once more, and there are still only two pieces.
    assert.match((await run('cut 3-10')).join('\n'), /note: m1 was made as long as the video, which is another length now: fitmusic m1/);
    await run('fitmusic m1');
    ({ music } = await state());
    assert.equal(music.length, 2);
    assert.ok(Math.abs(music[1].at + music[1].out - music[1].in - 23 * 30) < 80);
    // It moves as one and goes as one.
    const apart = music[1].at - music[0].at;
    await run('setmusic m1 at=1');
    ({ music } = await state());
    assert.equal(music[1].at - music[0].at, apart);
    await assert.rejects(run(`fitmusic ${music[1].id}`), /is the rest of m1: fitmusic m1/);
    assert.match((await run('rmmusic m1')).join('\n'), /went with it, the rest of that song/);
    assert.equal((await state()).music.length, 0);
    await assert.rejects(run('music laf; fitmusic m9'), /no music "m9"/);
    await run('music laf');
    const id = (await state()).music[0].id;
    await assert.rejects(run(`fitmusic ${id}`), /"laf" has no clear beat on which it could be joined; the song lasts/);
  });
});
