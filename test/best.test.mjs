import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { best } from '../src/best.mjs';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { readProject } from '../src/project.mjs';
import { film } from './camera.mjs';
import { ff, probeJson, tempDir } from './helpers.mjs';

async function project(films) {
  const dir = tempDir();
  for (const [name, list, opts] of films) film(join(dir, `${name}.mp4`), list, opts);
  for (const [name] of films) await ingestFile(dir, join(dir, `${name}.mp4`));
  return { dir, p: await readProject(dir) };
}
const shake = (much) => (t) => [much * Math.sin(2 * Math.PI * 2.3 * t), much * Math.cos(2 * Math.PI * 3.1 * t)];
// The pieces a list of lines tells of: [source, from, to].
const piecesOf = (lines) => [.../kurgu do "(.*)"$/m.exec(lines.join('\n'))[1].matchAll(/add (\S+) ([^;]+)/g)]
  .flatMap(([, src, spans]) => spans.trim().split(' ').map((s) => [src, ...s.split('-').map(Number)]));
const total = (pieces) => pieces.reduce((n, [, a, b]) => n + b - a, 0);
const inside = (pieces, spans) => pieces.every(([src, a, b]) => spans.some(([s, x, y]) => s === src && a >= x - 0.02 && b <= y + 0.02));

