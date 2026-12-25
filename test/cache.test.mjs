import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { prune, tidy } from '../src/cache.mjs';
import { tempDir } from './helpers.mjs';

test('a cache folder drops what was made longest ago, but never what is in use', () => {
  const dir = tempDir();
  ['a', 'b', 'c', 'd'].forEach((f, i) => { writeFileSync(join(dir, f), Buffer.alloc(100)); utimesSync(join(dir, f), 1000 + i, 1000 + i); });
  prune(dir, 250, ['seg/a']);
  assert.deepEqual(readdirSync(dir).sort(), ['a', 'c', 'd']);
  // What another process is still writing is not dropped, however full the folder is.
  const half = `ab.mov.${process.pid}.p0.mov`;
  writeFileSync(join(dir, half), Buffer.alloc(900));
  utimesSync(join(dir, half), 1, 1);
  prune(dir, 250, ['seg/a']);
  assert.ok(readdirSync(dir).includes(half));
  prune(join(dir, 'none'), 1);
});

test('what broke off is cleared away wherever it lies, and nothing that somebody is still making', () => {
  const dir = tempDir();
  const { pid: gone } = spawnSync(process.execPath, ['-e', '0']);
  const files = (pid) => [
    `final.${pid}.ffconcat`, `preview.${pid}.tmp.mp4`, `filters.${pid}.1.txt`, `times.${pid}.12.txt`, `photo-gol.${pid}.tmp.jpg`, `seg/ab_1-2.mp4.${pid}.tmp.mp4`, `final/ab.mp4.${pid}.side0.mp4`, `seg/ab.mp4.${pid}.over0.mov`,
    `photo/ab12.png.${pid}.1.tmp.png`, `over/ab.png.${pid}.3.tmp.png`, `tone/ab.cube.${pid}.tmp`, `mask/ab.pgm.${pid}.tmp`, `lut/hlg_1.cube.${pid}.tmp`, `src/gol/edited/12.mp4.${pid}.2.tmp.mp4`, `src/v2.1/pace/x.wav.${pid}.tmp.wav`, `app/strip-gol-ab.jpg.${pid}.tmp.jpg`, `neon.0.${pid}-2ipprc.mp4`, `sheet.${pid}-x1y2z3.ffconcat`,
  ];
  const ready = ['preview.mp4', 'photo/12.png', 'photo/ab12.png', 'over/99.png', 'tone/ab.cube', 'mask/ab.pgm', 'src/gol/meta.json', 'src/gol/edited/12.mp4', 'app/strip-gol.1.2-ab.jpg'];
  const mine = files(process.pid);
  for (const f of [...files(gone), ...mine, ...ready]) { mkdirSync(join(dir, dirname(f)), { recursive: true }); writeFileSync(join(dir, f), 'x'); }
  tidy(dir);
  assert.deepEqual(files(gone).filter((f) => existsSync(join(dir, f))), [], 'cleared away');
  assert.deepEqual([...mine, ...ready].filter((f) => !existsSync(join(dir, f))), [], 'kept');
});

test('a file that another command moves away meanwhile does no harm', () => {
  const dir = tempDir();
  writeFileSync(join(dir, 'a'), Buffer.alloc(100));
  // Listed, but gone when it is looked at.
  symlinkSync(join(dir, 'gone'), join(dir, 'b'), 'junction');
  prune(dir, 1000);
  assert.ok(readdirSync(dir).includes('a'));
});
