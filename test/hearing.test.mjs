import test from 'node:test';
import assert from 'node:assert/strict';
import { pauseSpans, talkSpans } from '../src/hearing.mjs';
import { applyOps, emptyState } from '../src/timeline.mjs';

const F = 30;
const META = {
  konusma: { audio: { speech: -20, floor: -60 }, silences: [[2, 4], [6, 7]] },
  tik: { audio: { speech: -20, floor: -60 }, silences: [[0, 3], [3.1, 6]] },
  ruzgar: { audio: { speech: -30, floor: -35 }, silences: [] },
  sessiz: { audio: null, silences: [] },
};
const ctx = { sourceIds: Object.keys(META), source: (id) => META[id] && { kind: 'video', audio: !!META[id].audio, frames: (f) => 10 * f }, checkFont() {} };
const state = (ops) => applyOps({ ...emptyState(), canvas: { w: 1920, h: 1080, fps: F, fit: 'cover' } }, ops, ctx).state;
const sec = (spans) => spans.map((s) => s.map((f) => Math.round((f / F) * 100) / 100));
const talk = (ops) => sec(talkSpans(state(ops), (id) => META[id]));
const pauses = (ops) => sec(pauseSpans(state(ops), (id) => META[id]));

test('speech is what lies between the pauses, on the timeline', () => {
  assert.deepEqual(talk('add konusma'), [[0, 2], [4, 10]], 'a breath of a second does not end it');
  assert.deepEqual(talk('add sessiz 0-3; add konusma 5-9'), [[3, 7]]);
  assert.deepEqual(talk('add konusma 0-1.8 4.2-5 8-9'), [[0, 3.6]]);
  assert.deepEqual(talk('add konusma 1-2; add sessiz 0-2; add konusma 1-2'), [[0, 1], [3, 4]]);
});

test('clicks, wind and muted clips are not speech', () => {
  assert.deepEqual(talk('add tik 0-6'), []);
  assert.deepEqual(talk('add ruzgar'), []);
  assert.deepEqual(talk('add konusma; mute c1'), []);
  assert.deepEqual(talk('add konusma; vol c1 -55'), []);
});

test('pauses run on over cuts and silent clips; short ones do not count', () => {
  assert.deepEqual(pauses('add konusma'), [[2, 4], [6, 7]]);
  assert.deepEqual(pauses('add konusma 0-2.2 3.9-5'), []);
  assert.deepEqual(pauses('add konusma 0-3; add sessiz 0-1; add konusma 3-5'), [[2, 5]]);
  assert.deepEqual(pauses('add konusma 0-1; add konusma 0-1; mute c2'), [[1, 2]]);
});
