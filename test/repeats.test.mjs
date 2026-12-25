import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { readProject } from '../src/project.mjs';
import { repeats, saidAgain } from '../src/repeats.mjs';
import { filmed } from './camera.mjs';
import { tempDir } from './helpers.mjs';

const swing = (t) => [3 * Math.sin(2 * Math.PI * 2.7 * t), 2 * Math.sin(2 * Math.PI * 3.3 * t + 1)];
const rows = (lines) => lines.filter((l) => /^ +\d+ +[a-z]/.test(l)).map((l) => { const [view, src, span, long, score, about = ''] = l.trim().split(/ {2,}/); return { view: +view, src, span, long, score: +score, about }; });

describe('repeats', { concurrency: 2 }, () => {
  test('takes of the same view stand together, the best one first', async () => {
    const p = await filmed([
      ['bir', [{ seed: 1, soft: () => 2 }, { seed: 2 }, { seed: 1, way: () => [2, 1] }]],
      ['iki', [{ seed: 3 }, { seed: 1, way: swing }, { seed: 2, light: () => 0.8 }]],
    ]);
    const r = await repeats(p, {});
    assert.equal(r.lines[0], '2 views were filmed more than once, the best take of each comes first');
    const found = rows(r.lines);
    assert.deepEqual(found.map((x) => [x.view, x.src, x.span]), [[1, 'bir', '4.00-6.00'], [1, 'bir', '0.00-2.00'], [1, 'iki', '2.00-4.00'], [2, 'bir', '2.00-4.00'], [2, 'iki', '4.00-6.00']].sort((a, b) => a[0] - b[0]), r.lines.join('\n'));
    assert.match(found[1].about + found[2].about, /blurred.*shaky|shaky.*blurred/);
    assert.ok(found[0].score > found[1].score + 20 && found[3].score >= found[4].score);
    assert.equal(r.lines.at(-2), r.file);
    assert.match(r.lines.at(-1), /^\d+x\d+ ~\d+ tokens \| a moment of every take$/);
    assert.equal((await repeats(p, { names: ['bir'] })).lines[0], '1 view was filmed more than once, the best take comes first');
  });

  test('photos of one thing are takes, too, and what is there once is said to be', async () => {
    const p = await filmed([['bir', [{ seed: 1 }, { seed: 2 }]]], { photos: { 'a.png': ['bir', 0.5, 'null'], 'b.png': ['bir', 1.5, 'gblur=sigma=4'], 'c.png': ['bir', 3, 'null'] } });
    const found = rows((await repeats(p, { names: ['a', 'b', 'c'] })).lines);
    assert.deepEqual(found.map((x) => [x.src, x.span]), [['a', '-'], ['b', '-']]);
    const none = await repeats(p, { names: ['bir'] });
    assert.deepEqual(none.lines, ['nothing in bir shows the same view twice']);
    assert.equal(none.file, undefined);
  });

  test('a sentence that was begun again is found by its words', async () => {
    const p = await filmed([['anlat', [{ seed: 1, seconds: 12 }], { sound: "aevalsrc='0.3*sin(2*PI*440*t)*lt(mod(t,3),2)':s=48000:d=12" }]], { words: { anlat: [
      [0, 2, 'Merhaba, bugün sizinle İzmir Kordon\'a gidiyoruz ve'], [3, 5, 'öyle olmadı'], [6, 8, 'merhaba bugun sizinle izmir kordona gidiyoruz ve simit yiyoruz'], [9, 11, 'sonra eve döneceğiz'],
    ] } });
    const { lines } = await repeats(p, {});
    assert.equal(lines[0], 'nothing in anlat shows the same view twice');
    assert.equal(lines[1], 'said more than once; the last time is usually the good one:');
    assert.match(lines[2], /^  "Merhaba, bugün sizinle İzmir Kordon'a gidiyoruz ve": anlat 0\.00-2\.00, 6\.00-7\.\d\d$/);
    assert.equal(lines.length, 3);
  });

  test('one take without a cut is one take, however slowly the camera goes over it', async () => {
    const p = await filmed([['bir', [{ seed: 1, seconds: 9, way: (t) => [2.5 * t, 0] }]]], { ops: 'add bir 0-3 4-9' });
    assert.deepEqual((await repeats(p, { names: ['bir'] })).lines, ['nothing in bir shows the same view twice']);
    assert.deepEqual((await repeats(p, { names: ['tl'] })).lines, ['nothing is shown or said twice on the timeline']);
  });

  test('what lies hidden or behind the end is not shown twice', async () => {
    const p = await filmed([['bir', [{ seed: 1, seconds: 6 }]], ['iki', [{ seed: 2, seconds: 5 }]], ['uc', [{ seed: 3, seconds: 3 }]]], { ops: 'add bir 0-6; over bir 2-4 at=2 zoom=1.5' });
    const said = async (ops) => { const { p: q } = await edit(p.dir, `clear; ${ops}`); return (await repeats(q, { names: ['tl'] })).lines; };
    const none = ['nothing is shown or said twice on the timeline'];
    assert.deepEqual((await repeats(p, { names: ['tl'] })).lines, none);
    assert.deepEqual(await said('add bir 0-3; add iki 0-2; add bir 0-3; over uc 0-3 at=5'), none);
    assert.deepEqual(await said('add iki 2-5; add bir 0-1; over iki 0-5 at=3'), none);
    // What is seen on both sides of it still is.
    const twice = await said('add bir 0-4; over iki 0-1 at=1; add uc 0-1; add bir 2.5-4');
    assert.equal(twice.length, 1, twice.join('\n'));
    assert.match(twice[0], /^c\d+ and c\d+ play the same part: bir 2\.50-4\.00$/);
  });

  test('where the words are not known nothing is said about them', async () => {
    const dir = tempDir(['konusma.wav']);
    await ingestFile(dir, join(dir, 'konusma.wav'));
    const { lines } = await repeats(await readProject(dir), {});
    assert.deepEqual(lines, ['note: what is said in konusma is not written down, so it was not compared']);
  });

  test('on the timeline: the same part twice, the same view, the same words', async () => {
    const p = await filmed([['bir', [{ seed: 1 }, { seed: 2 }, { seed: 1, way: () => [2, 1] }]], ['iki', [{ seed: 3 }]]], { ops: 'add bir 0-1.5; add iki 0-2; add bir 4-6; add bir 2-4; add iki 1-2; add bir 1-2' });
    const { lines } = await repeats(p, { names: ['tl'] });
    assert.deepEqual(lines.slice(0, 3), [
      'c2 and c5 play the same part: iki 1.00-2.00',
      'c1 and c6 play the same part: bir 1.00-1.50',
      'c1 c3 c6 show the same view',
    ].sort((a, b) => lines.indexOf(a) - lines.indexOf(b)), lines.join('\n'));
    // Pieces of one take that follow each other are no repetition.
    const calm = await filmed([['bir', [{ seed: 1, seconds: 4 }]]], { ops: 'add bir 0-1 1.5-2.5 3-4' });
    assert.deepEqual((await repeats(calm, { names: ['tl'] })).lines, ['nothing is shown or said twice on the timeline']);
    await assert.rejects(repeats(await filmed([['bir', [{ seed: 1 }]]]), { names: ['tl'] }), /the timeline is empty/);
  });
});

