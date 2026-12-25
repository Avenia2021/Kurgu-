// What is said to a talk with a slash.
import test from 'node:test';
import assert from 'node:assert/strict';
import { UserError } from '../src/errors.mjs';
import { endsIt, orderOf, turnText, USUAL } from '../src/orders.mjs';

const NOW = new Date(2026, 11, 24, 22, 0).getTime();
const loop = (t) => { const { kind, task, until, turns } = orderOf(t, NOW); assert.equal(kind, 'loop'); return [task, Math.round((until - NOW) / 60_000), turns]; };

test('a loop has a task and an end', () => {
  assert.deepEqual(loop('/döngü 2 saat videoyu iyileştir'), ['videoyu iyileştir', 120, null]);
  assert.deepEqual(loop('/loop 45 dk 3 tur müziği düzelt'), ['müziği düzelt', 45, 3]);
  assert.deepEqual(loop('/DÖNGÜ 5 tur: başlıkları güzelleştir'), ['başlıkları güzelleştir', 1440, 5]);
  assert.deepEqual(loop("/dongu 23:30'a kadar her kesimi\ngözden geçir"), ['her kesimi\ngözden geçir', 90, null]);
  assert.deepEqual(loop('/döngü saat 07:15 sesleri eşitle'), ['sesleri eşitle', 555, null]);
  assert.deepEqual(loop('/döngü 1,5 saat x'), ['x', 90, null]);
  // Numbers that belong to the task stay in it.
  assert.deepEqual(loop('/döngü 30 saniyelik üç sürüm yap'), ['30 saniyelik üç sürüm yap', 120, USUAL.turns]);
  assert.deepEqual(loop('/döngü 2 saatlik kaydı kısalt'), ['2 saatlik kaydı kısalt', 120, USUAL.turns]);
});
test('in the studio a turn is a film, and a wish may be missing', () => {
  const films = (t) => { const { task, until, turns } = orderOf(t, NOW, { films: true }); return [task, Math.round((until - NOW) / 60_000), turns]; };
  assert.deepEqual(films('/döngü 5 film 3 saat hepsi komik olsun'), ['hepsi komik olsun', 180, 5]);
  assert.deepEqual(films('/döngü 08:00'), ['', 600, null]);
  assert.deepEqual(loop('/döngü 5 film yap'), ['5 film yap', 120, USUAL.turns]);
});
test('what is no order is none', () => {
  for (const t of ['videoyu iyileştir', 'şu /döngü nedir', '/', '/ döngü x', '16/9 yap', '/döngüsel bir şey']) assert.equal(orderOf(t, NOW), null, t);
  for (const t of ['/dur', ' /bitir ', '/stop']) assert.deepEqual(orderOf(t, NOW), { kind: 'end' });
});
test('one that cannot be is refused', () => {
  for (const [t, why] of [['/döngü', /task/], ['/döngü 2 saat', /task/], ['/döngü 30 saat x', /24 hours/], ['/döngü 0 tur x', /turns/], ['/döngü 500 tur x', /turns/]]) assert.throws(() => orderOf(t, NOW), (e) => e instanceof UserError && why.test(e.message), t);
});
test('whoever works in it hears where it stands, and can end it', () => {
  assert.match(turnText({ task: 'müzik', turn: 2, turns: 5, until: NOW + 600_000 }, NOW), /turn 2 of 5; it ends in 10 minutes[\s\S]*müzik[\s\S]*turns before/);
  assert.doesNotMatch(turnText({ task: 'müzik', turn: 1, turns: null, until: NOW + 600_000 }, NOW), /turns before|turn 1 of/);
  assert.deepEqual(endsIt('Bitti.\n\n**LOOP DONE**\n'), { over: true, text: 'Bitti.' });
  assert.deepEqual(endsIt('Yazı düzeldi. LOOP DONE'), { over: true, text: 'Yazı düzeldi.' });
  assert.deepEqual(endsIt('LOOP DONE değil'), { over: false, text: 'LOOP DONE değil' });
});
