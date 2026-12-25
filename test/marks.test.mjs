// Arrows, circles and boxes that point at something, as see-through pictures of the size of the frame.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { drawMark } from '../src/marks.mjs';

const SIZE = { w: 640, h: 360 };
const RED = [230, 40, 30];
const draw = (mark, size = SIZE) => { const data = drawMark({ colour: RED, thick: 1, ...mark }, size); return { data, ...size, at: (x, y) => [...data.subarray((Math.round(y) * size.w + Math.round(x)) * 4, (Math.round(y) * size.w + Math.round(x)) * 4 + 4)] }; };
const isRed = ([r, g, b, a]) => a > 250 && Math.abs(r - 230) < 3 && Math.abs(g - 40) < 3 && Math.abs(b - 30) < 3;
const clear = ([, , , a]) => a === 0;

describe('a mark', () => {
  test('box: its line lies around the place, nothing in it and nothing beyond', () => {
    // From 20 to 60 percent across, from 30 to 70 down: 128 to 384 and 108 to 252.
    const p = draw({ kind: 'box', at: [40, 50], size: [40, 40] });
    for (const [x, y] of [[128, 180], [384, 180], [256, 108], [256, 252]]) assert.ok(isRed(p.at(x, y)), `${x},${y} ${p.at(x, y)}`);
    for (const [x, y] of [[256, 180], [140, 180], [40, 180], [256, 40], [600, 300]]) assert.ok(clear(p.at(x, y)), `${x},${y} ${p.at(x, y)}`);
    // Thick is in percent of the shorter side of the frame: 1 is 3.6 pixels here.
    const ink = Array.from({ length: 30 }, (_, i) => p.at(113 + i, 180)).reduce((sum, [r, , , a]) => sum + (r / 230) * (a / 255), 0);
    assert.ok(Math.abs(ink - 3.6) < 0.1, `${ink}`);
  });

  test('circle: an oval as wide and high as asked', () => {
    const p = draw({ kind: 'circle', at: [50, 50], size: [30, 60] });
    for (const [x, y] of [[320 - 96, 180], [320 + 96, 180], [320, 180 - 108], [320, 180 + 108]]) assert.ok(isRed(p.at(x, y)), `${x},${y} ${p.at(x, y)}`);
    const t = Math.PI / 4;
    assert.ok(isRed(p.at(320 + 96 * Math.cos(t), 180 + 108 * Math.sin(t))));
    for (const [x, y] of [[320, 180], [320 + 90, 180 + 100], [10, 10]]) assert.ok(clear(p.at(x, y)), `${x},${y}`);
  });

  test('arrow: its tip lies on the place, its head is wider than its line', () => {
    const p = draw({ kind: 'arrow', from: [20, 80], to: [60, 40], thick: 2 });
    const [ax, ay, bx, by] = [128, 288, 384, 144];
    const on = (u) => p.at(ax + (bx - ax) * u, ay + (by - ay) * u);
    for (const u of [0.05, 0.5, 0.9, 0.98]) assert.ok(isRed(on(u)), `${u} ${on(u)}`);
    const long = Math.hypot(bx - ax, by - ay);
    const [nx, ny] = [-(by - ay) / long, (bx - ax) / long];
    const wide = (u) => Array.from({ length: 121 }, (_, i) => p.at(ax + (bx - ax) * u + nx * (i - 60) / 2, ay + (by - ay) * u + ny * (i - 60) / 2)).filter(isRed).length / 2;
    assert.ok(Math.abs(wide(0.5) - 7.2) < 1.5, `${wide(0.5)}`);
    assert.ok(Math.max(wide(0.86), wide(0.9), wide(0.93)) > 2.2 * wide(0.5), `${wide(0.9)}`);
    // Nothing goes past the tip but its soft edge.
    assert.ok(!isRed(p.at(bx + (bx - ax) / long * 4, by + (by - ay) / long * 4)));
    assert.ok(clear(p.at(bx + (bx - ax) / long * 14, by + (by - ay) / long * 14)));
  });

  test('line, a mark that leaves the frame, and one that is hardly there', () => {
    const p = draw({ kind: 'line', from: [10, 50], to: [90, 50] });
    assert.ok(isRed(p.at(320, 180)) && clear(p.at(320, 160)));
    assert.ok(draw({ kind: 'circle', at: [0, 0], size: [40, 40] }).data.some((v) => v));
    assert.ok(draw({ kind: 'arrow', from: [50, 50], to: [50.1, 50] }).data.some((v) => v));
    assert.ok(draw({ kind: 'box', at: [50, 50], size: [0.5, 0.5] }).data.some((v) => v));
  });

  test('a dark rim keeps it to be seen on a picture of its own colour, and its edges are smooth', () => {
    const p = draw({ kind: 'line', from: [10, 20], to: [90, 70], thick: 2 });
    let [rim, half] = [0, 0];
    for (let i = 0; i < p.data.length; i += 4) { const [r, , , a] = p.data.subarray(i, i + 4); if (a > 20 && a < 200 && r < 60) rim++; if (a > 200 && r > 90 && r < 200) half++; }
    assert.ok(rim > 500 && half > 100, `${rim} ${half}`);
  });

  test('is drawn fast enough for a large frame', () => {
    const t = performance.now();
    draw({ kind: 'arrow', from: [10, 90], to: [80, 20] }, { w: 3840, h: 2160 });
    assert.ok(performance.now() - t < 1500, `${performance.now() - t}`);
  });
});
