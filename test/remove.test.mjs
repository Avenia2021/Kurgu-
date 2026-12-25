// A file the user throws away: it leaves the folder, the project and the timeline, and a step back still works.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { recycle } from '../src/app/windows.mjs';
import { compare } from '../src/compare.mjs';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { openProject, undo, redo, withLock, readProject } from '../src/project.mjs';
import { removeSource } from '../src/remove.mjs';
import { open, readIn } from './house.mjs';
import { tempDir } from './helpers.mjs';

const back = (dir, how) => withLock(dir, 'project', () => { const p = openProject(dir, { locked: true }); how(p); return p; });

describe('out of the project', () => {
  test('with every piece of it, also what was made of it, and nothing else; a step back brings it all again', async () => {
    const dir = tempDir(['say.mp4', 'sessiz.mp4', 'foto.jpg']);
    await readIn('say.mp4', 'sessiz.mp4', 'foto.jpg')(dir);
    await edit(dir, 'add say 0-2; add sessiz 0-1; add say 3-4; over say 0-1 at=2 x=80%; add foto 0-1; photo foto light=20; music say 0-2');
    await edit(dir, 'reverse c3');
    const { version } = await readProject(dir);
    const had = (await readProject(dir)).state;
    rmSync(join(dir, 'say.mp4'));
    await removeSource(dir, 'say');
    const p = await readProject(dir);
    assert.deepEqual([Object.keys(p.sources).sort(), p.state.clips.map((c) => c.src), p.state.overs, p.state.music], [['foto', 'sessiz'], ['sessiz', 'foto'], [], []]);
    assert.equal(p.version, version + 1);
    await removeSource(dir, 'foto');
    assert.deepEqual([Object.keys((await readProject(dir)).sources), (await readProject(dir)).state.photos], [['sessiz'], {}]);
    // What was before can still be looked at, and comes back whole.
    assert.ok((await compare(await readProject(dir), { version: String(version) })).lines.length);
    assert.deepEqual((await back(dir, (q) => undo(q, 2))).state, had);
    const now = await readProject(dir);
    assert.deepEqual(now.state, had);
    assert.equal(now.sources.say.path, 'say.mp4');
    assert.deepEqual((await back(dir, (q) => redo(q, 2))).state.clips.map((c) => c.src), ['sessiz']);
  });

  test('one that is on no clip goes without a step; the same file read in again is the same source', async () => {
    const dir = tempDir(['say.mp4', 'sessiz.mp4']);
    await readIn('say.mp4', 'sessiz.mp4')(dir);
    await edit(dir, 'add sessiz 0-1');
    const { version } = await readProject(dir);
    copyFileSync(join(dir, 'say.mp4'), join(dir, 'kenarda.bin'));
    rmSync(join(dir, 'say.mp4'));
    await removeSource(dir, 'say');
    assert.deepEqual([(await readProject(dir)).version, Object.keys((await readProject(dir)).sources)], [version, ['sessiz']]);
    await removeSource(dir, 'say'); // twice is once
    copyFileSync(join(dir, 'kenarda.bin'), join(dir, 'say.mp4'));
    assert.equal((await ingestFile(dir, join(dir, 'say.mp4'))).id, 'say');
  });

  test('pieces that lie on its own clips, and several at once: one step', async () => {
    const dir = tempDir(['say.mp4', 'sessiz.mp4', 'foto.jpg']);
    await readIn('say.mp4', 'sessiz.mp4', 'foto.jpg')(dir);
    await edit(dir, "add sessiz 0-1; add say 0-3; over say 0-1 at=2 pos=topright size=30%; music say 0-1 at=2; text 'x' 1.5-2.5; over foto 0-0.5 at=0 pos=top size=20%; photo foto light=10");
    const { version } = await readProject(dir);
    await removeSource(dir, ['say', 'foto']);
    const p = await readProject(dir);
    assert.deepEqual([p.version, Object.keys(p.sources), p.state.clips.length, p.state.overs, p.state.music, p.state.texts], [version + 1, ['sessiz'], 1, [], [], []]);
  });

  test('its name is not given to another file, so that a step back shows what it showed', async () => {
    const dir = tempDir(['say.mp4', 'sessiz.mp4', 'foto.jpg']);
    await readIn('say.mp4', 'foto.jpg')(dir);
    await edit(dir, 'add say 0-3; add foto 0-1; photo foto light=20');
    await edit(dir, 'reverse c1');
    const had = await readProject(dir);
    rmSync(join(dir, 'foto.jpg'));
    await removeSource(dir, 'foto');
    copyFileSync(join(dir, 'sessiz.mp4'), join(dir, 'foto.mp4'));
    assert.equal((await ingestFile(dir, join(dir, 'foto.mp4'))).id, 'foto_2');
    copyFileSync(join(dir, 'say.mp4'), join(dir, 'kenarda.bin'));
    rmSync(join(dir, 'say.mp4'));
    await removeSource(dir, 'say');
    copyFileSync(join(dir, 'sessiz.mp4'), join(dir, 'say.mp4'));
    await assert.rejects(ingestFile(dir, join(dir, 'say.mp4'), { id: 'say' }), /"say" belonged to a file that was taken out/);
    assert.equal((await ingestFile(dir, join(dir, 'say.mp4'))).id, 'say_2');
    // What is made anew of another one gets a name of its own, too.
    await edit(dir, 'add say_2 0-1; reverse c3');
    assert.ok(!Object.hasOwn(had.sources, (await readProject(dir)).state.clips[0].src));
    const p = await back(dir, (q) => undo(q, 3));
    assert.deepEqual(p.state, had.state);
    for (const { src } of had.state.clips) assert.deepEqual(p.sources[src], had.sources[src]);
  });

  test('what a step back brought into the list goes out of it with the step forward', async () => {
    const dir = tempDir(['say.mp4', 'sessiz.mp4']);
    await readIn('say.mp4', 'sessiz.mp4')(dir);
    await edit(dir, 'add say 0-1; add sessiz 0-1');
    copyFileSync(join(dir, 'say.mp4'), join(dir, 'kenarda.bin'));
    rmSync(join(dir, 'say.mp4'));
    await removeSource(dir, 'say');
    const names = async () => Object.keys((await readProject(dir)).sources).sort();
    await back(dir, (q) => undo(q));
    assert.deepEqual(await names(), ['say', 'sessiz']);
    await back(dir, (q) => redo(q));
    assert.deepEqual(await names(), ['sessiz']);
    // Fetched back out of the recycle bin meanwhile: it stays.
    await back(dir, (q) => undo(q));
    copyFileSync(join(dir, 'kenarda.bin'), join(dir, 'say.mp4'));
    await back(dir, (q) => redo(q));
    assert.deepEqual(await names(), ['say', 'sessiz']);
  });
});