describe('best', { concurrency: 2 }, () => {
  test('as much as was asked for, only of what is good, and never across a change of scene', async () => {
    const { dir, p } = await project([
      ['gezi', [{ seed: 1, seconds: 3 }, { seed: 2, seconds: 2, soft: () => 3 }, { seed: 3, seconds: 3 }]],
      ['drone', [{ seed: 4, seconds: 2, way: shake(1) }, { seed: 5, seconds: 3 }, { seed: 6, seconds: 2, light: () => 0.2 }]],
    ]);
    const r = await best(p, { seconds: 6 });
    const pieces = piecesOf(r.lines);
    assert.ok(Math.abs(total(pieces) - 6) < 0.05, JSON.stringify(pieces));
    assert.ok(inside(pieces, [['gezi', 0, 3], ['gezi', 5, 8], ['drone', 2, 5]]), JSON.stringify(pieces));
    // Every good scene is seen.
    assert.equal(new Set(pieces.map(([src, a]) => `${src}${a >= 5}`)).size, 3, JSON.stringify(pieces));
    assert.match(r.lines[0], /^the best 6\.00s of 2 files \(15\.00s\), in \d pieces$/);
    assert.equal(r.lines.filter((l) => /^ +\d+ +(gezi|drone) /.test(l)).length, pieces.length);
    // The line can be used as it is.
    const { p: made } = await edit(dir, /kurgu do "(.*)"$/m.exec(r.lines.join('\n'))[1]);
    assert.equal(made.state.clips.length, pieces.length);
    assert.equal(made.state.clips.reduce((n, c) => n + c.out - c.in, 0) / made.state.canvas.fps, 6);
    const [s] = probeJson(r.file, '-show_entries', 'stream=width,height').streams;
    assert.deepEqual([s.width, s.height], [r.layout.W, r.layout.H]);
  });

  test('the length of the pieces can be chosen, and what is missing is said', async () => {
    const { p } = await project([['gezi', [{ seed: 1, seconds: 6 }, { seed: 2, seconds: 4, soft: () => 3 }]]]);
    const one = piecesOf((await best(p, { seconds: 4, each: 4 })).lines);
    assert.equal(one.length, 1);
    assert.ok(Math.abs(total(one) - 4) < 0.05, JSON.stringify(one));
    // Two pieces of one take do not lie side by side.
    const [x, y] = piecesOf((await best(p, { seconds: 3, each: 1.5 })).lines);
    assert.ok(y[1] - x[2] >= 1, `${x} ${y}`);
    const much = await best(p, { seconds: 9 });
    const got = piecesOf(much.lines);
    assert.ok(total(got) > 5 && total(got) <= 6.02 && inside(got, [['gezi', 0, 6]]), JSON.stringify(got));
    assert.match(much.lines.join('\n'), /^note: only \d\.\d\ds are good enough; the rest is blurred, shaky, dark or too short: kurgu shots gezi$/m);
  });

  test('what looks alike is taken once, and where something happens comes first', async () => {
    const { p } = await project([['dugun', [{ seed: 1, seconds: 2.5 }, { seed: 2, seconds: 2.5 }, { seed: 1, seconds: 2.5 }, { seed: 3, seconds: 2.5, passer: (t) => 40 + 90 * t }]]]);
    const scene = ([, a, b]) => { const n = Math.floor(((a + b) / 2) / 2.5); return n === 2 ? 0 : n; };
    const [first] = piecesOf((await best(p, { seconds: 2, each: 2 })).lines);
    assert.equal(scene(first), 3, `${first}`);
    const three = piecesOf((await best(p, { seconds: 6, each: 2 })).lines);
    assert.deepEqual(three.map(scene).sort(), [0, 1, 3], JSON.stringify(three));
  });

  test('the scenes of an edited film come before a dull take, and none of them runs on into the next', async () => {
    const { p } = await project([
      ['klip', [1, 2, 3, 4].map((seed) => ({ seed, seconds: 2, passer: (t) => 30 + 12 * t }))],
      ['ekran', [{ seed: 9, seconds: 8, passer: (t) => 30 + 1.5 * t }]],
    ]);
    const scenes = [0, 2, 4, 6].map((a) => ['klip', a, a + 2]);
    const pieces = piecesOf((await best(p, { seconds: 8, each: 3 })).lines);
    assert.ok(inside(pieces, scenes) && Math.abs(total(pieces) - 8) < 0.05, JSON.stringify(pieces));
    assert.equal(pieces.length, 4, JSON.stringify(pieces));
    const { lines } = await best(p, { names: ['klip'], seconds: 2.7, each: 2 });
    assert.ok(inside(piecesOf(lines), scenes), JSON.stringify(piecesOf(lines)));
    assert.match(lines.join('\n'), /^note: a little less than was wanted; /m);
  });

  test('many short scenes are enough, too', async () => {
    const { p } = await project([['klip', Array.from({ length: 8 }, (_, i) => ({ seed: i + 1, seconds: i % 2 ? 1.2 : 1.6 }))]]);
    const { lines } = await best(p, { seconds: 8, each: 4 });
    const pieces = piecesOf(lines);
    // None is shorter than a second, so the last half a second may be missing.
    assert.ok(total(pieces) > 7.5 && total(pieces) < 8.02, JSON.stringify(pieces));
    assert.ok(pieces.every(([, a, b]) => b - a >= 0.98), JSON.stringify(pieces));
    assert.ok(inside(pieces, Array.from({ length: 8 }, (_, i) => { const a = Math.floor(i / 2) * 2.8 + (i % 2) * 1.6; return ['klip', a, a + (i % 2 ? 1.2 : 1.6)]; })), JSON.stringify(pieces));
    assert.doesNotMatch(lines.join('\n'), /good enough|less than/);
  });

  test('a piece with speech begins and ends in a pause', async () => {
    const talks = [[0.4, 2.1], [2.7, 4.9], [5.6, 7.4], [8.1, 9.6]];
    const heard = talks.map(([a, b]) => `between(t,${a},${b})`).join('+');
    const { p } = await project([['roportaj', [{ seed: 3, seconds: 10 }], { sound: `aevalsrc='0.3*sin(2*PI*440*t)*(${heard})':s=48000:d=10` }]]);
    for (const seconds of [2, 3, 5]) {
      const { lines } = await best(p, { seconds, each: seconds });
      for (const [, a, b] of piecesOf(lines)) for (const t of [a, b]) assert.ok(!talks.some(([x, y]) => t > x + 0.03 && t < y - 0.03), `${seconds}: ${a}-${b}`);
      assert.doesNotMatch(lines.join('\n'), /in the middle of a sound|good enough/);
    }
    // Where nobody ever stops, that is said.
    const { p: q } = await project([['nutuk', [{ seed: 3, seconds: 8 }], { sound: "aevalsrc='0.3*sin(2*PI*440*t)*between(t,0.5,7.5)':s=48000:d=8" }]]);
    assert.match((await best(q, { seconds: 2 })).lines.join('\n'), /^note: 1 begins or ends in the middle of a sound; if somebody speaks there, move the edge or mute it$/m);
  });

  test('of many photos the good ones, each once', async () => {
    const dir = tempDir();
    const shot = (name, seed, more = {}) => {
      film(join(dir, `${name}.mp4`), [{ seed, seconds: 0.2, ...more }]);
      ff(['-i', join(dir, `${name}.mp4`), '-frames:v', '1', '-q:v', '2', join(dir, `${name}.jpg`)]);
    };
    shot('a1', 1); shot('a2', 1, { light: () => 0.9 }); shot('b', 2); shot('c', 3); shot('bulanik', 4, { soft: () => 3 });
    for (const f of ['a1', 'a2', 'b', 'c', 'bulanik']) await ingestFile(dir, join(dir, `${f}.jpg`));
    const r = await best(await readProject(dir), { seconds: 9, each: 3 });
    const pieces = piecesOf(r.lines);
    assert.deepEqual(pieces.map(([src]) => src.replace(/\d/, '')).sort(), ['a', 'b', 'c'], JSON.stringify(pieces));
    assert.ok(pieces.every(([, a, b]) => a === 0 && b === 3), JSON.stringify(pieces));
    const { p: made } = await edit(dir, /kurgu do "(.*)"$/m.exec(r.lines.join('\n'))[1]);
    assert.equal(made.state.clips.length, 3);
  });

  test('a photo is not shown for longer than it was read in for', async () => {
    const dir = tempDir();
    for (const seed of [1, 2, 3]) {
      film(join(dir, 'x.mp4'), [{ seed, seconds: 0.2 }]);
      ff(['-i', join(dir, 'x.mp4'), '-frames:v', '1', '-q:v', '2', join(dir, `f${seed}.jpg`)]);
      await ingestFile(dir, join(dir, `f${seed}.jpg`), { dur: 2.4 });
    }
    const { lines } = await best(await readProject(dir), { seconds: 30 });
    assert.equal(lines[0], 'the best 7.20s of 3 files, in 3 pieces');
    assert.deepEqual(piecesOf(lines).map(([, a, b]) => [a, b]), [[0, 2.4], [0, 2.4], [0, 2.4]]);
    assert.match(lines.join('\n'), /^note: only 7\.20s: each photo is taken once, and for no longer than it was read in for; longer: kurgu ingest <photo> --dur <seconds>$/m);
    const { p } = await edit(dir, /kurgu do "(.*)"$/m.exec(lines.join('\n'))[1]);
    assert.equal(p.state.clips.reduce((n, c) => n + c.out - c.in, 0), 216);
  });

  test('where the words are known the pieces begin and end between them, however loud it is there', async () => {
    const said = [[0.5, 3.1, 'Bu birinci cümle burada biter.'], [3.5, 6.2, 'Bu ikinci cümle de burada biter.'], [6.6, 9.4, 'Bu da üçüncü ve uzun cümlemiz.'], [9.8, 11.6, 'Hoşça kalın.']];
    const { dir } = await project([['pazar', [{ seed: 3, seconds: 12 }], { sound: 'anoisesrc=d=12:c=pink:a=0.3:r=48000' }]]);
    const time = (t) => `00:00:${t.toFixed(3).padStart(6, '0').replace('.', ',')}`;
    writeFileSync(join(dir, 'pazar.srt'), said.map(([a, b, text], i) => `${i + 1}\n${time(a)} --> ${time(b)}\n${text}\n`).join('\n'));
    const p = await readProject(dir);
    for (const seconds of [3, 6]) {
      const { lines } = await best(p, { seconds, each: 3 });
      for (const [, a, b] of piecesOf(lines)) for (const t of [a, b]) assert.ok(!said.some(([x, y]) => t > x + 0.03 && t < y - 0.03), `${seconds}: ${a}-${b}`);
      assert.doesNotMatch(lines.join('\n'), /in the middle of/);
    }
  });

  test('a copy of a file is not taken for something else', async () => {
    const { dir } = await project([['tatil', [{ seed: 1, seconds: 3 }, { seed: 2, seconds: 3 }]]]);
    copyFileSync(join(dir, 'tatil.mp4'), join(dir, 'tatil_1.mp4'));
    await ingestFile(dir, join(dir, 'tatil_1.mp4'));
    const p = await readProject(dir);
    const { lines } = await best(p, { seconds: 5 });
    assert.ok(piecesOf(lines).every(([src]) => src === 'tatil'), lines.join('\n'));
    assert.match(lines.join('\n'), /^note: "tatil_1" is the same film as "tatil" and was left out$/m);
    // Whoever names it wants it.
    assert.ok(piecesOf((await best(p, { names: ['tatil_1'], seconds: 2 })).lines).every(([src]) => src === 'tatil_1'));
  });

  test('its notes are true: nothing is called bad that is not, and silence is no word', async () => {
    const { dir, p } = await project([['kisa', [{ seed: 1, seconds: 3 }, { seed: 2, seconds: 3 }]]]);
    const all = await best(p, { seconds: 20 });
    assert.match(all.lines.join('\n'), /^note: only 6\.00s; there is no more$/m);
    assert.doesNotMatch(all.lines.join('\n'), /blurred/);
    // The sound ends long before the picture, and the pieces are shorter than a second.
    film(join(dir, 'dilsiz.mp4'), [{ seed: 1, seconds: 3 }, { seed: 2, seconds: 3 }, { seed: 4, seconds: 3 }]);
    ff(['-i', join(dir, 'dilsiz.mp4'), '-f', 'lavfi', '-i', "aevalsrc='0.3*sin(2*PI*440*t)*between(t,0.5,2.5)':s=48000:d=3", '-map', '0:v', '-map', '1:a', '-c:v', 'copy', join(dir, 'sessiz.mp4')]);
    await ingestFile(dir, join(dir, 'sessiz.mp4'));
    const q = await readProject(dir);
    for (const opts of [{ seconds: 4, each: 0.8 }, { seconds: 6, each: 2 }]) {
      const { lines } = await best(q, { names: ['sessiz'], ...opts });
      assert.ok(piecesOf(lines).some(([, a]) => a >= 3), lines.join('\n'));
      const loud = piecesOf(lines).flatMap(([, a, b], i) => ([a, b].some((t) => t > 0.53 && t < 2.47) ? [i + 1] : []));
      assert.deepEqual([...(/^note: ([\d ]+) begins? or end/m.exec(lines.join('\n'))?.[1] ?? '').matchAll(/\d+/g)].map(Number), loud, lines.join('\n'));
    }
    // A file that was replaced since it was read in.
    film(join(dir, 'kisa.mp4'), [{ seed: 3, seconds: 9 }]);
    assert.match((await best(await readProject(dir), { seconds: 2 })).lines.join('\n'), /^note: the file of "kisa" changed since it was read; run: kurgu ingest "kisa\.mp4"$/m);
  });

  test('every question has a picture of its own', async () => {
    const { p } = await project([['bir', [{ seed: 1, seconds: 4 }]], ['iki', [{ seed: 2, seconds: 4 }]], ['uc', [{ seed: 3, seconds: 4 }]]]);
    const asked = [{ names: ['bir'], seconds: 1 }, { names: ['bir'], when: '0-2', seconds: 1 }, { names: ['bir'], when: '2-4', seconds: 1 }, { names: ['bir', 'iki'], seconds: 1 }, { names: ['bir', 'uc'], seconds: 1 }, { seconds: 1 }];
    const files = [];
    for (const what of asked) files.push(basename((await best(p, what)).file));
    assert.equal(new Set(files).size, files.length, files.join(' '));
    await assert.rejects(best(p, { seconds: 1, w: 20 }), /1 picture does not fit into 20 points/);
  });

  test('a part of one video, and what cannot be done', async () => {
    const { dir, p } = await project([['gezi', [{ seed: 1, seconds: 4 }, { seed: 2, seconds: 4 }]], ['kisa', [{ seed: 3, seconds: 1 }]]]);
    assert.ok(inside(piecesOf((await best(p, { names: ['gezi'], when: '4-8', seconds: 2 })).lines), [['gezi', 4, 8]]));
    await assert.rejects(best(p, { when: '2-8', seconds: 2 }), /say of which video 2-8 is meant, e\.g\. kurgu best gezi 2-8 2/);
    await assert.rejects(best(p, { names: ['yok'], seconds: 2 }), /no source "yok"/);
    await assert.rejects(best(p, { seconds: 300, each: 2 }), /300s in pieces of 2s are 150 pieces; 40 are the most: --each 8/);
    // Where nothing is really sharp, the best of it; where nothing can be made out at all, nothing.
    film(join(dir, 'yumusak.mp4'), [{ seed: 1, seconds: 3, soft: () => 3 }]);
    film(join(dir, 'sis.mp4'), [{ seed: 1, seconds: 3, soft: () => 12 }]);
    for (const f of ['yumusak', 'sis']) await ingestFile(dir, join(dir, `${f}.mp4`));
    const soft = await best(await readProject(dir), { names: ['yumusak'], seconds: 2 });
    assert.ok(Math.abs(total(piecesOf(soft.lines)) - 2) < 0.05, soft.lines.join('\n'));
    assert.match(soft.lines.join('\n'), /^note: nothing here is really sharp, calm and bright; this is the best of it$/m);
    await assert.rejects(best(await readProject(dir), { names: ['sis'], seconds: 2 }), /nothing in sis is good enough by itself: it is blurred, shaky, dark or too short; look at it: kurgu shots sis/);
  });
});
