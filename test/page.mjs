// The app with a page in a real browser, on a project that is already there.
import { before } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { startHouse } from './house.mjs';
import { BITS, ingestAll, tempDir } from './helpers.mjs';
import { BROWSER, openPage } from './window.mjs';

export const skip = !BROWSER && 'no Edge or Chrome';

// Reads these files in once; open(ops, work) then works on a copy, or in a new folder with only some files.
export function pages(...names) {
  const made = tempDir(names);
  before(() => (skip ? null : ingestAll(made, names, ingestFile)));
  const copy = async (ops) => { const dir = tempDir(); cpSync(made, dir, { recursive: true }); if (ops) await edit(dir, ops); return dir; };
  const open = (ops, work, { files, options, size } = {}) => async () => {
    const dir = files ? tempDir(files) : await copy(ops);
    const app = await startHouse(options);
    let page;
    try {
      page = await openPage(app.house.door(), size);
      await app.post('open', { dir });
      await page.until((d) => window.kurgu?.state.house?.open === d && !document.querySelector('#app').hidden, dir);
      if (ops) await seen(page);
      await work({ ...app, dir, page, ...hands(page) });
      assert.deepEqual(page.troubles, []);
    } finally { await page?.close(); await app.house.close(); }
  };
  return { copy, open };
}

export const eventually = async (check) => { for (let i = 0; !check(); i++) { assert.ok(i < 100, `waited in vain for ${check}`); await new Promise((r) => { setTimeout(r, 50); }); } };
export const project = (dir) => JSON.parse(readFileSync(join(dir, 'kurgu.json'), 'utf8'));
// Until the newest preview is on the screen.
export const seen = (page) => page.until(() => { const { board, preview } = window.kurgu.state; const v = document.querySelector('video.show.on'); return preview?.version === board.version && !preview.busy && v?.src.endsWith(preview.url) && v.readyState >= 2 && !v.seeking; });

const hands = (page) => ({
  box: (id) => page.until((i) => { const e = document.querySelector(`.block[data-id="${i}"]`); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, y: (r.top + r.bottom) / 2, x: (r.left + r.right) / 2 }; }, id),
  // How many pixels a frame is wide.
  scale: () => page.evaluate(() => { const [a] = [...document.querySelectorAll('.block')].sort((p, q) => q.offsetWidth - p.offsetWidth); return (a.offsetWidth + (a.piece.kind === 'clip' ? 2 : 1)) / (a.piece.right - a.piece.left); }),
  version: (n) => page.until((v) => window.kurgu.state.board.version === v, n),
  board: () => page.evaluate(() => window.kurgu.state.board),
  // Until all changes that were asked for so far are made.
  settled: () => page.evaluate(async () => { await window.kurgu.settled(); }),
  playhead: () => page.evaluate(() => window.kurgu.player.frame),
  // The number of the frame that is seen in the middle, read out of the picture itself.
  frameSeen: () => page.evaluate((bits) => {
    const v = document.querySelector('.picture .peek.on') ?? document.querySelector('video.show.on');
    const c = new OffscreenCanvas(bits * 8, 8).getContext('2d');
    c.drawImage(v, 0, 0, v.videoWidth, v.videoHeight * 0.4, 0, 0, bits * 8, 8);
    const { data } = c.getImageData(0, 4, bits * 8, 1);
    let n = 0;
    for (let b = 0; b < bits; b++) if (data[(b * 8 + 4) * 4] > 125) n |= 1 << b;
    return n;
  }, BITS),
});
