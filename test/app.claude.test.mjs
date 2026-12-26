import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findClaude, guideText, inPlain, openClaude } from '../src/app/claude.mjs';
import { answer, inTurn, permit, toContent } from '../src/app/tool.mjs';
import { UserError } from '../src/errors.mjs';
import { media, tempDir } from './helpers.mjs';

const STAND_IN = [process.execPath, fileURLToPath(new URL('./stand-in-claude.mjs', import.meta.url))];
const until = async (check, ms = 9000) => {
  for (const end = performance.now() + ms; performance.now() < end; await new Promise((r) => { setTimeout(r, 15); })) if (check()) return;
  assert.fail(`waited in vain for ${check}`);
};

test('a list of the pages a search found becomes one line, or nothing where the answer names them', () => {
  const list = '\n\nSources:\n- [Morvan - Kurumsal](https://www.morvan.com.tr/kurumsal-kimlik)\n- [Baska](https://ornek.org/a)\n- [Yine](https://morvan.com.tr/)';
  assert.equal(inPlain(`Logoyu koydum.${list}`), 'Logoyu koydum.\n\nKaynak: morvan.com.tr, ornek.org');
  assert.equal(inPlain(`Logoyu morvan.com.tr sitesinden aldım.${list}`), 'Logoyu morvan.com.tr sitesinden aldım.\n\nKaynak: ornek.org');
  assert.equal(inPlain('Logoyu morvan.com.tr sitesinden aldım.\n\n**Kaynaklar:**\n* https://morvan.com.tr/x'), 'Logoyu morvan.com.tr sitesinden aldım.');
  // While it is being written.
  for (const part of ['Oldu.\n\nSources:', 'Oldu.\n\nSources:\n', 'Oldu.\n\nSources:\n- [Mor', 'Oldu.\n\nSources:\n- [Morvan](https://morv']) assert.match(inPlain(part), /^Oldu\.(\n\nKaynak: morv)?$/, part);
  // Whatever else stands there stays.
  for (const own of ['Kaynak: iki video.', 'Oldu.\n\nKaynaklar:\nBirincisi senin çektiğin.', 'Oldu.\nSources of light are gone.', '']) assert.equal(inPlain(own), own);
});