describe('words that were said before', () => {
  const words = (text, from = 0) => text.split(' ').map((t, i) => ({ text: t, a: from + i * 0.5, b: from + i * 0.5 + 0.4 }));
  const said = (...items) => saidAgain(items).map(({ text, at }) => [text, at.map(({ of, a }) => `${of}@${a}`).join(' ')]);
  test('from four words on, however they are written', () => {
    assert.deepEqual(said({ of: 'x', words: [...words('Bir iki üç dört beş', 0), ...words('BİR İKİ, uc dort! alti', 10)] }), [['Bir iki üç dört', 'x@0 x@10']]);
    assert.deepEqual(said({ of: 'x', words: [...words('bir iki üç', 0), ...words('bir iki üç', 10)] }), []);
  });
  test('three times, once longer than the others', () => {
    assert.deepEqual(said({ of: 'x', words: [...words('bugün hava çok güzel ama', 0), ...words('bugün hava çok güzel ama soğuk', 10), ...words('bugün hava çok güzel', 20)] }), [['bugün hava çok güzel', 'x@0 x@10 x@20']]);
  });
  test('minutes later it is no new take, and in another file it is one', () => {
    assert.deepEqual(said({ of: 'x', words: [...words('bana göre bu çok iyi', 0), ...words('bana göre bu çok kötü', 300)] }), []);
    assert.deepEqual(said({ of: 'x', words: words('ve şimdi hep birlikte bakalım') }, { of: 'y', words: words('ve şimdi hep birlikte bakalım') }), [['ve şimdi hep birlikte bakalım', 'x@0 y@0']]);
  });
  test('a word that is only repeated is no sentence', () => {
    assert.deepEqual(said({ of: 'x', words: words('çok çok çok çok çok çok çok çok') }), []);
  });
});
