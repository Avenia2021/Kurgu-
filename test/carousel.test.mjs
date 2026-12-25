// A post of the studio: every picture is one frame of a drawing, as a PNG in Bitenler.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { knobsFor, redraw } from '../src/app/drawer.mjs';
import { guideText } from '../src/app/guides.mjs';
import { findBrowser } from '../src/closed.mjs';
import { drawings, look, write } from '../src/drawing.mjs';
import { UserError } from '../src/errors.mjs';
import { openFilm, renderFilm } from '../src/film.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { phonePictures } from '../src/carousel.mjs';
import { openProject, saveProject } from '../src/project.mjs';
import { addIdeas, readStudio, setIdea, STUDIO } from '../src/studio.mjs';
import { ff, probeJson, tempDir } from './helpers.mjs';

const KURGU = fileURLToPath(new URL('../bin/kurgu.mjs', import.meta.url));

const skip = !findBrowser() && 'no Edge or Chrome';
const refused = (fn, like) => assert.rejects(fn, (e) => e instanceof UserError && like.test(e.message), String(like));
const flat = (colour, more = '') => `export const film = { seconds: 1${more} };\nexport const knobs = { renk: '${colour}' };\nexport function draw(x, t, k) { x.fillStyle = k.knobs.renk; x.fillRect(0, 0, k.w, k.h); }`;
const post = async ({ n = 2, shape = '4:5', files = [] } = {}) => {
  const dir = tempDir(files);
  saveProject(openProject(dir, { create: true }));
  for (const f of files) await ingestFile(dir, join(dir, f));
  await addIdeas(dir, JSON.stringify({ kind: 'post', title: 'Tohum: gölge', line: 'x', shapes: [shape], scenes: Array.from({ length: n }, (_, i) => ({ see: `resim ${i + 1}` })) }));
  return { root: dir, dir: (await openFilm(dir, 'f1')).dir };
};
const size = (file) => { const { streams: [{ width, height, codec_name: codec }] } = probeJson(file, '-show_streams'); return [width, height, codec]; };
const dot = (file) => [...ff(['-i', file, '-vf', 'crop=1:1:500:500', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])];

test('a post needs no recordings, and its canvas is the size it goes out in', async () => {
  for (const [shape, w, h] of [['1:1', 1080, 1080], ['4:5', 1080, 1350], ['9:16', 1080, 1920]]) {
    const { dir } = await post({ shape });
    const { canvas } = openProject(dir).state;
    assert.deepEqual([canvas.w, canvas.h], [w, h]);
  }
  const dir = tempDir();
  saveProject(openProject(dir, { create: true }));
  await addIdeas(dir, '{"title":"x","line":"x","seconds":5}');
  await refused(() => openFilm(dir, 'f1'), /needs recordings/);
});

