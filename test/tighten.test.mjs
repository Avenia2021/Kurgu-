import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { fillersIn } from '../src/fillers.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { readProject } from '../src/project.mjs';
import { ff, tempDir } from './helpers.mjs';

// A film in which a tone is heard at these times, and what is written down of it: [from, to, word].
async function project(films) {
  const dir = tempDir();
  for (const [name, { seconds, words = [], sounds = [], written = true }] of Object.entries(films)) {
    const on = [...words, ...sounds].map(([a, b]) => `between(t,${a},${b})`).join('+') || '0';
    ff(['-f', 'lavfi', '-i', `color=gray:s=320x180:r=30:d=${seconds}`, '-f', 'lavfi', '-i', `aevalsrc='0.2*sin(2*PI*300*t)*(${on})':s=48000:c=stereo:d=${seconds}`,
      '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'pcm_s16le', join(dir, `${name}.mov`)]);
    if (words.length && written) writeFileSync(join(dir, `${name}.json`), JSON.stringify({ segments: [{ start: words[0][0], end: words.at(-1)[1], text: words.map((w) => w[2]).join(' '), words: words.map(([start, end, word]) => ({ start, end, word: ` ${word}` })) }] }));
    await ingestFile(dir, join(dir, `${name}.mov`));
  }
  const state = async () => (await readProject(dir)).state;
  return { dir, state, do: (ops) => edit(dir, ops).then((r) => r.lines), clips: async () => (await state()).clips.map((c) => [c.src, c.in / 30, c.out / 30].map((x) => (typeof x === 'number' ? Number(x.toFixed(2)) : x)).join(' ')) };
}
const near = (is, want, by) => assert.ok(is.length === want.length && is.every((x, i) => Math.abs(x - want[i]) <= by), `${is} instead of ${want}`);

test('which words can go', () => {
  const say = (text) => text.split(' ').map((w, i) => ({ a: i * 15, b: i * 15 + 12, text: w }));
  const gone = (text) => fillersIn(say(text), 30).map((x) => x.what);
  assert.deepEqual(gone('Eee, biz ııı bu bu parçayı ve ve gönderiyoruz hmm'), ['"Eee,"', '"ııı bu"', '"ve" (said twice)', '"hmm"']);
  // Words that are meant twice, numbers with their measure, names in capitals, and the end of a sentence.
  assert.deepEqual(gone('yavaş yavaş tek tek bir bir 10 mm I am here II. Mehmet EE bu. Bu güzel'), []);
  assert.deepEqual(gone('Iıı so the uh the part'), ['"Iıı"', '"the uh"']);
  // The same word long after is no new start.
  assert.deepEqual(fillersIn([{ a: 0, b: 10, text: 've' }, { a: 60, b: 70, text: 've' }], 30), []);
});

describe('pauses', { concurrency: 2 }, () => {
  test('long ones get short, also across a cut, and what lies above goes along', async () => {
    const x = await project({ a: { seconds: 6, sounds: [[0.5, 1.5], [3, 4], [4.2, 5]] }, b: { seconds: 4, sounds: [[1, 3]] } });
    await x.do("add a; add b; text 'ab' 7.2-8.5; pauses all");
    const { clips, texts } = await x.state();
    const long = clips.reduce((n, c) => n + c.out - c.in, 0) / 30;
    // 0.5, 1.5, 0.2 (that one stays), 1 + 1 and 1 second of silence around 4.8 of sound.
    near([long], [2.8 + 2 + 0.2 + 4 * 0.3], 0.15);
    assert.deepEqual([clips.filter((c) => c.src === 'b').length, clips[0].in > 5], [1, true]);
    // The word that the text stood over began at 7: 0.2 before the text.
    const at = clips.findIndex((c) => c.src === 'b');
    const start = clips.slice(0, at).reduce((n, c) => n + c.out - c.in, 0);
    near([(texts[0].start - start + clips[at].in) / 30], [1.2], 0.04);
    assert.match((await x.do('pauses all'))[0], /^no pause is longer than 0\.4\ds$/);
  });
  test('a silent picture is no pause, nor is a clip that was not named, nor a place where somebody speaks above', async () => {
    const x = await project({ a: { seconds: 6, sounds: [[0, 1], [3, 6]] }, b: { seconds: 4 } });
    await x.do('add a; add b; add a');
    assert.match((await x.do('pauses c1 c2 0.5'))[0], /^1 pause shortened to 0\.5s: 16\.00s -> 14\.\d\ds; c2 is silent from beginning to end and stays as long$/);
    assert.equal((await x.state()).clips.at(-1).out, 180);
    const y = await project({ a: { seconds: 6, sounds: [[0, 1], [5, 6]] }, soz: { seconds: 3, sounds: [[0, 2.8]] } });
    await y.do('add a; over soz 0-3 at=1.2; unmute o1; pauses all');
    const { clips } = await y.state();
    near([clips.reduce((n, c) => n + c.out - c.in, 0) / 30], [5 + 0.3], 0.12);
    await assert.rejects(x.do('pauses c2'), /nothing is heard in c2/);
    await assert.rejects(x.do('pauses'), /usage: pauses/);
  });
});

describe('fillers', { concurrency: 2 }, () => {
  const words = [[0.5, 0.9, 'Bu'], [1, 1.4, 'parça'], [1.9, 2.4, 'ııı,'], [2.8, 3, 've'], [3.1, 3.3, 've'], [3.4, 4, 'bitti.']];
  test('they go with the pause around them', async () => {
    const x = await project({ a: { seconds: 6, words, sounds: [[4.6, 5.2]] } });
    await x.do('add a');
    const [line] = await x.do('fillers all');
    assert.match(line, /^took out 1: "ııı, ve" at 1\.90; 6\.00s -> 4\.\d\ds; something is heard at 3\.\d\d-3\.\d\d that is not written down/);
    const { clips } = await x.state();
    assert.equal(clips.length, 2);
    near([clips[0].out / 30, clips[1].in / 30], [1.52, 3.05], 0.06);
    assert.match((await x.do('fillers all'))[0], /^no "eee" and no word said twice is written down/);
  });
  test('without words, or with guessed ones, it says what to do', async () => {
    const x = await project({ a: { seconds: 6, words, written: false }, b: { seconds: 6, words, written: false } });
    writeFileSync(join(x.dir, 'b.srt'), '1\n00:00:00,500 --> 00:00:04,000\nBu parça ııı ve ve bitti.\n');
    await x.do('add a; add b');
    await assert.rejects(x.do('fillers c1'), /it is not written down what is said in c1: kurgu listen a/);
    await assert.rejects(x.do('fillers all'), /only guessed from its subtitles.*kurgu listen b --fresh/);
  });
});
