import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ask, findAgy } from '../src/neon.mjs';
import { tempDir } from './helpers.mjs';

const STAND_IN = fileURLToPath(new URL('./stand-in-agy.mjs', import.meta.url));
// The stand-in is told by its environment what to do, so every question gets a program of its own.
function agy(how = {}) {
  const dir = tempDir();
  const start = join(dir, 'start.mjs');
  writeFileSync(start, `Object.assign(process.env, ${JSON.stringify({ AGY_LOG: join(dir, 'log'), ...how })});\nawait import(${JSON.stringify(new URL('./stand-in-agy.mjs', import.meta.url).href)});\n`);
  return { dir, program: [process.execPath, start], log: () => readFileSync(join(dir, 'log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) };
}
const film = { mime: 'video/mp4', data: Buffer.from('a film'), name: 'çekim 1.mp4' };

describe('talking to Neon', { concurrency: 4 }, () => {
  test('it gets the film and the question, the right model, and nothing to use', async () => {
    const { dir, program, log } = agy();
    const cwd = join(dir, 'empty');
    const r = await ask({ program, cwd, media: [film], question: 'What is said?' });
    assert.deepEqual(r, { text: 'ready', model: 'gemini-4-neon', whole: true });
    const [start, asked] = log();
    assert.equal(start.cwd, cwd);
    assert.ok(start.argv[0] === 'acp' && start.argv.includes('--sandbox') && !start.argv.some((a) => /skip-permissions/.test(a)), start.argv.join(' '));
    assert.deepEqual(asked.picked, { model: 'gemini-4-neon', thought_level: 'medium' });
    assert.deepEqual(asked.media, [{ type: 'resource', mime: 'video/mp4', bytes: 6, uri: `file:///${encodeURIComponent(film.name)}` }]);
    assert.equal(asked.text, 'What is said?');
    // It could write files without asking: the gate in its folder says no.
    assert.match(readFileSync(join(cwd, '.agents', 'hooks.json'), 'utf8'), /KURGU_GATE[^ ]* shut/);
    assert.equal(start.gated, true);
  });

  test('sound goes as sound', async () => {
    const { dir, program, log } = agy();
    await ask({ program, cwd: join(dir, 'empty'), media: [{ mime: 'audio/mp4', data: Buffer.from('tone'), name: 'a.m4a' }], question: '?' });
    assert.deepEqual(log()[1].media, [{ type: 'audio', mime: 'audio/mp4', bytes: 4 }]);
  });

  test('a tool it wants to use is refused, and what it says before is not the answer', async () => {
    const { dir, program, log } = agy({ AGY_FAIL: 'asks' });
    assert.equal((await ask({ program, cwd: join(dir, 'empty'), question: '?' })).text, 'ready');
    assert.deepEqual(log().find((x) => x.permission).permission, { outcome: { outcome: 'selected', optionId: 'no' } });
  });

  test('without a word about the tool it is the same', async () => {
    const { dir, program } = agy({ AGY_FAIL: 'bare' });
    assert.equal((await ask({ program, cwd: join(dir, 'empty'), question: '?' })).text, 'ready');
  });

  test('a program that is left behind does not keep the answer back', async () => {
    const { dir, program } = agy({ AGY_FAIL: 'clings' });
    const t = performance.now();
    assert.equal((await ask({ program, cwd: join(dir, 'empty'), question: '?' })).text, 'ready');
    assert.ok(performance.now() - t < 9000, `${performance.now() - t}`);
  });

  for (const [how, words] of [['login', /not signed in to Google.*agy login/], ['limit', /limit of the Google plan is used up.*resets in 3h/], ['none', /has no Neon \(it has gemini-4-carbon\)/], ['refusal', /does not want to answer/], ['dies', /Neon did not answer: panic: out of memory/]]) {
    test(`what went wrong is told: ${how}`, async () => {
      const { dir, program } = agy({ AGY_FAIL: how });
      await assert.rejects(ask({ program, cwd: join(dir, 'empty'), question: '?' }), words);
    });
  }

  test('one that says nothing is given up, and one can be stopped', async () => {
    const { dir, program } = agy({ AGY_FAIL: 'silent' });
    await assert.rejects(ask({ program, cwd: join(dir, 'empty'), question: '?', patience: 1500 }), /has not answered for 2 seconds/);
    const control = new AbortController();
    const asked = ask({ program, cwd: join(dir, 'empty'), question: '?', signal: control.signal });
    setTimeout(() => control.abort(), 300);
    await assert.rejects(asked, /stopped/);
  });

  test('without the program it says where to get it', async () => {
    assert.throws(() => ask({ program: null, cwd: tempDir(), question: '?' }), /agy, a program by Google that is not on this computer/);
    await assert.rejects(ask({ program: [join(tempDir(), 'agy.exe')], cwd: tempDir(), question: '?' }), /not on this computer/);
    assert.equal(findAgy({ KURGU_AGY: '' }), null);
    assert.deepEqual(findAgy({ KURGU_AGY: STAND_IN }), [process.execPath, STAND_IN]);
  });
});
