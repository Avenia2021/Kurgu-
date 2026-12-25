// The little language in which a transition is written: what it understands, what it refuses, what it draws.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { checkEnds, lingers, painter, readFormula } from '../src/formula.mjs';
import { UserError } from '../src/errors.mjs';
import { WAYS } from '../src/ways.mjs';

const [W, H] = [32, 18];
// Two pictures under each other, as they come from ffmpeg: a is dark on the left and light on the right, b the other way
// round from top to bottom; a is bluish, b reddish.
function pair(w = W, h = H) {
  const [q, all] = [(w * h) / 4, Buffer.alloc(w * h * 3)];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    all[y * w + x] = 40 + Math.round((160 * x) / (w - 1));
    all[(h + y) * w + x] = 40 + Math.round((160 * y) / (h - 1));
  }
  all.fill(150, 2 * w * h, 2 * w * h + q);
  all.fill(110, 2 * w * h + q, 2 * w * h + 2 * q);
  all.fill(120, 2 * w * h + 2 * q, 2 * w * h + 3 * q);
  all.fill(170, 2 * w * h + 3 * q);
  return all;
}
const only = (all, k, w = W, h = H) => { const q = (w * h) / 4; return Buffer.concat([all.subarray(k * w * h, (k + 1) * w * h), all.subarray(2 * w * h + k * q, 2 * w * h + (k + 1) * q), all.subarray(2 * w * h + (2 + k) * q, 2 * w * h + (3 + k) * q)]); };
function draw(text, t, w = W, h = H) {
  const out = Buffer.alloc((w * h * 3) / 2);
  painter(readFormula(text), w, h)(pair(w, h), out, t, 0, h);
  return out;
}
const at = (picture, x, y) => picture[y * W + x];
const light = (v) => 16 + 219 * v;

