import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { fonts } from '../src/fontsheet.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { readProject } from '../src/project.mjs';
import { ingestAll, tempDir } from './helpers.mjs';

describe('fonts to choose from', { skip: process.platform !== 'win32' }, () => {
  test('are drawn side by side, each with the same words, and named so that they can be used', async () => {
    const dir = tempDir(['say.mp4']);
    await ingestAll(dir, ['say.mp4'], ingestFile);
    const p = await readProject(dir);
    const { file, lines, w, h } = await fonts(p, {});
    assert.ok(existsSync(file));
    assert.ok(w > 900 && h > 300);
    const [, name] = lines.at(-1).match(/settext t1 font='([^']+)'/);
    await edit(dir, `add say 0-1; text 'x' 0-1; settext t1 font='${name}'`);
    // One kind, and words that are long.
    const some = await fonts(p, { kind: 'hand', text: 'Bu cümle bir yazı için epey uzun, yine de sığar\nve tek satırdır', w: 600 });
    assert.deepEqual([some.w, some.h < h, some.lines.length], [600, true, 3]);
    assert.match(some.lines[0], /^hand .*Segoe Print Bold/);
    assert.ok((await fonts(p, { kind: 'all' })).lines[1].split(', ').length > 20);
    await assert.rejects(fonts(p, { kind: 'comic' }), /kinds of fonts are plain, heavy/);
  });

  test('a file that only calls itself a font is passed over', () => {
    const [own, temp] = [tempDir(), tempDir()];
    const folder = join(own, 'Microsoft', 'Windows', 'Fonts');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'sayfa.ttf'), `<!doctype html><title>x</title>${'not found '.repeat(400)}`);
    writeFileSync(join(folder, '._Roboto.ttf'), Buffer.from([0, 5, 0x16, 7, 0, 2, 0, 0, ...Buffer.from('Mac OS X        '), 0, 2, 0, 0, 0, 9]));
    const code = `const { allFonts } = await import(${JSON.stringify(new URL('../src/fonts.mjs', import.meta.url).href)}); console.log(allFonts().length)`;
    const n = execFileSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 30_000, env: { ...process.env, LOCALAPPDATA: own, TEMP: temp, TMP: temp } });
    assert.ok(Number(n) > 20, n);
  });
});
