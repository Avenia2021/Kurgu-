// Draws the frames that it is asked for, one after the other.
import { craft } from './craft.js';
import { kitOf, standStill } from './kit.js';
import { picturesOf, piecesOf } from './pieces.js';

const tell = postMessage.bind(globalThis);
// It needs no place on the disk, and nobody who works for it.
for (const name of ['indexedDB', 'caches', 'Worker', 'webkitRequestFileSystem', 'webkitRequestFileSystemSync']) for (let o = globalThis; o; o = Object.getPrototypeOf(o)) delete o[name];
for (const name of ['storage', 'storageBuckets', 'webkitTemporaryStorage']) delete WorkerNavigator.prototype[name];

let draw = null;
let at = 'load';
let over = []; // words that run over the edge of what they stand on
async function begin({ plan, things }) {
  const { w, h, clear } = plan;
  standStill();
  const film = await import('./film.js');
  const { kit, anew } = kitOf({ ...plan, uses: picturesOf(plan.uses, things) });
  const canvas = new OffscreenCanvas(w, h);
  const x = canvas.getContext('2d', { alpha: clear, willReadFrequently: true });
  const { drawer, settled } = piecesOf(plan, things);
  Object.assign(kit, craft(kit, (text) => { over.push(text.slice(0, 80)); }), { piece: drawer(plan.uses, kit, x) });
  anew(0);
  at = 'setup';
  await settled(() => film.setup?.(kit));
  draw = async (f) => {
    at = f;
    await settled(async () => {
      x.reset();
      anew(f);
      await film.draw(x, kit.t, kit);
    });
    if (over.length) { tell({ over }); over = []; }
    const { buffer } = x.getImageData(0, 0, w, h).data;
    tell(buffer, [buffer]);
  };
  tell('ready');
}
onmessage = async ({ data }) => {
  try { await (draw ? draw(data) : begin(data)); } catch (e) { tell({ error: { message: String(e?.message ?? e), stack: String(e?.stack ?? ''), at } }); }
};
