import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openHands } from '../src/app/hands.mjs';
import { UserError } from '../src/errors.mjs';
import { commit, openProject, withLock } from '../src/project.mjs';
import { tempDir } from './helpers.mjs';

const running = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const until = async (check, ms = 8000) => {
  for (const end = performance.now() + ms; performance.now() < end; await new Promise((r) => { setTimeout(r, 40); })) if (await check()) return true;
  return false;
};

// The folder of a project can only be taken away when no process works in it any more.
const working = (files, work) => async () => {
  const dir = tempDir(files);
  const hands = openHands({ dir });
  try { await work(dir, hands); } finally { await hands.close(); }
};

describe('the processes that do the work', { concurrency: 3 }, () => {
  test('read in, edit, draw and undo, each told apart from a mistake of the user', working(['say.mp4'], async (dir, hands) => {
    const shares = [];
    const { id } = await hands.ask('read', 'add', { file: join(dir, 'say.mp4') }, { onProgress: (x) => shares.push(x) });
    assert.equal(id, 'say');
    assert.equal(shares.at(-1), 1);
    const { version, board } = await hands.ask('edit', 'do', { ops: 'add say 0-2; add say 3-5' });
    assert.deepEqual([version, board.version, board.clips.length], [1, 1, 2]);
    const made = await hands.ask('preview', 'preview');
    assert.equal(made.version, 1);
    assert.ok(existsSync(made.file));
    await assert.rejects(hands.ask('edit', 'do', { ops: 'rm c9' }), (e) => e instanceof UserError && /no clip "c9"/.test(e.message));
    // Not wanted any more when the timeline has moved on in the meantime.
    await assert.rejects(hands.ask('edit', 'do', { ops: 'rm c1', base: 0 }), (e) => e.code === 'MOVED');
    assert.equal((await hands.ask('edit', 'undo', { to: 0 })).board.clips.length, 0);
    assert.equal((await hands.ask('edit', 'redo')).board.clips.length, 2);
    // The same words as on the command line, and its pictures.
    const looked = await hands.ask('eyes', 'command', { args: ['look', 'say', '1'] });
    assert.equal(looked.code, 0);
    assert.match(looked.lines[0], /\.jpg$/);
    const wrong = await hands.ask('eyes', 'command', { args: ['look', 'yok'] });
    assert.equal(wrong.code, 1);
    assert.match(wrong.lines[0], /^error: /);
  }));

  test('stopping one kind of work ends it at once, also its ffmpeg, and the next one works', working(['uzun.mp4'], async (dir, hands) => {
    await hands.ask('read', 'add', { file: join(dir, 'uzun.mp4') });
    await hands.ask('edit', 'do', { ops: 'add uzun; speed c1 0.5' });
    let began;
    const begun = new Promise((r) => { began = r; });
    const work = hands.ask('final', 'final', { out: join(dir, 'son.mp4') }, { onProgress: (x) => { if (x > 0) began(); } });
    const refused = assert.rejects(work, (e) => e.code === 'STOPPED');
    await begun;
    const pid = hands.pid('final');
    hands.stop('final');
    await refused;
    assert.ok(await until(() => !running(pid)), 'the process still runs');
    // Nothing writes there any more.
    const sizes = () => JSON.stringify(readdirSync(join(dir, '.kurgu', 'final')));
    const was = sizes();
    await new Promise((r) => { setTimeout(r, 400); });
    assert.equal(sizes(), was);
    assert.ok(!existsSync(join(dir, 'son.mp4')));
    await hands.ask('edit', 'do', { ops: 'trim c1 out=1' });
    assert.ok(existsSync((await hands.ask('final', 'final', { out: join(dir, 'son.mp4') })).file));
  }));

  test('one job can be taken back, whether it waits or runs; the others of its lane go on', working(['say.mp4', 'uzun.mp4'], async (dir, hands) => {
    const [mine, other] = [new AbortController(), new AbortController()];
    const stopped = (e) => e.code === 'STOPPED';
    let began;
    const begun = new Promise((r) => { began = r; });
    const running = hands.ask('read', 'add', { file: join(dir, 'uzun.mp4') }, { signal: mine.signal, onProgress: (x) => { if (x > 0) began(); } });
    const next = hands.ask('read', 'add', { file: join(dir, 'say.mp4') });
    const waiting = hands.ask('read', 'command', { args: ['ingest', 'uzun.mp4'] }, { signal: other.signal });
    const refused = [assert.rejects(running, stopped), assert.rejects(waiting, stopped)];
    other.abort();
    await refused[1];
    await begun;
    mine.abort();
    await refused[0];
    assert.equal((await next).id, 'say');
    await assert.rejects(hands.ask('read', 'board', {}, { signal: mine.signal }), stopped);
    assert.equal((await hands.ask('read', 'board')).sources.find((s) => s.id === 'uzun')?.sig ?? null, null);
  }));

  // Whoever pulls at a slider takes back one preview after the other. If those that had only just been
  // started went on unseen, the one that is wanted would have to wait for all of them.
  test('what is taken back while its process still starts is never begun, and the next job gets that process', working([], async (dir, hands) => {
    const mine = new AbortController();
    const refused = assert.rejects(hands.ask('edit', 'create', {}, { signal: mine.signal }), (e) => e.code === 'STOPPED');
    const pid = hands.pid('edit');
    mine.abort();
    await refused;
    await hands.ask('edit', 'tidy');
    assert.equal(hands.pid('edit'), pid);
    assert.ok(!existsSync(join(dir, 'kurgu.json')));
  }));

  test('a process that is let go of while it still starts ends, and does nothing', working([], async (dir, hands) => {
    const refused = assert.rejects(hands.ask('edit', 'create'), (e) => e.code === 'STOPPED');
    const pid = hands.pid('edit');
    await hands.stop('edit');
    await refused;
    assert.ok(!running(pid));
    assert.ok(!existsSync(join(dir, 'kurgu.json')));
  }));

  test('a process that breaks down fails its work, not the next', working(['say.mp4'], async (dir, hands) => {
    await hands.ask('read', 'add', { file: join(dir, 'say.mp4') });
    const broken = hands.ask('read', 'add', { file: join(dir, 'say.mp4'), force: true });
    const after = hands.ask('read', 'board');
    process.kill(hands.pid('read'));
    await assert.rejects(broken, /broke off/);
    assert.equal((await after).sources.length, 1);
    assert.equal((await hands.ask('read', 'add', { file: join(dir, 'say.mp4') })).id, 'say');
    assert.equal((await hands.ask('edit', 'board')).sources.length, 1);
  }));

  test('a change meant for an older timeline is refused also when the newer one comes while it waits', working(['say.mp4'], async (dir, hands) => {
    await hands.ask('read', 'add', { file: join(dir, 'say.mp4') });
    await hands.ask('edit', 'do', { ops: 'add say 0-2; add say 3-5' });
    let late;
    await withLock(dir, 'project', async () => {
      late = assert.rejects(hands.ask('edit', 'do', { ops: 'split 0.5', base: 1 }), (e) => e.code === 'MOVED');
      await new Promise((r) => { setTimeout(r, 700); });
      const p = openProject(dir, { locked: true });
      commit(p, { ...p.state, clips: p.state.clips.slice(1) }, { ops: 'rm c1', lines: [] });
    });
    await late;
    assert.deepEqual(openProject(dir).state.clips.map((c) => c.id), ['c2']);
  }));

  test('a process that is so busy that it hears nothing is ended all the same', async () => {
    const dir = tempDir();
    const hand = join(dir, 'takili.mjs');
    writeFileSync(hand, "process.on('message', () => { for (;;); });\nprocess.on('disconnect', () => process.exit());\nprocess.send({ ready: true });\n");
    const hands = openHands({ dir, hand, patience: 500 });
    const stop = new AbortController();
    const refused = [assert.rejects(hands.ask('edit', 'do', {}, { signal: stop.signal }), (e) => e.code === 'STOPPED'), assert.rejects(hands.ask('eyes', 'do'), (e) => e.code === 'STOPPED')];
    await until(() => hands.pid('edit') && hands.pid('eyes'));
    const pids = ['edit', 'eyes'].map((lane) => hands.pid(lane));
    await new Promise((r) => { setTimeout(r, 1500); });
    stop.abort();
    assert.ok(await until(() => !running(pids[0]), 4000), 'the one that was stopped still runs');
    const begun = performance.now();
    await hands.close();
    assert.ok(performance.now() - begun < 4000 && !running(pids[1]), 'the other one still runs');
    await Promise.all(refused);
  });

  test('one after the other in one lane, side by side in two', working(['say.mp4'], async (dir, hands) => {
    await hands.ask('read', 'add', { file: join(dir, 'say.mp4') });
    const done = [];
    await Promise.all([1, 2, 3, 4].map((n) => hands.ask('edit', 'do', { ops: `add say ${n}-${n + 1}` }).then((r) => done.push(r.version))));
    assert.deepEqual(done, [1, 2, 3, 4]);
    const pids = ['read', 'edit'].map((lane) => hands.pid(lane));
    assert.ok(pids.every(running));
    await hands.close();
    assert.ok(!pids.some(running));
    await assert.rejects(hands.ask('edit', 'board'), (e) => e.code === 'STOPPED');
  }));
});
