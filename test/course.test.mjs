import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { wayOf } from '../src/course.mjs';
import { atCourse, backwards } from '../src/tempo.mjs';

const near = (a, b, by, what = '') => assert.ok(Math.abs(a - b) <= by, `${what} ${a} is not ${b}`);

describe('the way through a recording', () => {
  test('backwards', () => {
    const { long, at, when } = wayOf({ how: 'back', from: 2, to: 5 });
    assert.deepEqual([long, at(0), at(1), at(3), when(5), when(2)], [3, 5, 4, 2, 0, 3]);
  });
  test('at a speed that changes: as fast as asked at each end, and there and back again', () => {
    const way = wayOf({ how: 'course', from: 2, to: 6, lead: 1, tail: 0.5, speeds: [1, 4] });
    const speed = (t) => (way.at(t + 0.01) - way.at(t - 0.01)) / 0.02;
    near(way.at(0), 1, 1e-9);
    near(way.at(1), 2, 1e-6);
    near(speed(0.5), 1, 1e-6);
    near(speed(way.when(4)), 2, 0.01, 'half way');
    near(speed(way.when(6.2)), 4, 1e-3);
    near(way.at(way.long), 6.5, 1e-6);
    for (const s of [1, 1.7, 2.4, 5, 6.5]) near(way.at(way.when(s)), s, 1e-6);
    for (let t = 0; t < way.long; t += 0.05) assert.ok(way.at(t + 0.05) > way.at(t));
    const there = wayOf({ how: 'course', from: 0, to: 4, lead: 0, tail: 0, speeds: [1, 0.25, 1] });
    near(there.when(2), there.long / 2, 1e-3);
    assert.ok(there.long > 6 && there.long < 12, `${there.long}`);
  });
});

describe('sound on such a way', () => {
  const RATE = 48000;
  const tone = (f, seconds) => Int16Array.from({ length: RATE * seconds * 2 }, (_, i) => Math.round(9000 * Math.sin((2 * Math.PI * f * (i >> 1)) / RATE)));
  // How often a second it goes up through zero.
  const pitch = (pcm, a, b) => { let n = 0; for (let i = a; i < b - 1; i++) if (pcm[2 * i] < 0 && pcm[2 * i + 2] >= 0) n++; return (n * RATE) / (b - a); };
  const loud = (pcm, a, b) => { let sum = 0; for (let i = a; i < b; i++) sum += pcm[2 * i] ** 2; return Math.sqrt(sum / (b - a)); };
  test('it keeps its pitch and its loudness, however fast it runs', () => {
    const pcm = tone(440, 6);
    const way = wayOf({ how: 'course', from: 0, to: 6, lead: 0, tail: 0, speeds: [0.5, 2] });
    const n = Math.round(way.long * RATE);
    const out = atCourse(pcm, (k) => way.at(k / RATE) * RATE, n);
    assert.equal(out.length, n * 2);
    for (let a = 0; a + RATE / 2 < n; a += RATE / 2) {
      near(pitch(out, a, a + RATE / 2), 440, 6, `at ${a / RATE}`);
      near(loud(out, a, a + RATE / 2), 9000 / Math.SQRT2, 700, `at ${a / RATE}`);
    }
  });
  test('where the speed is that of the recording it is the recording', () => {
    const pcm = tone(300, 1);
    const out = atCourse(pcm, (k) => k + 4800, 20000);
    for (let i = 0; i < 40000; i += 97) near(out[i], pcm[i + 9600], 2, `sample ${i}`);
  });
  test('backwards it is the same from the other end, left and right as before', () => {
    assert.deepEqual([...backwards(Int16Array.from([1, 2, 3, 4, 5, 6]))], [5, 6, 3, 4, 1, 2]);
  });
});
