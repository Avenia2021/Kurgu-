// A film of the studio: a project of its own beside the recordings, whose small copies it borrows.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { allow, isAllowed, setWay, wayOf } from '../src/consent.mjs';
import { edit } from '../src/edit.mjs';
import { UserError } from '../src/errors.mjs';
import { clearFilm, folderName, giveBack, openFilm, renderFilm } from '../src/film.mjs';
import { ensureSource, ingestFile, readMeta } from '../src/ingest.mjs';
import { keepCut } from '../src/kept.mjs';
import { filmMark, openProject, sourcePath } from '../src/project.mjs';
import { addIdeas, changeStudio, readStudio, STUDIO } from '../src/studio.mjs';
import { media, probeJson, tempDir } from './helpers.mjs';

async function folder(idea = {}) {
  const dir = tempDir(['say.mp4', 'foto.jpg']);
  await ingestFile(dir, join(dir, 'say.mp4'));
  await ingestFile(dir, join(dir, 'foto.jpg'));
  await edit(dir, 'add say 0-2; photo foto light=20');
  await addIdeas(dir, JSON.stringify({ title: 'Mazot faturası', line: 'x', seconds: 10, ...idea }));
  return dir;
}
const small = (dir, id, f = 'proxy.mp4') => join(dir, '.kurgu', 'src', id, f);

