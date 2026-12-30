// The Claudes of the studio: what each is told, and what each may do.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openClaude } from '../src/app/claude.mjs';
import { guideText, ROLES } from '../src/app/guides.mjs';
import { isNothing } from '../src/app/maker.mjs';
import { permit } from '../src/app/tool.mjs';
import { UserError } from '../src/errors.mjs';
import { STUDIO } from '../src/studio.mjs';
import { tempDir } from './helpers.mjs';

const STAND_IN = [process.execPath, fileURLToPath(new URL('./stand-in-claude.mjs', import.meta.url))];
const KURGU = fileURLToPath(new URL('../bin/kurgu.mjs', import.meta.url));

describe('what each of them may do', () => {
  const dir = tempDir(['say.mp4']);
  const may = (role, args, more = {}) => { try { return permit(args, dir, { role, ...more }).lane; } catch (e) { if (!(e instanceof UserError)) throw e; return e.message; } };

  test('the one with the ideas looks and writes ideas, and leaves the timeline of the user alone', () => {
    for (const args of [['look', 'say'], ['shots'], ['best', '20'], ['words', 'say'], ['know'], ['know', 'say', 'bir sayaç'], ['idea'], ['idea', 'add', '{}'], ['idea', 'set', 'f1', '{}'], ['show'], ['info', 'say'], ['help', 'do']]) assert.equal(may('ideas', args), 'eyes', args.join(' '));
    assert.deepEqual([may('ideas', ['ingest', 'say.mp4']), may('ideas', ['listen', 'say']), may('ideas', ['watch', 'say'])], ['read', 'ear', 'neon']);
    for (const args of [['do', 'add say 0-1'], ['undo'], ['draft', '10'], ['open', 'kisa'], ['keep', 'kisa'], ['render', '--final'], ['film', 'f1'], ['photo', 'say'], ['get', 'https://a.test/x']]) assert.match(may('ideas', args), /not open/, args.join(' '));
    assert.match(may('ideas', ['idea', 'add', '-f', '../x.json']), /-f/);
  });

  test('drawing is open to those who edit, unless the user wants no code at all', () => {
    const all = [['draw'], ['draw', 'sahne', 'export function draw() {}'], ['draw', 'sahne', 'make'], ['draw', 'sahne', 'set', 'ten=#ff0000', 'boy=0.6'], ['draw', 'sahne', 'swap', 'a', 'b'], ['draw', 'dik', 'like', 'sahne', '1080x1920']];
    for (const role of ['editor', 'maker']) for (const args of all) assert.equal(may(role, args), 'draw', args.join(' '));
    for (const role of ['ideas', 'critic']) assert.match(may(role, ['draw', 'sahne', 'make']), /not open/);
    for (const args of all) assert.match(may('maker', args, { draws: false }), /the user wants no drawn scenes/);
    assert.match(may('maker', ['draw', 'sahne', '-f', 'C:/x.js']), /-f/);
  });

  test('the critic only looks', () => {
    for (const args of [['look', 'tl'], ['review'], ['check'], ['words'], ['show'], ['idea', 'f1'], ['know']]) assert.equal(may('critic', args), 'eyes', args.join(' '));
    for (const args of [['do', 'rm c1'], ['idea', 'set', 'f1', '{}'], ['know', 'say', 'x'], ['ingest', 'say.mp4'], ['undo'], ['render', '--final'], ['frame', '1']]) assert.match(may('critic', args), /not open/, args.join(' '));
  });

  test('the one that makes a film edits, but the studio makes the files', () => {
    assert.deepEqual([may('maker', ['do', 'add say 0-1']), may('maker', ['ingest', 'say.mp4']), may('maker', ['review']), may('maker', ['idea', 'f1'])], ['edit', 'read', 'eyes', 'eyes']);
    assert.match(may('maker', ['render', '--final'], { alone: true }), /by itself/);
    assert.equal(may('maker', ['render', '--final']), 'final');
    assert.match(may('maker', ['idea', 'set', 'f1', '{}']), /not open/);
    // The cut of another shape is its own and has to follow the film.
    assert.equal(may('maker', ['keep', '9x16', '--force']), 'edit');
    assert.match(may('maker', ['keep', 'kisa', '--force']), /--force/);
    assert.match(may('editor', ['keep', '9x16', '--force']), /--force/);
  });
});

