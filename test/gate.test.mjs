// The gate before every step of Google's program: it writes files without asking, so kurgu has to say no by itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { judge } from '../src/gate.mjs';
import { layGate } from '../src/neon.mjs';
import { tempDir } from './helpers.mjs';

const [work, home] = [tempDir(), tempDir()];
const own = join(home, '.gemini', 'antigravity-cli');
const step = (name, args = {}, more = {}) => ({ toolCall: { name, args }, cwd: work, conversationId: 'c-1', ...more });
const yes = (way, ...x) => assert.equal(judge(step(...x), way, { work, home }), null, JSON.stringify(x));
const no = (way, ...x) => assert.equal(typeof judge(step(...x), way, { work, home }), 'string', JSON.stringify(x));

test('without free code it has the tool of kurgu, a search, and what was laid down for this talk; nothing else', () => {
  yes('shut', 'call_mcp_tool', { ServerName: 'kurgu', ToolName: 'kurgu', Arguments: {} });
  no('shut', 'call_mcp_tool', { ServerName: 'posta', ToolName: 'kurgu' });
  no('shut', 'call_mcp_tool', { ServerName: 'kurgu', ToolName: 'sil' });
  yes('shut', 'search_web', { query: 'x' });
  for (const name of ['write_file', 'edit_file', 'run_command', 'invoke_subagent', 'define_subagent', 'generate_image', 'schedule', 'read_url_content', 'something_new']) no('shut', name, { Path: join(work, 'a.txt') });
  yes('shut', 'read_file', { Path: join(own, 'mcp', 'kurgu', 'kurgu.json') });
  yes('shut', 'read_file', { Path: join(own, 'brain', 'c-1', '.system', 'a.jpg') });
  yes('shut', 'read_file', { Path: pathToFileURL(join(own, 'brain', 'c-1', 'a b.jpg')).href });
  for (const path of [
    join(own, 'brain', 'c-2', 'a.jpg'), join(own, 'brain', 'c-1', '..', 'c-2', 'a.jpg'), join(own, 'brain', 'c-10', 'a.jpg'), join(own, 'oauth.json'), join(work, 'a.txt'), 'a.txt', join(home, 'gizli.txt'), '',
  ]) no('shut', 'read_file', { Path: path });
  no('shut', 'read_file', {});
  no('shut', 'read_file', { Path: join(own, 'mcp', 'kurgu', 'kurgu.json'), OtherPath: join(home, 'gizli.txt') });
  // An id that is no plain name leads nowhere else.
  no('shut', 'read_file', { Path: join(own, 'oauth.json') }, { conversationId: '..' });
});

test('with free code it writes only in its folder, and not to the gate', () => {
  yes('free', 'write_file', { Path: join(work, 'film.mjs'), Content: 'C:\\x' });
  yes('free', 'edit_file', { Path: 'alt/film.mjs' });
  yes('free', 'write_file', { Path: join(own, 'brain', 'c-1', 'plan.md') });
  for (const name of ['write_file', 'edit_file', 'replace_file_content', 'multi_replace_file_content']) for (const path of [join(work, '..', 'x.txt'), join(home, 'x.txt'), '../x.txt', join(work, '.agents', 'hooks.json'), '.AGENTS/gate.mjs', '']) no('free', name, { Path: path });
  no('free', 'write_file', { Content: 'x' });
  yes('free', 'run_command', { CommandLine: 'node film.mjs' });
  yes('free', 'read_file', { Path: join(home, 'x.txt') });
  yes('free', 'call_mcp_tool', { ServerName: 'kurgu', ToolName: 'kurgu' });
});

