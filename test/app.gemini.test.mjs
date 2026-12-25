// Gemini for the window: Google's own program, spoken to through a stand-in.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { tempDir } from './helpers.mjs';
import { openGemini } from '../src/app/agy.mjs';
import { startServer } from '../src/app/server.mjs';

const program = [process.execPath, fileURLToPath(new URL('./stand-in-gemini.mjs', import.meta.url))];
let server, url;
const got = [];
before(async () => {
  server = createServer(async (q, r) => { let body = ''; for await (const d of q) body += d; got.push([q.headers.authorization, JSON.parse(body).params.arguments.args]); r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: 'done' }] } })); });
  await new Promise((d) => { server.listen(0, '127.0.0.1', d); });
  url = `http://127.0.0.1:${server.address().port}/tool`;
});
after(() => new Promise((d) => { server.closeAllConnections(); server.close(d); }));

function talk({ env, ...more } = {}) {
  const dir = tempDir();
  const guide = join(dir, 'guide.md');
  writeFileSync(guide, 'You are "Kurgu".\nAnswer in Türkçe.');
  const log = join(dir, 'log');
  const events = [];
  let over;
  const it = openGemini({ program, url, key: 'K1', guide, cwd: dir, env: { STAND_IN_LOG: log, ...env }, emit: (e) => { events.push(e); if (e.type === 'done') over(e); }, ...more });
  const notes = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
  return { it, dir, events, notes, all: (k) => notes().filter((n) => n[k] !== undefined).map((n) => n[k]), say: (text, pictures, before) => new Promise((d) => { over = d; it.say(text, pictures, before); }) };
}
const until = async (yes) => { for (let i = 0; !yes(); i++) { assert.ok(i < 200, 'waited in vain'); await new Promise((r) => { setTimeout(r, 50); }); } };

