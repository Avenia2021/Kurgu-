// Where the photos of a collage go.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { arrange } from '../src/arrange.mjs';

const area = ({ w, h }) => w * h;
const lost = (cell, ratio) => { const r = cell.w / cell.h / ratio; return 1 - Math.min(r, 1 / r); };
function sound(cells, { w, h, gap }) {
  for (const c of cells) {
    assert.ok([c.x, c.y, c.w, c.h].every((v) => Number.isInteger(v)), JSON.stringify(c));
    assert.ok(c.x >= gap && c.y >= gap && c.x + c.w <= w - gap && c.y + c.h <= h - gap, JSON.stringify(c));
  }
  // Nothing lies on anything else, and everything between is exactly one gap.
  for (const [i, a] of cells.entries()) for (const b of cells.slice(i + 1)) assert.ok(a.x + a.w + gap <= b.x || b.x + b.w + gap <= a.x || a.y + a.h + gap <= b.y || b.y + b.h + gap <= a.y, `${JSON.stringify(a)} ${JSON.stringify(b)}`);
  const all = cells.reduce((n, c) => n + (c.w + gap) * (c.h + gap), 0);
  assert.ok(Math.abs(all - (w - gap) * (h - gap)) < 1, `${all} of ${(w - gap) * (h - gap)}`);
}

describe('photos side by side', () => {
  test('fill the picture, with the same gap everywhere, however many and whatever their shape', () => {
    const shapes = [3 / 2, 2 / 3, 4 / 3, 1, 16 / 9, 9 / 16, 3 / 2, 3 / 4, 2, 1 / 2, 1.2, 0.8];
    for (const [w, h] of [[1080, 1350], [1920, 1080], [1080, 1080], [1080, 1920]]) {
      for (let n = 1; n <= 12; n++) for (const gap of [0, 13]) {
        const cells = arrange(shapes.slice(0, n), { w, h, gap });
        assert.equal(cells.length, n);
        sound(cells, { w, h, gap });
      }
    }
  });
  test('little is cut off, and none is much smaller than the others', () => {
    for (const [shapes, size] of [[[1.5, 1.5, 1.5, 1.5], { w: 1080, h: 1350 }], [[0.75, 0.75, 0.75], { w: 1920, h: 1080 }], [[1.5, 0.67, 1.5, 0.67, 1.5], { w: 1080, h: 1350 }], [[1.78, 1.78], { w: 1080, h: 1350 }]]) {
      const cells = arrange(shapes, { ...size, gap: 10 });
      const cut = cells.map((c, i) => lost(c, shapes[i]));
      assert.ok(cut.reduce((a, b) => a + b) / cut.length < 0.3, `${cut}`);
      const sizes = cells.map(area);
      assert.ok(Math.max(...sizes) / Math.min(...sizes) < 4.5, `${sizes}`);
    }
  });
  test('two wide ones lie above each other, two high ones side by side, and the order stays', () => {
    const [a, b] = arrange([1.5, 1.5], { w: 1000, h: 1300, gap: 0 });
    assert.ok(a.x === b.x && b.y === a.h);
    const [c, d] = arrange([0.6, 0.6], { w: 1300, h: 1000, gap: 0 });
    assert.ok(c.y === d.y && d.x === c.w);
    assert.deepEqual(arrange([1.5, 0.7, 1, 1.5], { w: 1000, h: 1300, gap: 8 }), arrange([1.5, 0.7, 1, 1.5], { w: 1000, h: 1300, gap: 8 }));
  });
});
