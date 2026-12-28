// Posting a film: to which accounts, with which words, and when. The same sheet shows a post that is in the calendar already.
import { $, act, address, button, el, length, post, shapeOf, toast, twice } from './tools.js';
import { on, state } from './store.js';
import { maker } from './makers.js';
import { showIdea } from './studio.js';
import { CONNECT, connectAccount } from './signin.js';

const sheet = $('#share');
export const PLACE = { instagram: 'Instagram', facebook: 'Facebook', youtube: 'YouTube', linkedin: 'LinkedIn', tiktok: 'TikTok' };
export const ORDER = Object.keys(PLACE);
export const calendar = (what, more = {}) => post('calendar', { does: what, ...more });
const two = (n) => String(n).padStart(2, '0');
const forInput = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`; };
export const when = (ms) => new Date(ms).toLocaleString('tr', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const hour = (ms) => new Date(ms).toLocaleTimeString('tr', { hour: '2-digit', minute: '2-digit' });
// The same folder may be written in more than one way.
const plainly = (root) => String(root ?? '').replace(/[\\/]+/g, '\\').replace(/\\$/, '').toLowerCase();
export const isHere = (root) => !!state.house?.root && plainly(root) === plainly(state.house.root);
export const accountsNow = () => [...(state.calendar?.accounts ?? [])].sort((a, b) => ORDER.indexOf(a.platform) - ORDER.indexOf(b.platform));

// The accounts are taken over by a press of the user on a button, never by itself.
export async function takeAccounts(e) {
  const b = e?.currentTarget;
  if (b) b.disabled = true;
  try {
    const { fresh, renewed, none } = await calendar('takeAccounts');
    if (!none) toast(fresh + renewed ? [fresh && `${fresh} hesap alındı.`, renewed && `${renewed} hesap yenilendi.`].filter(Boolean).join(' ') : 'Panelde bağlı bir hesap yok.');
  } catch (err) { toast(err.message); }
  if (b) b.disabled = false;
}
export const TAKE = 'Panelden al';

// ---- what a post is about to do or has done, in words

const SENT = {
  waiting: (s) => (s.again ? `Olmadı, ${hour(s.again)} gibi yeniden denenecek` : 'Saatini bekliyor'), sending: () => 'Gönderiliyor', planned: (s) => (s.undo ? 'Oradan geri alınıyor' : s.back ? 'Sen oradan silmezsen saatinde yayınlanır' : 'Orada bekliyor, saatinde yayınlanacak'),
  posted: () => 'Paylaşıldı', draft: (s) => (s.platform === 'youtube' ? 'YouTube’da duruyor ama gizli' : 'Telefonunda TikTok’ta taslak olarak duruyor, oradan yayınla'), failed: () => 'Paylaşılamadı', unclear: () => 'Gitti mi, belli değil', missed: () => 'Saatinde paylaşılamadı',
};
const RANK = ['failed', 'unclear', 'missed', 'sending', 'waiting', 'planned', 'draft', 'posted'];
export function phaseOf(p) {
  if (p.phase === 'making') return p.why ?? (p.idea ? 'Film yapılıyor' : 'Fikir aranıyor');
  if (p.phase === 'asks') return p.late ? 'Onayını bekliyor, saati geçti' : 'Onayını bekliyor';
  if (p.phase === 'skipped') return p.why ?? 'Bu sefer geçildi';
  if (p.phase === 'nofilm') return 'Film yapılamadı';
  const [worst] = [...p.sends].sort((a, b) => RANK.indexOf(a.state) - RANK.indexOf(b.state));
  return worst ? SENT[worst.state](worst) : '';
}
const TROUBLE = ['failed', 'unclear', 'missed'];
// Whether the user has to do something about it.
export const needsYou = (p) => p.phase === 'asks' || (p.phase === 'nofilm' && p.at > Date.now()) || p.sends.some((s) => s.back || TROUBLE.includes(s.state));

// ---- the sheet

// What it shows: { id, root, idea, film, name }. had: how that was when it was drawn; marks: how the files were; form: which accounts the
// form is for, if there is one; touched: the user has written or chosen something in it.
let open = null;
const films = () => (isHere(open?.root) ? state.studio?.films ?? [] : []);
const bare = (f) => f.title.replace(/[ _-]*(dikey|dik|yatay|kare|9x16|16x9|1x1)$/i, '');
const known = (name) => films().find((f) => f.name === name);
// The files that show the same film in another shape come first, then what else lies in its folder.
function kin(name) {
  const f = known(name);
  if (!f) return [];
  const rest = films().filter((x) => x !== f && x.folder === f.folder && f.folder);
  return [f, ...rest.filter((x) => bare(x) === bare(f)), ...rest.filter((x) => bare(x) !== bare(f))];
}
function suits(account, name) {
  const f = known(name);
  if (!f) return name;
  const same = kin(name).filter((x) => bare(x) === bare(f));
  const is = (shape) => same.find((x) => shapeOf(x) === shape)?.name;
  return is(account.wide ? 'yatay' : 'dikey') ?? is('kare') ?? name;
}
const REMARK = {
  tiktok: 'TikTok videoyu taslak olarak alır, metni almaz. Bildirim telefonuna gelir; metni oraya sen yapıştırıp yayınlarsın.',
  youtube: 'İleri bir saat seçersen YouTube’a gizli olarak önceden yüklenir, saatinde açılır. Vazgeçersen YouTube Studio’dan silmen gerekir.',
};

const rows = () => [...sheet.querySelectorAll('.accounts li')];
const chosen = () => Object.fromEntries(rows().filter((r) => $('input', r).checked).map((r) => [r.dataset.account, $('select', r)?.value ?? r.dataset.file]));
const words = () => ({ title: $('#sharetitle', sheet)?.value ?? '', text: $('#sharetext', sheet)?.value ?? '' });
function timeChosen() {
  if (!$('#later', sheet)?.checked) return null;
  const at = new Date($('#shareat', sheet).value).getTime();
  return Number.isFinite(at) ? at : undefined;
}

// What the places say to it, while it is being filled in.
let asked = 0;
let soon;
function look() {
  clearTimeout(soon);
  soon = setTimeout(async () => {
    const n = ++asked;
    const sends = chosen();
    let wrong = {};
    if (Object.keys(sends).length) { try { wrong = await calendar('check', { root: open.root, sends, ...words() }); } catch (e) { wrong = { all: [e.message] }; } }
    if (n !== asked || !sheet.open) return;
    // Nothing is wrong with words that are not written yet.
    for (const r of rows().filter((x) => $('.bad', x))) { const p = $('.bad', r); p.textContent = (wrong[r.dataset.account] ?? wrong.all ?? []).join(' '); p.hidden = !p.textContent; }
  }, 350);
}
function follow() {
  const ids = Object.keys(chosen());
  const has = (platform) => ids.some((id) => accountsNow().find((a) => a.id === id)?.platform === platform);
  $('.title', sheet).hidden = !has('youtube');
  const list = Object.keys(REMARK).filter(has).map((k) => REMARK[k]);
  $('.remarks', sheet).replaceChildren(...list.map((t) => el('p', {}, t)));
  const later = $('#later', sheet).checked;
  $('.date', sheet).hidden = !later;
  // The button says what a press on it does.
  const main = $('.foot [data-now]', sheet);
  if (main) main.textContent = later ? main.dataset.later : main.id === 'shareit' && ids.length > 1 ? `${ids.length} hesapta şimdi paylaş` : main.dataset.now;
  look();
}

function accountRows(sends, p) {
  const list = accountsNow();
  if (!list.length) return [el('p', {}, 'Daha hesap yok. Paylaşmak için önce bir hesap bağla.'), button(CONNECT, () => connectAccount(), { class: 'main' })];
  return [el('ul', { class: 'accounts' }, list.map((a) => {
    const file = sends[a.id] ?? suits(a, open.name);
    const choice = kin(open.name);
    // What is there already does not go there again.
    const there = p?.sends.find((s) => s.account === a.id && (s.fixed || ['posted', 'draft', 'unclear', 'sending'].includes(s.state)));
    if (there) return el('li', { 'data-account': a.id }, el('label', {}, el('input', { type: 'checkbox', disabled: true }), el('b', {}, PLACE[a.platform]), el('span', {}, a.name)), el('p', { class: 'soft' }, there.fixed ? 'Orada duruyor. Burada değiştirdiğin ona geçmez.' : SENT[there.state](there)));
    return el('li', { 'data-account': a.id, 'data-file': file },
      el('label', {}, el('input', { type: 'checkbox', checked: Object.hasOwn(sends, a.id), onchange: follow }), el('b', {}, PLACE[a.platform]), el('span', {}, a.name)),
      choice.length > 1 && el('select', { 'aria-label': `${PLACE[a.platform]} için dosya`, onchange: follow }, choice.map((f) => el('option', { value: f.name, selected: f.name === file }, `${shapeOf(f)}, ${length(f.seconds)}: ${f.title}`))),
      el('p', { class: 'bad', hidden: true }));
  }))];
}
function form({ sends, title, text, at }, p) {
  const claude = button(`Metni ${maker().name} yazsın`, async () => {
    const accounts = Object.keys(chosen());
    const mine = open;
    // What the user wrote meanwhile would be lost.
    const boxes = [$('#sharetitle', sheet), $('#sharetext', sheet)];
    for (const b of boxes) b.readOnly = true;
    claude.disabled = true;
    claude.textContent = 'Yazıyor…';
    try {
      const said = await calendar('words', { root: open.root, name: open.name, idea: open.idea ?? undefined, accounts, wish: $('#sharewish', sheet).value });
      if (open === mine && boxes[1].isConnected) { [boxes[0].value, boxes[1].value] = [said.title, said.text]; open.touched = true; follow(); }
    } catch (e) { toast(e.message); }
    for (const b of boxes) b.readOnly = false;
    claude.disabled = false;
    claude.textContent = `Metni ${maker().name} yazsın`;
  }, { id: 'claudewrites' });
  const later = at !== null && at !== undefined && at > Date.now();
  return [
    el('fieldset', { class: 'who' }, el('legend', {}, 'Hesaplar'), accountRows(sends, p)),
    el('label', { class: 'title', hidden: true }, 'Başlık (YouTube için)', el('input', { id: 'sharetitle', maxlength: 100, value: title, oninput: look })),
    el('label', {}, 'Metin', Object.assign(el('textarea', { id: 'sharetext', rows: 7, oninput: look, placeholder: 'Videonun altında çıkacak yazı ve etiketler' }), { value: text })),
    isHere(open.root) && el('div', { class: 'row write' }, claude, el('input', { id: 'sharewish', maxlength: 500, placeholder: 'Nasıl olsun? Mesela: daha kısa, sonunda telefon', 'aria-label': 'Metin nasıl olsun?' })),
    el('fieldset', { class: 'time' }, el('legend', {}, 'Ne zaman'),
      el('label', {}, el('input', { type: 'radio', name: 'when', id: 'atonce', checked: !later, onchange: follow }), 'Şimdi'),
      el('label', {}, el('input', { type: 'radio', name: 'when', id: 'later', checked: later, onchange: follow }), 'İleri bir gün'),
      el('label', { class: 'date', hidden: !later }, el('input', { type: 'datetime-local', id: 'shareat', 'aria-label': 'Gün ve saat', value: forInput(later ? at : Math.ceil((Date.now() + 3_600_000) / 3_600_000) * 3_600_000) }))),
    el('div', { class: 'remarks' }),
  ];
}

// Does what a button says and closes the sheet; what goes wrong is shown and the sheet stays.
async function does(what, more, said) {
  const mine = open;
  const all = [...sheet.querySelectorAll('.foot button')];
  for (const b of all) b.disabled = true;
  try {
    const { stays } = await calendar(what, more);
    if (stays?.length) toast(`${stays.join(' ve ')} bu videoyu geri vermiyor. Oradan sen sil, yoksa saatinde yayınlanır.`);
    else { if (open === mine) sheet.close(); if (said) toast(said); }
  } catch (e) { toast(e.message); }
  for (const b of all) b.disabled = false;
}
// How the files are that the user has before them: only to these do they agree.
const marksOf = (names) => Object.fromEntries(names.filter((n) => open.marks[n]).map((n) => [n, open.marks[n]]));
function whole() {
  const at = timeChosen();
  if (at === undefined) { toast('Hangi gün, saat kaçta? Bir zaman seç.'); $('#shareat', sheet).focus(); return null; }
  if (!Object.keys(chosen()).length) { toast('En az bir hesap seç.'); return null; }
  return { sends: chosen(), ...words(), at, marks: marksOf(Object.values(chosen())) };
}
const save = (what, more, then = 'Takvime kondu') => { const x = whole(); if (x) does(what, { ...more, ...x }, x.at === null ? 'Gönderiliyor. Nasıl gittiğini Takvim’de görürsün.' : `${then}: ${when(x.at)}`); };

const folderName = (root) => root.replace(/[\\/]+$/, '').split(/[\\/]/).at(-1);
const copy = (text) => navigator.clipboard.writeText(text).then(() => toast('Metin kopyalandı.'), () => toast('Kopyalanamadı. Metni seçip Ctrl+C’ye bas.'));
function status(p) {
  const who = (s) => [el('b', {}, PLACE[s.platform]), ` ${s.who ?? 'artık burada olmayan bir hesap'}: `];
  // Before the yes nothing waits for its hour; only what has come of it otherwise is said.
  const told = p.sends.filter((s) => p.phase === 'set' || s.state !== 'waiting');
  return [
    p.why && el('p', { class: 'bad' }, p.why),
    told.length ? el('ul', { class: 'sent' }, told.map((s) => el('li', { class: s.state }, el('p', {}, who(s), SENT[s.state](s)), s.why && el('p', { class: 'bad' }, s.why),
      s.url && button('Sayfada gör', () => calendar('see', { id: p.id, account: s.account }).catch((e) => toast(e.message))),
      s.fixed && button('Orada sildim', () => does('gone', { id: p.id, account: s.account }, `Tamam, ${PLACE[s.platform]} tarafında artık yok.`)),
      s.state === 'draft' && s.platform === 'tiktok' && p.text && button('Metni kopyala', () => copy(p.text)),
      s.state === 'unclear' && [button('Sayfamda var', () => does('settled', { id: p.id, account: s.account, went: true })), button('Yok, yeniden gönder', () => does('settled', { id: p.id, account: s.account, went: false }))]))) : null,
  ];
}
const CHANGEABLE = ['waiting', 'planned', 'failed', 'missed'];
const isGoing = (p) => p.sends.some((s) => s.state === 'sending');
const canChange = (p) => !!open.name && !isGoing(p) && (p.phase === 'asks' || (p.phase === 'set' && p.sends.some((s) => CHANGEABLE.includes(s.state) && !s.fixed)));
// The button that means it. What it says depends on the time that is chosen; see follow.
const main = (id, now, later, press) => button(now, press, { id, class: 'main', 'data-now': now, 'data-later': later });
function foot(p) {
  const shut = button(p ? 'Kapat' : 'Vazgeç', () => sheet.close());
  if (!p) return [accountsNow().length ? main('shareit', 'Şimdi paylaş', 'Takvime koy', () => save('share', { root: open.root, idea: open.idea, film: open.film })) : null, shut];
  const { id } = p;
  const idea = p.idea && isHere(p.root) && state.studio?.ideas.some((i) => i.id === p.idea);
  const edits = idea && button(p.phase === 'making' ? 'Stüdyoda gör' : 'Filmi değiştir', () => { sheet.close(); showIdea(p.idea, { wish: p.phase !== 'making' }); });
  const other = p.at > Date.now() && state.calendar.rules.some((r) => r.id === p.rule) && button('Başka film yap', () => does('another', { id }, 'Yeni bir fikir aranacak.'));
  const no = twice(p.rule ? 'Bu seferi geç' : 'Paylaşmaktan vazgeç', 'Emin misin?', () => does('withdraw', { id }));
  if (p.phase === 'asks') return [canChange(p) && main('approvepost', 'Onayla, şimdi paylaş', 'Onayla', () => save('approve', { id }, 'Onaylandı')), edits, other, no, shut];
  if (p.phase === 'making') return [edits, no, shut];
  if (['skipped', 'nofilm'].includes(p.phase)) return [other, shut];
  return canChange(p) ? [main('savepost', 'Şimdi paylaş', 'Kaydet', () => save('share', { id })), no, shut] : [shut];
}

const postNow = () => state.calendar?.posts.find((p) => p.id === open?.id);
const nameOf = (p) => p.sends[0]?.name ?? films().find((f) => f.idea && f.idea === p.idea)?.name ?? null;
const stand = (p) => JSON.stringify([p?.phase, p?.why, p?.sends, p?.film, known(open.name)?.mark, accountsNow().map((a) => a.id), state.house?.root, state.calendar?.rules.some((r) => r.id === p?.rule)]);
const put = (query, ...children) => $(query, sheet).replaceChildren(...children.flat(3).filter(Boolean));
// Each part anew where something is different. What the user has written or chosen stays as it is, and a film that plays goes on.
function draw() {
  const p = open.id ? postNow() : null;
  open.had = stand(p);
  open.marks = Object.fromEntries([...(p?.sends ?? []), ...films()].map((x) => [x.name, x.mark]));
  if (!$('.body', sheet)) sheet.replaceChildren(el('header', {}), el('div', { class: 'body' }, el('div', { class: 'seen' }), el('div', { class: 'form' }, el('div', { class: 'status' }), el('div', { class: 'fields', oninput: () => { open.touched = true; } }))), el('div', { class: 'foot row' }));
  put('header', el('h1', { id: 'sharename' }, open.film || 'Film'), p && el('p', { class: 'soft' }, `${when(p.at)}. ${phaseOf(p)}.`));
  const film = known(open.name);
  const seen = JSON.stringify([film?.name, film?.mark, p?.phase === 'making', p && isHere(p.root)]);
  if (open.seen !== seen) put('.seen', film ? el('video', { src: address('made', film), controls: true, playsinline: true, preload: 'metadata' }) : el('p', { class: 'soft' }, p?.phase === 'making' ? 'Film hazır olunca burada izlersin.' : p && !isHere(p.root) ? [`Bu film “${folderName(p.root)}” klasöründe.`, button('O klasörü aç', () => { sheet.close(); act('open', { dir: p.root }); })] : 'Filmin dosyası burada görünmüyor.'));
  open.seen = seen;
  put('.status', p && status(p));
  put('.foot', foot(p));
  const change = !p || canChange(p);
  const accounts = JSON.stringify([accountsNow().map((a) => a.id), p?.sends.map((s) => [s.account, s.state, s.fixed])]);
  if (open.touched && open.form && (change || isGoing(p))) {
    if (open.form !== accounts) put('.who', el('legend', {}, 'Hesaplar'), accountRows(chosen(), p));
    open.form = accounts;
  } else {
    put('.fields', change ? form({ sends: p ? Object.fromEntries(p.sends.filter((s) => CHANGEABLE.includes(s.state) && !s.fixed).map((s) => [s.account, s.name])) : open.sends, title: p?.title ?? '', text: p?.text ?? '', at: p?.at ?? null }, p) : p.text && p.phase !== 'making' ? el('p', { class: 'said' }, p.text) : null);
    Object.assign(open, { form: change ? accounts : null, touched: false });
  }
  if (open.form) follow();
}
function show(what) {
  open = what;
  draw();
  if (!sheet.open) sheet.showModal();
}
// A film that is not in the calendar yet. name: its file below Bitenler.
export function shareFilm(name) {
  open = { root: state.house.root, name };
  const f = known(name);
  if (!f) { open = null; toast('Bu dosya artık yerinde değil.'); return; }
  show({ id: null, root: state.house.root, idea: f.idea ?? null, film: state.studio.ideas.find((i) => i.id === f.idea)?.title ?? bare(f), name, sends: {} });
}
export function showPost(id) {
  const p = state.calendar.posts.find((x) => x.id === id);
  if (!p) return;
  open = { id, root: p.root, idea: p.idea, film: p.film || 'Kuralın filmi' };
  show({ ...open, name: nameOf(p) });
}
// Escape is quickly pressed; what was written is gone with it.
sheet.oncancel = (e) => {
  if (!open?.touched || open.warned) return;
  e.preventDefault();
  open.warned = true;
  toast('Yazdıkların kaydedilmedi. Yine de kapatmak için bir daha Escape’e bas.');
};
sheet.onclose = () => { open = null; asked++; sheet.replaceChildren(); };
on(['calendar', 'studio', 'house'], () => {
  if (!open || !sheet.open) return;
  const p = open.id ? postNow() : null;
  if (open.id && !p) { sheet.close(); return; }
  if (p) Object.assign(open, { film: p.film || open.film, name: nameOf(p) ?? open.name, idea: p.idea });
  if (stand(p) !== open.had) draw();
});