describe('the formula of a transition', () => {
  test('a picture taken where it is stays the same to the last bit', () => {
    assert.deepEqual(draw('a(x, y)', 0.3), only(pair(), 0));
    assert.deepEqual(draw('b(x, y)', 0.3), only(pair(), 1));
  });

  test('numbers, signs, names and functions', () => {
    const value = (text, t = 0.25) => (at(draw(`white * (${text})`, t), 5, 5) - 16) / 219;
    const near = (text, want, t) => assert.ok(Math.abs(value(text, t) - want) < 0.004, `${text}: ${value(text, t)}, not ${want}`);
    for (const [text, want] of [
      ['0.5', 0.5], ['1 - 2 * 0.3', 0.4], ['(1 - 2) * -0.3', 0.3], ['2 ^ -1', 0.5], ['-0.5 ^ 2 + 1', 0.75], ['0.9 % 0.4', 0.1], ['-0.1 % 0.4', 0.3], ['t', 0.25], ['t < 0.5 ? 0.2 : 0.8', 0.2],
      ['t >= 0.25', 1], ['t > 0.25 || t < 0', 0], ['t > 0.2 && t < 0.3', 1], ['smooth(0.5)', 0.5], ['smooth(0.2, 0.6, 0.4)', 0.5], ['smooth(t)', 0.15625], ['min(0.3, 0.2)', 0.2], ['max(0.3, t, 0.4)', 0.4],
      ['abs(-0.3)', 0.3], ['floor(1.9) / 2', 0.5], ['fract(1.75)', 0.75], ['sqrt(0.25)', 0.5], ['sin(pi / 6)', 0.5], ['clamp(3, 0, 0.7)', 0.7], ['mix(0.2, 0.6, t)', 0.3], ['sign(-3) + 1.5', 0.5], ['ratio / 4', 32 / 18 / 4],
      ['bright(a(0, y))', 24 / 219], ['atan(1, 1) / pi', 0.25], ['exp(0) / 2', 0.5], ['cos(0) * 0.4', 0.4], ['.5', 0.5],
    ]) near(text, want);
    const steps = draw('half = x / 2; half = half + 0.1; white * half', 0.5);
    assert.ok(Math.abs(at(steps, 16, 3) - light(16.5 / 64 + 0.1)) <= 1);
  });

  test('pictures are mixed, shifted, lit and taken apart', () => {
    const [a, b] = [0, 1].map((k) => only(pair(), k));
    const half = draw('mix(a(x, y), b(x, y), t)', 0.5);
    for (const [x, y] of [[0, 0], [31, 0], [10, 17]]) assert.ok(Math.abs(at(half, x, y) - (at(a, x, y) + at(b, x, y)) / 2) <= 1);
    // Outside the picture it goes on as in a mirror; seen tells where that is.
    const moved = draw('a(x + 0.25, y)', 0.5);
    assert.ok(Math.abs(at(moved, 3, 4) - at(a, 11, 4)) <= 1);
    assert.ok(Math.abs(at(moved, 31, 4) - at(a, 24, 4)) <= 1);
    assert.equal(at(draw('a(x + 0.25, y) * seen(x + 0.25, y)', 0.5), 31, 4), 16);
    // Colours: grey has none, a flash is white, and each of the three can come from another place.
    const grey = draw('grey(b(x, y))', 0.5);
    assert.deepEqual([grey[W * H], grey.at(-1), at(grey, 3, 3)], [128, 128, at(b, 3, 3)]);
    assert.deepEqual([...draw('white', 0.5).subarray(0, 1), ...draw('white', 0.5).subarray(-1)], [235, 128]);
    const same = draw('split(a(x, y), a(x, y), a(x, y))', 0.5);
    for (let i = 0; i < same.length; i++) assert.ok(Math.abs(same[i] - a[i]) <= 2, `${i}: ${same[i]} ${a[i]}`);
    const red = draw('rgb(1, 0, 0)', 0.5);
    assert.ok(Math.abs(red[0] - 63) <= 1 && Math.abs(red[W * H] - 102) <= 1 && Math.abs(red.at(-1) - 240) <= 1);
  });

  test('of a mixture only what is seen is looked up, also when more than all of one is asked for', () => {
    const [w, h] = [8, 4];
    const pair = Buffer.alloc(w * h * 3, 128);
    pair.fill(50, 0, w * h);
    pair.fill(100, w * h, 2 * w * h);
    const light = (formula, t) => { const out = Buffer.alloc((w * h * 3) / 2); painter(readFormula(formula), w, h)(pair, out, t, 0, h); return [out[0], out[w * h - 1], out[w * h]]; };
    for (const [t, want] of [[0, 50], [0.5, 75], [1, 100]]) assert.deepEqual(light('mix(a(x, y), b(x, y), t)', t), [want, want, 128]);
    assert.deepEqual(light('mix(a(x, y), b(x, y), 2 * t)', 1), [150, 150, 128]);
    assert.deepEqual(light('mix(a(x, y), b(x, y), x < 0.5 ? 0 : 1)', 0), [50, 100, 128]);
    assert.deepEqual(light('smear(4, mix(a(x + s, y), b(x, y + s), t))', 1), [100, 100, 128]);
  });

  test('a smear blurs along a way, chance is the same every time', () => {
    const blurred = draw('smear(16, a(x, y + s))', 0.5);
    assert.ok(Math.abs(at(blurred, 16, 9) - at(only(pair(), 0), 16, 9)) <= 1);
    const wide = draw('smear(16, a(x + s, y))', 0.5);
    assert.ok(Math.abs(at(wide, 16, 9) - 120) < 12);
    const [one, two] = [1, 2].map(() => draw('white * random(floor(x * 8), floor(y * 4)) * 0.5 + white * noise(x * 5, y * 5) * 0.5', 0.5));
    assert.deepEqual(one, two);
    assert.ok(new Set(one.subarray(0, W * H)).size > 40);
  });

  test('bands of a picture are the same as the whole', () => {
    const f = painter(readFormula(WAYS.ink.formula), W, H);
    const [whole, parts] = [0, 1].map(() => Buffer.alloc((W * H * 3) / 2));
    f(pair(), whole, 0.4, 0, H);
    f(pair(), parts, 0.4, 0, 8);
    f(pair(), parts, 0.4, 8, H);
    assert.deepEqual(parts, whole);
  });

  test('what it does not understand it says, and nothing else is ever run', () => {
    for (const [text, why] of [
      ['', /empty/], ['a(x, y', /breaks off/], ['a(x)', /a takes 2 values: a\(x, y\)/], ['process.exit(1)', /does not understand "\."/], ['process(1)', /unknown name "process"/], ['a(x, y).constructor', /does not understand "\."/], ['require("fs")', /does not understand "\\?""|unknown name "require"/],
      ['x', /must end with a picture/], ['a(x, y) * b(x, y)', /two pictures cannot be multiplied/], ['a(b(x, y), y)', /needs a number/], ['x = 2; a(x, y)', /"x" is taken/], ['foo + 1', /unknown name "foo"/], ['blur(a(x, y))', /unknown name "blur"/],
      ['a(x, y) + 1', /picture and a number cannot be added; white \* 1/], ['smear(200, a(x + s, y))', /2 to 32/], ['smear(t, a(x + s, y))', /2 to 32/], ['a(x + s, y)', /s outside a smear/], ['p = x + s; smear(4, a(p, y)) * 0 + b(p, y)', /s outside a smear/], ['smear(4, smear(4, a(x + s, y)))', /within a smear/], ['m = ; a(x, y)', /does not understand ";"/],
      ['smear(32, mix(a(x + s, y), b(x + s, y), t)) + smear(32, a(x, y + s)) * 0', /too much for every pixel/], [`${'('.repeat(300)}1`, /too long|too deep/], ['a(x, y) b(x, y)', /does not understand "b"/],
      ['"a"', /does not understand/], ['`x`', /does not understand/], ['a[0]', /does not understand/], ['__proto__', /unknown name|does not understand/], ['constructor(1)', /unknown name "constructor"/], ['toString', /unknown name "toString"/],
    ]) assert.throws(() => readFormula(text), (e) => e instanceof UserError && why.test(e.message) || assert.fail(`${text}: ${e.message}`));
  });

  // Written step by step the same picture goes into many places. It is worked out once, wherever it is used.
  test('a formula in many steps is read and drawn as fast as it is long', () => {
    const steps = (n, step) => Array.from({ length: n }, (_, k) => step(k)).join(' ');
    const quick = (what, text, looks) => {
      const begun = performance.now();
      const read = readFormula(text);
      if (looks) assert.equal(read.looks, looks, what);
      const out = Buffer.alloc((64 * 36 * 3) / 2);
      const paint = painter(read, 64, 36);
      for (let k = 0; k < 4; k++) paint(pair(64, 36), out, 0.4, 0, 36);
      assert.ok(performance.now() - begun < 1500, `${what}: ${Math.round(performance.now() - begun)} ms`);
      return out;
    };
    quick('sums within a smear', `p = x; ${steps(40, () => 'p = p + p;')} smear(2, a(x + 0 * p + s * 0.001, y))`);
    quick('strips', `c = a(x, y); ${steps(30, (k) => `c = y < ${(k / 30).toFixed(2)} ? c * 1.01 : c;`)} c`, 1);
    quick('mixes', `c = a(x, y); ${steps(30, (k) => `c = mix(c, c * 0.9, x * ${(k / 30).toFixed(2)});`)} c`, 1);
    quick('sides of a sum', `c = a(x, y); ${steps(24, (k) => `c = mix(c, black, x * ${(k / 90).toFixed(2)}) * 0.5 + mix(c, white, y * ${(k / 90).toFixed(2)}) * 0.5;`)} c`, 1);
    quick('numbers', `v = x; ${steps(30, (k) => `v = v < ${(k / 30).toFixed(2)} ? v * 1.1 : v + 0.01;`)} a(v, y)`, 1);
    quick('light', `c = a(x, y); ${steps(20, () => 'c = bright(c) < 0.5 ? c * 1.02 : split(c, c, c);')} c`, 1);
    // What only one side needs is still looked up only there: far more would be asked for otherwise.
    const [much, one] = [quick('strips of two', `c = a(x, y); ${steps(12, (k) => `c = y < ${(k / 12).toFixed(2)} ? c : b(x, y);`)} c`, 2), draw('b(x, y)', 0.4, 64, 36)];
    assert.deepEqual(much.subarray(64 * 33, 64 * 36), one.subarray(64 * 33, 64 * 36));
  });

  test('what is seen in several smears is counted for each of them', () => {
    assert.equal(readFormula('p = a(x + s * 0.1, y); smear(8, p) * 0.5 + smear(10, p) * 0.5').looks, 18);
    assert.equal(readFormula('p = a(x, y); smear(8, p * s) + p').looks, 1);
    assert.throws(() => readFormula(`p = a(x + s * 0.1, y); ${Array.from({ length: 4 }, (_, k) => `smear(32, p * ${k + 1})`).join(' + ')}`), /too much for every pixel/);
    // The same picture in two smears, and within a side of each.
    const twice = draw('p = a(x + s * 0.2, y); (x < 0.5 ? smear(8, p) : p2(x)) + black'.replace('p2(x)', 'smear(8, y < 0.5 ? p : p * 1)'), 0.4);
    assert.deepEqual(twice, draw('smear(8, a(x + s * 0.2, y))', 0.4));
  });

  test('it begins with the one picture and ends with the other, or it is refused', () => {
    checkEnds(readFormula('mix(a(x, y), b(x, y), smooth(t))'));
    assert.throws(() => checkEnds(readFormula('mix(a(x, y), b(x, y), 0.5)')), /at t = 0 .* a\(x, y\)/);
    assert.throws(() => checkEnds(readFormula('mix(a(x, y), b(x, y), t / 2)')), /at t = 1 .* b\(x, y\)/);
    assert.throws(() => checkEnds(readFormula('t < 0.5 ? a(x, y) : b(x / 0, y)')), /at t = 1/);
  });

  test('one that does all it does in a part of its time is told', () => {
    const told = (f) => lingers(readFormula(f));
    assert.match(told('t > x / 3 ? b(x, y) : a(x, y)'), /^it is over after 3\d% of its time; let t run slower in it, or it looks like a cut that comes too early$/);
    assert.match(told('t > 0.6 + x / 4 ? b(x, y) : a(x, y)'), /^nothing is seen of it before 6\d% of its time; let it begin earlier$/);
    for (const f of ['t > x ? b(x, y) : a(x, y)', 'mix(a(x, y), b(x, y), t)', 't > 0.1 + 0.75 * x ? b(x, y) : a(x, y)']) assert.equal(told(f), null, f);
  });

  test('all that kurgu brings along begin and end well', () => {
    const own = Object.entries(WAYS).filter(([, w]) => w.formula);
    assert.ok(own.length >= 12);
    for (const [name, { formula, about }] of own) {
      assert.doesNotThrow(() => checkEnds(readFormula(formula)), name);
      assert.ok(about, name);
      const middle = draw(formula, 0.5);
      assert.ok(Math.max(...middle.subarray(0, W * H)) > 60, name);
    }
  });
});