test('each is told its work, and only the one with free code how to use it', () => {
  assert.deepEqual(ROLES, ['editor', 'ideas', 'maker', 'critic', 'words']);
  const [editor, ideas, maker, free, closed, critic] = [guideText(), guideText('ideas'), guideText('maker', { way: 'plain' }), guideText('maker', { way: 'free' }), guideText('maker', { way: 'closed' }), guideText('critic')];
  for (const g of [editor, ideas, maker, free, closed, critic]) assert.match(g, /# Editing video with kurgu/);
  assert.match(ideas, /kurgu know/);
  assert.match(ideas, /kurgu idea add/);
  assert.match(free, /Bash/);
  assert.doesNotMatch(maker, /Bash/);
  assert.match(critic, /NOTHING/);
  // What was torn off in one scene hung there again in the next, and nobody had been told to look for it.
  assert.match(critic, /goes back/);
  assert.match(critic, /SEEN/);
  assert.match(critic, /nobody can name/);
  assert.match(closed, /stays changed/);
  assert.match(closed, /grows between/);
  for (const g of [ideas, free, closed]) assert.match(g, /ı ş ğ ü ö ç/);
  for (const g of [editor, free, closed]) assert.match(g, /kurgu draw/);
  assert.match(maker, /Nothing can be drawn/);
  assert.doesNotMatch(closed, /Bash|Nothing can be drawn/);
});

test('a film without a fault is one, whatever its viewer counted before saying so', () => {
  const seen = '## SEEN\n\n- 0-3s: a poster with six strips, nothing else\n- 3-6s: the same\n\n';
  for (const x of ['NOTHING', 'Nothing.', '**NOTHING**.', `${seen}NOTHING`, `${seen}## FAULTS\n\nNOTHING\n\n## WEAK\n\nNOTHING`]) assert.ok(isNothing(x), x);
  for (const x of ['', seen, '1. 0:03: nothing is heard', `${seen}## FAULTS\n\n1. 12s: the strips are back\n\n## WEAK\n\nNOTHING`, `${seen}NOTHING is heard at 0:03`, 'NOTHING, ışık dışında']) assert.ok(!isNothing(x), x);
});

test('who draws a post and who sees it first have guides of their own', () => {
  const [maker, critic, ideas] = [guideText('maker', { post: true, way: 'free' }), guideText('critic', { post: true }), guideText('ideas')];
  assert.match(maker, /gorsel1, gorsel2/);
  assert.match(maker, /template/);
  assert.equal(maker.match(/```js/g).length, 1, 'one example, not two');
  assert.doesNotMatch(maker, /timeline belongs|review` and mend|Bash/);
  assert.match(critic, /Three seconds[\s\S]*every word be read[\s\S]*want to swipe[\s\S]*template[\s\S]*NOTHING/);
  assert.match(ideas, /"kind":"post"/);
  for (const g of [maker, critic]) assert.match(g, /ı ş ğ ü ö ç/);
});

const started = async (options) => {
  const home = tempDir();
  const log = join(home, 'log.jsonl');
  const events = [];
  const done = new Promise((r) => { events.push = (e) => { Array.prototype.push.call(events, e); if (e.type === 'done') r(); return 0; }; });
  const claude = openClaude({ program: STAND_IN, url: 'http://127.0.0.1:1/tool', key: 'k', model: 'opus', guide: join(home, 'g.md'), cwd: home, env: { STAND_IN_LOG: log }, emit: (e) => events.push(e), ...options });
  claude.say('SAY tamam');
  await done;
  await claude.close();
  return { home, events, ...JSON.parse(readFileSync(log, 'utf8').split('\n')[0]) };
};
const option = (argv, name) => argv[argv.indexOf(name) + 1];

test('free code: its own tools, each step looked at by Claude Code, and never without a check', async () => {
  const { argv } = await started({ free: true });
  assert.equal(option(argv, '--tools'), 'Bash,PowerShell,Read,Write,Edit,Glob,Grep,WebSearch');
  assert.equal(option(argv, '--permission-mode'), 'auto');
  assert.ok(argv.includes('--restricted') && argv.includes('--strict-mcp-config'));
  assert.ok(!argv.join(' ').includes('bypass') && !argv.join(' ').includes('dangerously'));
  const plain = await started({});
  assert.equal(option(plain.argv, '--tools'), 'WebSearch');
  assert.equal(option(plain.argv, '--permission-mode'), 'dontAsk');
});

test('from a shell of free code kurgu itself does nothing: there its rules would not hold', () => {
  const dir = tempDir(['say.mp4']);
  for (const args of [['show'], ['-C', '..', 'show'], ['watch', '--allow'], ['help']]) {
    const r = spawnSync(process.execPath, [KURGU, ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, KURGU_WITHIN: dir } });
    assert.equal(r.status, 1, args.join(' '));
    assert.match(r.stderr, /tool "kurgu"/);
  }
  assert.match(execFileSync(process.execPath, [KURGU, '--version'], { cwd: dir, encoding: 'utf8' }), /\d/);
});

test('in the folder of a film the commands know the studio it belongs to', () => {
  const root = tempDir(['say.mp4']);
  mkdirSync(join(root, STUDIO, 'f1'), { recursive: true });
  writeFileSync(join(root, STUDIO, 'studyo.json'), JSON.stringify({ version: 1, next: 2, notes: {}, ideas: [] }));
  // A way out of the film is one all the same.
  assert.throws(() => permit(['ingest', '../../say.mp4'], join(root, STUDIO, 'f1'), { role: 'maker' }), /not in the folder/);
});
