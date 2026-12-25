// The talk with Claude on the right.
import { $, act, el, post, toast } from './tools.js';
import { on, pieces, state, takeBack } from './store.js';
import { show } from './files.js';
import { signed, talker, whyOf } from './makers.js';
import { onSide, side, turnTo } from './side.js';
import { soundQuestion } from './sounds.js';
import { OVER } from './view.js';
import { player } from './player.js';
import { starting } from '/kurgu/tasks.mjs';
import { choose, marked, named, reveal, toggle } from './timeline.js';

const talk = $('#talk');
const words = $('#words');
let shots = []; // names of the pictures that were pasted and not sent yet
let own = false; // whether something was written in the box by hand since it was emptied by sending
// Then the keys have something to take back in it, also when it is empty.
export const hasOwn = () => own;
const IDEAS = ['Sessizlikleri at', 'Başına bir başlık yaz', 'Videoyu dikey yap, telefona göre', 'Müziği altına koy, konuşurken kısılsın', '/izle', '/döngü 5 tur videoyu baştan sona izle ve iyileştir'];

function trouble(item, last) {
  const again = () => { const mine = state.chat.items.findLast((i) => i.who === 'you'); if (mine) send(mine.text, mine.about, mine.pictures); };
  const retry = last && el('button', { onclick: again }, 'Yeniden gönder');
  const login = item.trouble === 'login' && !item.by && last && el('button', { class: 'main', onclick: () => act('login') }, 'Girişi yenile');
  return el('div', { class: 'claude trouble' }, `${whyOf(item)}\n`, login, item.trouble === 'missing' ? null : retry);
}
// Claude is asked for plain words; should stars come all the same, they are not shown.
export const plain = (text) => text.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').trim();

// What was marked when something was said. A click shows it again: the piece where it lies, or else its file.
function whereIs({ id, src }) {
  if (!state.board) return null;
  const y = src === id ? null : pieces().find((z) => z.id === id && z.src === src);
  if (y) return () => { choose(id); player.seek(y.start ?? y.at); reveal(id); };
  const file = state.board.sources.find((s) => s.id === src);
  return file ? () => show(file) : null;
}
const saidOf = (about = []) => about.length > 0 && el('div', { class: 'of' }, about.map((x) => {
  const go = whereIs(x);
  return el('button', { type: 'button', disabled: !go, title: go ? 'Göster' : 'Artık yok', onclick: () => whereIs(x)?.() }, x.name);
}));
const large = $('#large');
const enlarge = (name) => { $('img', large).src = shotOf(name); large.showModal(); };
large.onclick = () => large.close();
const shotOf = (name) => `/media/pasted/${name}.jpg`;
const shot = (name) => el('button', { type: 'button', class: 'shot', title: 'Büyüt', onclick: () => enlarge(name) }, el('img', { src: shotOf(name), alt: 'Yapıştırdığın resim' }));
const mine = ({ text, about, pictures = [] }, more = '') => el('div', { class: `you${more}` }, ...[text, pictures.length > 0 && el('div', { class: 'shots' }, pictures.map(shot)), saidOf(about)].filter(Boolean));

// What was made, with a way to it. Many at once are one line; the folder opens at the first of them.
const FEW = 3;
function ready(files = []) {
  const go = (what, { name }) => () => act(what, { dir: state.house.open, name });
  const show = (f) => el('button', { type: 'button', onclick: go('showMade', f) }, 'Klasörde göster');
  if (files.length > FEW) return [el('div', { class: 'file' }, el('span', {}, `${files.length} dosya hazır`), show(files[0]))];
  return files.map((f) => el('div', { class: 'file' }, el('span', { title: f.name }, f.name.split(/[\\/]/).at(-1)), el('button', { type: 'button', onclick: go('playMade', f) }, /\.(mp4|mov|webm|mp3|m4a|wav|flac|ogg)$/i.test(f.name) ? 'Oynat' : 'Aç'), show(f)));
}

function bubble(item, i, items) {
  if (item.who === 'you') return mine(item);
  if (item.who === 'loop') return el('small', { class: 'soft' }, item.text);
  if (item.who === 'made') return el('div', { class: 'claude' }, 'Videonun son hali hazır.', ...ready(item.files));
  if (item.trouble) return trouble(item, i === items.length - 1);
  // An answer can be taken back as long as nothing came after it.
  const back = item.mark && item.mark === state.board?.mark && item.to === state.board.version && i === items.findLastIndex((x) => x.mark);
  return el('div', { class: 'claude' }, signed(items, i), plain(item.text) || (item.stopped ? 'Durduruldu.' : 'Tamam.'),
    ...ready(item.files),
    item.stopped && item.text ? el('small', {}, 'Durduruldu.') : null,
    back ? el('small', {}, el('button', { type: 'button', onclick: () => takeBack() }, 'Bunu geri al')) : null);
}