describe('what Claude may do', () => {
  const dir = tempDir(['say.mp4']);
  mkdirSync(join(dir, 'ses'));
  symlinkSync(tempDir(['foto.jpg']), join(dir, 'bag'), 'junction');
  const refused = (args, why) => assert.throws(() => permit(args, dir), (e) => e instanceof UserError && why.test(e.message), JSON.stringify(args));

  test('the commands of kurgu, each in the lane that does such work', () => {
    const lane = (...args) => permit(args, dir).lane;
    assert.deepEqual([lane('do', 'add say 0-2'), lane('undo'), lane('redo', '2')], ['edit', 'edit', 'edit']);
    assert.deepEqual([lane('look', 'say', '--strip'), lane('check'), lane('show', '--json'), lane('help', 'do'), lane('info', 'say')], ['eyes', 'eyes', 'eyes', 'eyes', 'eyes']);
    assert.deepEqual([lane('shots', 'say', '0-3'), lane('best', '20'), lane('measure', 'c1..c4'), lane('look', 'say', '--sound'), lane('look', 'say', '2', '--grid')], ['eyes', 'eyes', 'eyes', 'eyes', 'eyes']);
    assert.deepEqual([lane('find', 'say', '2'), lane('repeats'), lane('repeats', 'tl'), lane('compare', '3', '5'), lane('review')], ['eyes', 'eyes', 'eyes', 'eyes', 'eyes']);
    assert.deepEqual([lane('ingest', 'say.mp4'), lane('ingest', 'ses'), lane('ingest', '*.mp3'), lane('ingest', join(dir, 'say.mp4'), '--id', 'x', '--force')], ['read', 'read', 'read', 'read']);
    assert.deepEqual([lane('render', '--final'), lane('render', '--final', '--max', '16', '--out', 'kisa.mp4')], ['final', 'final']);
    assert.deepEqual([lane('watch', 'say'), lane('watch', 'tl', '0-5', 'Ne diyor?')], ['neon', 'neon']);
    assert.deepEqual(permit(['kurgu', 'show'], dir).args, ['show']);
    assert.deepEqual([lane('keep'), lane('keep', 'kisa'), lane('open', 'kisa'), lane('draft', '30', '--music', 'say')], ['edit', 'edit', 'edit', 'draft']);
    assert.deepEqual([lane('frame', 'best'), lane('frame', '1.5'), lane('export', 'srt'), lane('check', '--for', 'instagram'), lane('render', '--final', '--as', '9:16,1:1')], ['eyes', 'eyes', 'eyes', 'eyes', 'final']);
    for (const args of [['frame', '1', '--out', 'kapak.jpg'], ['export', 'gif', '0-1', '--out', 'kapak.gif']]) assert.match(permit(args, dir).args.join(' '), /--out Bitenler\/kapak\./);
    // A finished film goes to the others.
    for (const out of [['--out', 'kisa.mp4'], ['--out=kisa.mp4']]) assert.match(permit(['render', '--final', ...out], dir).args.join(' '), /^render --final --out[ =]Bitenler\/kisa\.mp4$/);
  });

  test('nothing outside the folder and nothing that writes over a file', () => {
    refused(['-C', '..', 'show'], /-C/);
    refused(['ingest', '../baska.mp4'], /folder/);
    refused(['ingest', 'C:\\Windows\\Media\\tada.wav'], /folder/);
    refused(['ingest', 'ses/../../*.mp4'], /folder/);
    refused(['ingest', '\\\\sunucu\\paylasim\\a.mp4'], /folder/);
    // Patterns that turn into another place only when they are looked up.
    for (const p of ['{C:/Windows/Media,x}/tada*.wav', '{//sunucu/paylasim,x}/*.mp4', '{..,x}/*.mp4', '.[.]/*.mp4', '@(..)/*.mp4', '!(x)/*.mp4']) refused(['ingest', p], /only \* and \?/);
    for (const p of ['bag', 'bag/foto.jpg', 'bag/*.jpg']) refused(['ingest', p], /folder/);
    for (const args of [['look', 'say'], ['shots'], ['best', '20'], ['find', 'say', '2'], ['repeats'], ['compare'], ['review']]) refused([...args, '--out', 'a.jpg'], /--out/);
    refused(['render', '--final', '--out', '../a.mp4'], /name/);
    refused(['render', '--final', '--out', 'C:a.mp4'], /name/);
    refused(['render', '--final', '--force'], /--force/);
    refused(['render'], /preview/);
    for (const args of [['frame', '1'], ['export', 'mp3']]) {
      refused([...args, '--force'], /--force/);
      for (const out of ['../a.jpg', 'C:a.jpg', 'ses/a.jpg', '..', '\\\\sunucu\\a.jpg']) refused([...args, '--out', out], /name/);
    }
    // Nor the picture that was taken before.
    mkdirSync(join(dir, 'Bitenler'), { recursive: true });
    writeFileSync(join(dir, 'Bitenler', 'kapak.jpg'), 'x');
    refused(['frame', '5', '--out', 'kapak.jpg'], /there is a kapak\.jpg already/);
    refused(['frame', '5', '--out=KAPAK.jpg'], /already/);
    // What the user kept is theirs.
    refused(['keep', 'kisa', '--force'], /not open/);
    refused(['keep', 'kisa', '--off'], /not open/);
    refused(['do', '-f', 'liste.txt'], /-f/);
    refused(['do', '-'], /operations/);
    refused(['clip', 'say', '0-2'], /not open/);
    // An address that Claude made up could carry away what it has seen.
    refused(['get', 'https://ornek.test/?q=gizli'], /nobody has given/);
    const knows = (a) => a === 'https://ornek.test/logo.png';
    assert.equal(permit(['get', 'https://ornek.test/logo.png', '--as', 'logo'], dir, { knows }).lane, 'net');
    assert.throws(() => permit(['get', 'https://ornek.test/'], dir, { knows }), /nobody has given/);
    refused(['watch', '--allow'], /only the user/);
    refused(['watch', '--forbid'], /only the user/);
    refused(['doctor'], /not open/);
    refused(['install-skill', '--claude'], /not open/);
    refused(['new'], /not open/);
    refused(['app'], /./);
    refused('show', /args/);
    refused([], /args/);
    refused([['show']], /args/);
  });

  test('photos, saved under a plain name in the folder', () => {
    const lane = (...args) => permit(args, dir).lane;
    assert.deepEqual([lane('photo', 'foto'), lane('photo', 'all', '--longest', '2048'), lane('photo', 'foto', '--out', 'kapak.jpg'), lane('photo', 'all', '--out', 'ses')], ['eyes', 'eyes', 'eyes', 'eyes']);
    assert.deepEqual([lane('collage', 'all'), lane('collage', 'a', 'b', '--size', '1:1', '--out', 'aile.jpg')], ['eyes', 'eyes']);
    refused(['collage', 'all', '--force'], /--force/);
    refused(['collage', 'all', '--out', '../aile.jpg'], /name/);
    refused(['photo', 'foto', '--force'], /--force/);
    for (const out of ['../kapak.jpg', 'C:kapak.jpg', 'ses/kapak.jpg', 'C:\\kapak.jpg', '..', '.', '.kurgu', 'bag', '']) refused(['photo', 'foto', '--out', out], /name/);
  });

  test('fonts by their name, or from the folder', () => {
    const lane = (ops) => permit(['do', ops], dir).lane;
    for (const ops of ["text 'x' 0-1 font='arial bold'", "text 'x' 0-1 font=yazi.ttf", "settext t1 font='ses/yazi.ttf'", 'captions font=impact', "text 'font=C:/x.ttf' 0-1", "text 'yarım"]) assert.equal(lane(ops), 'edit', ops);
    for (const font of ['C:/gizli/sir.txt', '../yazi.ttf', '//sunucu/x.ttf', 'D:x.ttf', 'bag/x.ttf', '\\\\.\\pipe\\x']) {
      refused(['do', `text 'x' 0-1 font='${font}'`], /folder/);
      refused(['do', `add say 0-1; settext t1 color=red font='${font}'`], /folder/);
      refused(['do', `captions font='${font}'`], /folder/);
    }
  });

  test('a file whose name looks like a pattern', () => {
    writeFileSync(join(dir, 'foto (1) [son] {x}.jpg'), 'x');
    assert.equal(permit(['ingest', 'foto (1) [son] {x}.jpg'], dir).lane, 'read');
  });

  test('pictures that kurgu drew come back as pictures', () => {
    mkdirSync(join(dir, '.kurgu', 'look'), { recursive: true });
    const drawn = join(dir, '.kurgu', 'look', 'tl-v1_1.00.jpg');
    copyFileSync(media('foto.jpg'), drawn);
    const { content, isError } = toContent({ code: 0, lines: [drawn, '800x600 | say at 1.00'] }, dir);
    assert.equal(isError, false);
    assert.deepEqual(content.map((c) => c.type), ['image', 'text']);
    assert.equal(content[0].mimeType, 'image/jpeg');
    assert.deepEqual(Buffer.from(content[0].data, 'base64'), readFileSync(media('foto.jpg')));
    assert.equal(content[1].text, '800x600 | say at 1.00');
    assert.deepEqual(toContent({ code: 1, lines: ['error: no source "x"'] }, dir), { content: [{ type: 'text', text: 'error: no source "x"' }], isError: true });
  });

  // A line can also hold words out of a file, or what was written in the order itself.
  test('no other picture of the computer does, wherever a line leads', () => {
    copyFileSync(media('foto.jpg'), join(dir, 'foto.jpg'));
    const drawn = join(dir, '.kurgu', 'look');
    for (const line of [media('foto.jpg'), join(dir, 'foto.jpg'), join(dir, 'bag', 'foto.jpg'), `${drawn}\\..\\..\\foto.jpg`, `${drawn}\\..\\..\\bag\\foto.jpg`, '\\\\sunucu\\resim\\a.png', '\\\\.\\pipe\\a.png']) {
      assert.deepEqual(toContent({ code: 0, lines: [line] }, dir).content, [{ type: 'text', text: line }], line);
    }
  });

  // The guide of the commands shows them in the quotes of a shell, and ChatGPT hands those on.
  test('what comes in the quotes of a shell is taken without them', () => {
    const args = (...a) => permit(a, dir).args;
    assert.deepEqual(args('draw', 'selam', "'export const film = { seconds: 5 }; x.font = \"9px Arial\";'"), ['draw', 'selam', 'export const film = { seconds: 5 }; x.font = "9px Arial";']);
    assert.deepEqual(args('do', "\"text 'Ali' 0-2\""), ['do', "text 'Ali' 0-2"]);
    assert.deepEqual(permit(['idea', 'add', "'{\"title\":\"Ali'nin\"}'"], dir, { role: 'ideas' }).args[2], '{"title":"Ali\'nin"}');
    // Words that only begin and end with some are left as they are, and what lies in them is looked at.
    assert.deepEqual(args('know', 'all', '"Merhaba" der, sonra "Hoşça kal"'), ['know', 'all', '"Merhaba" der, sonra "Hoşça kal"']);
    refused(['do', "'text a 0-1 font=C:/Windows/Fonts/arial.ttf'"], /is not in the folder/);
  });

  test('several commands in one call, one after the other, until one fails', async () => {
    const ran = [];
    const run = inTurn(async (args) => { ran.push(args); return toContent(args[0] === 'check' ? { code: 1, lines: ['error: no'] } : { code: 0, lines: [[args].flat().join(' ')] }, dir); });
    const texts = ({ content }) => content.map((c) => c.text);
    assert.deepEqual(await run(['show']), { content: [{ type: 'text', text: 'show' }], isError: false });
    const both = await run(['look', 'a', '&&', 'do', "text 'a && b' 0-1"]);
    assert.deepEqual([texts(both), both.isError], [['== look a', 'look a', "== do text 'a && b' 0-1", "do text 'a && b' 0-1"], false]);
    ran.length = 0;
    const cut = await run(['show', '&&', 'check', '&&', 'words', '&&', 'log']);
    assert.equal(cut.isError, true);
    assert.deepEqual(ran, [['show'], ['check']]);
    assert.match(texts(cut).at(-1), /^not done, because "check" failed: words; log$/);
    ran.length = 0;
    for (const args of [['show', '&&'], ['&&', 'show'], ['show', '&&', '&&', 'log'], Array(13).fill(['show']).flatMap((a) => [...a, '&&']).slice(0, -1)]) assert.equal((await run(args)).isError, true);
    assert.deepEqual(ran, []);
    await run('show'); // what is no list is for permit to refuse
    assert.deepEqual(ran, ['show']);
  });

  test('changes of one drawing that follow each other are made at once; if that fails, one by one', async () => {
    const ran = [];
    let bad = () => false;
    const run = inTurn(async (args) => { ran.push(args.join(' ')); return toContent(bad(args) ? { code: 1, lines: ['error: no'] } : { code: 0, lines: ['seen'] }, dir); });
    const swap = (name, ...pair) => ['draw', name, 'swap', ...pair];
    const chain = [...swap('a', '1', '2'), '&&', ...swap('a', '3', '4'), '&&', ...swap('b', '5', '6'), '&&', 'draw', 'a', 'look', '1'];
    const said = await run(chain);
    assert.deepEqual(ran, ['draw a swap 1 2 3 4', 'draw b swap 5 6', 'draw a look 1']);
    assert.match(said.content[0].text, /^== draw a swap: 2 changes at once/);
    ran.length = 0;
    bad = (args) => args.includes('3');
    const cut = await run(chain);
    assert.deepEqual(ran, ['draw a swap 1 2 3 4', 'draw a swap 1 2', 'draw a swap 3 4']);
    assert.equal(cut.isError, true);
    assert.match(cut.content.at(-1).text, /^not done, because "draw a swap 3 4" failed: draw b swap 5 6; draw a look 1$/);
    // Whoever says which moments are to be seen after the change sees them alone; if that fails, one by one.
    ran.length = 0;
    bad = () => false;
    const looked = await run([...swap('a', '1', '2'), '&&', ...swap('a', '3', '4'), '&&', 'draw', 'a', 'look', '1', '2.5', '&&', 'draw', 'a', 'make']);
    assert.deepEqual(ran, ['draw --at 1,2.5 a swap 1 2 3 4', 'draw a make']);
    assert.match(looked.content[0].text, /^== draw a swap: 2 changes at once, then look 1 2.5/);
    ran.length = 0;
    bad = (args) => args.includes('--at');
    await run([...swap('a', '1', '2'), '&&', 'draw', 'a', 'look', '1']);
    assert.deepEqual(ran, ['draw --at 1 a swap 1 2', 'draw a swap 1 2', 'draw a look 1']);
    ran.length = 0;
    bad = () => false;
    await run([...swap('a', '1', '2'), '&&', 'draw', 'b', 'look', '1', '&&', ...swap('a', '1', '2'), '&&', 'draw', 'a', 'look', '&&', ...swap('a', '1', '2'), '&&', 'draw', 'a', 'look', '1', '--w', '900']);
    assert.deepEqual(ran, ['draw a swap 1 2', 'draw b look 1', 'draw a swap 1 2', 'draw a look', 'draw a swap 1 2', 'draw a look 1 --w 900']);
    // One that is written wrong is not put together with its neighbours: its words would be taken for theirs.
    ran.length = 0;
    bad = () => false;
    await run([...swap('a', '1'), '&&', ...swap('a', '2', '3'), '&&', ...swap('a', '4', '5')]);
    assert.deepEqual(ran, ['draw a swap 1', 'draw a swap 2 3 4 5']);
  });

  test('the messages of the protocol', async () => {
    const run = async (args) => toContent({ code: 0, lines: [args.join(' ')] }, dir);
    const say = (method, params, id = 1) => answer({ jsonrpc: '2.0', id, method, params }, run);
    const hello = await say('initialize', { protocolVersion: '2025-11-25' });
    assert.deepEqual([hello.id, hello.result.protocolVersion, Object.keys(hello.result.capabilities)], [1, '2025-11-25', ['tools']]);
    const { result: { tools: [tool] } } = await say('tools/list');
    assert.deepEqual([tool.name, tool.inputSchema.required], ['kurgu', ['args']]);
    assert.equal((await say('tools/call', { name: 'kurgu', arguments: { args: ['show'] } })).result.content[0].text, 'show');
    assert.ok((await say('tools/call', { name: 'bash', arguments: {} })).error);
    assert.deepEqual((await say('ping')).result, {});
    assert.equal((await say('resources/list')).error.code, -32601);
    assert.equal(await answer({ jsonrpc: '2.0', method: 'notifications/initialized' }, run), null);
  });
});

