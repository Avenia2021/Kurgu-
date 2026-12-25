// ChatGPT for the window: its own program, spoken to through a stand-in.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { tempDir } from './helpers.mjs';
import { findCodex, openCodex, opensAt, troubleOf } from '../src/app/codex.mjs';

const program = [process.execPath, fileURLToPath(new URL('./stand-in-codex.mjs', import.meta.url))];
let server, url;
const got = [];
before(async () => {
  server = createServer(async (q, r) => { let body = ''; for await (const d of q) body += d; got.push([q.headers.authorization, JSON.parse(body).params.arguments.args]); r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: 'done' }] } })); });
  await new Promise((d) => { server.listen(0, '127.0.0.1', d); });
  url = `http://127.0.0.1:${server.address().port}/tool`;
});
after(() => new Promise((d) => { server.closeAllConnections(); server.close(d); }));

function talk(more = {}) {
  const dir = tempDir();
  const guide = join(dir, 'guide.md');
  writeFileSync(guide, 'You are "Kurgu".\nAnswer in Türkçe.');
  const log = join(dir, 'log');
  const events = [];
  let over;
  const it = openCodex({ program, url, key: 'K1', guide, cwd: dir, env: { STAND_IN_LOG: log }, emit: (e) => { events.push(e); if (e.type === 'done') over(e); }, ...more });
  return {
    it, dir, events, notes: () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []),
    say: (text, pictures, before) => new Promise((d) => { over = d; it.say(text, pictures, before); }),
  };
}

