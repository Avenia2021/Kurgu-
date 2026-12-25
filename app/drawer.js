// The knobs that a drawing names in its code, as colours, sliders and switches. One picture shows at once what would come of a change; only
// "Uygula" keeps it and makes the drawing anew, and with it the scenes that show it.
import { $, act, button, el, picture, post, toast } from './tools.js';
import { on, state } from './store.js';
import { begin } from './chat.js';
import { show } from './files.js';

const box = el('dialog', { id: 'drawer', 'aria-labelledby': 'drawername' });
document.body.append(box);
let it = null; // { source, dir, of, knobs, values, scenes, isOld } of the drawing that is shown; of: the post of the studio it is a picture of
let [asked, waits] = [0, null];

const title = (name) => { const t = name.replaceAll('_', ' '); return t.charAt(0).toLocaleUpperCase('tr') + t.slice(1); };
const values = () => Object.fromEntries(it.knobs.map((k) => [k.name, it.values[k.name]]));
const isChanged = () => it.isOld || it.knobs.some((k) => it.values[k.name] !== k.now);

// How far a slider goes that has no limits of its own: twice as far as the code says.
const reach = ({ value, min, max }) => (min !== undefined ? [min, max] : value > 0 ? [0, value * 2] : value < 0 ? [value * 2, 0] : [-1, 1]);
function field(k) {
  const now = it.values[k.name];
  const turn = (v) => { it.values[k.name] = v; buttons(); clearTimeout(waits); waits = setTimeout(look, 250); };
  if (k.kind === 'colour') return el('label', {}, title(k.name), el('input', { type: 'color', name: k.name, value: now, oninput: (e) => turn(e.target.value) }));
  if (k.kind === 'switch') return el('label', {}, title(k.name), el('input', { type: 'checkbox', name: k.name, checked: now, onchange: (e) => turn(e.target.checked) }));
  // A field of one line would swallow where the lines end.
  if (k.kind === 'text' && /\n/.test(k.value + now)) return el('label', {}, title(k.name), el('textarea', { name: k.name, rows: 3, maxlength: 200, oninput: (e) => turn(e.target.value) }, now));
  if (k.kind === 'text') return el('label', {}, title(k.name), el('input', { type: 'text', name: k.name, maxlength: 200, value: now, oninput: (e) => turn(e.target.value) }));
  const [min, max] = reach(k);
  const slider = el('input', { type: 'range', name: k.name, min, max, step: 'any', value: now, oninput: () => { const v = Number(Number(slider.value).toPrecision(3)); exact.value = v; turn(v); } });
  const exact = el('input', { type: 'number', step: 'any', min: k.min, max: k.max, value: now, 'aria-label': title(k.name), oninput: () => { if (exact.value === '' || !exact.validity.valid) return; slider.value = exact.value; turn(Number(exact.value)); } });
  return el('label', {}, title(k.name), exact, slider);
}

// The picture with the values as they stand. A newer one takes the place of the one that is still being drawn.
async function look() {
  const figure = $('figure', box);
  if (!figure || !it) return;
  const mine = ++asked;
  figure.classList.add('busy');
  $('span', figure).hidden = false;
  $('span', figure).textContent = 'Çiziliyor…';
  try {
    const p = await picture('trial', { dir: it.dir, post: it.of, id: it.source.id, knobs: values() });
    if (mine !== asked || !p) return;
    const canvas = $('canvas', figure);
    [canvas.width, canvas.height] = [p.w, p.h];
    canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(p.data.buffer), p.w, p.h), 0, 0);
    $('span', figure).hidden = true;
  } catch (e) { if (mine === asked) $('span', figure).textContent = e.message; } finally { if (mine === asked) figure.classList.remove('busy'); }
}

function buttons() {
  const foot = $('.foot', box);
  if (!foot || !it) return;
  const redraw = it.of ? state.studio?.redraw : state.redraw;
  if (redraw) {
    const bar = $('progress', foot);
    if (bar) { bar.value = redraw.share; return; }
    foot.replaceChildren(el('progress', { max: 1, value: redraw.share, 'aria-label': 'Yenileniyor' }), button('Durdur', () => act('stopRedraw', { dir: it.dir, post: it.of })), button('Kapat', () => box.close(), { title: 'Çizim arkada yenilenmeye devam eder' }));
    return;
  }
  const make = button('Uygula', apply, { class: 'main', disabled: !isChanged() });
  const back = button('Baştaki hali', () => { for (const k of it.knobs) it.values[k.name] = k.value; draw(); look(); }, { disabled: it.knobs.every((k) => it.values[k.name] === k.value) });
  // While a slider is held, nothing jumps: the buttons stay the same ones.
  const old = foot.querySelectorAll('button');
  if (old.length === 3 && !$('progress', foot)) { old[0].disabled = make.disabled; old[1].disabled = back.disabled; } else foot.replaceChildren(make, back, button('Vazgeç', () => box.close()));
}
async function apply() {
  const { source, dir, of } = it;
  asked++; // the picture that is on its way is not waited for
  clearTimeout(waits);
  try {
    const { made } = await post('redraw', { dir, post: of, id: source.id, knobs: values() });
    toast(of ? `${source.name} yenilendi. Eskisi klasörde duruyor.` : made.length > 1 ? `${source.name} ve onu kullanan ${made.length - 1} sahne yenilendi.` : `${source.name} yenilendi.`);
    if (it?.source === source) box.close();
  } catch (e) {
    toast(e.message);
    // What was set is kept, though it is not made yet.
    if (it?.source === source && box.open) await openDrawer(source, of);
  }
}

const ask = () => { const { source } = it; box.close(); show(source); begin('Bu çizimin renklerini ve boyunu ayarlanabilir yap (knobs)'); };
function draw() {
  const { source, knobs, scenes } = it;
  const seen = source.kind !== 'audio';
  box.replaceChildren(
    el('h2', { id: 'drawername' }, `${source.name.replace(/\.\w+$/, '')}: düzenle`),
    knobs.length
      ? el('div', { class: seen ? 'both' : 'both alone' }, seen && el('figure', {}, el('canvas', { width: 320, height: 180 }), el('span', { hidden: true })), el('div', { class: 'knobs' }, knobs.map(field)))
      : el('p', { class: 'soft' }, 'Bu çizimde değiştirilebilir bir ayar yok. İstersen sohbetten ekletebilirsin.'),
    ...(knobs.length && scenes.length ? [el('p', { class: 'soft' }, `Bunu kullanan sahneler de yenilenir: ${scenes.join(', ')}`)] : []),
    el('div', { class: 'foot' }, knobs.length ? null : [button('Sohbetten iste', ask, { class: 'main' }), button('Vazgeç', () => box.close())]),
  );
  if (knobs.length) buttons();
}
const folderOf = (of) => (of ? state.house?.root : state.house?.open);
// of: the id of a post, when it is one of its pictures and not a drawing of the open project.
export async function openDrawer(source, of) {
  const dir = folderOf(of);
  try {
    const { knobs, scenes, isOld } = await post('knobs', { dir, post: of, id: source.id });
    if (folderOf(of) !== dir) return;
    it = { source, dir, of, knobs, scenes, isOld, values: Object.fromEntries(knobs.map((k) => [k.name, k.now])) };
    draw();
    if (!box.open) box.showModal();
    look();
  } catch (e) { toast(e.message); }
}
box.addEventListener('close', () => { it = null; asked++; clearTimeout(waits); });
on(['redraw', 'studio'], () => { if (it?.knobs.length) buttons(); });
on(['house'], () => { if (it && folderOf(it.of) !== it.dir) box.close(); });