describe('the pictures of a post', { skip }, () => {
  test('are one frame of each drawing in full size, in their order, and nothing is written over', async () => {
    const { root, dir } = await post();
    await write(dir, 'gorsel1', flat('#ff0000'));
    await refused(() => renderFilm(dir), /picture 2 of this post is not drawn yet.*gorsel2/);
    assert.equal(existsSync(join(root, 'Bitenler')), false); // half a post helps nobody
    // Whatever size the code names: what goes out has the size of the post.
    await write(dir, 'gorsel2', flat('#0000ff', ', size: [300, 300]'));
    const files = await renderFilm(dir);
    assert.deepEqual(files.map((f) => [f.n, f.name, f.shape, f.knobs]), [[1, 'Bitenler/Tohum gölge/Tohum gölge_01.png', '4:5', true], [2, 'Bitenler/Tohum gölge/Tohum gölge_02.png', '4:5', true]]);
    for (const [i, colour] of [[255, 0, 0], [0, 0, 255]].entries()) {
      assert.deepEqual(size(join(root, files[i].name)), [1080, 1350, 'png']);
      assert.deepEqual(dot(join(root, files[i].name)), colour);
    }
    // What did not change is not made again; what did gets a file of its own.
    const was = readFileSync(join(root, files[0].name));
    await write(dir, 'gorsel1', flat('#00ff00'));
    const next = await renderFilm(dir);
    assert.deepEqual(next.map((f) => f.name.split('/').at(-1)), ['Tohum gölge_01-2.png', 'Tohum gölge_02.png']);
    assert.deepEqual(readFileSync(join(root, files[0].name)), was);
    // The newest of every picture is the last in the list, also when it is an old one again.
    await write(dir, 'gorsel1', flat('#ff0000'));
    await renderFilm(dir);
    assert.equal(readStudio(root).ideas[0].files.filter((f) => f.n === 1).at(-1).name, files[0].name);
    assert.equal(readdirSync(join(root, 'Bitenler', 'Tohum gölge')).length, 3);
  });

  test('stand on white where the drawing is see-through', async () => {
    const { root, dir } = await post({ n: 1, shape: '1:1' });
    await write(dir, 'gorsel1', 'export const film = { seconds: 1, clear: true };\nexport function draw() {}');
    const [f] = await renderFilm(dir);
    assert.deepEqual([dot(join(root, f.name)), f.knobs], [[255, 255, 255], false]);
  });

  test('are turned by their knobs, and only that one is made anew', async () => {
    const { root, dir } = await post();
    for (const n of [1, 2]) await write(dir, `gorsel${n}`, flat('#ff0000'));
    await renderFilm(dir);
    assert.equal(knobsFor(dir, { id: 'gorsel1' }).isOld, false);
    const { files } = await redraw(dir, { id: 'gorsel1', set: { renk: '#00ff00' } });
    assert.deepEqual(files.map((f) => f.name.split('/').at(-1)), ['Tohum gölge_01-2.png', 'Tohum gölge_02.png']);
    assert.deepEqual(dot(join(root, files[0].name)), [0, 255, 0]);
    assert.ok(drawings(openProject(dir)).every((d) => d.state === 'not made')); // no film is needed for a picture
  });

  test('are shown as large as a phone shows them, with what is wrong with them', async () => {
    const { root, dir } = await post({ n: 3 });
    await write(dir, 'gorsel1', flat('#ff0000'));
    await write(dir, 'gorsel2', flat('#ff0000').replace('x.fillRect', 'x.nothere'));
    const { pictures, faults } = await phonePictures(dir);
    assert.equal(pictures.length, 1);
    const file = join(root, 'a.jpg');
    writeFileSync(file, Buffer.from(pictures[0].data, 'base64'));
    assert.deepEqual([pictures[0].n, ...size(file)], [1, 390, 488, 'mjpeg']);
    assert.match(faults.join('\n'), /picture 2.*went wrong[\s\S]*picture 3 of this post is not drawn yet/);
  });

  test('one look at a picture shows it as it goes out, not five moments of it', async () => {
    const { dir } = await post({ n: 1 });
    await write(dir, 'gorsel1', flat('#ff0000', ', size: [300, 300]'));
    const { frames, lines } = await look(dir, 'gorsel1');
    assert.equal(frames.length, 1);
    assert.match(lines.join('\n'), /1080x1350[\s\S]*as it goes out/);
    await write(dir, 'sapka', flat('#ff0000'));
    assert.equal((await look(dir, 'sapka')).frames.length, 5); // a piece is looked at like any drawing
  });
});

// What the AIs are shown is copied more than any rule is followed, so it has to run as it stands. EXAMPLE_SHOT: where to put its picture.
test('the example of the guide is a picture with knobs that goes out as it stands', { skip }, async () => {
  const [, name, code] = /kurgu draw (\w+) '\.\.\.'`:\n```js\n([\s\S]*?)```/.exec(guideText('maker', { post: true }));
  const { root, dir } = await post({ n: 1 });
  await write(dir, name, code);
  const [f] = await renderFilm(dir);
  assert.equal(f.knobs, true);
  assert.ok(knobsFor(dir, { id: name }).knobs.some((k) => k.kind === 'text'));
  if (process.env.EXAMPLE_SHOT) copyFileSync(join(root, f.name), process.env.EXAMPLE_SHOT);
});

test('on the command line, from the idea to the picture', { skip }, async () => {
  const { root, dir } = await post({ n: 1 });
  await write(dir, 'gorsel1', flat('#ff0000'));
  const lines = execFileSync(process.execPath, [KURGU, '-C', dir, 'render', '--final'], { encoding: 'utf8' }).trim().split('\n');
  assert.deepEqual([existsSync(lines[0]), lines[1]], [true, 'picture 1, 4:5']);
  assert.match(execFileSync(process.execPath, [KURGU, '-C', root, 'help', 'idea'], { encoding: 'utf8' }), /"kind":"post"/);
});

test('the concept may get another number of pictures', { skip }, async () => {
  const { root, dir } = await post();
  for (const n of [1, 2]) await write(dir, `gorsel${n}`, flat('#ff0000'));
  await setIdea(root, 'f1', '{"scenes":[{"see":"tek"}]}');
  assert.equal((await renderFilm(dir)).length, 1);
  assert.ok(existsSync(join(root, STUDIO, 'f1-tohum-golge', 'cizim', 'gorsel2.js')));
});