describe('the project of a film', () => {
  test('is in full size also when it has the shape of the recordings', async () => {
    const { dir: film } = await openFilm(await folder({ shapes: ['16:9'] }), 'f1');
    const { w, h } = openProject(film).state.canvas;
    assert.deepEqual([w, h], [1920, 1080]);
  });
  test('has the recordings without reading them in again, and leaves the main one as it is', async () => {
    const dir = await folder({ shapes: ['9:16', '16:9'] });
    const before = readFileSync(join(dir, 'kurgu.json'), 'utf8');
    const { dir: film, made } = await openFilm(dir, 'f1');
    assert.equal(made, true);
    assert.equal(film, join(dir, STUDIO, 'f1-mazot-faturasi'));
    const p = openProject(film);
    assert.deepEqual([p.name, Object.keys(p.sources), p.state.clips.length], ['Mazot faturası', ['say', 'foto'], 0]);
    // Tall as the idea wants it, at the rate of the small copies.
    // Small recordings do not make a small film: words and drawings stay sharp.
    assert.deepEqual([p.state.canvas.w, p.state.canvas.h, p.state.canvas.fps], [1080, 1920, 30]);
    assert.equal(p.state.photos.foto.light, 20);
    assert.equal(sourcePath(p, 'say'), join(dir, 'say.mp4'));
    // The path goes along when the folder is moved.
    assert.equal(p.sources.say.path, '../../say.mp4');
    assert.equal(statSync(small(film, 'say')).ino, statSync(small(dir, 'say')).ino);
    const { mtimeMs } = statSync(small(film, 'say'));
    await ensureSource(p, 'say');
    assert.equal(statSync(small(film, 'say')).mtimeMs, mtimeMs);
    await edit(film, 'add say 1-3');
    assert.equal(readFileSync(join(dir, 'kurgu.json'), 'utf8'), before);
    assert.equal(readStudio(dir).ideas[0].folder, 'f1-mazot-faturasi');
  });

  test('its small copies are its own when it reads a file in again', async () => {
    const dir = await folder();
    const all = ['proxy.mp4', 'times.txt', 'audio.pcm', 'levels.f32', 'meta.json'];
    const was = all.map((f) => readFileSync(small(dir, 'say', f)).toString('base64'));
    const { dir: film } = await openFilm(dir, 'f1');
    await edit(film, 'canvas 640x360 fps=25; add say 0-2');
    await ensureSource(openProject(film), 'say');
    assert.equal(readMeta(openProject(film), 'say').fps, 25);
    all.forEach((f, i) => assert.equal(readFileSync(small(dir, 'say', f)).toString('base64') === was[i], true, f));
  });

  test('is opened again with what was added or changed since, and keeps what is its own', async () => {
    const dir = await folder();
    const { dir: film } = await openFilm(dir, 'f1');
    // A scene the film made for itself.
    writeFileSync(join(film, 'sessiz.mp4'), readFileSync(media('sessiz.mp4')));
    await ingestFile(film, join(film, 'sessiz.mp4'));
    await edit(film, 'add sessiz 0-2; add say 0-1');
    const mark = filmMark(openProject(film));
    // A file of the same name comes to the recordings, and another one is replaced.
    writeFileSync(join(dir, 'sessiz.mp4'), readFileSync(media('sessiz.mp4')));
    await ingestFile(dir, join(dir, 'sessiz.mp4'));
    writeFileSync(join(dir, 'say.mp4'), readFileSync(media('dikine.mp4')));
    await ingestFile(dir, join(dir, 'say.mp4'));
    const again = await openFilm(dir, 'f1');
    assert.deepEqual([again.dir, again.made], [film, false]);
    const p = openProject(film);
    assert.equal(filmMark(p), mark);
    assert.equal(sourcePath(p, 'sessiz'), join(film, 'sessiz.mp4'));
    assert.equal(sourcePath(p, 'sessiz_2'), join(dir, 'sessiz.mp4'));
    assert.equal(p.sources.say.sig, openProject(dir).sources.say.sig);
    assert.equal(statSync(small(film, 'say')).ino, statSync(small(dir, 'say')).ino);
  });

  test('what it measured is there for the next film, but not what it heard', async () => {
    const dir = await folder();
    const { dir: film } = await openFilm(dir, 'f1');
    mkdirSync(small(film, 'say', 'shake'));
    for (const f of ['light.json', 'listened.json', 'shake/steps.0', 'shake/steps.1.99.tmp']) writeFileSync(small(film, 'say', f), '{}');
    giveBack(dir, film);
    assert.deepEqual(['light.json', 'listened.json', 'shake/steps.0', 'shake/steps.1.99.tmp'].map((f) => existsSync(small(dir, 'say', f))), [true, false, true, false]);
  });

  test('names that were put right are right in it, also later on', async () => {
    const dir = await folder();
    writeFileSync(join(dir, 'say.srt'), '1\n00:00:00,500 --> 00:00:03,000\nmarvan ve ahmed burada\n');
    await edit(dir, "say 'marvan' 'Morvan'");
    const { dir: film } = await openFilm(dir, 'f1');
    await edit(film, 'add say 0-1');
    await edit(dir, "say 'ahmed' 'Ahmet'");
    await openFilm(dir, 'f1');
    assert.deepEqual(openProject(film).state.said, openProject(dir).state.said);
    assert.equal(openProject(film).state.clips.length, 1);
  });

  test('has no say of its own in what the user allows', async () => {
    const dir = await folder();
    const at = (root) => (...way) => join(root, '.kurgu', ...way);
    const { dir: film } = await openFilm(dir, 'f1');
    assert.deepEqual([isAllowed(at(film)), wayOf(at(film))], [false, null]);
    allow(at(dir));
    setWay(at(dir), 'free');
    assert.deepEqual([isAllowed(at(film)), wayOf(at(film))], [true, 'free']);
    allow(at(dir), false);
    setWay(at(dir), 'plain');
    assert.deepEqual([isAllowed(at(film)), wayOf(at(film))], [false, 'plain']);
    // A slip that somebody else wrote says nothing.
    writeFileSync(at(dir)('studio/way'), 'free 0123');
    assert.equal(wayOf(at(film)), null);
  });

  test('what can be drawn again goes when it is done', async () => {
    const dir = await folder();
    const { dir: film } = await openFilm(dir, 'f1');
    for (const f of ['seg', 'final']) { mkdirSync(join(film, '.kurgu', f)); writeFileSync(join(film, '.kurgu', f, 'a.mp4'), 'x'); }
    clearFilm(film);
    assert.deepEqual(['seg', 'final', 'src', 'history'].map((f) => existsSync(join(film, '.kurgu', f))), [false, false, true, true]);
  });

  // studyo.json may come from somebody else.
  test('lies in the folder of the studio, whatever stands in its file', async () => {
    const dir = await folder();
    for (const bad of ['..', '../..', 'x/../..', 'C:/x', '.']) {
      await changeStudio(dir, (s) => { s.ideas[0].folder = bad; });
      assert.equal((await openFilm(dir, 'f1')).dir, join(dir, STUDIO, 'f1-mazot-faturasi'), bad);
    }
  });

  test('names that cannot be folders', () => {
    assert.equal(folderName('f3', 'Şu "tarla": nasıl / ilaçlanır?.. '), 'f3-su-tarla-nasil-ilaclanir');
    assert.equal(folderName('f4', '???'), 'f4');
    assert.ok(folderName('f5', 'çok '.repeat(15)).length <= 32);
  });
});

