// The user chooses who does the work: Claude, ChatGPT or Gemini. The others get nothing before the user has said yes to it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OWN_FOLDER } from '../src/app/desk.mjs';
import { choose, chosenIn, letUse, mayUse } from '../src/consent.mjs';
import { openMaker, soFar } from '../src/app/makers.mjs';
import { tempDir } from './helpers.mjs';
import { notes, open, readIn } from './house.mjs';

const standIn = (name) => [process.execPath, fileURLToPath(new URL(`./stand-in-${name}.mjs`, import.meta.url))];
export const PROGRAMS = { gpt: standIn('codex'), gemini: standIn('gemini') };
const options = { claude: { programs: PROGRAMS } };
const at = (dir) => (...x) => join(dir, '.kurgu', ...x);

test('nobody else gets anything before the user has said yes, and that holds for this folder', open(['say.mp4'], async ({ dir, post, until, state, log }) => {
  const say = async (text, answer) => { await post('say', { text }); await until((s) => !s.chat.busy && s.chat.items.at(-1).text === answer); };
  assert.deepEqual(state.house.models.map((m) => m.id), ['sonnet', 'opus', 'gpt', 'gemini']);
  assert.deepEqual(state.house.asks, ['gpt', 'gemini']);
  await say('SAY Bir', 'Bir');
  for (const model of ['gpt', 'gemini']) {
    const no = await post('model', { model });
    assert.equal(no.status, 400);
    assert.match(no.body.error, /önce senin iznin/);
  }
  assert.equal(state.house.model, 'sonnet');
  assert.equal((await post('model', { model: 'gpt', yes: true, root: dir })).status, 200);
  await until((s) => s.house.model === 'gpt');
  assert.deepEqual(state.house.asks, ['gemini']);
  await say('RUN ["show"]\nSAY İki', 'İki');
  // It knows the talk before it, and works with the same tool.
  const there = notes(log).filter((n) => n.by === 'codex');
  assert.match(there[0].input, /The talk so far[\s\S]*User: SAY Bir[\s\S]*Claude: Bir[\s\S]*\[window/);
  assert.ok(there.some((n) => n.result?.content?.[0]?.text));
  assert.equal(there[0].argv.includes('resume'), false);
  assert.deepEqual(state.chat.items.filter((i) => i.who === 'claude').map((i) => i.by ?? 'claude'), ['claude', 'gpt']);
  await say('SAY Üç', 'Üç');
  const next = notes(log).filter((n) => n.by === 'codex' && n.argv).at(-1);
  assert.ok(next.argv.includes('resume'));
  assert.doesNotMatch(next.input, /The talk so far/);
  // Another one again, and back: each is told what it does not know, with the right names.
  await post('model', { model: 'gemini', yes: true, root: dir });
  await say('SAY Dört', 'Dört');
  assert.match(notes(log).filter((n) => n.by === 'gemini' && n.input).at(-1).input, /Claude: Bir[\s\S]*ChatGPT: Üç/);
  await post('model', { model: 'opus' });
  await say('SAY Beş', 'Beş');
  const claude = notes(log).filter((n) => !n.by && n.argv).at(-1);
  assert.equal(claude.argv.includes('--resume'), false);
  assert.match(notes(log).filter((n) => !n.by && n.text).at(-1).text, /Gemini: Dört/);
}, { before: readIn('say.mp4'), options }));

test('in a folder without that yes it is Claude, unless the user wanted it for all of them', open(['say.mp4'], async ({ dir, home, post, until, state }) => {
  await post('model', { model: 'gemini', yes: true, root: dir });
  await post('studioModel', { model: 'gpt', yes: true, always: true, root: dir });
  await until((s) => s.house.model === 'gemini' && s.house.studioModel === 'gpt');
  assert.deepEqual([mayUse(at(dir), 'gemini'), mayUse(at(dir), 'gpt')], [true, true]);
  const next = tempDir(['sessiz.mp4']);
  await post('open', { dir: next });
  await until((s) => s.house.open === next);
  assert.deepEqual([state.house.model, state.house.studioModel, state.house.asks], ['sonnet', 'gpt', ['gemini']]);
  await post('open', { dir });
  await until((s) => s.house.open === dir);
  assert.equal(state.house.model, 'gemini');
  assert.deepEqual(JSON.parse(readFileSync(join(home, 'app.json'), 'utf8')).makers, ['gpt']);
}, { before: readIn('say.mp4'), options }));

test('what was chosen in a folder stays with it, whatever is chosen in the next', open(['say.mp4'], async ({ dir, home, post, until, state }) => {
  const settings = () => JSON.parse(readFileSync(join(home, 'app.json'), 'utf8'));
  await post('model', { model: 'gpt', yes: true, root: dir });
  await until((s) => s.house.model === 'gpt');
  const next = tempDir(['sessiz.mp4']);
  await post('open', { dir: next });
  await until((s) => s.house.open === next);
  assert.equal(state.house.model, 'sonnet');
  await post('model', { model: 'opus', root: next });
  await until((s) => s.house.model === 'opus');
  // Only one that works everywhere is the one for folders that have no choice of their own.
  assert.deepEqual([settings().model, settings().studioModel], ['opus', 'opus']);
  await post('open', { dir });
  await until((s) => s.house.open === dir);
  assert.equal(state.house.model, 'gpt');
  await post('studioModel', { model: 'gemini', yes: true, always: true, root: dir });
  await post('open', { dir: next });
  await until((s) => s.house.open === next && s.house.studioModel === 'gemini');
  assert.equal(settings().studioModel, 'gemini');
  // It was opened with that one, so it stays with it when Claude is chosen in another folder.
  await post('open', { dir });
  await until((s) => s.house.open === dir);
  await post('studioModel', { model: 'sonnet', root: dir });
  await post('open', { dir: next });
  await until((s) => s.house.open === next);
  assert.deepEqual([settings().studioModel, state.house.studioModel], ['sonnet', 'gemini']);
}, { before: readIn('say.mp4'), options }));

test('a yes counts for the folder it was asked for, not for one that was opened meanwhile', open(['say.mp4'], async ({ dir, post, until, state }) => {
  const next = tempDir(['sessiz.mp4']);
  await post('open', { dir: next });
  await until((s) => s.house.open === next);
  for (const root of [dir, undefined, 5]) {
    const no = await post('model', { model: 'gpt', yes: true, always: true, root });
    assert.equal(no.status, 400, String(root));
  }
  assert.equal((await post('model', { model: 'opus', root: dir })).status, 400);
  assert.deepEqual([mayUse(at(dir), 'gpt'), mayUse(at(next), 'gpt'), state.house.model, state.house.asks], [false, false, 'sonnet', ['gpt', 'gemini']]);
}, { before: readIn('say.mp4'), options }));

test('who comes new hears the talk even if it was closed meanwhile, or the first answer failed', open(['say.mp4'], async ({ dir, home, house, post, until, log }) => {
  const say = async (text, check) => { await post('say', { text }); await until((s) => !s.chat.busy && check(s.chat.items.at(-1))); };
  await say('SAY Bir', (i) => i.text === 'Bir');
  await post('model', { model: 'gpt', yes: true, root: dir });
  await say('FAIL server', (i) => i.trouble === 'server');
  await say('WAIT 1', (i) => i.by === 'gpt' && !i.trouble);
  const inputs = () => notes(log).filter((n) => n.by === 'codex' && n.input).map((n) => n.input);
  assert.equal(inputs().length, 2);
  for (const t of inputs()) assert.match(t, /The talk so far[\s\S]*Claude: Bir/);
  assert.match(inputs()[1], /User: FAIL server\nChatGPT: \[no answer came\]/);
  await house.close();
  // Nothing was ever answered there, so it is told once more; then it knows.
  const { startHouse } = await import('./house.mjs');
  const again = await startHouse({ home, ...options });
  const w = again.watch();
  try {
    await again.post('open', { dir });
    await w.until((s) => s.house.open === dir && s.house.model === 'gpt');
    const more = async (text, answer) => { await again.post('say', { text }); await w.until((s) => !s.chat.busy && s.chat.items.at(-1).text === answer); };
    await more('SAY İki', 'İki');
    assert.match(inputs().at(-1), /The talk so far[\s\S]*Claude: Bir/);
    await more('SAY Üç', 'Üç');
    assert.doesNotMatch(inputs().at(-1), /The talk so far/);
  } finally { w.stop(); await again.house.close(); }
}, { before: readIn('say.mp4'), options }));

test('what is told of the talk says where no answer came', () => {
  const said = soFar([
    { who: 'you', text: 'Bir' }, { who: 'claude', text: 'Oldu' }, { who: 'you', text: 'Hepsini sil' }, { who: 'claude', text: 'Sili', stopped: true },
    { who: 'you', text: 'İki' }, { who: 'claude', by: 'gpt', text: 'limit', trouble: 'limit' }, { who: 'you', text: 'Üç' }, { who: 'claude', by: 'gemini', text: '', stopped: true },
  ]);
  assert.equal(said, '[The talk so far, before you came:\nUser: Bir\nClaude: Oldu\nUser: Hepsini sil\nClaude: Sili [the user stopped this]\nUser: İki\nChatGPT: [no answer came]\nUser: Üç\nGemini: [the user stopped this]\n]\n');
  assert.equal(soFar([]), '');
});

test('whose answer it was is said with it', async () => {
  const done = await new Promise((d) => { openMaker({ model: 'gpt', programs: { gpt: null }, emit: d }).say('x'); });
  assert.deepEqual([done.type, done.trouble, done.by], ['done', 'missing', 'gpt']);
});

test('a choice is kept beside the videos, and one from elsewhere does not count', () => {
  const [a, b] = [tempDir(), tempDir()];
  assert.deepEqual(chosenIn(at(a)), {});
  choose(at(a), { model: 'gpt' });
  choose(at(a), { studioModel: 'opus' });
  assert.deepEqual(chosenIn(at(a)), { model: 'gpt', studioModel: 'opus' });
  mkdirSync(at(b)('makers'), { recursive: true });
  writeFileSync(at(b)('makers', 'chosen'), readFileSync(at(a)('makers', 'chosen')));
  assert.deepEqual(chosenIn(at(b)), {});
  writeFileSync(at(a)('makers', 'chosen'), 'bozuk');
  assert.deepEqual(chosenIn(at(a)), {});
});

test('free code is there for all of them, once the user has said so', open(['say.mp4'], async ({ dir, post, until, log }) => {
  const say = async (text, answer) => { await post('say', { text }); await until((s) => !s.chat.busy && s.chat.items.at(-1).text === answer); };
  await post('studio', { root: dir, does: 'way', way: 'free', sure: true });
  const own = () => realpathSync(join(dir, OWN_FOLDER));
  await post('model', { model: 'gpt', yes: true, root: dir });
  await say('CODE node film.mjs\nSAY Bir', 'Bir');
  const gpt = notes(log).find((n) => n.by === 'codex');
  assert.ok(gpt.argv.includes('--approve-for-me'));
  assert.deepEqual([realpathSync(gpt.cwd), realpathSync(gpt.within)], [own(), own()]);
  await post('model', { model: 'gemini', yes: true, root: dir });
  await say('CODE node film.mjs\nSAY İki', 'İki');
  const gemini = notes(log).filter((n) => n.by === 'gemini');
  assert.deepEqual([realpathSync(gemini[0].cwd), realpathSync(gemini[0].within)], [own(), own()]);
  assert.ok(gemini.some((n) => n.set?.mode === 'auto'));
  // Taken back, the next answer has none.
  await post('studio', { root: dir, does: 'way', way: 'closed' });
  await say('SAY Üç', 'Üç');
  assert.deepEqual(notes(log).filter((n) => n.set?.mode).at(-1).set, { mode: 'default' });
}, { before: readIn('say.mp4'), options }));

test('what is missing is said with its name, and the talk with the ideas changes hands, too', open(['say.mp4'], async ({ dir, post, until, state, log }) => {
  assert.equal((await post('model', { model: 'gpt', yes: true, root: dir })).body.missing, 'gpt');
  await post('say', { text: 'SAY x' });
  await until((s) => !s.chat.busy && s.chat.items.at(-1).trouble === 'missing');
  assert.equal(state.chat.items.at(-1).by, 'gpt');
  const ideas = (text) => post('studio', { root: dir, does: 'say', text });
  await ideas('SAY Bir');
  await until((s) => !s.studio.talk.busy && s.studio.talk.items.at(-1)?.text === 'Bir');
  assert.equal((await post('studioModel', { model: 'gemini', yes: true, root: dir })).body.missing, undefined);
  await ideas('SAY İki');
  await until((s) => !s.studio.talk.busy && s.studio.talk.items.at(-1)?.text === 'İki');
  assert.equal(state.studio.talk.items.at(-1).by, 'gemini');
  assert.match(notes(log).find((n) => n.by === 'gemini' && n.input).input, /User: SAY Bir[\s\S]*Claude: Bir/);
}, { before: readIn('say.mp4'), options: { claude: { programs: { gpt: null, gemini: PROGRAMS.gemini } } } }));

test('a yes that came with somebody else\'s folder does not count', () => {
  const [a, b] = [tempDir(), tempDir()];
  letUse(at(a), 'gpt');
  assert.deepEqual([mayUse(at(a), 'gpt'), mayUse(at(a), 'gemini'), mayUse(at(b), 'gpt')], [true, false, false]);
  letUse(at(b), 'gpt');
  writeFileSync(at(b)('makers', 'gpt'), readFileSync(at(a)('makers', 'gpt')));
  assert.equal(mayUse(at(b), 'gpt'), false);
  letUse(at(a), 'gpt', false);
  assert.equal(existsSync(at(a)('makers', 'gpt')), false);
  assert.throws(() => letUse(at(a), '../x'));
});
