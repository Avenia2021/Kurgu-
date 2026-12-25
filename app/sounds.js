// Sounds that a service makes out of words: the panel for it, and the question when a Claude wants one. Each costs the user something,
// so what goes out is seen before.
import { $, act, button, el, post, twice } from './tools.js';
import { on, state } from './store.js';
import { talker } from './makers.js';

const KINDS = {
  say: { name: 'Söz', hint: 'Okunacak metin', like: 'Bugün denizdeyiz.' },
  effect: { name: 'Efekt', hint: 'Nasıl bir ses?', like: 'Eski bir tahta kapı yavaşça gıcırdıyor', seconds: 3 },
  music: { name: 'Müzik', hint: 'Nasıl bir müzik?', like: 'Sakin, akustik gitar, güneşli bir sabah', seconds: 30 },
};
const plain = (text) => text.replace(/\s+/g, ' ').trim();
const number = (n) => n.toLocaleString('tr');
const leftOf = () => { const { left } = state.service ?? {}; return left ? Math.max(0, left.most - left.used) : null; };
const count = (text) => { const left = leftOf(); return `${number(plain(text).length)} harf gidecek${left === null ? '' : `, hesabında ${number(left)} kredi var`}.`; };
const RIGHTS = 'Müziği ticari bir işte kullanmak için ElevenLabs’ta ücretli bir planın olmalı.';

const rightsOf = (kind) => (kind === 'music' ? ` ${RIGHTS}` : kind === 'say' && state.service?.left?.plan === 'free' ? ' Planın ücretsiz: sesi ticari bir işte kullanmadan önce ElevenLabs’ın koşullarına bak.' : '');

// ---- the panel

const sheet = $('#soundsheet');
const status = el('p', { class: 'status', role: 'status' });
const say = (text, bad = false) => { status.textContent = text; status.classList.toggle('bad', bad); };
let [kind, dir, busy] = ['say', null, false];
let voices = [];

// Not a password to the browser: it would offer to remember it.
const key = el('input', { id: 'soundkey', type: 'text', autocomplete: 'off', spellcheck: 'false', required: true });
const connect = el('button', { class: 'main' }, 'Bağla');
const door = el('form', { onsubmit: async (e) => {
  e.preventDefault();
  if (busy) return;
  const mine = key.value;
  let taken = false;
  await during('Anahtar deneniyor…', async () => { await post('service', { does: 'setKey', key: mine }); key.value = ''; say(''); taken = true; });
  if (taken) look(); // state may not have heard of the key yet: that comes on another line
} },
el('p', {}, 'Ses, senin ElevenLabs hesabınla üretilir ve oradaki kredinden harcar. Hesabının sitesinden bir API anahtarı alıp buraya yapıştır.'),
el('label', {}, 'ElevenLabs anahtarı', key),
el('p', {}, 'Anahtar bu bilgisayarda şifreli durur, bir daha gösterilmez, hiçbir yapay zekâya verilmez.'),
el('div', { class: 'row' }, connect, button('Vazgeç', () => sheet.close(), { class: 'plain' })));

const tabs = Object.entries(KINDS).map(([k, { name }]) => button(name, () => { kind = k; seconds.value = KINDS[k].seconds ?? ''; say(''); draw(); }, { 'data-kind': k }));
const text = el('textarea', { id: 'soundtext', rows: 5, spellcheck: 'false', oninput: () => draw() });
const hint = el('span');
const voice = el('select', { id: 'soundvoice' });
const seconds = el('input', { id: 'soundseconds', type: 'number', step: 'any', oninput: () => draw() });
const [spoken, long] = [el('label', {}, 'Kimin sesiyle', voice), el('label', {}, 'Kaç saniye', seconds)];
const [letters, goes] = [el('p', { class: 'count' }), el('p')];
const go = el('button', { id: 'soundgo', class: 'main' }, 'Üret');
const forget = twice('Anahtarı kaldır', 'Kaldırılsın mı?', () => during('', async () => { await post('service', { does: 'forget' }); voices = []; }), { id: 'soundforget', class: 'plain push' });
const work = el('form', { onsubmit: async (e) => {
  e.preventDefault();
  if (go.disabled) return;
  const wish = { dir, kind, text: text.value, ...(kind === 'say' ? { voice: voice.value } : { seconds: seconds.value }) };
  await during('Üretiliyor…', async () => {
    const { name, old } = await post('service', { does: 'make', ...wish });
    say(old ? `Bu ses zaten vardı, yeniden ödenmedi: ${name}` : `Hazır, soldaki listede: ${name}`);
  });
} },
el('div', { class: 'kinds', role: 'group', 'aria-label': 'Ne üretilsin' }, tabs), el('label', {}, hint, text), spoken, long, letters, goes,
el('div', { class: 'row' }, go, button('Kapat', () => sheet.close(), { class: 'plain' }), forget));

async function during(what, fn) {
  busy = true;
  say(what);
  draw();
  try { await fn(); } catch (e) { say(e.message, true); } finally { busy = false; draw(); }
}
// The voices and what is left are asked for when the panel opens.
async function look() {
  try { ({ voices } = await post('service', { does: 'look' })); } catch (e) { say(e.message, true); }
  const before = voice.value;
  voice.replaceChildren(...voices.map((v) => el('option', { value: v.id, title: v.about, selected: v.id === before }, v.name)));
  draw();
}
function draw() {
  const { key: has, limits, making = 0 } = state.service ?? {};
  [door.hidden, work.hidden] = [!!has, !has];
  connect.disabled = busy;
  if (!limits) return;
  for (const b of tabs) b.setAttribute('aria-pressed', String(b.dataset.kind === kind));
  hint.textContent = KINDS[kind].hint;
  text.placeholder = KINDS[kind].like;
  [spoken.hidden, long.hidden] = [kind !== 'say', kind === 'say'];
  if (kind !== 'say') [seconds.min, seconds.max] = limits[kind];
  letters.textContent = count(text.value);
  goes.textContent = `ElevenLabs’a yalnız bu metin gider, çekimlerinden hiçbir şey gitmez.${rightsOf(kind)}`;
  go.disabled = busy || making > 0 || !plain(text.value) || (kind === 'say' && !voice.value);
  forget.disabled = busy;
}
sheet.append(el('h1', { id: 'soundname' }, 'Ses üret'), door, work, status);
$('#makesound').onclick = () => { dir = state.house.open; if (!busy) say(''); draw(); sheet.showModal(); if (state.service?.key) look(); };
on(['service'], draw);
// It belongs to the folder it was opened in.
on(['house'], () => { if (sheet.open && state.house?.open !== dir) sheet.close(); });

// ---- the question in the talk

export function soundQuestion() {
  const { asking } = state.sound ?? {};
  if (!asking) return null;
  const answer = (yes) => (e) => { for (const b of e.target.parentElement.querySelectorAll('button')) b.disabled = true; act('sound', { id: asking.id, yes }); };
  const what = asking.kind === 'say' ? `“${asking.voice}” sesiyle bir söz` : `${asking.seconds ? `${number(asking.seconds)} saniyelik ` : ''}bir ${asking.kind === 'music' ? 'müzik' : 'ses efekti'}`;
  return el('div', { class: 'claude asks', role: 'group' }, `${talker().name}, ${what} üretmek istiyor:`,
    el('p', { class: 'soundwords' }, asking.text),
    `${count(asking.text)} ElevenLabs’a yalnız bu metin gider ve hesabındaki krediden harcar.${rightsOf(asking.kind)}`,
    el('div', {}, button('Üret', answer(true), { class: 'main' }), button('Hayır', answer(false))));
}