test('it works with the tool, tells what it does, and goes on with the same talk', async () => {
  const { it, say, events, notes } = talk();
  const first = await say('RUN ["status"]\nSAY Bakıyorum\nSAY Oldu.');
  assert.deepEqual([first.text, first.trouble, first.stopped], ['Oldu.', null, false]);
  assert.deepEqual(got.at(-1), ['Bearer K1', ['status']]);
  assert.deepEqual(events.filter((e) => e.type === 'doing').map((e) => e.args), [['status']]);
  const { id } = events.find((e) => e.type === 'session');
  await say('SAY İkinci');
  const [a, , b] = notes();
  assert.ok(!a.argv.includes('resume'));
  assert.deepEqual([b.argv.includes('resume'), b.argv.at(-2), b.argv.at(-1)], [true, id, '-']);
  assert.equal(b.input, 'SAY İkinci');
  assert.equal(it.busy, false);
  await it.close();
});
test('without free code it has no shell and nothing of the user\'s own settings; the key is not on the command line', async () => {
  const { it, say, notes } = talk();
  await say('SAY x');
  const [{ argv, set, within }] = notes();
  for (const flag of ['--ignore-user-config', '--ignore-rules', '--skip-git-repo-check']) assert.ok(argv.includes(flag), flag);
  assert.deepEqual([set['features.shell_tool'], set.sandbox_mode, set.approval_policy, set['features.apps'], set['features.plugins']], ['false', '"read-only"', '"never"', 'false', 'false']);
  assert.ok(!argv.includes('--approve-for-me') && !argv.join(' ').includes('K1'));
  // Nor can it look at pictures of the computer, or fetch a page whose address it made up.
  assert.deepEqual([set['features.view_image'], set.web_search], ['false', '"cached"']);
  assert.equal(within, undefined);
  await it.close();
});
test('it thinks for longer only where nobody waits', async () => {
  for (const deep of [false, true]) {
    const { it, say, notes } = talk({ deep });
    await say('SAY x');
    assert.equal(notes()[0].set.model_reasoning_effort, deep ? '"high"' : undefined);
    await it.close();
  }
});
test('the guide goes along whole, however long it is, once, and again after a long talk or a failure', async () => {
  const { it, say, dir, notes } = talk({ much: 3000 });
  const whole = `You are "Kurgu".\nAnswer in Türkçe.\n${'A line of the guide.\n'.repeat(4000)}The end.`;
  writeFileSync(join(dir, 'guide.md'), whole);
  assert.equal((await say('SAY Bir')).text, 'Bir');
  await say('SAY İki');
  await say(`SAY ${'uzun '.repeat(1000)}`);
  await say('SAY Dört');
  await say('FAIL server');
  await say('SAY Altı');
  await say('SAY Yedi');
  const all = notes();
  assert.ok(all[0].guide.startsWith(whole));
  assert.match(all[0].guide, /your own web search is meant/);
  assert.match(JSON.parse(all[0].set.developer_instructions), /<guide>/);
  // Left to itself it waits five times for half a minute and then says that nothing came.
  assert.match(JSON.parse(all[0].set.developer_instructions), /still running[\s\S]*wait again/);
  assert.deepEqual(all.map((n) => !!n.guide), [true, false, false, true, false, true, false]);
  assert.deepEqual(all.map((n) => n.input.slice(0, 7)), ['SAY Bir', 'SAY İki', 'SAY uzu', 'SAY Dör', 'FAIL se', 'SAY Alt', 'SAY Yed']);
  await it.close();
});
test('with free code it writes only in its folder, and a check decides about more', async () => {
  const { it, say, dir, events, notes } = talk({ free: true });
  await say('CODE node film.mjs\nSAY x');
  const [{ argv, set, within, cwd }] = notes();
  assert.ok(argv.includes('--approve-for-me'));
  assert.deepEqual([set['windows.sandbox'], set['features.shell_tool'], set['sandbox_workspace_write.exclude_tmpdir_env_var']], ['"unelevated"', undefined, 'true']);
  assert.equal(within, dir);
  assert.equal(cwd, dir);
  assert.match(JSON.parse(set.developer_instructions), /require_escalated/);
  assert.match(set['shell_environment_policy.exclude'], /KURGU_KEY/);
  assert.deepEqual([set['features.view_image'], set.web_search], [undefined, '"live"']);
  assert.deepEqual(events.filter((e) => e.type === 'doing').map((e) => e.tool), ['PowerShell']);
  await it.close();
});
test('it sees pictures, and they are gone afterwards; with nothing to use it has no tool at all', async () => {
  const { it, say, dir, notes } = talk({ bare: true });
  await say('SAY x', [Buffer.alloc(300, 1).toString('base64'), Buffer.alloc(500, 2).toString('base64')]);
  const [{ argv, pictures, set }] = notes();
  assert.deepEqual(pictures, [300, 500]);
  // It takes several files at once: another option has to follow, or the last word would be one of them.
  assert.match(argv[argv.lastIndexOf('-i') + 2], /^-./);
  for (const f of argv.filter((_, i) => argv[i - 1] === '-i')) assert.equal(existsSync(f), false);
  assert.deepEqual(readdirSync(dir).sort(), ['guide.md', 'log']);
  assert.ok(!Object.keys(set).some((k) => k.startsWith('mcp_servers')));
  await it.close();
});
test('what goes wrong is told by its kind, and when it is over', async () => {
  const { it, say } = talk();
  assert.equal((await say('FAIL login')).trouble, 'login');
  const limit = await say('FAIL limit');
  assert.equal(limit.trouble, 'limit');
  assert.ok(Math.abs(limit.resets * 1000 - Date.now() - 125 * 60_000) < 20_000, String(limit.resets));
  assert.equal((await say('FAIL server')).trouble, 'server');
  assert.equal((await say('DIE')).trouble, 'other');
  assert.equal((await say('SAY yine')).text, 'yine');
  await it.close();
  const none = talk({ program: null });
  assert.equal((await none.say('SAY x')).trouble, 'missing');
});
test('when the limit ends is read in all the ways it is said', () => {
  const now = new Date(2026, 11, 24, 17, 0, 0).getTime();
  const at = (text) => { const s = opensAt(text, now); return s && new Date(s * 1000).toLocaleString('sv'); };
  assert.equal(at('Upgrade to Pro or try again at 9:05 PM.'), '2026-12-24 21:05:00');
  assert.equal(at('Try again at 12:10 AM.'), '2026-12-25 00:10:00');
  // It is said without the day only where that is today: what is past is over.
  assert.equal(at('or try again at 3:45 PM.'), '2026-12-24 15:45:00');
  assert.equal(at('or try again at 5:00 PM.'), '2026-12-24 17:00:00');
  assert.equal(at('Try again at Dec 28th, 2026 3:45 PM.'), '2026-12-28 15:45:00');
  assert.equal(at('Try again at Jan 1st, 2027 12:00 AM.'), '2027-01-01 00:00:00');
  assert.equal(at('try again in 2 hours 5 minutes'), '2026-12-24 19:05:00');
  assert.equal(at('resets in 1d 3h'), '2026-12-25 20:00:00');
  assert.equal(at('Please try again in 1.898s.'), '2026-12-24 17:00:02');
  assert.equal(at('Please try again in 857ms.'), '2026-12-24 17:00:01');
  assert.equal(at('Please try again in 20 seconds.'), '2026-12-24 17:00:20');
  for (const none of ['or try again later.', 'try again in a moment', 'Try again at once', 'resets 3pm', 'Try again at 77:99 PM.']) assert.equal(at(none), undefined, none);
});
test('a limit is a limit, whatever else is said with it', async () => {
  assert.equal(troubleOf("You've hit your usage limit. Log in with another account or try again later."), 'limit');
  const { it, say } = talk();
  const answer = await say('FAIL at');
  assert.equal(answer.trouble, 'limit');
  const at = new Date(answer.resets * 1000);
  // Whether that is still to come depends on the hour of this test; the one above asks it at an hour of its own.
  assert.deepEqual([at.getHours(), at.getMinutes()], [3, 45]);
  // What the program complains about beside it is not what went wrong.
  assert.equal((await say('FAIL server')).trouble, 'server');
  await it.close();
});
test('keys that cost money are not handed on', async () => {
  Object.assign(process.env, { OPENAI_API_KEY: 'x', CODEX_API_KEY: 'x', CODEX_HOME: tempDir() });
  try {
    const { it, say, notes } = talk();
    await say('SAY x');
    assert.deepEqual(notes()[0].keys, ['CODEX_HOME']);
    await it.close();
  } finally { for (const k of ['OPENAI_API_KEY', 'CODEX_API_KEY', 'CODEX_HOME']) delete process.env[k]; }
});
test('what was said before is told where a talk begins, until an answer has come', async () => {
  const before = '[The talk so far, before you came:\nUser: Merhaba\n]\n';
  const { it, say, notes, events } = talk();
  await say('FAIL limit', [], before);
  assert.equal(events.some((e) => e.type === 'told'), false);
  await say('SAY Bir', [], before);
  await say('SAY İki', [], before);
  assert.deepEqual(notes().map((n) => n.input.startsWith(before)), [true, true, false]);
  assert.equal(events.filter((e) => e.type === 'told').length, 1);
  await it.close();
  for (const [more, tells] of [[{ session: 'eski' }, false], [{ session: 'eski', told: false }, true], [{ session: 'gone' }, true]]) {
    const old = talk(more);
    await old.say('SAY Üç', [], before);
    assert.equal(old.notes().at(-1).input.startsWith(before), tells, JSON.stringify(more));
    await old.it.close();
  }
});
test('a talk that is not there any more is begun anew, once', async () => {
  const { it, say, events, notes } = talk({ session: 'gone' });
  assert.equal((await say('SAY merhaba')).text, 'merhaba');
  assert.deepEqual(notes().map((n) => n.argv.includes('resume')), [true, false]);
  assert.equal(events.filter((e) => e.type === 'session').length, 1);
  await it.close();
});
test('it can be stopped, and what it had begun ends with it', async () => {
  const ended = [];
  const { it, say, events } = talk({ end: (pid, failed) => { ended.push(pid); failed(); } });
  const answer = say('SAY önce\nWAIT 20000\nSAY sonra');
  for (let i = 0; !events.some((e) => e.type === 'text'); i++) { assert.ok(i < 200); await new Promise((r) => { setTimeout(r, 50); }); }
  assert.throws(() => it.say('x'), /still answering/);
  it.stop();
  assert.deepEqual(await answer.then((e) => [e.text, e.stopped, e.trouble]), ['önce', true, null]);
  if (process.platform === 'win32') assert.equal(ended.length, 1);
  await it.close();
});
test('its place is asked for once, and again when it has moved', async () => {
  let n = 0;
  const ask = async () => `C:\\app${++n}`;
  assert.deepEqual(await findCodex({ KURGU_CODEX: program.join('|') }, ask), program);
  assert.equal(await findCodex({ KURGU_CODEX: '' }, ask), null);
  assert.equal(n, 0);
  assert.equal(await findCodex({ PATH: '' }, async () => null), null);
});
