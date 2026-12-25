// Small sounds that kurgu makes itself, so that nobody has to look for a file.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { foley, SOUNDS } from '../src/foley.mjs';

const RATE = 48_000;
const db = (v) => 20 * Math.log10(Math.max(1e-9, v));
const peak = (x) => x.reduce((n, v) => Math.max(n, Math.abs(v)), 0) / 32768;
const rms = (x, a, b) => { let sum = 0; for (let i = Math.floor(a); i < Math.floor(b); i++) sum += x[i] ** 2; return Math.sqrt(sum / (Math.floor(b) - Math.floor(a))) / 32768; };
const side = (pcm, k) => Int16Array.from({ length: pcm.length / 2 }, (_, i) => pcm[2 * i + k]);
// How often it goes through zero in a second: high for a hiss, low for a rumble.
const pitch = (x, a, b) => { let n = 0; for (let i = Math.floor(a); i < Math.floor(b) - 1; i++) if (x[i] < 0 !== x[i + 1] < 0) n++; return (n / 2 / (b - a)) * RATE; };

describe('the sounds', () => {
  test('are always the same, neither too loud nor too soft, and begin and end in silence', () => {
    assert.deepEqual(Object.keys(SOUNDS), ['whoosh', 'pop', 'click', 'ding', 'boom', 'riser', 'shutter', 'tick']);
    for (const name of Object.keys(SOUNDS)) {
      const pcm = foley(name);
      assert.ok(pcm instanceof Int16Array && pcm.length === 2 * Math.round(SOUNDS[name].long * RATE), name);
      assert.deepEqual(foley(name), pcm, name);
      const left = side(pcm, 0);
      assert.ok(Math.abs(db(peak(pcm)) + 6) < 0.2, `${name} ${db(peak(pcm))}`);
      // No click at either end.
      for (const x of [left, side(pcm, 1)]) { assert.ok(Math.abs(x[0]) < 200, `${name} begins with ${x[0]}`); assert.ok(db(rms(x, x.length - 240, x.length)) < -60, `${name} ends at ${db(rms(x, x.length - 240, x.length))}`); }
    }
  });

  test('say how long before their loudest moment they begin, so that this can fall on a cut', () => {
    for (const [name, { hit }] of Object.entries(SOUNDS)) {
      const x = side(foley(name), 0);
      const step = 480;
      const loud = Array.from({ length: Math.floor(x.length / step) }, (_, i) => rms(x, i * step, (i + 1) * step));
      const at = (loud.indexOf(Math.max(...loud)) + 0.5) * 0.01;
      assert.ok(Math.abs(at - hit) < 0.05, `${name} is loudest at ${at}, not ${hit}`);
    }
  });

  test('sound like what they are called', () => {
    const x = Object.fromEntries(Object.keys(SOUNDS).map((n) => [n, side(foley(n), 0)]));
    const at = (n, s) => s * RATE;
    // A whoosh gets higher and then lower, and wanders from one ear to the other.
    const w = foley('whoosh'); const [l, r] = [side(w, 0), side(w, 1)];
    const { hit, long } = SOUNDS.whoosh;
    assert.ok(pitch(l, 0.05 * RATE, 0.12 * RATE) < pitch(l, (hit - 0.03) * RATE, (hit + 0.03) * RATE));
    assert.ok(rms(l, 0, hit * RATE * 0.8) > 1.2 * rms(r, 0, hit * RATE * 0.8) && rms(r, (hit + 0.1) * RATE, long * RATE) > 1.2 * rms(l, (hit + 0.1) * RATE, long * RATE));
    assert.ok(pitch(x.boom, at('boom', 0.1), at('boom', 0.5)) < 90, `${pitch(x.boom, 4800, 24000)}`);
    assert.ok(pitch(x.ding, at('ding', 0.1), at('ding', 0.6)) > 900);
    assert.ok(pitch(x.pop, 0.002 * RATE, 0.02 * RATE) < pitch(x.pop, 0.03 * RATE, 0.06 * RATE), 'a pop goes up');
    assert.ok(pitch(x.riser, 0.2 * RATE, 0.5 * RATE) * 2 < pitch(x.riser, (SOUNDS.riser.hit - 0.3) * RATE, SOUNDS.riser.hit * RATE));
    assert.throws(() => foley('bang'), /no sound "bang" \(whoosh, pop, click, ding, boom, riser, shutter, tick\)/);
  });
});
