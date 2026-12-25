// What the studio knows: notes on what was filmed, and ideas for films.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { UserError } from '../src/errors.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { runHere } from '../src/cli.mjs';
import { addIdeas, changeStudio, formatIdea, formatIdeas, formatNotes, isPost, know, postOf, readStudio, rootOf, setIdea, STUDIO, unknown } from '../src/studio.mjs';
import { openProject } from '../src/project.mjs';
import { tempDir } from './helpers.mjs';

async function folder() {
  const dir = tempDir(['say.mp4', 'foto.jpg']);
  await ingestFile(dir, join(dir, 'say.mp4'));
  await ingestFile(dir, join(dir, 'foto.jpg'));
  return dir;
}
const IDEA = { title: 'Mazot faturası', line: 'Uzayan fatura, sonra sessiz drone', style: 'mizahi', seconds: 30, shapes: ['16:9', '9:16'], scenes: [{ at: '0-6', see: 'Uzayan bir fatura', from: 'drawn' }, { at: '6-20', see: 'Batarya takılır', from: 'say 1-4', sound: 'klik' }] };
const refused = (work, why) => assert.rejects(work, (e) => e instanceof UserError && why.test(e.message), String(why));

describe('notes on what was filmed', () => {
  test('every file can have one, and a file that changed since is told', async () => {
    const dir = await folder();
    assert.deepEqual(unknown(openProject(dir)), ['say', 'foto']);
    await know(dir, 'say', 'Bir sayaç akıyor, konuşma yok. En iyi yer 2-4.');
    await know(dir, 'all', 'Uçuş çekimi hiç yok.');
    const p = openProject(dir);
    assert.deepEqual(unknown(p), ['foto']);
    const text = formatNotes(p).join('\n');
    assert.match(text, /say {2}6\.00s video {2}Bir sayaç akıyor/);
    assert.match(text, /all {2}Uçuş çekimi hiç yok\./);
    assert.match(text, /no note yet: foto/);
    // The file was replaced by another one.
    p.sources.say.sig = '1:1';
    assert.deepEqual(unknown(p), ['say', 'foto']);
    assert.match(formatNotes(p).join('\n'), /changed since: say/);
  });
  test('only of files that are here', async () => {
    const dir = await folder();
    await refused(() => know(dir, 'yok', 'x'), /unknown source "yok" \(have: say, foto\)/);
    await refused(() => know(dir, 'say', '  '), /what is in it/);
    assert.equal(existsSync(join(dir, STUDIO)), false);
  });
});