test('it works with the tool, tells what it does, and stays for the next message', async () => {
  const { it, say, events, notes, all } = talk();
  const first = await say('SAY Bakıyorum hemen\nRUN ["status"]\nSAY Oldu, bitti.');
  // What it says before it does something is not the answer.
  assert.deepEqual([first.text, first.trouble, first.stopped], ['Oldu, bitti.', null, false]);
  assert.deepEqual(got.at(-1), ['Bearer K1', ['status']]);
  assert.deepEqual(events.filter((e) => e.type === 'doing').map((e) => [e.tool, e.args]), [[undefined, ['status']]]);
  assert.equal((await say('SAY İkinci')).text, 'İkinci');
  assert.equal(notes().filter((n) => n.argv).length, 1);
  assert.equal(events.filter((e) => e.type === 'session').length, 1);
  const [{ argv }] = notes();
  assert.ok(argv.includes('acp') && argv.includes('--sandbox') && argv.includes('--include-default-customizations=false'));
  assert.ok(!argv.join(' ').includes('K1') && !argv.includes('--dangerously-skip-permissions'));
  // The strongest that sees, not the one that hands its work on.
  assert.deepEqual(all('set'), [{ model: 'gemini-4-neon' }, { mode: 'default' }]);
  assert.ok(all('params')[0]._meta.antigravity.systemPrompt.append.startsWith('You are "Kurgu".\nAnswer in Türkçe.'));
  assert.equal(it.busy, false);
  await it.close();
});
test('what it has to ask for is refused, with free code and without, and it goes on', async () => {
  for (const free of [false, true]) {
    const { it, say, dir, events, notes, all } = talk({ free, env: { STAND_IN_PLAN: undefined } });
    const answer = await say('SAY Bir\nASK del ..\\x\nSAY hiç');
    assert.deepEqual(all('permission').map((p) => p.optionId), ['no']);
    // It has fallen silent after the no: it is told once to go on, and what it said then is the answer.
    assert.match(all('input')[1], /refused.*not allowed/);
    assert.equal(all('input').length, 2);
    assert.deepEqual([answer.text, answer.trouble], ['Bir', null]);
    assert.deepEqual(all('set').at(-1), { mode: free ? 'auto' : 'default' });
    assert.equal(notes()[0].within, free ? dir : undefined);
    assert.deepEqual(events.filter((e) => e.type === 'doing').map((e) => e.tool), ['PowerShell']);
    await it.close();
  }
});
test('without free code it can write nothing, and works in a folder of its own; with free code only in the folder it is given', async () => {
  const shut = talk();
  assert.equal((await shut.say('WRITE a.txt\nWRITE ../b.txt\nRUN ["status"]\nSAY Oldu')).text, 'Oldu');
  assert.deepEqual(shut.notes().filter((n) => n.wrote).map((n) => typeof n.no), ['string', 'string']);
  assert.equal(shut.all('cwd')[0], join(shut.dir, 'gemini'));
  assert.equal(shut.all('params')[0].cwd, join(shut.dir, 'gemini'));
  assert.deepEqual([readdirSync(join(shut.dir, 'gemini')), existsSync(join(shut.dir, 'b.txt'))], [['.agents'], false]);
  await shut.it.close();
  const work = tempDir();
  const free = talk({ free: true, cwd: work });
  await free.say('WRITE a.txt\nWRITE ../kurgu-b.txt\nWRITE .agents/hooks.json\nSAY Oldu');
  assert.deepEqual(free.notes().filter((n) => n.wrote).map((n) => n.no === null), [true, false, false]);
  await free.it.close();
  // Nothing of the gate stays with what was made.
  assert.deepEqual(readdirSync(work), ['a.txt']);
});
test('should it write all the same, it is ended at once', async () => {
  const { it, say, notes } = talk();
  const answer = await say('SAY önce\nLOOSE a.txt\nWAIT 20000\nSAY sonra');
  assert.equal(answer.trouble, 'loose');
  assert.equal((await say('SAY yine')).text, 'yine');
  assert.equal(notes().filter((n) => n.argv).length, 2);
  await it.close();
});
test('with free code, too, it is ended once it has silenced the gate', async () => {
  const work = tempDir();
  const { it, say } = talk({ free: true, cwd: work });
  assert.equal((await say('UNGATE\nWAIT 20000\nWRITE ../kurgu-c.txt\nSAY sonra')).trouble, 'loose');
  // With the next message it stands again.
  await say('WRITE ../kurgu-c.txt\nWRITE a.txt\nSAY x');
  assert.deepEqual([existsSync(join(work, '..', 'kurgu-c.txt')), existsSync(join(work, 'a.txt'))], [false, true]);
  await it.close();
});
test('it hangs up on a tool after three minutes: what takes longer is answered in parts', async () => {
  const served = await startServer({ page: tempDir(), post: () => {}, media: () => null, enter: () => () => {} });
  const ran = [];
  const line = served.tool(async (args) => {
    ran.push(args.join(' '));
    if (args[0] === 'listen') await new Promise((r) => { setTimeout(r, 1500); });
    return { content: [{ type: 'text', text: `${args[0]} bitti` }], isError: false };
  });
  const { it, say, events, all } = talk({ url: line.url, key: line.key, most: 500 });
  await say(`RUN ["listen","say"]\nRUN ["status"]\n${'RUN ["wait"]\n'.repeat(4)}SAY Oldu`);
  const said = all('result').map((r) => r.content.map((c) => c.text).join('\n'));
  assert.match(said[0], /still at work[\s\S]*\["wait"\]/);
  assert.equal(said[1], 'status bitti');
  assert.match(said.find((s) => /listen bitti/.test(s)), /listen say/);
  assert.match(said.at(-1), /nothing/);
  assert.deepEqual(ran, ['listen say', 'status']);
  // Waiting is nothing the user has to read of.
  assert.deepEqual(events.filter((e) => e.type === 'doing').map((e) => e.args[0]), ['listen', 'status']);
  await it.close();
  await served.close();
});
test('keys that cost money are not handed on, and the program is looked for when it is needed', async () => {
  process.env.GEMINI_API_KEY = 'x';
  let here = null;
  try {
    const { it, say, all } = talk({ program: () => here });
    assert.equal((await say('SAY x')).trouble, 'missing');
    here = program;
    assert.equal((await say('SAY x')).text, 'x');
    assert.ok(!all('keys')[0].includes('GEMINI_API_KEY'));
    await it.close();
  } finally { delete process.env.GEMINI_API_KEY; }
});
test('what was said before is told where a talk begins, until an answer has come', async () => {
  const before = '[The talk so far, before you came:\nUser: Merhaba\n]\n';
  const { it, say, all, events } = talk();
  await say('FAIL limit', [], before);
  assert.equal(events.some((e) => e.type === 'told'), false);
  await say('SAY Bir', [], before);
  await say('SAY İki', [], before);
  assert.deepEqual(all('input').map((t) => t.startsWith(before)), [true, true, false]);
  assert.equal(events.filter((e) => e.type === 'told').length, 1);
  await it.close();
  // One that is gone on with knows it, unless no answer ever came in it, or it is not there any more.
  for (const [more, tells] of [[{ session: 'eski' }, false], [{ session: 'eski', told: false }, true], [{ session: 'gone' }, true]]) {
    const old = talk(more);
    await old.say('SAY Üç', [], before);
    assert.equal(old.all('input')[0].startsWith(before), tells, JSON.stringify(more));
    await old.it.close();
  }
});
test('what it does not want to answer is told as that', async () => {
  const { it, say } = talk();
  assert.equal((await say('REFUSE')).trouble, 'refused');
  await it.close();
});
test('with free code its programs end with it', { skip: process.platform !== 'win32' }, async () => {
  const ended = [];
  const { it, say } = talk({ free: true, end: (pid, failed) => { ended.push(pid); failed(); } });
  await say('SAY x');
  const closed = it.close();
  assert.equal(ended.length, 1);
  await closed;
});
// Otherwise what it began goes on, and its number may be that of another program by then.
test('with free code it is still there when it is ended with its programs', { skip: process.platform !== 'win32' }, async () => {
  const there = [];
  const { it, say } = talk({ free: true, end: (pid, failed) => { setTimeout(() => { try { process.kill(pid, 0); there.push(true); } catch { there.push(false); } failed(); }, 700); } });
  await say('SAY x');
  await it.close();
  assert.deepEqual(there, [true]);
});
test('it sees pictures; with nothing to use it has no tool at all', async () => {
  const { it, say, all } = talk({ bare: true });
  await say('SAY x', [Buffer.alloc(300, 1).toString('base64'), Buffer.alloc(500, 2).toString('base64')]);
  assert.deepEqual(all('pictures'), [[300, 500]]);
  assert.deepEqual(all('params')[0].mcpServers, []);
  await it.close();
});
test('what goes wrong is told by its kind, and when it is over', async () => {
  const { it, say } = talk();
  const limit = await say('FAIL limit');
  assert.equal(limit.trouble, 'limit');
  assert.ok(Math.abs(limit.resets * 1000 - Date.now() - 125 * 60_000) < 20_000, String(limit.resets));
  assert.equal((await say('FAIL server')).trouble, 'server');
  assert.equal((await say('FAIL login')).trouble, 'login');
  assert.equal((await say('DIE')).trouble, 'other');
  assert.equal((await say('SAY yine')).text, 'yine');
  await it.close();
  const out = talk({ env: { STAND_IN_LOGIN: '1' } });
  assert.equal((await out.say('SAY x')).trouble, 'login');
  await out.it.close();
  assert.equal((await talk({ program: null }).say('SAY x')).trouble, 'missing');
  assert.equal((await talk({ program: ['C:\\yok\\agy.exe'] }).say('SAY x')).trouble, 'missing');
});
test('a talk is gone on with, and begun anew if it is not there any more', async () => {
  const old = talk({ session: 'eski' });
  await old.say('SAY x');
  assert.deepEqual([old.all('method'), old.events.filter((e) => e.type === 'session').length], [['session/resume'], 0]);
  await old.it.close();
  const { it, say, events, all } = talk({ session: 'gone' });
  assert.equal((await say('SAY merhaba')).text, 'merhaba');
  assert.deepEqual(all('method'), ['session/resume', 'session/new']);
  assert.equal(events.filter((e) => e.type === 'session').length, 1);
  await it.close();
});
test('it can be stopped and goes on afterwards; one that does not listen is ended with all it began', async () => {
  const kind = talk();
  const answer = kind.say('SAY önce\nWAIT 20000\nSAY sonra');
  await until(() => kind.events.some((e) => e.type === 'text'));
  assert.throws(() => kind.it.say('x'), /still answering/);
  kind.it.stop();
  assert.deepEqual(await answer.then((e) => [e.text, e.stopped, e.trouble]), ['önce', true, null]);
  assert.equal((await kind.say('SAY tamam')).text, 'tamam');
  assert.equal(kind.notes().filter((n) => n.argv).length, 1);
  await kind.it.close();
  const ended = [];
  const deaf = talk({ env: { STAND_IN_DEAF: '1' }, end: (pid, failed) => { ended.push(pid); failed(); } });
  const last = deaf.say('SAY önce\nWAIT 20000');
  await until(() => deaf.events.some((e) => e.type === 'text'));
  deaf.it.stop();
  assert.equal((await last).stopped, true);
  if (process.platform === 'win32') assert.equal(ended.length, 1);
  await deaf.it.close();
});
test('the page shows plain words: what is made for a page of another kind is taken out', async () => {
  const { it, say } = talk();
  assert.equal((await say('SAY **Oldu**: [film.mjs](file:///C:/Users/x/film.mjs) ve [Pexels](https://www.pexels.com/video/1) hazır.')).text, 'Oldu: film.mjs ve Pexels (https://www.pexels.com/video/1) hazır.');
  await it.close();
});