test('Windows is asked for each file; one it could not bring back stays where it is', { skip: process.platform !== 'win32' }, async () => {
  // The recycle bin of whoever runs this is left alone: neither of the two gets that far.
  const dir = tempDir();
  const deep = join(dir, 'u'.repeat(100), 'v'.repeat(100));
  mkdirSync(deep, { recursive: true });
  const file = join(deep, `${'z'.repeat(60)}.mp4`);
  writeFileSync(file, 'x');
  assert.deepEqual(await recycle([join(dir, 'yok ş.mp4'), file]), ['no', 'never']);
  assert.ok(existsSync(file));
});

describe('in the window', { concurrency: 2 }, () => {
  test('the file goes to the recycle bin first; what is only in the folder can go, too', open(['say.mp4', 'sessiz.mp4', 'foto.jpg'], async ({ dir, post, asked, state, until }) => {
    await post('edit', { ops: 'add say 0-1; add sessiz 0-1' });
    await until((s) => s.board.clips.length === 2 && s.found.length === 1);
    assert.deepEqual((await post('remove', { dir, files: [{ id: 'say' }] })).body, { gone: 1 });
    await until((s) => s.board.clips.length === 1 && s.board.sources.length === 1);
    assert.deepEqual((await post('remove', { dir, files: [{ name: 'foto.jpg' }] })).body, { gone: 1 });
    await until((s) => !s.found.length);
    assert.deepEqual(asked, [['recycle', join(dir, 'say.mp4')], ['recycle', join(dir, 'foto.jpg')]]);
    assert.ok(!existsSync(join(dir, 'say.mp4')) && existsSync(join(dir, 'sessiz.mp4')));
    // Nothing that is not in one of the two lists.
    for (const what of [{ name: '..\\baska.mp4' }, { name: 'kurgu.json' }, { id: 'yok' }, {}]) assert.equal((await post('remove', { dir, files: [{ id: 'sessiz' }, what] })).status, 400);
    // Nor in another project than the one the user was asked about.
    for (const at of [join(dir, 'baska'), undefined]) assert.equal((await post('remove', { dir: at, files: [{ id: 'sessiz' }] })).status, 400);
    assert.equal(asked.length, 2);
    // Its file is gone already: it only leaves the list.
    rmSync(join(dir, 'sessiz.mp4'));
    await until((s) => s.board.sources[0].lost);
    assert.deepEqual((await post('remove', { dir, files: [{ id: 'sessiz' }] })).body, { gone: 1 });
    await until((s) => !s.board.sources.length && !s.board.clips.length);
    assert.equal(asked.length, 2);
    assert.ok(state.board);
  }, { before: readIn('say.mp4', 'sessiz.mp4') }));

  const never = async () => { throw new Error('cannot delete'); };
  for (const [name, answer, status, says] of [['the recycle bin cannot take it', async () => ['never'], 400, /Kutusu'na gidemiyor/], ['another program has it open', async () => ['no'], 400, /silinemedi/], ['Windows cannot be asked', never, 500, /./]]) {
    test(`nothing changes when ${name}`, open(['say.mp4'], async ({ dir, post, state }) => {
      await post('edit', { ops: 'add say 0-1' });
      const { version } = state.board;
      const r = await post('remove', { dir, files: [{ id: 'say' }] });
      assert.equal(r.status, status);
      assert.match(r.body.error, says);
      const p = await readProject(dir);
      assert.deepEqual([p.version, p.state.clips.length, Object.keys(p.sources)], [Math.max(1, version), 1, ['say']]);
    }, { before: readIn('say.mp4'), options: { windows: { recycle: answer } } }));
  }

  let letGo;
  const slow = async (files) => { await new Promise((done) => { letGo = done; }); return files.map((f) => { if (f.endsWith('foto.jpg')) return 'never'; rmSync(f); return 'yes'; }); };
  test('what can go goes, in one step; meanwhile another project does not open unasked', open(['say.mp4', 'sessiz.mp4', 'foto.jpg'], async ({ dir, post, house, until }) => {
    await post('edit', { ops: 'add say 0-1; add foto 0-1; add sessiz 0-1' });
    const { version } = await readProject(dir);
    const asked = post('remove', { dir, files: [{ id: 'say' }, { id: 'foto' }, { id: 'sessiz' }] });
    await until(() => letGo);
    assert.deepEqual(house.desk.doing, ['dosyalar siliniyor']);
    letGo();
    const { status, body } = await asked;
    assert.deepEqual([status, /foto\.jpg/.test(body.error), house.desk.doing], [400, true, []]);
    const p = await readProject(dir);
    assert.deepEqual([p.version, Object.keys(p.sources), p.state.clips.map((c) => c.src)], [version + 1, ['foto'], ['foto']]);
  }, { before: readIn('say.mp4', 'sessiz.mp4', 'foto.jpg'), options: { windows: { recycle: slow } } }));
});