describe('ideas', () => {
  test('are stored with a number of their own and told in short and in full', async () => {
    const dir = await folder();
    const { lines } = await addIdeas(dir, JSON.stringify([IDEA, { title: 'Sessiz', line: 'Hiç söz yok', seconds: 20 }]));
    assert.match(lines[0], /^f1 {2}new {2}Mazot faturası {2}30s {2}16:9 9:16/);
    const { ideas } = readStudio(dir);
    assert.deepEqual(ideas.map((i) => [i.id, i.state, i.by, i.shapes]), [['f1', 'new', 'claude', ['16:9', '9:16']], ['f2', 'new', 'claude', ['16:9', '9:16']]]);
    assert.match(formatIdeas(dir).join('\n'), /f2 {2}new {2}Sessiz {2}20s/);
    const full = formatIdea(dir, 'f1').join('\n');
    for (const part of [/Uzayan fatura, sonra sessiz drone/, /0-6 .*Uzayan bir fatura.*\[drawn\]/, /6-20 .*Batarya takılır.*\[say 1-4\].*klik/s]) assert.match(full, part);
  });
  test('are changed field by field; who approves is the user alone', async () => {
    const dir = await folder();
    await addIdeas(dir, JSON.stringify(IDEA));
    await setIdea(dir, 'f1', JSON.stringify({ seconds: 25, scenes: [{ at: '0-25', see: 'Tek plan', from: 'say 0-6' }] }));
    const [idea] = readStudio(dir).ideas;
    assert.deepEqual([idea.title, idea.seconds, idea.scenes.length], ['Mazot faturası', 25, 1]);
    await refused(() => setIdea(dir, 'f1', '{"state":"approved"}'), /state.*window/);
    await refused(() => setIdea(dir, 'f9', '{"seconds":30}'), /no idea "f9" \(have: f1\)/);
    await changeStudio(dir, (s) => { s.ideas[0].state = 'making'; });
    await refused(() => setIdea(dir, 'f1', '{"seconds":30}'), /being made/);
  });
  test('what is wrong with one is said in one line, and nothing is stored', async () => {
    const dir = await folder();
    for (const [json, why] of [
      ['{"title":', /not valid JSON/], ['{"line":"x","seconds":20}', /title/], ['{"title":"a","line":"b","seconds":2}', /seconds/],
      [JSON.stringify({ ...IDEA, shapes: ['4:7'] }), /shapes/], [JSON.stringify({ ...IDEA, scenes: 'x' }), /scenes/],
      [JSON.stringify({ ...IDEA, scenes: [{ at: '0-3', see: 'x', from: 'yok 1-2' }] }), /scene 1.*"yok"/], [JSON.stringify({ ...IDEA, renk: 1 }), /renk/], ['[]', /idea/], ['5', /idea/],
    ]) await refused(() => addIdeas(dir, json), why);
    assert.equal(existsSync(join(dir, STUDIO)), false);
  });
  // A real maker wrote one with names of its own, was told one mistake at a time and gave up after the third.
  test('whoever writes one in a form of their own is shown the whole form at once', async () => {
    const dir = await folder();
    for (const x of [{ length: '5 saniye' }, { shapes: 'yatay' }, { scenes: [{ time: '0-1', picture: 'x' }] }, { seconds: '5 saniye' }]) {
      const e = await addIdeas(dir, JSON.stringify({ title: 'Merhaba', line: 'Bir selam', seconds: 5, ...x })).then(() => null, (error) => error);
      const form = /written like (\{.*\})$/.exec(e?.message ?? '')?.[1];
      assert.ok(form, `${JSON.stringify(x)}: ${e?.message}`);
      const { lines } = await addIdeas(dir, form.replace('cekim 2-5', 'say 2-5'));
      assert.match(lines[0], /^f\d/);
    }
  });
  test('the shapes may be said in words around them, or as one', async () => {
    const dir = await folder();
    for (const [said, shapes] of [['16:9 yatay', ['16:9']], [['9:16 dikey', '1:1'], ['9:16', '1:1']], ['16:9, 9:16', ['16:9', '9:16']]]) {
      await addIdeas(dir, JSON.stringify({ ...IDEA, shapes: said }));
      assert.deepEqual(readStudio(dir).ideas.at(-1).shapes, shapes);
    }
    await refused(() => addIdeas(dir, JSON.stringify({ ...IDEA, shapes: ['116:9'] })), /shapes/);
  });
  test('a file that cannot be read is not written over', async () => {
    const dir = await folder();
    mkdirSync(join(dir, STUDIO));
    writeFileSync(join(dir, STUDIO, 'studyo.json'), '{ yarım');
    await refused(() => addIdeas(dir, JSON.stringify(IDEA)), /studyo\.json cannot be read/);
    assert.equal(readFileSync(join(dir, STUDIO, 'studyo.json'), 'utf8'), '{ yarım');
  });
});