// Neon watches at Google: that takes the word of the user, once for a folder.
function question() {
  const { what } = state.neon?.asking ?? {};
  if (!what) return null;
  const say = (yes) => (e) => { for (const b of e.target.parentElement.querySelectorAll('button')) b.disabled = true; act('neon', { yes }); };
  return el('div', { class: 'claude asks', role: 'group' },
    `${talker().name}, ${what === 'tl' ? 'videonun şu anki halini' : `“${named(what) ?? what}” dosyasını`} Google'ın Neon'una izletmek istiyor. Neon görüntüyü izler, sesi ve tonlamayı duyar.\n\nBunun için küçük bir kopya, sesiyle birlikte Google'a gönderilir ve Google aboneliğinin sınırından harcar. İzin verirsen bu klasördeki öteki videolar için bir daha sorulmaz.\n`,
    el('div', {}, el('button', { type: 'button', class: 'main', onclick: say(true) }, 'İzin ver'), el('button', { type: 'button', onclick: say(false) }, 'Hayır')));
}

// The model that writes down what is said is large, so the user decides whether it is fetched.
const megabytes = (n) => Math.round(n / 1e6);
function modelQuestion() {
  const { asking, share, size } = state.ear ?? {};
  if (share !== null && share !== undefined) return el('div', { class: 'claude asks' }, `Konuşma modeli iniyor: ${megabytes(share * size)} / ${megabytes(size)} MB`);
  if (!asking) return null;
  const say = (yes) => (e) => { for (const b of e.target.parentElement.querySelectorAll('button')) b.disabled = true; act('ear', { yes }); };
  return el('div', { class: 'claude asks', role: 'group' },
    `Konuşmaları yazıya dökmek için bilgisayarına bir dosya indirmem gerekiyor: ${megabytes(size)} MB, yalnız bir kez. Bu, herkese açık konuşma tanıma modeli Whisper; huggingface.co sitesinden gelir.\n\nSonrasında her şey bu bilgisayarda, internetsiz yapılır; videoların hiçbir yere gitmez.`,
    el('div', {}, el('button', { type: 'button', class: 'main', onclick: say(true) }, 'İndir'), el('button', { type: 'button', onclick: say(false) }, 'Şimdi değil')));
}

// What works on by itself: how far it is, and the way to end it. The button below cuts it short at once.
const clock = (ms) => new Date(ms).toLocaleTimeString('tr', { hour: '2-digit', minute: '2-digit' });
function looping() {
  const { loop } = state.chat ?? {};
  if (!loop) return null;
  const [far, end] = [`Döngü: ${loop.turn}. tur${loop.turns ? ` / ${loop.turns}` : ''}`, loop.timed ? ` (en geç ${clock(loop.until)})` : ''];
  const say = loop.ending ? `${far}. Bu tur bitince duracak.` : loop.wait ? `Döngü bekliyor, ${clock(loop.wait)} gibi sürecek${end}` : `${far}${end}`;
  return el('div', { class: 'claude looping' }, el('div', { class: 'doing' }, say), loop.ending ? null : el('div', {}, el('button', { type: 'button', onclick: () => act('say', { text: '/dur' }) }, 'Döngüyü bitir')));
}

