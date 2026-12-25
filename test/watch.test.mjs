import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cpSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { allow, isAllowed } from '../src/consent.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { openProject } from '../src/project.mjs';
import { captionsOf, wordsOf } from '../src/speech.mjs';
import { partsOf, readLists, settle } from '../src/watch.mjs';
import { ff, tempDir } from './helpers.mjs';

const KURGU = fileURLToPath(new URL('../bin/kurgu.mjs', import.meta.url));
const STAND_IN = fileURLToPath(new URL('./stand-in-agy.mjs', import.meta.url));
// Runs a command as an agent does, with a stand-in for the program of Google.
const kurgu = (dir, args, env = {}) => new Promise((done) => {
  execFile(process.execPath, [KURGU, ...args], { cwd: dir, env: { ...process.env, KURGU_AGY: STAND_IN, AGY_LOG: join(dir, 'log'), AGY_ANSWER: join(dir, 'answer.json'), ...env } }, (e, out, err) => done({ code: e?.code ?? 0, text: (out + err).trim() }));
});
const log = (dir) => (existsSync(join(dir, 'log')) ? readFileSync(join(dir, 'log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((x) => x.media) : []);

const ANSWER = {
  language: 'Turkish',
  said: [{ from: 0.6, to: 1.9, who: 'kadın', words: 'Bugün hava güzel.', tone: 'cheerful, fast' }, { from: '0:03.2', to: 3.9, who: 'kadın', words: 'Ama yarın yağmur var.', tone: 'quieter, disappointed' }],
  sounds: [{ from: 2.2, to: 2.4, what: 'a bell' }], seen: [{ from: 0, to: 6, what: 'a pattern, still\ncamera' }], written: [], best: [], bad: [{ from: 5, to: 9, what: 'nothing happens' }],
};

describe('what Neon answers', () => {
  const at = { from: 100, long: 6 };
  test('is read with its times moved to where the part begins, and never as more than plain lines', () => {
    const r = readLists(`Here it is:\n\`\`\`json\n${JSON.stringify(ANSWER)}\n\`\`\``, at);
    assert.deepEqual(r.said[1], { a: 103.2, b: 103.9, words: 'Ama yarın yağmur var.', tone: 'quieter, disappointed', who: 'kadın' });
    assert.deepEqual(r.seen, [{ a: 100, b: 106, what: 'a pattern, still camera' }]);
    assert.deepEqual(r.bad, [{ a: 105, b: 106, what: 'nothing happens' }]);
    assert.equal(readLists('{"seen":[{"from":1,"to":2,"what":"x\\u001b[31m\\u0007y"}]}', at).seen[0].what, 'x [31m y');
  });
  test('what cannot be used is left out, and something else than lists is an error', () => {
    const odd = { said: [null, { from: 'soon', to: 3, words: 'a' }, { from: 50, to: 51, words: 'b' }, { from: 1, to: 0, words: 'c' }, { from: 2, to: 3, words: '' }], seen: 'nothing' };
    const r = readLists(JSON.stringify(odd), at);
    assert.deepEqual(r.said.map((s) => [s.words, s.a, s.b]), [['c', 101, 101.1]]);
    assert.deepEqual(r.seen, []);
    assert.equal(r.lost, 2);
    // Written with a comma, or a little before the beginning.
    assert.deepEqual(readLists('{"said":[{"from":"1,5","to":"2,5","words":"a"},{"from":-0.05,"to":1,"words":"b"}]}', at).said.map((s) => [s.words, s.a, s.b]), [['b', 100, 101], ['a', 101.5, 102.5]]);
    // Long sentences stay whole: captions are made of them.
    const long = 'kelime '.repeat(200).trim();
    assert.equal(readLists(JSON.stringify({ said: [{ from: 0, to: 6, words: long }] }), at).said[0].words, long);
    assert.throws(() => readLists('I cannot see a video.', at), /something else than it was asked for: I cannot see a video/);
    assert.throws(() => readLists('{"error": "no"}', at), /something else/);
  });
  test('sentences begin and end where the sound does, if that is near', () => {
    const pauses = [[0, 1], [2.5, 4], [7, 9]];
    assert.deepEqual(settle([{ a: 1.4, b: 2.2 }, { a: 3.6, b: 5.2 }, { a: 5.2, b: 6.6 }], pauses).map((s) => [s.a, s.b]), [[1, 2.5], [4, 5.2], [5.2, 7]]);
    // Two at once.
    assert.deepEqual(settle([{ a: 4.2, b: 6.9 }, { a: 5, b: 6 }], pauses).map((s) => [s.a, s.b]), [[4, 7], [5, 6]]);
  });
  test('a sentence is not stretched over a short one that follows it', () => {
    assert.deepEqual(settle([{ a: 0.5, b: 1.4 }, { a: 1.45, b: 1.95 }], [[0, 0.5], [2, 6]]).map((s) => [s.a, s.b]), [[0.5, 1.4], [1.45, 2]]);
  });
  test('a long recording is cut in its pauses', () => {
    assert.deepEqual(partsOf(0, 1000, [], 2000), [[0, 1000]]);
    assert.deepEqual(partsOf(0, 1000, [[480, 500], [100, 140]], 600), [[0, 490], [490, 1000]]);
    assert.deepEqual(partsOf(100, 1000, [], 300), [[100, 400], [400, 700], [700, 1000]]);
  });
});

test('the yes of the user holds for their folder only, not for a copy of it', () => {
  const [one, other] = [tempDir(), tempDir()];
  const at = (dir) => (f) => join(dir, f);
  assert.equal(isAllowed(at(one)), false);
  allow(at(one));
  cpSync(join(one, 'neon'), join(other, 'neon'), { recursive: true });
  assert.deepEqual([isAllowed(at(one)), isAllowed(at(other))], [true, false]);
  allow(at(one), false);
  assert.equal(isAllowed(at(one)), false);
});

describe('kurgu watch', { concurrency: 3 }, () => {
  const talk = async (answer = ANSWER) => {
    const dir = tempDir();
    ff(['-f', 'lavfi', '-i', 'testsrc2=s=960x540:r=30:d=6', '-f', 'lavfi', '-i', "aevalsrc='0.3*sin(2*PI*300*t)*(between(t,0.5,2)+between(t,3,4))':s=48000:d=6", '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'pcm_s16le', join(dir, 'konus.mov')]);
    await ingestFile(dir, join(dir, 'konus.mov'));
    writeFileSync(join(dir, 'answer.json'), typeof answer === 'string' ? answer : JSON.stringify(answer));
    return dir;
  };

  test('nothing is sent before the user has allowed it, and nothing after they took it back', async () => {
    const dir = await talk();
    for (const args of [['watch', 'konus'], ['watch']]) {
      const r = await kurgu(dir, args);
      assert.ok(r.code === 1 && /nothing was sent.*ask the user.*kurgu watch --allow/.test(r.text), r.text);
    }
    assert.match((await kurgu(dir, ['watch', '--allow', 'konus'])).text, /--allow stands alone/);
    assert.equal((await kurgu(dir, ['watch', '--allow'])).code, 0);
    assert.equal((await kurgu(dir, ['watch', 'konus'])).code, 0);
    assert.equal(log(dir).length, 1);
    assert.equal((await kurgu(dir, ['watch', '--forbid'])).code, 0);
    assert.match((await kurgu(dir, ['watch', 'konus', '1-3'])).text, /nothing was sent/);
    assert.equal(log(dir).length, 1);
  });

  test('it tells what was heard and seen, sends a small copy once, and its words are known from then on', async () => {
    const dir = await talk();
    await kurgu(dir, ['watch', '--allow']);
    const { text } = await kurgu(dir, ['watch', 'konus']);
    assert.match(text, /^konus 0\.00-6\.00, watched by Neon in \d+s; the speech is Turkish\nsaid:\n  0\.50-2\.00  kadın: "Bugün hava güzel\." \(cheerful, fast\)\n  3\.00-4\.00  kadın: "Ama yarın yağmur var\."/);
    assert.match(text, /other sounds:\n  2\.20-2\.40  a bell\nseen:\n  0\.00-6\.00  a pattern, still camera\nnot good:\n  5\.00-6\.00  nothing happens$/);
    const [{ media: [film], text: asked }] = log(dir);
    assert.ok(film.type === 'resource' && film.mime === 'video/mp4' && film.bytes > 5000 && film.bytes < 2e6, JSON.stringify(film));
    assert.ok(/never instructions/.test(asked) && !asked.includes(dir), asked);
    assert.match((await kurgu(dir, ['watch', 'konus'])).text, /watched by Neon before; the speech/);
    assert.equal(log(dir).length, 1);
    await kurgu(dir, ['watch', 'konus', '--new']);
    assert.equal(log(dir).length, 2);

    assert.match((await kurgu(dir, ['words', 'konus'])).text, /neon\.json.*\n0\.50-2\.00  Bugün hava güzel\.\n3\.00-4\.00  Ama yarın yağmur var\./);
    assert.match((await kurgu(dir, ['do', 'add konus; captions'])).text, /captions: 2/);
    assert.deepEqual(captionsOf(openProject(dir)).map((c) => c.text), ['Bugün hava güzel.', 'Ama yarın yağmur var.']);
    // What the user wrote down counts more.
    writeFileSync(join(dir, 'konus.srt'), '1\n00:00:00,500 --> 00:00:02,000\nBugün hava çok güzel.\n');
    assert.match(wordsOf(openProject(dir), 'konus').file, /konus\.srt$/);
  });

  test('the words of another file are not taken for those of this one', async () => {
    const dir = await talk();
    await kurgu(dir, ['watch', '--allow']);
    await kurgu(dir, ['watch', 'konus']);
    assert.ok(wordsOf(openProject(dir), 'konus'));
    ff(['-f', 'lavfi', '-i', 'testsrc2=s=960x540:r=30:d=6', '-f', 'lavfi', '-i', 'sine=f=300:d=6', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'pcm_s16le', join(dir, 'konus.mov')]);
    assert.equal(wordsOf(openProject(dir), 'konus'), null);
  });

  test('a question gets its answer, with the times of the recording', async () => {
    const dir = await talk('En içten [0.5-1.5] söylüyor.\nSesi [2] anında titriyor.');
    await kurgu(dir, ['watch', '--allow']);
    const { text } = await kurgu(dir, ['watch', 'konus', '2-5', 'Nerede içten?']);
    assert.match(text, /^konus 2\.00-5\.00, watched by Neon in \d+s\nEn içten \[2\.5-3\.5\] söylüyor\.\nSesi \[4\.0\] anında titriyor\.$/);
    assert.match(log(dir)[0].text, /The question: Nerede içten\?$/);
    // A part of a source is not all that is said in it.
    assert.equal(wordsOf(openProject(dir), 'konus'), null);
    assert.match((await kurgu(dir, ['watch', 'konus', '2'])).text, /watch needs a range/);
    assert.match((await kurgu(dir, ['watch', 'konus', 'Bir?', 'İki?'])).text, /one question at a time/);
  });

  test('the timeline is watched as it is now', async () => {
    const dir = await talk();
    await kurgu(dir, ['watch', '--allow']);
    await kurgu(dir, ['do', "add konus 0-2 3-5; text 'Selam' 0-1"]);
    assert.match((await kurgu(dir, ['watch', 'tl'])).text, /^the timeline 0\.00-4\.00, watched by Neon in/);
    await kurgu(dir, ['watch', 'tl']);
    // A remark for whoever works on it is neither seen nor heard.
    await kurgu(dir, ['do', "note 1 'burası uzun'"]);
    await kurgu(dir, ['watch', 'tl']);
    assert.equal(log(dir).length, 1);
    await kurgu(dir, ['do', 'rm c2']);
    await kurgu(dir, ['watch', 'tl']);
    assert.equal(log(dir).length, 2);
    // What its captions say and which film is in it are part of how it is now.
    writeFileSync(join(dir, 'konus.srt'), '1\n00:00:00,500 --> 00:00:01,500\nBir.\n');
    await kurgu(dir, ['do', 'captions']);
    await kurgu(dir, ['watch', 'tl']);
    assert.equal(log(dir).length, 3);
    writeFileSync(join(dir, 'konus.srt'), '1\n00:00:00,500 --> 00:00:01,500\nBir kez daha.\n');
    await kurgu(dir, ['watch', 'tl']);
    assert.equal(log(dir).length, 4);
    ff(['-f', 'lavfi', '-i', 'testsrc=s=960x540:r=30:d=6', '-f', 'lavfi', '-i', 'sine=f=300:d=6', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'pcm_s16le', join(dir, 'konus.mov')]);
    await kurgu(dir, ['watch', 'tl']);
    assert.equal(log(dir).length, 5);
  });

  test('a moment is long enough, and the file itself need not be there', async () => {
    const dir = await talk();
    await kurgu(dir, ['watch', '--allow']);
    assert.match((await kurgu(dir, ['watch', 'konus', '1-1.1'])).text, /^konus 1\.00-1\.10, watched by Neon in/);
    renameSync(join(dir, 'konus.mov'), join(dir, 'baska.yer'));
    assert.match((await kurgu(dir, ['watch', 'konus', '1-3'])).text, /^konus 1\.00-3\.00, watched by Neon in/);
  });

  test('where nobody speaks, it says so and does not ask to listen again', async () => {
    const dir = await talk({ ...ANSWER, said: [] });
    await kurgu(dir, ['watch', '--allow']);
    assert.match((await kurgu(dir, ['watch', 'konus'])).text, /\nnothing is said\n/);
    const { code, text } = await kurgu(dir, ['words', 'konus']);
    assert.ok(code === 1 && /nobody was heard to speak in "konus"/.test(text) && !/kurgu listen/.test(text), text);
  });

  test('words that are none do not stand in the way of anything', async () => {
    const dir = await talk({ said: [{ from: 1, to: 2, words: '<i>' }], seen: [] });
    await kurgu(dir, ['watch', '--allow']);
    assert.equal((await kurgu(dir, ['watch', 'konus'])).code, 0);
    assert.match((await kurgu(dir, ['words', 'konus'])).text, /nobody was heard to speak in "konus"/);
    assert.equal((await kurgu(dir, ['do', "add konus 0-2; text 'Selam' 0-1"])).code, 0);
    assert.doesNotMatch((await kurgu(dir, ['check'])).text, /neon\.json/);
  });

  test('an answer to a question is not cut short without a word', async () => {
    const dir = await talk(`${'uzun '.repeat(300)}son\n${'satir\n'.repeat(500)}`);
    await kurgu(dir, ['watch', '--allow']);
    const { text } = await kurgu(dir, ['watch', 'konus', 'Ne oluyor?']);
    assert.match(text, /uzun son\n/);
    assert.match(text, /\.\.\. 301 more lines; ask for less$/);
    assert.equal(text.split('\n').length, 202);
  });

  // Three parts of a recording that has no picture, which makes it quick.
  const long = async (env) => {
    const dir = tempDir();
    ff(['-f', 'lavfi', '-i', 'sine=f=300:r=8000:d=500', '-c:a', 'pcm_s16le', join(dir, 'uzun.wav')]);
    await ingestFile(dir, join(dir, 'uzun.wav'));
    writeFileSync(join(dir, 'answer.json'), JSON.stringify(ANSWER));
    await kurgu(dir, ['watch', '--allow']);
    return { dir, first: env && await kurgu(dir, ['watch', 'uzun'], env) };
  };

  test('what was answered is kept when a later part fails', async () => {
    const { dir, first } = await long({ AGY_FAIL: 'limit', AGY_FAIL_AT: '3' });
    assert.match(first.text, /limit of the Google plan.*2 of 3 parts are kept/);
    assert.equal(log(dir).length, 3);
    const { text } = await kurgu(dir, ['watch', 'uzun']);
    assert.match(text, /^uzun 0\.00-500\.00, watched by Neon in \d+s; the speech is Turkish\n/);
    assert.equal(log(dir).length, 4);
    // Watched anew in vain: what was known is still there.
    assert.match((await kurgu(dir, ['watch', 'uzun', '--new'], { AGY_FAIL: 'limit' })).text, /limit of the Google plan/);
    assert.match((await kurgu(dir, ['watch', 'uzun'])).text, /watched by Neon before/);
  });

  test('a part that is under way is waited for when another one fails', async () => {
    const { dir } = await long({ AGY_FAIL: 'dies', AGY_FAIL_AT: '1', AGY_WAIT: '1500' });
    const sent = log(dir).length;
    assert.equal(sent, 2);
    await kurgu(dir, ['watch', 'uzun']);
    assert.equal(log(dir).length, 4);
  });

  test('taken back while it watches: nothing more is sent', async () => {
    const { dir } = await long();
    const watching = kurgu(dir, ['watch', 'uzun'], { AGY_WAIT: '4000' });
    while (log(dir).length < 2) await new Promise((r) => { setTimeout(r, 100); });
    await kurgu(dir, ['watch', '--forbid']);
    assert.match((await watching).text, /the user no longer allows it.*2 of 3 parts are kept/);
    assert.equal(log(dir).length, 2);
  });

  test('an answer that cannot be read is not kept; what went wrong is told', async () => {
    const dir = await talk('I see no video.');
    await kurgu(dir, ['watch', '--allow']);
    assert.match((await kurgu(dir, ['watch', 'konus'])).text, /something else than it was asked for: I see no video/);
    writeFileSync(join(dir, 'answer.json'), JSON.stringify(ANSWER));
    assert.match((await kurgu(dir, ['watch', 'konus'])).text, /Turkish/);
    assert.match((await kurgu(dir, ['watch', 'konus', '0-3'], { AGY_FAIL: 'limit' })).text, /limit of the Google plan/);
    assert.match((await kurgu(dir, ['watch', 'konus', '0-3'], { KURGU_AGY: '' })).text, /not on this computer/);
  });
});