// A server with the tool, a stand-in for claude, and what it tells.
async function start({ patience = 9000, ...options } = {}) {
  const dir = tempDir();
  const calls = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', async () => {
      if (req.method !== 'POST') { res.writeHead(405).end(); return; }
      const reply = await answer(JSON.parse(body), async (args) => { calls.push({ args, key: req.headers.authorization }); return toContent({ code: 0, lines: ['done'] }, tempDir()); });
      if (!reply) { res.writeHead(202).end(); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`event: message\ndata: ${JSON.stringify(reply)}\n\n`);
    });
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  const events = [];
  const log = join(dir, 'log.jsonl');
  const guide = join(dir, 'guide.md');
  writeFileSync(guide, 'Sen bir kurgucusun.');
  const claude = openClaude({
    program: STAND_IN, url: `http://127.0.0.1:${server.address().port}/tool`, key: 'anahtar', model: 'sonnet', guide, cwd: dir,
    env: { STAND_IN_LOG: log }, emit: (e) => events.push(e), ...options,
  });
  const done = async (n = 1) => { await until(() => events.filter((e) => e.type === 'done').length >= n, patience); return events.filter((e) => e.type === 'done')[n - 1]; };
  const end = async () => { await claude.close(); server.closeAllConnections(); server.close(); };
  return { dir, claude, events, calls, done, end, notes: () => readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) };
}