const live = el('div', { class: 'claude' });
function draw() {
  const { items = [], waiting = [], busy = false } = state.chat ?? {};
  const low = talk.scrollHeight - talk.scrollTop - talk.clientHeight < 60;
  talk.replaceChildren(...items.map(bubble), ...(busy ? [live] : []), ...[looping(), question(), modelQuestion(), soundQuestion()].filter(Boolean), ...waiting.map((w) => mine(w, ' waiting')),
    ...(items.length ? [] : [el('div', { class: 'ideas' }, 'Ne istediğini kendi sözlerinle yaz. Mesela:', IDEAS.map((t) => el('button', { type: 'button', onclick: () => { words.value = t; grow(); words.focus(); } }, t)))]));
  if (low || busy) talk.scrollTop = talk.scrollHeight;
  buttons();
}
function grown() {
  if (!state.live) return;
  const low = talk.scrollHeight - talk.scrollTop - talk.clientHeight < 60;
  const { text, doing } = state.live;
  live.replaceChildren(...[plain(text) || null, doing ? el('div', { class: 'doing' }, doing) : null].filter(Boolean));
  if (low) talk.scrollTop = talk.scrollHeight;
}
let mark;
// Nothing that was written is lost: what is still in the box waits there while another project is open,
// and what was waiting for its turn when the talk came to a halt comes back into the box.
const typed = new Map(); // by project: { text, shots, returned, back }
let [folder, returned, back] = [null, '', []]; // returned, back: what of the words and pictures is in the box already
const putBack = (text) => { words.value = [text, words.value].filter(Boolean).join('\n'); grow(); };
on(['chat', 'house'], () => {
  const { open = null } = state.house ?? {};
  if (open !== folder) {
    if (folder) typed.set(folder, { text: words.value, shots, returned, back });
    folder = open;
    ({ text: words.value, shots, returned, back } = typed.get(open) ?? { text: '', shots: [], returned: '', back: [] });
    own = false;
    laid();
    grow();
  }
  const { draft = '', drafted = [] } = state.chat ?? {};
  if (drafted.some((name) => !back.includes(name))) { shots = [...new Set([...drafted.filter((name) => !back.includes(name)), ...shots])]; laid(); }
  back = drafted;
  if (draft && draft !== returned) putBack(draft.startsWith(returned) ? draft.slice(returned.length).trim() : draft);
  returned = draft;
});
on(['chat', 'neon', 'ear', 'sound'], draw);
on(['service'], () => { if (state.sound?.asking) draw(); }); // it says how much is left
on(['neon'], () => { $('#neon').hidden = !state.neon?.allowed; if (state.neon?.asking) talk.scrollTop = talk.scrollHeight; });
$('#neon').onclick = async () => { await act('neon', { yes: false }); toast('Neon artık bir şey izlemez. Gerekirse sana yeniden sorulur.'); };
// While something else is shown on the right, a dot tells that Claude is at work or has answered.
let count = null;
function news() {
  const { items = [], busy = false } = state.chat ?? {};
  const [tab, open] = [$('#chat-tab'), side() === 'chat'];
  if (open || count === null || items.length < count) count = items.length;
  const asks = !!(state.neon?.asking || state.ear?.asking || state.sound?.asking); // it waits for the user
  tab.classList.toggle('busy', !open && busy && !asks);
  tab.classList.toggle('news', !open && (asks || (!busy && items.length > count)));
}
on(['chat', 'neon', 'ear', 'sound'], news);
on(['house'], () => { count = null; });
onSide(() => { news(); if (side() === 'chat') { grow(); talk.scrollTop = talk.scrollHeight; } });
on(['board'], () => { if (state.board?.mark !== mark) { mark = state.board?.mark; draw(); } });
on(['live', 'chat'], grown);
// What was said last stays in sight when the window gets smaller.
let high = 0;
new ResizeObserver(() => { if (talk.scrollHeight - talk.scrollTop - high < 60) talk.scrollTop = talk.scrollHeight; high = talk.clientHeight; }).observe(talk);

function buttons() {
  const stop = state.chat?.busy && !words.value.trim() && !shots.length;
  $('#send').classList.toggle('stop', !!stop);
  $('#send').setAttribute('aria-label', stop ? 'Durdur' : 'Gönder');
  $('#send').title = stop ? 'Durdur' : '';
  $('#send').disabled = !stop && !words.value.trim() && !shots.length;
  $('#fresh').disabled = !!state.chat?.busy || !state.chat?.items.length;
}
// What can be said with a slash, as long as nothing else stands in the box. Tab takes the first.
const take = ({ name }) => { words.value = `/${name} `; own = true; grow(); words.focus(); };
function offer() {
  const list = starting(words.value);
  $('#orders').hidden = !list.length;
  $('#orders').replaceChildren(...list.map((c, i) => el('button', { type: 'button', class: i ? '' : 'first', onclick: () => take(c) }, el('b', {}, `/${c.name}`), el('small', {}, c.what))));
}
function grow() {
  offer();
  words.style.height = 'auto';
  words.style.height = words.scrollHeight ? `${words.scrollHeight}px` : ''; // nothing while the page is hidden
  buttons();
}
const these = () => marked().map((id) => ({ id, name: named(id) })).filter((x) => x.name);
async function send(text, selected = these(), pictures = []) {
  try { await post('say', { text, where: { at: player.frame, selected }, pictures }); } catch (e) { toast(e.message); putBack(text); shots = [...new Set([...pictures, ...shots])]; laid(); }
}

