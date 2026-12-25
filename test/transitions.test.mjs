import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { readProject } from '../src/project.mjs';
import { transitions } from '../src/transitions.mjs';
import { STYLES } from '../src/ways.mjs';
import { colours, ff, ingestAll, tempDir } from './helpers.mjs';

describe('transitions to choose from', () => {
  test('each is drawn over a cut of the video, under its own name', async () => {
    const dir = tempDir(['sahne.mp4', 'foto.jpg']);
    await ingestAll(dir, ['sahne.mp4', 'foto.jpg'], ingestFile);
    await assert.rejects(transitions(await readProject(dir), {}), /there are not two on the timeline yet/);
    await edit(dir, "add sahne 0-1; add foto 0-1; add sahne 1-2; transition erime 'mix(a(x, y), b(x, y), t)'; fade c2 0.4 erime");
    const p = await readProject(dir);
    const all = await transitions(p, {});
    assert.ok(existsSync(all.file));
    assert.equal(all.lines[0], `${STYLES.length + 1} transitions from c1 to c2 at 1.00, 3 moments of each`);

    // In the middle white is white and black is black, whatever stands around them.
    const some = await transitions(p, { names: ['c3', 'white', 'dissolve', 'erime', 'black'], w: 900 });
    assert.match(some.lines[0], /^4 transitions from c2 to c3 at 2\.00, 5 moments/);
    assert.equal(some.lines[1], 'white      through white');
    assert.equal(some.lines[3], "erime      'mix(a(x, y), b(x, y), t)'");
    assert.match(some.lines.at(-1), /fade c3 0\.5 white/);
    const rows = Array.from({ length: 4 }, (_, k) => colours(some.file, 1, 1, `crop=iw/10:ih/12:iw*0.45:ih*${(k + 0.55) / 4}`)[0]);
    assert.ok(rows[0].every((v) => v > 240) && rows[3].every((v) => v < 15), JSON.stringify(rows));
    // What ffmpeg mixes and what a formula mixes is the same.
    rows[1].forEach((v, k) => assert.ok(Math.abs(v - rows[2][k]) < 6, JSON.stringify(rows)));
    for (const [names, why] of [[['c1'], /c1 is the first clip/], [['c9'], /no clip "c9"/], [['yok'], /no style "yok"; there are erime, dissolve/]]) await assert.rejects(transitions(p, { names }), why);
  });

  test('also where something see-through lies over the cut', async () => {
    const dir = tempDir(['sahne.mp4']);
    ff(['-f', 'lavfi', '-i', 'color=red@0.5:s=320x180:r=30:d=2,format=rgba', '-c:v', 'qtrle', `${dir}/cam.mov`]);
    await ingestAll(dir, ['sahne.mp4', 'cam.mov'], ingestFile);
    await edit(dir, 'add sahne 0-1; add sahne 1.2-2; over cam at=0.5 pos=center size=40');
    const r = await transitions(await readProject(dir), { names: ['dissolve'] });
    assert.ok(existsSync(r.file));
  });
});
