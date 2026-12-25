// Small things every part of the page uses.
export const $ = (query, root = document) => root.querySelector(query);

// An element with its attributes, handlers (onclick) and children; text is only ever put in as text.
export function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return e;
}

export const button = (text, onclick, more = {}) => el('button', { type: 'button', onclick, ...more }, text);
// A button that wants to be pressed twice: what it does cannot be taken back.
export function twice(text, question, fn, more = {}) {
  let calm = null;
  const b = button(text, () => {
    clearTimeout(calm);
    if (b.textContent === question) { b.textContent = text; fn(); return; }
    b.textContent = question;
    calm = setTimeout(() => { b.textContent = text; }, 3000);
  }, more);
  return b;
}
// Draws a part again only when what it shows is another; else what the user is just writing or reading in it would jump.
export const drawn = new Map();
export function redraw(box, what, make) {
  const key = JSON.stringify(what);
  if (drawn.get(box) === key) return false;
  drawn.set(box, key);
  const at = document.activeElement;
  $(box).replaceChildren(...[make()].flat(3).filter(Boolean));
  // What is used again and was being written in is written in on.
  if (at !== document.activeElement && $(box).contains(at)) at.focus({ preventScroll: true });
  return true;
}
// The finished films: where one is fetched, how long it is, how it stands.
export const address = (kind, { name, mark }) => `/media/${kind}/${encodeURIComponent(name)}?v=${encodeURIComponent(mark)}`;
export const length = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
export const shapeOf = ({ w, h }) => (w > h * 1.05 ? 'yatay' : h > w * 1.05 ? 'dikey' : 'kare');

export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

// 75 frames as 0:02, or as 0:02.5 when it matters.
export function clock(frames, fps, fine = false) {
  const tenths = Math.floor((frames / fps) * 10 + 1e-6);
  const s = Math.floor(tenths / 10);
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}${fine ? `.${tenths % 10}` : ''}`;
}
export const seconds = (frames, fps) => (frames / fps).toLocaleString('tr', { minimumFractionDigits: 1, maximumFractionDigits: 2 });

let hiding;
export function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.hidden = false;
  // Over a sheet that is open, too.
  t.hidePopover();
  t.showPopover();
  clearTimeout(hiding);
  hiding = setTimeout(() => { t.hidden = true; }, 6000);
}

async function send(name, body) {
  const res = await fetch(`/api/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    .catch(() => { throw new Error('Kurgu cevap vermiyor. Bir daha olursa pencereyi kapatıp masaüstündeki simgeden yeniden aç.'); });
  if (res.ok) return res;
  const { error, code } = await res.json();
  throw Object.assign(new Error(error), { code });
}
export const post = async (name, body = {}) => (await send(name, body)).json();
// The same for what is answered with a picture: { w, h, data, ... } with four bytes for every pixel, or null.
export async function picture(name, body) {
  const res = await send(name, body);
  const head = res.headers.get('x-picture');
  return head ? { ...JSON.parse(head), data: new Uint8Array(await res.arrayBuffer()) } : res.json();
}
// The same for what nothing waits for: what goes wrong is shown.
export const act = (name, body) => post(name, body).catch((e) => { toast(e.message); return null; });

// A name of which the end stays in sight when there is no room: that is where many names differ.
export const nameOf = (name) => { const k = name.length > 18 ? name.length - 11 : 0; return el('span', { class: 'name' }, k ? [el('i', {}, name.slice(0, k)), el('i', {}, name.slice(k))] : el('i', {}, name)); };

// Whether the keyboard or the mouse was used last.
export const last = { keys: false };
addEventListener('pointerdown', () => { last.keys = false; }, true);
addEventListener('keydown', () => { last.keys = true; }, true);

// Shows a menu until something else is clicked.
export function popup(menu, button) {
  const open = menu.hidden;
  menu.hidden = !open;
  if (!open) return;
  const close = (e) => {
    if (e.type === 'keydown' ? e.key !== 'Escape' : menu.contains(e.target) || button.contains(e.target)) return;
    if (menu.contains(document.activeElement)) document.activeElement.blur();
    menu.hidden = true;
    off();
  };
  const off = () => { removeEventListener('pointerdown', close, true); removeEventListener('keydown', close, true); };
  addEventListener('pointerdown', close, true);
  addEventListener('keydown', close, true);
}
