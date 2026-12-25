// Free code for the Claude beside the timeline: it writes programs and runs them, once the user has said so, in a folder of its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OWN_FOLDER } from '../src/app/desk.mjs';
import { guideText } from '../src/app/guides.mjs';
import { tempDir } from './helpers.mjs';
import { notes, open, readIn } from './house.mjs';

const last = (log) => notes(log).filter((n) => n.argv).at(-1);
const option = ({ argv }, name) => argv[argv.indexOf(name) + 1];

test('the chat gets it with the word of the user, goes on with the same talk, and loses it when it is taken back', open(['say.mp4'], async ({ dir, post, until, state, log }) => {
  const way = (to, more = {}) => post('studio', { root: dir, does: 'way', way: to, ...more });
  const say = async (text, answer) => { await post('say', { text }); await until((s) => !s.chat.busy && s.chat.items.at(-1).text === answer); };
  await say('SAY Bir', 'Bir');
  assert.equal(option(last(log), '--tools'), 'WebSearch');
  assert.equal(existsSync(join(dir, OWN_FOLDER)), false);
  assert.equal((await way('free')).status, 400); // not without a clear yes
  await way('free', { sure: true });
  await say('SAY İki', 'İki');
  const free = last(log);
  assert.match(option(free, '--tools'), /^Bash,PowerShell,Read,Write/);
  assert.equal(option(free, '--permission-mode'), 'auto');
  assert.equal(realpathSync(free.cwd), realpathSync(join(dir, OWN_FOLDER)));
  assert.match(readFileSync(option(free, '--system-prompt-file'), 'utf8'), /Bash/);
  // It is another process in another folder, but it knows what was said.
  assert.equal(free.argv.includes('--resume'), false);
  assert.match(notes(log).filter((n) => n.text).at(-1).text, /The talk so far[\s\S]*SAY Bir[\s\S]*Claude: Bir[\s\S]*\[window/);
  await say('SAY Üç', 'Üç');
  assert.doesNotMatch(notes(log).filter((n) => n.text).at(-1).text, /The talk so far/);
  // Taken back in the middle of an answer it ends at once.
  await post('say', { text: 'WAIT 60000' });
  await until((s) => s.chat.busy);
  await way('closed');
  await until((s) => !s.chat.busy);
  // Its process goes with it, not only the answer.
  const { pid } = last(log);
  const isThere = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
  for (let i = 0; isThere(); i++) { assert.ok(i < 100, 'the free one stays'); await new Promise((r) => { setTimeout(r, 50); }); }
  await say('SAY Dört', 'Dört');
  assert.equal(option(last(log), '--tools'), 'WebSearch');
  // Nothing was made in it, so it goes once the old process has let go of it.
  for (let i = 0; existsSync(join(dir, OWN_FOLDER)); i++) { assert.ok(i < 100, 'the empty folder stays'); await new Promise((r) => { setTimeout(r, 50); }); }
  assert.equal(state.studio.way, 'closed');
}, { before: readIn('say.mp4') }));

test('what was made stays, and what the user chose for every folder holds in the next one', open(['say.mp4'], async ({ dir, home, post, until, state }) => {
  await post('studio', { root: dir, does: 'way', way: 'free', sure: true, always: true });
  await post('say', { text: 'SAY Bir' });
  await until((s) => !s.chat.busy && s.chat.items.at(-1)?.text === 'Bir');
  writeFileSync(join(dir, OWN_FOLDER, 'sahne.txt'), 'x');
  const next = tempDir(['sessiz.mp4']);
  await post('open', { dir: next });
  await until((s) => s.house.open === next && s.studio.root === next);
  assert.equal(state.studio.way, 'free');
  assert.equal(readFileSync(join(dir, OWN_FOLDER, 'sahne.txt'), 'utf8'), 'x');
  // One folder may be another; a folder that has its own answer keeps it.
  await post('studio', { root: next, does: 'way', way: 'plain' });
  await post('open', { dir });
  await until((s) => s.house.open === dir);
  await post('open', { dir: next });
  await until((s) => s.house.open === next && s.studio.root === next);
  assert.equal(state.studio.way, 'plain');
  // Taken back here, it does not come by itself in the next one: there the user is asked.
  assert.equal(JSON.parse(readFileSync(join(home, 'app.json'), 'utf8')).way ?? null, null);
}, { before: readIn('say.mp4') }));

test('a folder of that name that is there already is not touched', open(['say.mp4'], async ({ dir, post, until }) => {
  await post('say', { text: 'SAY Bir' });
  await until((s) => !s.chat.busy && s.chat.items.at(-1)?.text === 'Bir');
  await post('newChat');
  await new Promise((r) => { setTimeout(r, 1500); });
  assert.ok(existsSync(join(dir, OWN_FOLDER)));
}, { before: async (dir) => { mkdirSync(join(dir, OWN_FOLDER)); await readIn('say.mp4')(dir); } }));

test('it is told what it may do there, and the one without it that there is no shell', () => {
  const [plain, free] = [guideText('editor'), guideText('editor', { way: 'free' })];
  assert.match(plain, /There is no shell/);
  assert.doesNotMatch(plain, /Bash/);
  assert.doesNotMatch(free, /There is no shell/);
  for (const words of [/Bash/, new RegExp(OWN_FOLDER), /never write to them/, /Do not install/, /ı ş ğ ü ö ç/]) assert.match(free, words);
  // What is meant for the maker of a film alone is not said to the one the user talks with.
  assert.doesNotMatch(free, /Put programs into `kod\/` and what they make into `cizim\/`/);
});
