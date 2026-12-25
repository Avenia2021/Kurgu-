// Cuts of a video that are kept under a name, to go back to: a short one, a tall one, an idea.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compare } from '../src/compare.mjs';
import { edit } from '../src/edit.mjs';
import { formatShow, showJson } from '../src/format.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { keepCut, keptCuts, openCut } from '../src/kept.mjs';
import { openProject, readLog, readProject, undo, withLock } from '../src/project.mjs';
import { removeSource } from '../src/remove.mjs';
import { tempDir } from './helpers.mjs';

describe('kept cuts', () => {
  async function project() {
    const dir = tempDir(['say.mp4', 'foto.jpg']);
    await ingestFile(dir, join(dir, 'say.mp4'));
    await ingestFile(dir, join(dir, 'foto.jpg'));
    await edit(dir, "add say 0-2 3-5; text 'Merhaba' 0-1; note 2 'burası uzun'");
    return dir;
  }

  test('a cut is kept, changed on, and opened again as one step', async () => {
    const dir = await project();
    assert.deepEqual((await keptCuts(await readProject(dir))).lines, ['no cut is kept yet; kurgu keep <name> keeps the timeline as it is now']);
    assert.match((await keepCut(dir, 'uzun hali')).lines[0], /^kept "uzun hali": 4\.00s, 2 clips, 640x360; go back to it with: kurgu open "uzun hali"$/);
    await edit(dir, 'rm c2; canvas 9:16; rmnote all');
    await keepCut(dir, 'kısa');
    const list = (await keptCuts(await readProject(dir))).lines;
    assert.equal(list.length, 2);
    assert.match(list[0], /^uzun hali +4\.00s +2 clips +640x360 +\d{4}-\d\d-\d\d \d\d:\d\d$/);
    assert.match(list[1], /^kısa +2\.00s +1 clip +\d+x\d+ +/);
    const before = openProject(dir);
    const r = await openCut(dir, 'Uzun Hali');
    assert.match(r.lines[0], /^opened "uzun hali"; the timeline that was here is one step back: kurgu undo$/);
    assert.equal(r.p.state.clips.length, 2);
    assert.deepEqual([r.p.state.texts[0].text, r.p.state.notes[0].text, r.p.state.canvas.w], ['Merhaba', 'burası uzun', 640]);
    assert.equal(r.p.version, before.version + 1);
    assert.match(readLog(r.p).at(-1).ops, /^open "uzun hali"$/);
    await withLock(dir, 'project', () => { const p = openProject(dir, { locked: true }); undo(p); assert.deepEqual(p.state, before.state); });
  });

  test('a name is used once, and says what is wrong with it', async () => {
    const dir = await project();
    await keepCut(dir, 'bir');
    // The same once more is no harm.
    assert.match((await keepCut(dir, 'bir')).lines[0], /^"bir" is this timeline already$/);
    await edit(dir, 'rm c2');
    await assert.rejects(keepCut(dir, 'BİR'.toLocaleLowerCase('tr')), /there is a cut "bir" already \(4\.00s, 2 clips, 640x360\); give another name, or --force to put this one in its place/);
    await keepCut(dir, 'bir', { force: true });
    assert.equal((await openCut(dir, 'bir')).lines[0], '"bir" is this timeline already');
    for (const bad of ['../dis', 'a/b', 'a\\b', '', ' ', 'x'.repeat(41), '.gizli', 'a:b', '__proto__']) await assert.rejects(keepCut(dir, bad), /a name has letters, digits, spaces/, bad);
    await assert.rejects(openCut(dir, 'yok'), /no cut "yok" \(kept: bir\)/);
    assert.deepEqual((await keepCut(dir, 'bir', { off: true })).lines, ['"bir" is not kept any more']);
    await assert.rejects(keepCut(dir, 'bir', { off: true }), /no cut "bir"; none is kept/);
    await edit(dir, 'clear');
    await assert.rejects(keepCut(dir, 'bos'), /the timeline is empty/);
  });

  test('what it needs of a source that was taken out comes back with it; without the source it says so', async () => {
    const dir = await project();
    await keepCut(dir, 'eski');
    await edit(dir, 'rm c1 c2; add foto 0-2');
    rmSync(join(dir, 'say.mp4'));
    await removeSource(dir, 'say');
    assert.equal(openProject(dir).sources.say, undefined);
    const r = await openCut(dir, 'eski');
    assert.equal(r.p.state.clips.length, 2);
    assert.ok(r.p.sources.say);
    // Written by hand, or of a project that never had it.
    const file = join(dir, '.kurgu', 'kept.json');
    writeFileSync(file, JSON.stringify({ bozuk: { at: '2026-01-01T00:00:00.000Z', timeline: { clips: [{ id: 'c1', src: 'hic', in: 0, out: 1 }] } } }));
    await assert.rejects(openCut(dir, 'bozuk'), /the cut "bozuk" cannot be opened: .*hic/);
    writeFileSync(file, 'bozuk');
    await assert.rejects(keepCut(dir, 'yeni'), /kept\.json/);
  });
});

test('notes are listed with the timeline, and in what changed', async () => {
  const dir = tempDir(['say.mp4']);
  await ingestFile(dir, join(dir, 'say.mp4'));
  await edit(dir, "add say 0-4; note 2 'burası uzun'");
  const p = await readProject(dir);
  assert.ok(formatShow(p).includes('n1  2.00  note "burası uzun"'));
  assert.ok(!formatShow(p, { from: 0, to: 30 }).some((l) => /note/.test(l)));
  assert.deepEqual(JSON.parse(showJson(p)).notes, [{ id: 'n1', at: 2, text: 'burası uzun' }]);
  assert.ok((await compare(p, {})).lines.some((l) => /n1 +new: note at 2\.00 "burası uzun"/.test(l)));
});
