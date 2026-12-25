// A look kept under a name, the colours of a picture, and photos in the size and kind a place asks for.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cube } from '../src/cube.mjs';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { keepLook } from '../src/keep.mjs';
import { colourName, coloursIn, coloursOf, readable } from '../src/swatches.mjs';
import { savePhotos } from '../src/save.mjs';
import { openProject } from '../src/project.mjs';
import { grade } from '../src/tone.mjs';
import { ff, probeJson, tempDir } from './helpers.mjs';

async function folder(files) {
  const dir = tempDir();
  for (const [name, args] of Object.entries(files)) { ff([...args, join(dir, name)]); await ingestFile(dir, join(dir, name)); }
  return dir;
}
const still = (source) => ['-f', 'lavfi', '-i', source, '-frames:v', '1'];

describe('kurgu cube', () => {
  test('keeps how a clip is coloured, for any other', async () => {
    const dir = await folder({ 'a.mp4': ['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=1', '-pix_fmt', 'yuv420p'] });
    await edit(dir, 'add a; color c1 light=15 warmth=20 curve=25:20,75:82 look=film:50 vignette=20');
    const { file, lines } = keepLook(openProject(dir), 'c1', 'morvan');
    assert.equal(file, join(dir, 'morvan.cube'));
    assert.match(lines.join('\n'), /look=morvan\.cube/);
    assert.match(lines.join('\n'), /without vignette/);
    const [kept, meant] = [cube(readFileSync(file, 'latin1')), grade({ light: 15, warmth: 20, curve: '25:20,75:82', look: 'film:50' })];
    for (const c of [[0.2, 0.5, 0.7], [0.8, 0.6, 0.5], [0.05, 0.05, 0.05], [1, 1, 1]]) kept(c).forEach((v, i) => assert.ok(Math.abs(v - meant(c)[i]) < 0.012, `${c}: ${kept(c)} instead of ${meant(c)}`));
    await edit(dir, 'add a; color c2 look=morvan.cube');
    keepLook(openProject(dir), 'c1', 'morvan');
    writeFileSync(join(dir, 'benim.cube'), 'something else');
    assert.throws(() => keepLook(openProject(dir), 'c1', 'benim'), /--force/);
    assert.throws(() => keepLook(openProject(dir), 'c1', '../x'), /name/);
    await edit(dir, 'color c2 off');
    assert.throws(() => keepLook(openProject(dir), 'c2', 'bos'), /no colours set/);
  });
});

describe('kurgu palette', () => {
  test('tells what colours there are, the most of them first', () => {
    const pixels = [...Array(600).fill([0.06, 0.24, 0.42]), ...Array(300).fill([0.95, 0.95, 0.95]), ...Array(100).fill([0.95, 0.7, 0.2])];
    const found = coloursIn(pixels);
    assert.deepEqual(found.map((c) => Math.round(c.share * 10)), [6, 3, 1]);
    assert.deepEqual(found.map((c) => c.hex), ['#0f3d6b', '#f2f2f2', '#f2b333']);
    assert.deepEqual(found.map((c) => colourName(c.at)), ['dark blue', 'white', 'yellow']);
    assert.equal(colourName([0, 0, 0]), 'black');
    assert.equal(colourName([0.5, 0.5, 0.5]), 'grey');
  });
  test('and which colour can be read over it', () => {
    const list = readable(coloursIn([...Array(900).fill([0.06, 0.24, 0.42]), ...Array(100).fill([0.95, 0.7, 0.2])]));
    assert.equal(list[0].hex, '#ffffff');
    assert.ok(list.some((c) => c.hex === '#f2b333' && c.contrast > 4.5), JSON.stringify(list));
    assert.equal(readable(coloursIn(Array(500).fill([0.95, 0.95, 0.9])))[0].hex, '#000000');
  });
  test('of a logo without a ground, of a film and of a clip as it is coloured', async () => {
    const dir = await folder({
      'logo.png': still('color=c=0x00000000:s=300x200,format=rgba,drawbox=x=50:y=50:w=200:h=100:c=0xc02030:t=fill:replace=1'),
      'gok.mp4': ['-f', 'lavfi', '-i', 'color=c=0x3a7ac0:s=320x180:r=30:d=1', '-pix_fmt', 'yuv420p'],
    });
    const p = openProject(dir);
    const logo = await coloursOf(p, 'logo');
    assert.equal(logo.length, 1);
    assert.equal(colourName(logo[0].at), 'red');
    assert.equal(colourName((await coloursOf(p, 'gok', '0.5'))[0].at), 'blue');
    await edit(dir, 'add gok; color c1 saturation=-100');
    assert.match(colourName((await coloursOf(openProject(dir), 'c1'))[0].at), /grey/);
    await assert.rejects(coloursOf(p, 'yok'), /no source/);
  });
});

describe('kurgu photo --size --as', () => {
  const sizeOf = (file) => { const { streams: [s] } = probeJson(file, '-show_streams'); return [s.codec_name, s.width, s.height]; };
  test('exactly as large as asked, cut at the sides or with room around it', async () => {
    const dir = await folder({ 'foto.png': still('color=c=0x3060a0:s=800x400,drawbox=x=0:y=0:w=100:h=400:c=red:t=fill,drawbox=x=700:y=0:w=100:h=400:c=red:t=fill') });
    const p = openProject(dir);
    const { saved: [square], lines } = await savePhotos(p, ['foto'], { size: '300x300', as: 'webp' });
    assert.match(square.file, /foto-kurgu 300x300\.webp$/);
    assert.deepEqual(sizeOf(square.file), ['webp', 300, 300]);
    assert.match(lines.join('\n'), /300x300/);
    const at = (file, x, y) => [...ff(['-i', file, '-vf', `format=rgb24,crop=1:1:${x}:${y}`, '-frames:v', '1', '-f', 'rawvideo', '-'])];
    assert.ok(at(square.file, 4, 150)[0] < 90, 'the red at the sides is cut away');
    const { saved: [whole] } = await savePhotos(p, ['foto'], { size: '300x300', fit: 'contain', as: 'jpg' });
    assert.ok(at(whole.file, 4, 150)[0] > 200 && Math.max(...at(whole.file, 150, 10)) < 30, 'all of it is there, black above');
    const { saved: [soft] } = await savePhotos(p, ['foto'], { size: '9:16', fit: 'blur' });
    assert.deepEqual(sizeOf(soft.file), ['mjpeg', 1080, 1920]);
    // The one at full size is another file.
    const { saved: [full] } = await savePhotos(p, ['foto'], {});
    assert.notEqual(full.file, square.file);
    assert.ok(existsSync(square.file));
    await assert.rejects(savePhotos(p, ['foto'], { size: 'big' }), /size/);
    await assert.rejects(savePhotos(p, ['foto'], { as: 'gif' }), /jpg, png or webp/);
    await assert.rejects(savePhotos(p, ['foto'], { fit: 'blur' }), /--size/);
  });
});
