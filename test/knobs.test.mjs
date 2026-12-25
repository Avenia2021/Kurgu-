// The settings that a drawing names in its code, read without running it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { exported, fitted, formatKnobs, keptAfter, knobsOf, parseSet, turned, valuesOf, withSet } from '../src/knobs.mjs';
import { inTurkish } from '../src/app/turkish.mjs';
import { UserError } from '../src/errors.mjs';

const refused = (fn, like) => assert.throws(fn, (e) => (e instanceof UserError && like.test(e.message)) || assert.fail(e.stack));
const CODE = `export const film = { seconds: 2 }; // export const knobs = { no: 1 }
export const knobs = {
  ten: '#E8A04C', kenar: "#fa0", // two colours
  boy: [0.45, 0.2, .9], /* with limits */ hız: -1.5e0,
  yuru: true, 'ad': 'Pofuduk \\'P\\' \\u0131',
};
export function draw() {}`;

test('colours, numbers, switches and texts are read as they stand', () => {
  assert.deepEqual(knobsOf(CODE), [
    { name: 'ten', kind: 'colour', value: '#e8a04c' }, { name: 'kenar', kind: 'colour', value: '#ffaa00' }, { name: 'boy', kind: 'number', value: 0.45, min: 0.2, max: 0.9 },
    { name: 'hız', kind: 'number', value: -1.5 }, { name: 'yuru', kind: 'switch', value: true }, { name: 'ad', kind: 'text', value: "Pofuduk 'P' ı" },
  ]);
  assert.deepEqual(knobsOf('export function draw() {}'), []);
  assert.deepEqual(knobsOf('export const film = { seconds: 1 }; export const knobs = {}; export function draw() {}'), []);
  assert.deepEqual(exported('export const uses = { a: "foto", b: \'adam piece\' };', 'uses', ''), [['a', 'foto'], ['b', 'adam piece']]);
});

test('what would have to be run to be known is refused, and so is what makes no sense', () => {
  for (const [text, like] of [['{ a: Math.PI }', /Math/], ['{ a: 1 + 1 }', /plain values/], ['{ ...x }', /plain values/], ['{ a: `${x}` }', /\$\{/], ['{ a: () => 1 }', /plain values/], ['{ a() {} }', /plain values/], ['{ [a]: 1 }', /plain values/],
    ['{ a: globalThis }', /globalThis/], ['Object.freeze({ a: 1 })', /plain values/], ['[1]', /plain values/], ['{ a: "x', /does not end/], ['{ a: 1', /plain values/], ['{ __proto__: 1 }', /no name for a knob/], ['{ constructor: 1 }', /no name for a knob/],
    ['{ a: 1, a: 2 }', /twice/], ['{ a: [1, 2] }', /least, most/], ['{ a: [5, 0, 1] }', /least, most/], ['{ a: { b: 1 } }', /least, most/], ['{ a: null }', /null/], [`{ ${Array.from({ length: 25 }, (_, i) => `a${i}: 1`).join()} }`, /at most 24/]]) refused(() => knobsOf(`export const knobs = ${text}`), like);
});

test('a value is taken only where it fits', () => {
  const knobs = knobsOf(CODE);
  assert.deepEqual(withSet(knobs, {}, parseSet(['ten=#F00', 'boy=0,6', 'yuru=hayır', 'ad="Bay Kedi"'])), { ten: '#ff0000', boy: 0.6, yuru: false, ad: 'Bay Kedi' });
  // What is as the code says is no change.
  assert.deepEqual(withSet(knobs, { ten: '#ff0000', boy: 0.6 }, { ten: '#e8a04c' }), { boy: 0.6 });
  for (const [set, like] of [['ten=red', /colour/], ['boy=2', /from 0.2 to 0.9/], ['boy=', /number/], ['hız=çok', /number/], ['yuru=belki', /on or off/], ['kol=1', /no knob "kol" \(knobs: ten/], ['ten', /cannot be understood/], [`ad=${'x'.repeat(201)}`, /200/]]) refused(() => withSet(knobs, {}, parseSet([set])), like);
  refused(() => parseSet([]), /what to set/);
  refused(() => withSet([], {}, { a: 1 }), /has no knobs/);
  assert.equal(fitted(knobs[4], 'false'), false);
});

test('what was changed holds until the code itself says something else', () => {
  const knobs = knobsOf(CODE);
  const now = turned(knobs, { ten: '#ff0000', boy: 7, kol: 1 });
  assert.deepEqual(valuesOf(now), { ten: '#ff0000', kenar: '#ffaa00', boy: 0.45, hız: -1.5, yuru: true, ad: "Pofuduk 'P' ı" });
  assert.match(formatKnobs(now), /^ten=#ff0000 \[the code says #e8a04c\] {2}kenar=#ffaa00 {2}boy=0\.45 \(0\.2 to 0\.9\)/);
  assert.deepEqual(keptAfter({ ten: '#ff0000', boy: 0.6 }, CODE, CODE.replace('#E8A04C', '#00ff00')), { boy: 0.6 });
  assert.deepEqual(keptAfter({ ten: '#ff0000', boy: 0.6 }, CODE, CODE.replace('draw()', 'draw(x)')), { ten: '#ff0000', boy: 0.6 });
  assert.deepEqual(keptAfter({ boy: 0.6 }, CODE, 'export function draw() {}'), {});
});

test('what is wrong with a value is told to the user in Turkish', () => {
  const told = (set) => { try { withSet(knobsOf(CODE), {}, parseSet([set])); } catch (e) { return inTurkish(e); } return null; };
  assert.equal(told('boy=2'), 'boy en az 0.2, en çok 0.9 olabilir.');
  assert.equal(told('hız=çok'), 'hız için bir sayı yaz.');
  assert.match(inTurkish(new UserError('the code of "adam" went wrong in line 3: x is not defined, at 0.00s')), /^adam çiziminin kodunda/);
});
