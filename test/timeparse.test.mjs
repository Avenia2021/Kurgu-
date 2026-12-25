import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTime, parseRange, fitRange, isTime, isRange, fmt, toFrames, toSec } from '../src/timeparse.mjs';

test('parseTime accepts seconds, clock and frame forms', () => {
  assert.equal(parseTime('12.4', 30), 372);
  assert.equal(parseTime('1:02.5', 30), 1875);
  assert.equal(parseTime('1:00:01', 25), 90025);
  assert.equal(parseTime('375f', 30), 375);
  assert.equal(parseTime('.5', 30), 15);
  assert.equal(parseTime('12.4s', 30), 372);
  assert.equal(parseTime('0', 30), 0);
});

test('parseTime explains bad input', () => {
  assert.throws(() => parseTime('12,4', 30), /use a dot.*12\.4/);
  assert.throws(() => parseTime('abc', 30), /bad time "abc"/);
  assert.throws(() => parseTime('-3', 30), /bad time/);
  assert.throws(() => parseTime('', 30), /bad time/);
});

test('parseRange handles A-B, A+D and end', () => {
  const o = { fps: 30, end: 600 };
  assert.deepEqual(parseRange('12.4-18.9', o), { a: 372, b: 567 });
  assert.deepEqual(parseRange('10+2.5', o), { a: 300, b: 375 });
  assert.deepEqual(parseRange('5-end', o), { a: 150, b: 600 });
  assert.deepEqual(parseRange('1:00-1:02', o), { a: 1800, b: 1860 });
  assert.deepEqual(parseRange('30f-60f', o), { a: 30, b: 60 });
});

test('parseRange rejects empty, reversed and malformed ranges', () => {
  const o = { fps: 30, end: 600 };
  assert.throws(() => parseRange('5-5', o), /empty/);
  assert.throws(() => parseRange('9-5', o), /ends before it starts/);
  assert.throws(() => parseRange('12.4', o), /bad range "12\.4"/);
  assert.throws(() => parseRange('5-', o), /bad range/);
});

test('fitRange clamps a small overshoot and rejects a large one', () => {
  assert.deepEqual(fitRange({ a: 0, b: 610 }, 600, 'cekim', 30), { a: 0, b: 600, clamped: true });
  assert.deepEqual(fitRange({ a: 0, b: 600 }, 600, 'cekim', 30), { a: 0, b: 600, clamped: false });
  assert.throws(() => fitRange({ a: 0, b: 900 }, 600, 'cekim', 30), /cekim is 20\.00s long/);
  assert.throws(() => fitRange({ a: 600, b: 605 }, 600, 'cekim', 30), /cekim is 20\.00s long/);
});

test('printed times read back to the same frame at every canvas rate', () => {
  for (const fps of [24, 25, 30, 50, 60]) {
    for (let f = 0; f <= 5000; f++) {
      if (parseTime(fmt(f, fps), fps) !== f) assert.fail(`${f} at ${fps} fps prints ${fmt(f, fps)}`);
      if (toFrames(toSec(f, fps), fps) !== f) assert.fail(`${f} at ${fps} fps stores ${toSec(f, fps)}`);
    }
  }
});

test('isTime and isRange classify command words', () => {
  assert.ok(isTime('12.4') && isTime('1:02') && isTime('30f'));
  assert.ok(!isTime('cekim') && !isTime('v2024') && !isTime('1-2'));
  assert.ok(isRange('1-2') && isRange('1+2') && isRange('0-end'));
  assert.ok(!isRange('cekim-2') && !isRange('12'));
});
