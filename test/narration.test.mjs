// A voice recorded on its own lies among the music, and the song beside it steps back for it.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { musicNotes, talkSpans } from '../src/hearing.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { openProject } from '../src/project.mjs';
import { renderPreview } from '../src/render.mjs';
import { ff, tempDir } from './helpers.mjs';

const RATE = 48_000;
// How loud one frequency is between two seconds, dB.
function tone(file, hz, a, b) {
  const buf = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(RATE), '-f', 's16le', '-'], { maxBuffer: 1 << 28 });
  const x = new Int16Array(buf.buffer, buf.byteOffset, buf.length >> 1);
  let [re, im] = [0, 0];
  const [from, to] = [Math.round(a * RATE), Math.round(b * RATE)];
  for (let i = from; i < to; i++) { const w = (2 * Math.PI * hz * i) / RATE; re += (x[i] / 32768) * Math.cos(w); im += (x[i] / 32768) * Math.sin(w); }
  return 20 * Math.log10(Math.max(1e-6, (2 * Math.hypot(re, im)) / (to - from)));
}

describe('narration', { concurrency: 2 }, () => {
  // Speaks from 1 to 3 and from 7 to 8.5; the song goes on all the time.
  async function project(ops) {
    const dir = tempDir(['uzun.mp4']);
    ff(['-f', 'lavfi', '-i', "aevalsrc='0.4*sin(2*PI*1000*t)*(between(t,1,3)+between(t,7,8.5))':s=48000:c=stereo:d=10", join(dir, 'anlatim.wav')]);
    ff(['-f', 'lavfi', '-i', "aevalsrc='0.2*sin(2*PI*220*t)':s=48000:c=stereo:d=12", join(dir, 'fon.wav')]);
    for (const f of ['uzun.mp4', 'anlatim.wav', 'fon.wav']) await ingestFile(dir, join(dir, f));
    await edit(dir, ops);
    return openProject(dir);
  }

  test('music with duck steps back while it speaks and returns behind it', async () => {
    const p = await project('add uzun 0-10; music anlatim; music fon duck=12');
    const { file } = await renderPreview(p);
    const [speaks, rests, again] = [[1.5, 2.8], [4.8, 6.4], [7.4, 8.4]].map(([a, b]) => tone(file, 220, a, b));
    assert.ok(Math.abs(rests - speaks - 12) < 1, `${speaks} while it speaks, ${rests} in the pause`);
    assert.ok(Math.abs(rests - again - 12) < 1, `${again} when it speaks again`);
    assert.ok(Math.abs(tone(file, 1000, 1.5, 2.8) - 20 * Math.log10(0.4)) < 1, 'the voice itself keeps its level');
    const [note] = musicNotes(p).filter((n) => /m2/.test(n));
    assert.match(note, /^note: music m2 plays about 18 dB under the voices while they speak \(1\.00-3\.00 7\.00-8\.50\), 6 dB under it otherwise/);
  });

  test('it counts from where it lies, a song without duck does not wait for it, and mute ends it', async () => {
    const p = await project('add uzun 0-10; music anlatim at=1; music fon');
    const spans = (state, opts) => talkSpans(state, (id) => JSON.parse(JSON.stringify({ audio: p.sources[id].audio ? { speech: -12, floor: id === 'fon' ? -13 : -90, peak: -8 } : null, silences: id === 'anlatim' ? [[0, 1], [3, 7], [8.5, 10]] : [] })), opts);
    assert.deepEqual(spans(p.state, { narrated: true }).map((s) => s.map((f) => f / 30)), [[2, 4], [8, 9.5]]);
    assert.deepEqual(spans(p.state), []);
    const { file } = await renderPreview(p);
    assert.ok(Math.abs(tone(file, 220, 2.5, 3.8) - tone(file, 220, 5, 7)) < 0.5);
    await edit(p.dir, 'duck m2 12; mute m1');
    const muted = (await renderPreview(openProject(p.dir))).file;
    assert.ok(Math.abs(tone(muted, 220, 2.5, 3.8) - tone(muted, 220, 5, 7)) < 0.5);
  });
});