describe('posts', () => {
  const POST = { kind: 'post', title: 'Tohum', line: 'Küçük bir tohumun koca gölgesi', shapes: ['4:5'], scenes: [{ see: 'Ağaç gölgesi', say: 'Şimdilik tohum.' }, { see: 'Fotoğraf', from: 'foto' }] };
  test('are ideas of another kind: one shape, and pictures in place of scenes', async () => {
    const dir = await folder();
    const { lines } = await addIdeas(dir, JSON.stringify([POST, IDEA, { kind: 'post', title: 'Tek', line: 'x' }]));
    assert.match(lines[0], /^f1 {2}new {2}Tohum {2}post, 2 pictures {2}4:5/);
    const { ideas } = readStudio(dir);
    assert.deepEqual(ideas.map((i) => [isPost(i), i.seconds, i.shapes.length]), [[true, undefined, 1], [false, 30, 2], [true, undefined, 1]]);
    assert.equal('kind' in ideas[1], false); // a film is written as it always was
    assert.match(formatIdea(dir, 'f1').join('\n'), /picture 1 {2}Ağaç gölgesi {2}words on it: Şimdilik tohum\.\npicture 2 {2}Fotoğraf {2}\[foto\] {2}no words on it/);
    await setIdea(dir, 'f1', JSON.stringify({ shapes: '9:16', scenes: [{ see: 'Tek ağaç' }] }));
    assert.deepEqual([readStudio(dir).ideas[0].shapes, readStudio(dir).ideas[0].scenes.length], [['9:16'], 1]);
  });
  test('what is wrong with one is said with its own form', async () => {
    const dir = await folder();
    for (const [more, why] of [[{ shapes: ['16:9'] }, /one of 1:1, 4:5, 9:16.*a post is written like .*"kind":"post"/], [{ shapes: ['1:1', '4:5'] }, /one of/], [{ seconds: 5 }, /a post has no "seconds"/],
      [{ scenes: [{ at: '0-3', see: 'x' }] }, /picture 1 has no "at"/], [{ scenes: Array(11).fill({ see: 'x' }) }, /at most 10 pictures/], [{ kind: 'afiş' }, /film or post/], [{ scenes: [{ see: 'x', from: 'yok 2' }] }, /"yok"/]]) await refused(() => addIdeas(dir, JSON.stringify({ ...POST, ...more })), why);
    await refused(() => addIdeas(dir, JSON.stringify({ ...IDEA, shapes: ['4:5'] })), /shapes/);
    await addIdeas(dir, JSON.stringify(POST));
    await refused(() => setIdea(dir, 'f1', '{"kind":"film"}'), /stays what it is/);
  });
  test('the project of one is known by its folder, and only that', async () => {
    const dir = await folder();
    await addIdeas(dir, JSON.stringify([POST, IDEA]));
    await changeStudio(dir, (s) => { s.ideas[0].folder = 'f1-tohum'; s.ideas[1].folder = 'f2-mazot'; });
    assert.deepEqual([postOf(join(dir, STUDIO, 'f1-tohum'))?.id, postOf(join(dir, STUDIO, 'f2-mazot')), postOf(dir)], ['f1', null, null]);
  });
});

test('a film belongs to the folder its studio is in', async () => {
  const dir = await folder();
  await addIdeas(dir, JSON.stringify(IDEA));
  const film = join(dir, STUDIO, 'f1-mazot-faturasi');
  mkdirSync(film);
  assert.equal(rootOf(film), dir);
  assert.equal(rootOf(dir), dir);
  // A folder that only has such a name.
  const other = join(tempDir(), STUDIO, 'x');
  mkdirSync(other, { recursive: true });
  assert.equal(rootOf(other), other);
});

test('on the command line', async () => {
  const dir = await folder();
  const was = process.cwd();
  process.chdir(dir);
  try {
    const run = async (...args) => { const { code, lines } = await runHere(args); return [code, lines.join('\n')]; };
    assert.match((await run('know'))[1], /no note yet: say, foto/);
    assert.deepEqual(await run('know', 'say', 'Sayaç akıyor'), [0, 'noted: say']);
    assert.match((await run('idea'))[1], /no idea yet/);
    writeFileSync('fikir.json', JSON.stringify(IDEA));
    assert.match((await run('idea', 'add', '-f', 'fikir.json'))[1], /^f1 {2}new/);
    assert.match((await run('idea', 'set', 'f1', '{"seconds":12}'))[1], /^f1 {2}new {2}Mazot faturası {2}12s/);
    assert.match((await run('idea', 'f1'))[1], /Uzayan bir fatura/);
    assert.match((await run('idea', 'sil', 'f1'))[1], /usage/);
    // From within a film, what is known of the whole folder is told.
    mkdirSync(join(STUDIO, 'f1-x'));
    process.chdir(join(STUDIO, 'f1-x'));
    assert.match((await run('idea'))[1], /Mazot faturası/);
    assert.match((await run('know'))[1], /Sayaç akıyor/);
  } finally { process.chdir(was); }
});
