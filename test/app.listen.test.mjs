// Claude wants to have written down what is said, and the model for that is not on this computer yet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { tempDir } from './helpers.mjs';

// Something small from here in the place of the real one, which nobody fetches for a test.
const data = Buffer.alloc(400_000, 'model');
let asked = 0;
const server = createServer((req, res) => { asked++; res.writeHead(200, { 'content-length': data.length }); res.write(data.subarray(0, 200_000)); setTimeout(() => res.end(data.subarray(200_000)), 700); });
await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
test.after(() => { server.closeAllConnections(); server.close(); });
const model = join(tempDir(), 'models', 'kucuk.bin');
Object.assign(process.env, {
  KURGU_MODEL: model,
  KURGU_MODEL_IS: JSON.stringify({ name: 'kucuk.bin', size: data.length, sha256: createHash('sha256').update(data).digest('hex'), from: `http://127.0.0.1:${server.address().port}/kucuk.bin` }),
});
const [{ edit }, { notes, open, readIn }] = await Promise.all([import('../src/edit.mjs'), import('./house.mjs')]);
const { pages } = await import('./page.mjs');

const calm = (s) => s.preview.version === s.board.version && !s.preview.busy && !s.reading.length;
const answers = (n) => (s) => !s.chat.busy && s.chat.items.length === n && s.chat.items.at(-1);
const RUN = 'RUN ["listen","say"]';

test('it is fetched only when the user says yes, once', open(['say.mp4'], async ({ log, post, until, state }) => {
  const results = () => notes(log).filter((n) => n.result).map((n) => n.result.content[0].text);
  await until(calm);
  assert.deepEqual(state.ear, { asking: false, share: null, size: data.length });
  // A yes nobody asked for does nothing.
  await post('ear', { yes: true });
  // No: not asked again in this answer.
  await post('say', { text: `${RUN}\n${RUN}\nSAY Olmadı.` });
  await until((s) => s.ear.asking);
  await until((s) => s.live.doing === 'Senden cevap bekliyor');
  await post('ear', { yes: false });
  await until(answers(2));
  assert.equal(results().length, 2);
  for (const text of results()) assert.match(text, /^error: the user does not want the model fetched/);
  // Stopped while it waits; a yes after that starts nothing.
  await post('say', { text: `${RUN}\nSAY Geç.` });
  await until((s) => s.ear.asking);
  await post('stop');
  await until(answers(4));
  assert.equal(state.ear.asking, false);
  await post('ear', { yes: true });
  await sleep(300);
  assert.deepEqual([asked, existsSync(model)], [0, false]);
  // Yes: it comes, and how far it is can be seen. This one is no model, so listening fails, and that is told.
  await post('say', { text: `${RUN}\n${RUN}\nSAY Denedim.` });
  await until((s) => s.ear.asking);
  await post('ear', { yes: true });
  await until((s) => s.ear.share > 0.3 && s.ear.share < 1);
  assert.equal(state.live.doing, 'Konuşma modelini indiriyor');
  await until(answers(6));
  assert.deepEqual(readFileSync(model), data);
  assert.deepEqual([asked, state.ear.asking, state.ear.share], [1, false, null]);
  for (const text of results().slice(-2)) assert.match(text, /^error: listening failed/);
  rmSync(model);
}, { before: async (dir) => { await readIn('say.mp4')(dir); await edit(dir, 'add say 0-2'); } }));

const { open: page } = pages('say.mp4');
test('the question stands in the talk with its size, and goes when it is answered', page('add say 0-2', async ({ page: it }) => {
  const asks = () => it.evaluate(() => [...document.querySelectorAll('.asks')].map((x) => [x.firstChild.textContent, ...[...x.querySelectorAll('button')].map((b) => b.textContent)]));
  await it.click('#words');
  await it.type(`${RUN}`);
  await it.click('#send');
  await it.until(() => document.querySelector('.asks'));
  if (process.env.BAK) await it.shot(process.env.BAK);
  const [[text, ...buttons], ...rest] = await asks();
  assert.deepEqual(rest, []);
  assert.match(text, /indirmem gerekiyor: 0 MB, yalnız bir kez.*huggingface\.co/s);
  assert.deepEqual(buttons, ['İndir', 'Şimdi değil']);
  await it.click('.asks button:last-child');
  await it.until(() => !document.querySelector('.asks'));
}));
