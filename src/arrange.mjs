// Where the photos of a collage go: in rows, or in columns, in their order. Of all ways to divide them the one is taken
// that cuts off least and makes none much smaller than the others.

// All ways to divide n things into groups, in their order: bit i says that a new group begins after thing i.
const groups = (n, bits) => {
  const out = [[]];
  for (let i = 0; i < n; i++) { out.at(-1).push(i); if (i < n - 1 && bits & (1 << i)) out.push([]); }
  return out;
};
// Divides a length into whole pixels by weight, without a rest.
function share(length, weights) {
  const all = weights.reduce((a, b) => a + b);
  let [sum, at] = [0, 0];
  return weights.map((v) => { sum += v; const to = Math.round((length * sum) / all); const one = to - at; at = to; return one; });
}

// shapes: width over height of each photo.
function rows(shapes, { w, h, gap }, division) {
  // A row is as high as its photos need to fill it from side to side without losing anything.
  const high = share(h - gap * (division.length + 1), division.map((row) => (w - gap * (row.length + 1)) / row.reduce((n, i) => n + shapes[i], 0)));
  const cells = [];
  let y = gap;
  division.forEach((row, r) => {
    let x = gap;
    share(w - gap * (row.length + 1), row.map((i) => shapes[i])).forEach((wide, k) => { cells[row[k]] = { x, y, w: wide, h: high[r] }; x += wide + gap; });
    y += high[r] + gap;
  });
  return cells;
}

function cost(cells, shapes) {
  const lost = cells.reduce((n, c, i) => n + Math.abs(Math.log(c.w / c.h / shapes[i])), 0) / cells.length;
  const sizes = cells.map((c) => Math.log(c.w * c.h));
  const middle = sizes.reduce((a, b) => a + b) / sizes.length;
  return lost + 0.35 * Math.sqrt(sizes.reduce((n, v) => n + (v - middle) ** 2, 0) / sizes.length);
}

export function arrange(shapes, { w, h, gap = 0 }) {
  let best = null;
  const turned = shapes.map((v) => 1 / v);
  for (let bits = 0; bits < 2 ** (shapes.length - 1); bits++) {
    const division = groups(shapes.length, bits);
    for (const cells of [rows(shapes, { w, h, gap }, division), rows(turned, { w: h, h: w, gap }, division).map((c) => ({ x: c.y, y: c.x, w: c.h, h: c.w }))]) {
      if (cells.some((c) => c.w < 8 || c.h < 8)) continue;
      const price = cost(cells, shapes);
      if (!best || price < best.price - 1e-9) best = { price, cells };
    }
  }
  return best?.cells ?? null;
}