describe('the finished files of a film', () => {
  test('lie beside each other in the folder of finished films, a changed film beside the first', async () => {
    const dir = await folder({ title: 'Tarla: ilk uçuş.', shapes: ['16:9', '9:16'] });
    const { dir: film } = await openFilm(dir, 'f1');
    await edit(film, 'canvas 640x360; add say 0-1');
    const told = [];
    const first = await renderFilm(film, { progress: (x) => told.push(x) });
    assert.deepEqual(first.map((f) => [f.shape, f.name]), [['16:9', 'Bitenler/Tarla ilk uçuş/Tarla ilk uçuş_yatay.mp4'], ['9:16', 'Bitenler/Tarla ilk uçuş/Tarla ilk uçuş_dik.mp4']]);
    const [wide, tall] = first.map((f) => probeJson(join(dir, f.name), '-show_streams').streams.find((s) => s.codec_type === 'video'));
    assert.ok(wide.width > wide.height && tall.width < tall.height);
    assert.equal(first[0].seconds, 1);
    assert.equal(told.at(-1), 1);
    assert.equal(existsSync(join(film, 'Bitenler')), false);
    // Nothing changed: the same files. Changed: new ones, and the first stay.
    assert.deepEqual((await renderFilm(film)).map((f) => f.name), first.map((f) => f.name));
    await edit(film, 'add say 3-4');
    const second = await renderFilm(film);
    assert.deepEqual(second.map((f) => basename(f.name)), ['Tarla ilk uçuş_yatay-2.mp4', 'Tarla ilk uçuş_dik-2.mp4']);
    assert.ok(first.every((f) => existsSync(join(dir, f.name))));
  });

  test('a cut kept under the name of a shape is what is made in that shape', async () => {
    const dir = await folder({ shapes: ['16:9', '9:16'] });
    const { dir: film } = await openFilm(dir, 'f1');
    await edit(film, 'canvas 360x640; add say 0-3');
    await keepCut(film, '9x16');
    await edit(film, 'canvas 640x360; trim c1 out=1');
    const files = await renderFilm(film);
    assert.deepEqual(files.map((f) => f.seconds), [1, 3]);
    assert.equal(openProject(film).state.clips[0].out, 30);
  });

  // With free code a scene is drawn anew into the same file.
  test('a film whose own scene is another by now is made anew', async () => {
    const dir = await folder({ shapes: ['16:9'] });
    const { dir: film } = await openFilm(dir, 'f1');
    copyFileSync(media('dikine.mp4'), join(film, 'sahne.mp4'));
    await ingestFile(film, join(film, 'sahne.mp4'));
    await edit(film, 'canvas 640x360; add sahne 0-1');
    const [one] = await renderFilm(film);
    assert.deepEqual((await renderFilm(film)).map((f) => f.name), [one.name]);
    copyFileSync(media('sahne.mp4'), join(film, 'sahne.mp4'));
    await ingestFile(film, join(film, 'sahne.mp4'));
    const [two] = await renderFilm(film);
    assert.notEqual(two.name, one.name);
    assert.ok(existsSync(join(dir, one.name)));
  });

  test('a film that has to be small lies with the others, and does not take their place', async () => {
    const dir = await folder({ shapes: ['16:9'] });
    const { dir: film } = await openFilm(dir, 'f1');
    await edit(film, 'canvas 640x360; add say 0-1');
    const [small] = await renderFilm(film, { max: 0.2 });
    assert.match(small.name, /^Bitenler\/Mazot faturası\//);
    assert.ok(statSync(join(dir, small.name)).size <= 0.2e6);
    // At full quality it is another file; one that is small enough already serves for both.
    const [full] = await renderFilm(film);
    assert.notEqual(full.name, small.name);
    assert.deepEqual((await renderFilm(film, { max: 50 })).map((f) => f.name), [full.name]);
  });

  test('two films of the same name, and a film without clips', async () => {
    const dir = await folder({ shapes: ['16:9'] });
    await addIdeas(dir, JSON.stringify({ title: 'Mazot faturası', line: 'y', seconds: 10, shapes: ['16:9'] }));
    const names = [];
    for (const id of ['f1', 'f2']) {
      const { dir: film } = await openFilm(dir, id);
      if (id === 'f1') await assert.rejects(() => renderFilm(film), (e) => e instanceof UserError && /empty|no clips/.test(e.message));
      await edit(film, 'canvas 640x360; add say 0-1');
      names.push((await renderFilm(film))[0].name);
    }
    assert.deepEqual(names, ['Bitenler/Mazot faturası/Mazot faturası_yatay.mp4', 'Bitenler/Mazot faturası (f2)/Mazot faturası (f2)_yatay.mp4']);
  });
});