// Pictures that were pasted wait beside the words until they are sent.
const [MANY, WIDE] = [5, 1568]; // more points Claude does not take in
function laid() {
  $('#shots').hidden = !shots.length;
  $('#shots').replaceChildren(...shots.map((name) => el('span', {}, shot(name), el('button', { type: 'button', class: 'plain', 'aria-label': 'Resmi çıkar', title: 'Çıkar', onclick: () => { shots = shots.filter((x) => x !== name); laid(); words.focus(); } }, '×'))));
  buttons();
}
const inLetters = (blob) => new Promise((done, no) => { const r = new FileReader(); r.onload = () => done(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = no; r.readAsDataURL(blob); });
async function paste(file) {
  const dir = state.house.open;
  try {
    const picture = await createImageBitmap(file).catch(() => { throw new Error('Bu resim okunamadı.'); });
    const k = Math.min(1, WIDE / Math.max(picture.width, picture.height));
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(picture.width * k)), height: Math.max(1, Math.round(picture.height * k)) });
    const pen = canvas.getContext('2d');
    pen.fillStyle = '#fff'; // behind what is clear
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const view = await new Promise((r) => { canvas.toBlob(r, 'image/jpeg', 0.9); });
    const { name } = await post('paste', { dir, data: await inLetters(file), view: await inLetters(view) });
    if (state.house.open !== dir) return;
    if (!shots.includes(name)) shots = [...shots, name];
    if (shots.length > MANY) { shots = shots.slice(0, MANY); toast(`Bir mesajla en çok ${MANY} resim gider.`); }
    laid();
  } catch (e) { toast(e.message); }
}
addEventListener('paste', async (e) => {
  const files = [...(e.clipboardData?.files ?? [])];
  if (!files.length || !state.board || state.house?.wish || OVER.includes(document.body.dataset.view)) return;
  // Cells of a table come as words and as a picture of them.
  if (e.target.closest?.('textarea, input') && e.clipboardData.getData('text/plain').trim()) return;
  e.preventDefault();
  const pictures = files.filter((f) => /^image\/(png|jpeg|webp)$/.test(f.type));
  if (!pictures.length) { toast('Buraya yalnız resim yapıştırabilirsin. Video eklemek için dosyayı pencereye sürükle.'); return; }
  if (side() !== 'chat') turnTo('chat');
  words.focus();
  for (const f of pictures) await paste(f);
});
words.oninput = () => { own = true; grow(); };
words.onkeydown = (e) => {
  const [first] = starting(words.value);
  if (first && e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); take(first); return; }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#ask').requestSubmit(); }
};
$('#ask').onsubmit = (e) => {
  e.preventDefault();
  const text = words.value.trim();
  const pictures = shots.slice(0, MANY);
  if (!text && !pictures.length) { if (state.chat?.busy) act('stop'); return; }
  words.value = '';
  own = false;
  shots = shots.slice(MANY);
  if (shots.length) toast(`Bir mesajla en çok ${MANY} resim gider. Kalanlar kutuda duruyor.`);
  laid();
  grow();
  send(text, these(), pictures);
};
// It cannot be brought back, so it takes a second click.
let sure = null;
$('#fresh').onclick = () => {
  const calm = () => { clearTimeout(sure); sure = null; $('#fresh').textContent = 'Yeni yazışma'; };
  if (sure) { calm(); act('newChat', { pictures: shots }); return; }
  $('#fresh').textContent = 'Silinsin mi?';
  sure = setTimeout(calm, 3000);
};

// Puts the beginning of a sentence into the box, for the user to go on with. What stands there already stays.
export function begin(text) {
  if (side() !== 'chat') turnTo('chat');
  if (!words.value.trim()) { words.value = text; own = true; }
  grow();
  words.focus();
  words.setSelectionRange(words.value.length, words.value.length);
}

export function about() {
  const list = these();
  const off = (say, onclick) => el('button', { type: 'button', class: 'plain', 'aria-label': say, onclick }, '×');
  $('#about').hidden = !list.length;
  $('#about').classList.toggle('many', list.length > 1);
  $('#about').replaceChildren(...(list.length < 2
    ? [el('span', {}, `Seçili: ${list[0]?.name}`), off('Seçimi bırak', () => { player.back(); choose(null); })]
    : [el('span', {}, `Seçili ${list.length}:`), ...list.map(({ id, name }) => el('b', { title: name }, el('span', {}, name), off(`${name}: seçimi bırak`, () => toggle(id))))]));
}

