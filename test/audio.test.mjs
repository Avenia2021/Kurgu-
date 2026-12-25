import test from 'node:test';
import assert from 'node:assert/strict';
import { nonsilentSpans, silenceSpans } from '../src/audio.mjs';

// levels are dB per 20 ms window: [seconds, dB] pairs
const levels = (...parts) => Float32Array.from(parts.flatMap(([sec, db]) => Array(Math.round(sec * 50)).fill(db)));
const round = (spans) => spans.map(([a, b]) => [Math.round(a * 100) / 100, Math.round(b * 100) / 100]);

test('pauses between speech are found, in quiet and in noisy rooms', () => {
  for (const [speech, room] of [[-20, -65], [-18, -42], [-30, -100]]) {
    const { spans } = silenceSpans(levels([1, room], [2, speech], [0.6, room], [3, speech], [0.2, room], [1, speech], [1, room]));
    assert.deepEqual(round(spans), [[0, 1], [3, 3.6], [7.8, 8.8]], `${speech}/${room}`);
  }
});

test('steady music has no silence, an empty recording is all silence', () => {
  assert.deepEqual(silenceSpans(levels([2, -14], [3, -20], [2, -12])).spans, []);
  assert.deepEqual(round(silenceSpans(levels([5, -100])).spans), [[0, 5]]);
  assert.deepEqual(silenceSpans(levels()).spans, []);
});

test('a click does not break a pause; min and db can be set', () => {
  const l = levels([2, -20], [0.4, -60], [0.04, -25], [0.4, -60], [2, -20]);
  assert.deepEqual(round(silenceSpans(l).spans), [[2, 2.84]]);
  assert.deepEqual(silenceSpans(l, { min: 1 }).spans, []);
  assert.deepEqual(round(silenceSpans(levels([1, -20], [1, -30], [1, -20]), { db: -25 }).spans), [[1, 2]]);
});

test('kept spans get padding, merge when they touch, and stay inside the range', () => {
  const l = levels([1, -60], [2, -20], [1, -60], [1, -20], [0.4, -60], [1, -20], [1, -60]);
  assert.deepEqual(round(nonsilentSpans(l, { pad: 0.1 })), [[0.9, 3.1], [3.9, 5.1], [5.3, 6.5]]);
  assert.deepEqual(round(nonsilentSpans(l, { pad: 0.2 })), [[0.8, 3.2], [3.8, 6.6]]);
  assert.deepEqual(round(nonsilentSpans(l, { pad: 0.1, a: 2, b: 4.5 })), [[2, 3.1], [3.9, 4.5]]);
  assert.deepEqual(nonsilentSpans(levels([3, -100]), { pad: 0.1 }), []);
  assert.deepEqual(round(nonsilentSpans(levels([3, -20]), { pad: 0.1 })), [[0, 3]]);
});
