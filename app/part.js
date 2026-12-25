// A part of a picture, as shares of it: left, top, width, height. Only arithmetic, nothing of the page.
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const LEAST = 0.05; // kurgu leaves no less than that

// The largest part of this shape in another one, in its middle.
export const into = ([x, y, w, h], shape) => { const across = Math.min(w, h * shape); return [x + (w - across) / 2, y + (h - across / shape) / 2, across, across / shape]; };

// The part after one of its handles was pulled that far. What lies opposite stays where it is, and with a
// shape it keeps it: width by height, both in shares.
export function pulled([x, y, w, h], handle, dx, dy, shape) {
  if (handle === 'move') return [clamp(x + dx, 0, 1 - w), clamp(y + dy, 0, 1 - h), w, h];
  const [left, right, top, bottom] = ['w', 'e', 'n', 's'].map((side) => handle.includes(side));
  const [across, down] = [left ? w - dx : right ? w + dx : w, top ? h - dy : bottom ? h + dy : h];
  // How far it can go: to the edge, or to the nearer edge on both sides.
  const wide = left ? x + w : right ? 1 - x : shape ? 2 * Math.min(x + w / 2, 1 - x - w / 2) : w;
  const high = top ? y + h : bottom ? 1 - y : shape ? 2 * Math.min(y + h / 2, 1 - y - h / 2) : h;
  let [nw, nh] = [clamp(across, Math.min(LEAST, wide), wide), clamp(down, Math.min(LEAST, high), high)];
  if (shape) {
    const want = !(left || right) ? down * shape : !(top || bottom) ? across : Math.max(across, down * shape);
    nw = clamp(want, Math.max(LEAST, LEAST * shape), Math.min(wide, high * shape));
    nh = nw / shape;
  }
  return [left ? x + w - nw : right ? x : x + (w - nw) / 2, top ? y + h - nh : bottom ? y : y + (h - nh) / 2, nw, nh];
}

// As kurgu writes it, or 0 for all of the picture.
export function written([x, y, w, h]) {
  const percent = (v) => Number((v * 100).toFixed(2));
  if (w > 0.9995 && h > 0.9995) return 0;
  const [left, top] = [percent(x), percent(y)];
  return [left, top, Math.min(percent(w), percent(1 - left / 100)), Math.min(percent(h), percent(1 - top / 100))].map((v) => `${v}%`).join(',');
}
