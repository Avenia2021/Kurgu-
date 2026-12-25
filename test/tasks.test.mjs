// The ready tasks that are called with a slash.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { turnText } from '../src/orders.mjs';
import { asksForHelp, helpText, meant, starting, TASKS } from '../src/tasks.mjs';
import { readIn, startHouse } from './house.mjs';
import { tempDir } from './helpers.mjs';

test('a task is known however it is written, and what stands behind it goes along', () => {
  for (const t of ['/kısalt 15', '/KISALT 15', ' /kisalt 15']) assert.match(meant(t), /^Make this film shorter[\s\S]*counts more[\s\S]*\n15$/, t);
  assert.match(meant('/İzle'), /^Look at this film[\s\S]*Answer in Turkish/);
  assert.doesNotMatch(meant('/izle'), /The user adds/);
  assert.match(meant('/fikir'), /what the film shows now is none[\s\S]*Son Damla/); // ChatGPT follows an example, not a rule
  for (const t of ['videoyu kısalt', '/kısaltma yap', '/', '/döngü x', '16/9 yap']) assert.equal(meant(t), t);
});
test('in a loop it is meant, too', () => {
  assert.match(turnText({ task: '/düzelt müziğe dokunma', turn: 1, turns: 2, until: Date.now() + 60_000 }), /turn 1 of 2[\s\S]*Find everything[\s\S]*müziğe dokunma/);
});
test('the list shows what begins like it', () => {
  assert.deepEqual(starting('/d').map((c) => c.name), ['düzelt', 'döngü', 'dur']);
  assert.equal(starting('/').length, TASKS.length + 2);
  for (const t of ['', 'd', '/kısalt 15', '/x']) assert.deepEqual(starting(t), [], t);
  for (const t of ['/yardım', '/komutlar']) assert.ok(asksForHelp(t), t);
  assert.match(helpText(), /\/izle: /);
});
test('in the talk the user sees what was typed, whoever works gets the whole text; help needs nobody', async () => {
  const dir = tempDir(['say.mp4']);
  await readIn('say.mp4')(dir);
  const app = await startHouse();
  const w = app.watch();
  try {
    await app.post('open', { dir });
    await w.until((s) => s.house.open === dir && s.chat && s.board);
    await app.post('say', { text: '/yardım' });
    await w.until((x) => x.chat.items.length === 1);
    const s = w.state;
    assert.deepEqual([s.chat.items[0].who, s.chat.busy], ['loop', false]);
    assert.match(s.chat.items[0].text, /\/farklı: /);
    await app.post('say', { text: '/kısalt 15' });
    await w.until((x) => x.chat.items.length >= 3 && !x.chat.busy);
    assert.equal(w.state.chat.items[1].text, '/kısalt 15');
    assert.match(readFileSync(app.log, 'utf8'), /Make this film shorter/);
  } finally { w.stop(); await app.house.close(); }
});
