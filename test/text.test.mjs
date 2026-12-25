import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { allFonts, findFont, fontChoice, loadFont, styled, usualFont } from '../src/fonts.mjs';
import { layoutText, prepareText } from '../src/text.mjs';
import { parseOps } from '../src/ops.mjs';
import { tempDir } from './helpers.mjs';

const wide = { w: 1920, h: 1080 };
const tall = { w: 1080, h: 1920 };
// Every character is half as wide as the text is high; the box and 'ş' are easy to reason about.
const plain = { advance: () => 0.5, has: (c) => c !== '😀' };
const width = (line, size, font) => [...line].reduce((n, c) => n + font.advance(c), 0) * size;

test('short text stays on one line at 6% of the height', () => {
  assert.deepEqual(layoutText({ text: 'Merhaba' }, wide, plain), { lines: ['Merhaba'], size: 65, missing: [] });
  assert.equal(layoutText({ text: 'Merhaba', size: 100 }, tall, plain).size, 100);
});

test('long text wraps inside 90% of the width with even lines', () => {
  const t = { text: 'Bugün Kapadokya üzerinde balonla uçtuk ve manzara gerçekten inanılmazdı', size: 80 };
  const { lines, size } = layoutText(t, tall, plain);
  assert.equal(size, 80);
  assert.equal(lines.join(' '), t.text);
  assert.ok(lines.length >= 3);
  for (const l of lines) assert.ok(width(l, size, plain) <= 972, l);
  const w = lines.map((l) => l.length);
  assert.ok(Math.min(...w) > Math.max(...w) * 0.5, `uneven: ${lines.join('|')}`);
});

test('line breaks are kept, a word too long for the frame makes the text smaller', () => {
  assert.deepEqual(layoutText({ text: 'bir\niki üç' }, wide, plain).lines, ['bir', 'iki üç']);
  const r = layoutText({ text: 'Çekoslovakyalılaştıramadıklarımızdan', size: 100 }, tall, plain);
  assert.equal(r.lines.length, 1);
  assert.ok(r.size < 60 && width(r.lines[0], r.size, plain) <= 972);
});

test('too many lines also make the text smaller', () => {
  const r = layoutText({ text: 'kelime '.repeat(80).trim(), size: 120 }, wide, plain);
  assert.ok(r.lines.length * r.size * 1.2 <= 1080 * 0.9);
});

test('characters the font lacks are reported', () => {
  assert.deepEqual(layoutText({ text: 'selam 😀😀\nşu' }, wide, plain).missing, ['😀']);
});

test('the fonts that are offered are there under these names and have the letters of Turkish', { skip: process.platform !== 'win32' }, () => {
  const names = fontChoice().flatMap((g) => g.names);
  assert.ok(names.length >= 10, names.join());
  for (const name of [...names, ...allFonts()]) {
    const font = loadFont(findFont(name));
    for (const c of 'ığüşöçİĞÜŞÖÇ') assert.ok(font.has(c), `${c} in ${name}`);
  }
  assert.ok(allFonts().length > names.length);
  assert.ok(!allFonts().some((n) => /wingdings/i.test(n)));
});

test('installed fonts are found by name and measured', { skip: process.platform !== 'win32' }, () => {
  assert.match(findFont(), /segoeuib\.ttf$/i);
  assert.equal(findFont('Segoe UI Bold'), findFont());
  assert.deepEqual([usualFont().name, usualFont().file.toLowerCase()], ['Segoe UI Bold', findFont().toLowerCase()]);
  const bold = findFont('Arial Bold');
  assert.match(bold, /arialbd\.ttf$/i);
  assert.match(findFont('impact'), /impact\.ttf$/i);
  assert.match(findFont('Cambria'), /cambria\.ttc$/i);
  assert.ok(existsSync(findFont('segoe-ui-bold')));
  assert.equal(findFont(bold), bold);
  assert.throws(() => findFont('ariel bold'), /no font "ariel bold".*Arial Bold/);
  assert.throws(() => findFont('C:/yok/x.ttf'), /no font file/);
  // Windows takes this for the font: it does not look at the middle of a path that leads up again.
  assert.throws(() => findFont(`${bold}\n\\..\\${basename(bold)}`), /no font has a line break in its name/);
  const f = loadFont(bold);
  assert.ok(Math.abs(f.advance('i') - 0.278) < 0.01 && Math.abs(f.advance('W') - 0.944) < 0.01);
  assert.ok('ğşıİçöüĞŞ'.split('').every((c) => f.has(c)));
  assert.equal(f.has('😀'), false);
  assert.ok(loadFont(findFont('Cambria')).advance('a') > 0.3);
});