test('one place has many names: what counts is where a path really leads', () => {
  const dir = tempDir();
  mkdirSync(join(dir, '.agents'));
  mkdirSync(join(dir, 'alt'));
  symlinkSync(home, join(dir, 'kapi'), 'junction');
  const says = (Path, more = {}, at = dir) => judge(step('write_file', { Path, ...more }), 'free', { work: at, home });
  const others = process.platform === 'win32' ? ['.agents./hooks.json', '.agents/hooks.json::$DATA', '.agents::$INDEX_ALLOCATION/hooks.json', 'a.txt:gizli', `\\\\?\\${join(dir, '.agents', 'hooks.json')}`] : [];
  if (existsSync(join(dir, 'AGENTS~1'))) others.push('AGENTS~1/hooks.json');
  for (const path of [...others, 'kapi/x.txt', join(dir, 'kapi', 'x.txt'), 'alt/../../x.txt']) assert.equal(typeof says(path), 'string', path);
  assert.equal(says('alt/yeni/a.txt'), null);
  // A list may hold one, too.
  assert.equal(typeof says('a.txt', { Files: ['b.txt', join(home, 'c.txt')] }), 'string');
  assert.equal(typeof says('a.txt', { Edits: [{ TargetFile: join(home, 'c.txt') }] }), 'string');
  assert.equal(says('a.txt', { Edits: [{ TargetContent: 'C:\\x', TargetFile: 'b.txt' }] }), null);
  // The folder of the user may itself be reached through a link.
  const link = join(tempDir(), 'proje');
  symlinkSync(dir, link, 'junction');
  assert.deepEqual([says(join(link, 'a.txt')), says(join(link, 'a.txt'), {}, link), says(join(dir, 'a.txt'), {}, link)], [null, null, null]);
});

// As the program asks it: through the shell of the system, in the folder of the file, with the step on its input.
function ask(dir, name, args, input = JSON.stringify({ ...step(name, args), cwd: dir })) {
  const { kurgu: { PreToolUse } } = JSON.parse(readFileSync(join(dir, '.agents', 'hooks.json'), 'utf8'));
  return PreToolUse.filter((g) => g.matcher === '*' || new RegExp(`^(?:${g.matcher})$`).test(name)).flatMap((g) => g.hooks).map((h) => {
    const r = spawnSync(h.command, { shell: true, cwd: join(dir, '.agents'), input, encoding: 'utf8', env: layGate.env(process.env, dir) });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  });
}
test('it answers as the program wants it, and what cannot be read is refused', () => {
  const dir = tempDir();
  layGate(dir, 'shut');
  const said = ask(dir, 'write_file', { Path: join(dir, 'x.txt') });
  // Should the second one not come up, its silence would count as a yes: the first needs nothing but the shell.
  assert.deepEqual(said.map((s) => s.decision), ['deny', 'deny']);
  assert.match(said[0].reason, /kurgu/);
  assert.deepEqual(ask(dir, 'call_mcp_tool', { ServerName: 'kurgu', ToolName: 'kurgu' }), [{}]);
  assert.deepEqual(ask(dir, 'read_file', {}, 'bozuk').map((s) => s.decision), ['deny']);
  assert.deepEqual(ask(dir, 'read_file', {}, '{}').map((s) => s.decision), ['deny']);
});
test('it stays where nobody else works, and goes from the folder of the user with the last one', () => {
  const dir = tempDir();
  layGate(dir, 'shut')();
  // The program that says no does not lie where it could be written over.
  assert.deepEqual(readdirSync(join(dir, '.agents')), ['hooks.json']);
  const mine = tempDir();
  const [a, b] = [layGate(mine, 'free'), layGate(mine, 'free')];
  assert.deepEqual(ask(mine, 'run_command', { CommandLine: 'node x' }), [{}]);
  assert.deepEqual(ask(mine, 'write_file', { Path: join(mine, 'x.txt') }), [{}]);
  assert.deepEqual(ask(mine, 'write_file', { Path: join(dir, 'x.txt') }).map((s) => s.decision), ['deny']);
  a();
  a();
  assert.ok(existsSync(join(mine, '.agents', 'hooks.json')));
  writeFileSync(join(mine, 'film.mjs'), 'x');
  b();
  assert.deepEqual(readdirSync(mine), ['film.mjs']);
});
test('whether it still stands can be seen', () => {
  const dir = tempDir();
  const lift = layGate(dir, 'free');
  assert.equal(lift.holds(), true);
  writeFileSync(join(dir, '.agents', 'hooks.json'), '{}');
  assert.equal(lift.holds(), false);
  // Whoever comes next lays it anew.
  assert.equal(layGate(dir, 'free').holds(), true);
});
test('in a folder of the network it stands, too', { skip: process.platform !== 'win32' }, (t) => {
  const dir = tempDir();
  const net = `\\\\localhost\\${dir[0]}$${dir.slice(2)}`;
  if (!existsSync(net)) { t.skip('this computer does not show its drives to itself'); return; }
  layGate(net, 'free');
  assert.deepEqual(ask(net, 'write_file', { Path: `${net}\\a.txt` }), [{}]);
  assert.deepEqual(ask(net, 'write_file', { Path: `${net}\\..\\a.txt` }).map((s) => s.decision), ['deny']);
});
