// Choosing the part of a picture that is kept: all of it is shown with a frame over it, which is pulled
// about with the mouse.
import { $, el } from './tools.js';
import { player } from './player.js';
import { into, pulled, written } from './part.js';

const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

// box: where the buttons go. picture: all there is to see, and in percent the part that is seen now.
// ratios: the shapes one can choose from by their names, width by height, or null for any. fills: the part
// is made as large as the frame of the video, so the largest one in the middle is as good as none.
// done is told the part, and gone that the frame was taken away again, for whatever reason; back: what was
// seen before is wanted.
export function cutOut(box, picture, { ratios, fills = false, done, gone }) {
  const { w: W, h: H, part } = picture;
  const shapes = Object.entries(ratios).map(([name, r]) => ({ name, shape: r && (r * H) / W }));
  let { shape } = shapes[0];
  let at = part.map((v) => v / 100);
  if (shape) at = into(at, shape);

  const frame = el('div', { class: 'cut' }, HANDLES.map((h) => el('i', { class: h, 'data-at': h })));
  const layer = el('div', { class: 'cutter' }, frame);
  const draw = () => { const [x, y, w, h] = at; Object.assign(frame.style, { left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` }); };
  frame.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    frame.setPointerCapture(e.pointerId);
    const { width, height } = layer.getBoundingClientRect();
    const [from, handle] = [at, e.target.dataset.at ?? 'move'];
    const move = (m) => { at = pulled(from, handle, (m.clientX - e.clientX) / width, (m.clientY - e.clientY) / height, shape); draw(); };
    const off = () => { frame.removeEventListener('pointermove', move); for (const n of ['pointerup', 'pointercancel']) frame.removeEventListener(n, off); };
    frame.addEventListener('pointermove', move);
    for (const n of ['pointerup', 'pointercancel']) frame.addEventListener(n, off);
  });
  layer.addEventListener('click', (e) => e.stopPropagation()); // the picture under it would play

  let there = true;
  function close(back) {
    if (!there) return;
    there = false;
    removeEventListener('keydown', key, true);
    layer.remove();
    box.hidden = true;
    box.replaceChildren();
    gone(back);
  }
  const take = () => { const all = fills && into([0, 0, 1, 1], shape); const cut = all && all.every((v, i) => Math.abs(v - at[i]) < 0.001) ? 0 : written(at); close(false); done(cut); };
  const STEPS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  function key(e) {
    if (e.ctrlKey || e.altKey || e.target.closest?.('textarea, input, select')) return;
    const by = STEPS[e.key]?.map((v) => v * (e.shiftKey ? 0.05 : 0.005));
    if (by) { at = pulled(at, 'move', ...by); draw(); } else if (e.key === 'Escape') close(true); else if (e.key === 'Enter' && !e.target.closest?.('button')) take(); else return;
    e.preventDefault();
    e.stopPropagation();
  }
  addEventListener('keydown', key, true);

  const choose = (name) => {
    ({ shape } = shapes.find((s) => s.name === name));
    if (shape) at = into(at, shape);
    for (const b of box.querySelectorAll('[data-shape]')) b.classList.toggle('on', b.dataset.shape === name);
    draw();
  };
  box.replaceChildren(
    ...(shapes.length > 1 ? [el('div', { class: 'row' }, shapes.map(({ name }) => el('button', { type: 'button', 'data-shape': name, onclick: () => choose(name) }, name)))] : []),
    el('p', {}, 'Çerçeveyi çek; içinde kalan görünür.'),
    el('div', { class: 'row' }, el('button', { type: 'button', class: 'main', id: 'cutdone', onclick: take }, 'Tamam'), el('button', { type: 'button', id: 'cutaway', onclick: () => close(true) }, 'Vazgeç'),
      el('button', { type: 'button', class: 'plain', id: 'cutall', onclick: () => { at = shape ? into([0, 0, 1, 1], shape) : [0, 0, 1, 1]; draw(); } }, 'Bütün resim')),
  );
  box.hidden = false;
  player.cover(picture);
  $('.picture').append(layer);
  choose(shapes[0].name);
  return { close };
}