describe('Claude in the background', { concurrency: 4 }, () => {
  test('uses the tool, tells what it is doing and answers word by word', async () => {
    const c = await start();
    try {
      c.claude.say('Kısalt\nRUN ["do","trim c1 out=2"]\nSAY Klibi iki saniyeye indirdim.');
      assert.deepEqual(await c.done(), { type: 'done', text: 'Klibi iki saniyeye indirdim.', trouble: null, stopped: false });
      assert.deepEqual(c.calls, [{ args: ['do', 'trim c1 out=2'], key: 'Bearer anahtar' }]);
      assert.deepEqual(c.events.filter((e) => e.type === 'doing').map((e) => e.args), [['do', 'trim c1 out=2']]);
      const texts = c.events.filter((e) => e.type === 'text').map((e) => e.text);
      assert.ok(texts.length >= 3 && texts.every((t, i) => !i || t.startsWith(texts[i - 1])), JSON.stringify(texts));
      // A second message goes to the same process, which remembers the first.
      c.claude.say('SAY Rica ederim.');
      assert.equal((await c.done(2)).text, 'Rica ederim.');
      assert.equal(c.notes().filter((n) => n.argv).length, 1);
      const [{ argv, env }] = c.notes();
      for (const [flag, value] of [['--tools', 'WebSearch'], ['--model', 'sonnet'], ['--permission-mode', 'dontAsk'], ['--allowedTools', 'mcp__kurgu,WebSearch']]) assert.equal(argv[argv.indexOf(flag) + 1], value);
      for (const flag of ['-p', '--strict-mcp-config', '--restricted', '--disable-slash-commands']) assert.ok(argv.includes(flag), flag);
      // The plan of the user pays, never a key that happens to lie around. All that is said is to wait for long work.
      assert.deepEqual(env.sort(), ['CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS', 'CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT']);
    } finally { await c.end(); }
  });

  test('can be stopped, and goes on afterwards', async () => {
    const c = await start();
    try {
      c.claude.say('SAY Bakıyorum.\nWAIT 60000\nSAY Bitti.');
      await until(() => c.events.some((e) => e.type === 'text' && e.text === 'Bakıyorum.'));
      assert.equal(c.claude.busy, true);
      c.claude.stop();
      const { stopped, text, trouble } = await c.done();
      assert.deepEqual([stopped, text, trouble, c.claude.busy], [true, 'Bakıyorum.', null, false]);
      c.claude.say('SAY Buradayım.');
      assert.equal((await c.done(2)).text, 'Buradayım.');
    } finally { await c.end(); }
  });

  // By then the number may belong to another program.
  test('what has ended by itself is not ended once more', async () => {
    const killed = [];
    let died;
    const gone = new Promise((r) => { died = r; });
    const c = openClaude({ program: STAND_IN, url: 'http://127.0.0.1:1/tool', key: 'k', model: 'opus', guide: 'x', cwd: tmpdir(), free: true, end: (pid) => killed.push(pid), emit: (e) => { if (e.type === 'done') died(); } });
    c.say('DIE');
    await gone; // on a busy computer it takes longer to begin than one would wait
    c.stop();
    await c.close();
    await new Promise((r) => { setTimeout(r, 3300); });
    assert.deepEqual(killed, []);
  });
  // What it began goes on when it has ended by itself, so nobody waits for that.
  test('with free code all that it began ends with it, at once', { skip: process.platform !== 'win32' }, async () => {
    const killed = [];
    const c = openClaude({ program: STAND_IN, url: 'http://127.0.0.1:1/tool', key: 'k', model: 'opus', guide: 'x', cwd: tmpdir(), free: true, end: (pid, failed) => { killed.push(pid); failed(); }, emit() {} });
    c.say('WAIT 60000');
    await new Promise((r) => { setTimeout(r, 800); });
    const closed = c.close();
    assert.equal(killed.length, 1);
    await closed;
  });

  // Told to end first, it was gone before the order to end it with everything arrived: what it began went on, and its number could be another's.
  test('with free code it is still there when it is ended with all that it began', { skip: process.platform !== 'win32' }, async () => {
    const there = [];
    const late = (pid, failed) => { setTimeout(() => { try { process.kill(pid, 0); there.push(true); } catch { there.push(false); } failed(); }, 700); };
    const c = openClaude({ program: STAND_IN, url: 'http://127.0.0.1:1/tool', key: 'k', model: 'opus', guide: 'x', cwd: tmpdir(), free: true, end: late, emit() {} });
    c.say('SAY x');
    await new Promise((r) => { setTimeout(r, 1200); });
    await c.close();
    assert.deepEqual(there, [true]);
  });

  // A program that was started with free code may hold on to what Claude writes into.
  test('is over when it ended, whatever it started goes on', async () => {
    const c = openClaude({ program: [process.execPath, '-e', `require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 9000)'], { stdio: 'inherit' }); process.stdin.on('data', () => {}).on('end', () => process.exit(0));`], url: 'http://127.0.0.1:1/tool', key: 'k', model: 'opus', guide: 'x', cwd: tmpdir(), emit() {} });
    c.say('x');
    await new Promise((r) => { setTimeout(r, 800); });
    const at = Date.now();
    await c.close();
    assert.ok(Date.now() - at < 5000, `${Date.now() - at} ms`);
  });

  test('an old sign-in, a used-up plan and a breakdown each say what they are', async () => {
    const c = await start();
    try {
      c.claude.say('FAIL login');
      assert.equal((await c.done()).trouble, 'login');
      c.claude.say('FAIL limit');
      assert.deepEqual([(await c.done(2)).trouble, /3pm/.test((await c.done(2)).text)], ['limit', true]);
      c.claude.say('FAIL server');
      assert.equal((await c.done(3)).trouble, 'server');
      c.claude.say('DIE');
      const broken = await c.done(4);
      assert.deepEqual([broken.trouble, /out of memory/.test(broken.text)], ['other', true]);
      // The next message starts it anew where it was.
      c.claude.say('SAY Döndüm.');
      assert.equal((await c.done(5)).text, 'Döndüm.');
      const [first, again] = c.notes().filter((n) => n.argv);
      assert.ok(!first.argv.includes('--resume'));
      assert.equal(again.argv[again.argv.indexOf('--resume') + 1], c.events.find((e) => e.type === 'session').id);
    } finally { await c.end(); }
  });

  test('a conversation that is gone begins anew with the same message', async () => {
    const c = await start({ session: 'gone' });
    try {
      c.claude.say('SAY Merhaba.', ['QUJD']);
      assert.deepEqual([(await c.done()).text, (await c.done()).trouble], ['Merhaba.', null]);
      assert.notEqual(c.events.findLast((e) => e.type === 'session').id, 'gone');
      assert.deepEqual(c.notes().filter((x) => x.text).map((x) => x.pictures.map((y) => y.data)), [['QUJD']]);
    } finally { await c.end(); }
  });

  test('what was said before is told where a conversation begins, until an answer has come', async () => {
    const before = '[The talk so far, before you came:\nUser: Merhaba\n]\n';
    const texts = (c) => c.notes().filter((x) => x.text).map((x) => x.text.startsWith(before));
    const c = await start();
    try {
      for (const [i, words] of ['FAIL limit', 'SAY Bir', 'SAY İki'].entries()) { c.claude.say(words, [], before); await c.done(i + 1); }
      assert.deepEqual(texts(c), [true, true, false]);
      assert.equal(c.events.filter((e) => e.type === 'told').length, 1);
    } finally { await c.end(); }
    for (const [more, tells] of [[{ session: '11111111-2222-4333-8444-555555555555' }, false], [{ session: '11111111-2222-4333-8444-555555555555', told: false }, true], [{ session: 'gone' }, true]]) {
      const old = await start(more);
      try { old.claude.say('SAY Üç', [], before); await old.done(); assert.equal(texts(old).at(-1), tells, JSON.stringify(more)); } finally { await old.end(); }
    }
  });

  test('without Claude Code on the computer', async () => {
    const events = [];
    const claude = openClaude({ program: null, emit: (e) => events.push(e) });
    claude.say('merhaba');
    await until(() => events.length);
    assert.deepEqual([events[0].type, events[0].trouble], ['done', 'missing']);
    await claude.close();
  });

  test('the guide holds all that is written for agents, and what is different here', () => {
    const text = guideText();
    const skill = readFileSync(new URL('../skill/kurgu/SKILL.md', import.meta.url), 'utf8');
    assert.ok(text.includes(skill.slice(skill.indexOf('# Editing video')).trim().slice(0, 4000)));
    assert.match(text, /"args"/);
    assert.ok(!text.includes('description: Edits videos'));
  });

  test('the real program understands us', { skip: findClaude() ? false : 'Claude Code is not here' }, async () => {
    // It speaks to a service on this computer, with a key that is worth nothing.
    const asked = [];
    const service = createServer((req, res) => {
      let body = '';
      req.on('data', (d) => { body += d; });
      req.on('end', async () => {
        if (req.method !== 'POST' || !req.url.startsWith('/v1/messages')) { res.writeHead(404).end('{}'); return; }
        const m = JSON.parse(body);
        const since = JSON.stringify(m.messages.slice(m.messages.findLastIndex((x) => x.role === 'assistant') + 1));
        asked.push({ system: JSON.stringify(m.system), tools: m.tools?.map((t) => t.name), since });
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        const ev = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
        const text = (words) => { ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }); for (const w of words) ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: w } }); };
        ev('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: m.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
        const uses = since.includes('kısalt') && !since.includes('tool_result');
        if (uses) {
          ev('content_block_start', { index: 0, content_block: { type: 'tool_use', id: 'toolu_1', name: 'mcp__kurgu__kurgu', input: {} } });
          ev('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: '{"args":["do","rm c1"]}' } });
        } else if (since.includes('uzun')) {
          text(['Bir ']);
          for (let i = 0; i < 200 && !res.destroyed; i++) { ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'iki ' } }); await new Promise((r) => { setTimeout(r, 50); }); }
        } else text(['Tamam', ', oldu.']);
        ev('content_block_stop', { index: 0 });
        ev('message_delta', { delta: { stop_reason: uses ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 2 } });
        ev('message_stop', {});
        res.end();
      });
    });
    await new Promise((r) => { service.listen(0, '127.0.0.1', r); });
    const env = { ANTHROPIC_BASE_URL: `http://127.0.0.1:${service.address().port}`, ANTHROPIC_API_KEY: 'yok', DISABLE_TELEMETRY: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' };
    const home = tempDir();
    writeFileSync(join(home, 'CLAUDE.md'), 'BASKA-KURALLAR');
    // It takes long to start on a computer that is busy with other tests.
    const settings = { patience: 60_000, program: findClaude(), cwd: home, env: { ...env, CLAUDE_CONFIG_DIR: join(home, 'ayar') } };
    const c = await start(settings);
    try {
      c.claude.say('[window v1] /kısalt', [readFileSync(await media('foto.jpg')).toString('base64')]);
      assert.deepEqual(await c.done(), { type: 'done', text: 'Tamam, oldu.', trouble: null, stopped: false });
      assert.deepEqual(c.calls.map((x) => x.args), [['do', 'rm c1']]);
      assert.ok(asked[0].system.includes('Sen bir kurgucusun.'));
      assert.match(asked[0].since, /"type":"image","source":\{"type":"base64","media_type":"image\/jpeg"/);
      assert.deepEqual(asked[0].tools.sort(), ['WebSearch', 'mcp__kurgu__kurgu']);
      assert.ok(!JSON.stringify(asked).includes('BASKA-KURALLAR'));
      c.claude.say('[window v1] uzun');
      await until(() => c.events.some((e) => e.type === 'text' && e.text.includes('iki')), 60_000);
      c.claude.stop();
      assert.equal((await c.done(2)).stopped, true);
      const { id } = c.events.find((e) => e.type === 'session');
      await c.end();
      const later = await start({ ...settings, session: id });
      try {
        later.claude.say('[window v1] devam');
        assert.equal((await later.done()).text, 'Tamam, oldu.');
        // It went on with the same conversation.
        assert.ok(!later.events.some((e) => e.type === 'session'));
      } finally { await later.end(); }
      const lost = await start({ ...settings, session: '11111111-2222-4333-8444-555555555555' });
      try {
        lost.claude.say('[window v1] merhaba');
        assert.deepEqual([(await lost.done()).text, (await lost.done()).trouble], ['Tamam, oldu.', null]);
      } finally { await lost.end(); }
    } finally { await c.end(); service.closeAllConnections(); service.close(); }
  });
});