test('bold and slanted letters come from the same family, and are made where it has none', { skip: process.platform !== 'win32' }, () => {
  const of = (...x) => { const { file, thick, slant, bold, italic } = styled(...x); return [basename(file).toLowerCase(), thick, slant, bold, italic]; };
  assert.deepEqual(of('Georgia', { bold: true }), ['georgiab.ttf', false, false, true, false]);
  assert.deepEqual(of('Georgia Bold', { italic: true }), ['georgiaz.ttf', false, false, true, true]);
  assert.deepEqual(of('Georgia Bold', { bold: false, italic: true }), ['georgiai.ttf', false, false, false, true]);
  assert.deepEqual(of('Georgia Bold Italic', { italic: false }), ['georgiab.ttf', false, false, true, false]);
  assert.deepEqual(of(undefined, { bold: false }), ['segoeui.ttf', false, false, false, false]);
  assert.deepEqual(of(undefined, {}), ['segoeuib.ttf', false, false, true, false]);
  assert.deepEqual(of('Segoe UI Black', { bold: true }), ['seguibl.ttf', false, false, true, false]);
  assert.deepEqual(of('Impact', { italic: true }), ['impact.ttf', false, true, false, true]);
  assert.deepEqual(of('Ink Free', { bold: true }), ['inkfree.ttf', true, false, true, false]);
  // Also a font that is given as a file.
  assert.deepEqual(of(findFont('Georgia'), { bold: true }), ['georgiab.ttf', false, false, true, false]);
});

test('a place, bold and slanted are read with the command', () => {
  assert.deepEqual(parseOps("text 'a' 0-1 bold=1 italic=off pos=30%,72.50%")[0].set, { bold: true, italic: false, pos: '30%,72.5%' });
  assert.deepEqual(parseOps('settext t1 bold=auto')[0].set, { bold: '' });
  assert.throws(() => parseOps("text 'a' 0-1 pos=left"), /pos must be top, center, bottom, or a place such as 70%,20%/);
  assert.throws(() => parseOps("text 'a' 0-1 pos=120%,20%"), /between 0% and 100%/);
});

test('a title says which part of the picture it covers, and stays inside', () => {
  const p = { state: { canvas: wide }, at: (...x) => x.join('/') };
  const area = (t) => prepareText(p, { text: 'Merhaba', ...t }).area;
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.02, `${a} is not ${b}`);
  const [l, t, r, b] = area({ pos: '30%,40%' });
  near((l + r) / 2, 0.3);
  near((t + b) / 2, 0.4);
  near(area({ pos: 'bottom' })[3], 0.93);
  const corner = area({ pos: '0%,100%' });
  assert.ok(corner[0] >= 0 && corner[3] <= 1, corner.join());
});

test('a font that does not tell its full name is measured all the same', () => {
  const b = readFileSync(findFont('Georgia'));
  const names = Array.from({ length: b.readUInt16BE(4) }, (_, i) => 12 + i * 16).find((at) => b.toString('latin1', at, at + 4) === 'name');
  const at = b.readUInt32BE(names + 8);
  for (let i = 0; i < b.readUInt16BE(at + 2); i++) if (b.readUInt16BE(at + 6 + i * 12 + 6) === 4) b.writeUInt16BE(99, at + 6 + i * 12 + 6);
  const file = join(tempDir(), 'adsiz.ttf');
  writeFileSync(file, b);
  const f = loadFont(file);
  assert.ok(Math.abs(f.advance('i') - 0.293) < 0.01 && Math.abs(f.advance('W') - 0.976) < 0.01, `${f.advance('i')} ${f.advance('W')}`);
  assert.equal(f.name, 'Georgia');
});

test('colour names are checked while the command is read', () => {
  assert.equal(parseOps(`text 'a' 0-1 color=DeepSkyBlue`)[0].set.color, 'deepskyblue');
  assert.throws(() => parseOps(`text 'a' 0-1 color=blurple`), /bad color "blurple"/);
  assert.throws(() => parseOps(`text 'a' 0-1 color=#fff`), /#ffcc00/);
});

test('titles on vertical video stay clear of the buttons and captions of phone apps', () => {
  const edge = (canvas, pos) => {
    const p = { state: { canvas }, at: (...x) => x.join('/') };
    return prepareText(p, { text: 'Merhaba', pos }).filter(canvas).match(/:y=(?:h-)?(\d+)/)[1] / canvas.h;
  };
  assert.ok(edge(tall, 'bottom') * 1920 >= 384 && edge(tall, 'top') * 1920 >= 270);
  assert.ok(edge(wide, 'bottom') < 0.1 && edge(wide, 'top') < 0.1);
  // Posts that are only a little taller than wide have nothing drawn over them.
  assert.ok(edge({ w: 1080, h: 1350 }, 'bottom') < 0.1);
});
