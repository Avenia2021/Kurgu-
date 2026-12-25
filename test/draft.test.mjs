// A first cut of everything that was filmed, made in one step, to go on from.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { draft } from '../src/draft.mjs';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { openProject, readLog, readProject, undo, withLock } from '../src/project.mjs';
import { duration } from '../src/timeline.mjs';
import { film } from './camera.mjs';
import { ff, media, tempDir } from './helpers.mjs';

const length = (p) => duration(p.state) / p.state.canvas.fps;

describe('draft', { concurrency: 2 }, () => {
  async function project(...more) {
    const dir = tempDir();
    film(join(dir, 'bir.mp4'), [{ seed: 1, seconds: 4 }, { seed: 2, seconds: 3, soft: () => 3 }]);
    film(join(dir, 'iki.mp4'), [{ seed: 3, seconds: 5 }]);
    film(join(dir, 'uc.mp4'), [{ seed: 5, seconds: 5 }]);
    for (const f of more) copyFileSync(media(f), join(dir, f));
    for (const f of ['bir.mp4', 'iki.mp4', 'uc.mp4', ...more]) await ingestFile(dir, join(dir, f));
    return dir;
  }

  test('the best moments with music that ends with them, cuts on the beat, and a title, as one step', async () => {
    const dir = await project('sarki.wav');
    const r = await draft(dir, { seconds: 8, music: 'sarki', title: "Ankara'da bir gün", canvas: '9:16' });
    const { p } = r;
    assert.ok(Math.abs(length(p) - 8) < 1.5, `${length(p)}`);
    assert.ok(p.state.clips.length >= 3);
    assert.equal(new Set(p.state.clips.map((c) => c.src)).size, 3);
    assert.deepEqual([p.state.canvas.w, p.state.canvas.h], [1080, 1920]);
    assert.equal(p.state.texts[0].text, "Ankara'da bir gün");
    assert.deepEqual([p.state.music.length, p.state.music[0].src], [1, 'sarki']);
    // A beat every 0.6 seconds from 0.5 on.
    let at = 0;
    const off = p.state.clips.slice(0, -1).map((c) => { at += (c.out - c.in) / p.state.canvas.fps; const k = (at - 0.5) / 0.6; return Math.abs(k - Math.round(k)) * 0.6; });
    assert.ok(off.filter((x) => x < 0.05).length >= off.length - 1, JSON.stringify(off));
    assert.match(r.lines[0], /^a first draft of \d+\.\d\ds out of 3 files, in \d clips; undo takes all of it back$/);
    assert.match(r.lines.join('\n'), /kurgu do "canvas 9:16; add bir /);
    assert.match(r.lines.join('\n'), /look at it before you show it: kurgu look tl, then kurgu review/);
    assert.equal(readLog(openProject(dir)).length, 1);
    await withLock(dir, 'project', () => { const q = openProject(dir, { locked: true }); undo(q); assert.equal(q.state.clips.length, 0); });
  });

  test('where somebody speaks the music steps back and the cuts stay in the pauses; captions are made of the words', async () => {
    const dir = tempDir(['sarki.wav']);
    for (const [name, seed] of [['ali', 1], ['can', 3]]) {
      film(join(dir, `${name}-sessiz.mp4`), [{ seed, seconds: 6 }]);
      ff(['-i', join(dir, `${name}-sessiz.mp4`), '-i', media('konusma.wav'), '-t', '6', '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', join(dir, `${name}.mp4`)]);
      writeFileSync(join(dir, `${name}.srt`), `1\n00:00:00,300 --> 00:00:02,000\nmerhaba ben ${name}\n\n2\n00:00:03,000 --> 00:00:05,000\nbugün hava çok güzel\n`);
      await ingestFile(dir, join(dir, `${name}.mp4`));
    }
    await ingestFile(dir, join(dir, 'sarki.wav'));
    const { p, lines } = await draft(dir, { seconds: 8, music: 'sarki', captions: true });
    assert.equal(p.state.music[0].duck, 12);
    assert.ok(p.state.captions);
    assert.ok(p.state.clips.every((c) => c.level !== undefined), 'as loud as each other');
    assert.doesNotMatch(lines.join('\n'), /beat/);
  });

  test('what somebody puts on the timeline meanwhile stays as it is', async () => {
    const dir = await project();
    const making = draft(dir, { seconds: 5 });
    making.catch(() => {});
    await sleep(60);
    await edit(dir, 'add bir 0-2; vol all -3');
    await assert.rejects(making, /the timeline was changed while the moments were chosen; nothing was put on it/);
    const { state } = await readProject(dir);
    assert.deepEqual(state.clips.map((c) => [c.src, c.vol]), [['bir', -3]]);
  });

  test('a copy of a film is not shown again, a short song is told, and a title is not longer than its video', async () => {
    const dir = tempDir();
    film(join(dir, 'uc.mp4'), [{ seed: 5, seconds: 3 }]);
    ff(['-i', join(dir, 'uc.mp4'), '-crf', '30', join(dir, 'kopya.mp4')]);
    ff(['-f', 'lavfi', '-i', 'sine=440:d=1', join(dir, 'kisa.wav')]);
    for (const f of readdirSync(dir).filter((x) => /\.(mp4|wav)$/.test(x)).sort().reverse()) await ingestFile(dir, join(dir, f));
    const { p, lines } = await draft(dir, { seconds: 6, music: 'kisa', title: 'Uzunca bir başlık, okuması zaman alır' });
    assert.deepEqual([...new Set(p.state.clips.map((c) => c.src))], ['uc']);
    assert.match(lines.join('\n'), /note: "kopya" is the same film as "uc" and was left out/);
    assert.match(lines.join('\n'), /note: kisa ends at 1\.00 and the video at [23]\.\d\d/);
    assert.match(lines[0], /in 1 clip;/);
    assert.ok(p.state.texts[0].end <= duration(p.state) / 2, `${p.state.texts[0].end}`);
    await edit(dir, 'clear');
    await assert.rejects(draft(dir, { seconds: 2, title: '  ' }), /--title needs words/);
  });

  test('it never touches a timeline that has something on it, and says what is wrong', async () => {
    const dir = await project();
    await edit(dir, 'add bir 0-2');
    await assert.rejects(draft(dir, { seconds: 5 }), /there is a video on the timeline already; keep it first if it is worth it, kurgu keep <name>, then empty it: kurgu do clear/);
    await edit(dir, 'clear');
    await assert.rejects(draft(dir, { seconds: 5, music: 'yok' }), /no source "yok"/);
    await assert.rejects(draft(dir, { seconds: 5, music: 'bir' }), /"bir" has no sound/);
    await assert.rejects(draft(dir, { seconds: 5, captions: true }), /words|written down/);
    assert.equal((await readProject(dir)).state.clips.length, 0);
    const { p } = await draft(dir, { seconds: 4, names: ['iki'] });
    assert.deepEqual([...new Set(p.state.clips.map((c) => c.src))], ['iki']);
  });
});
