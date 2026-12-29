// The studio: ideas on the left, the concept or the finished films in the middle, the talk about them on the right, and what is
// being made below.
import { $, act, address, button, drawn, el, popup, post, redraw, toast } from './tools.js';
import { on, state } from './store.js';
import { player } from './player.js';
import { plain } from './chat.js';
import { maker, signed, talker, whyOf } from './makers.js';
import { openDrawer } from './drawer.js';
import { drawFilms, playFilm } from './outputs.js';
import { shareFilm } from './share.js';
import { onTurn, turn, viewNow } from './view.js';

const does = (what, more = {}) => act('studio', { root: state.house.root, does: what, ...more });
const SHAPES = { '16:9': 'Yatay', '9:16': 'Dikey', '1:1': 'Kare', '4:5': 'Dikey 4:5' };
// A post is one picture or several to swipe through; everything else is a film.
const isPost = (i) => i?.kind === 'post';
const sizeOf = (i, unit) => (isPost(i) ? [`Post`, i.scenes.length && `${i.scenes.length} görsel`].filter(Boolean).join(', ') : `${i.seconds} ${unit}`);
const time = (ms) => new Date(ms).toLocaleTimeString('tr', { hour: '2-digit', minute: '2-digit' });
const day = (at) => { const d = new Date(at); return d.toDateString() === new Date().toDateString() ? time(d) : d.toLocaleString('tr', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }); };
let chosen = null; // the id of an idea, or 'films'
let picked = false; // by hand; else it follows what is being made

// ---- which side of the program is shown

const inStudio = () => viewNow() === 'studio';
onTurn((to) => {
  if (to !== 'edit') { player.pause(); if (state.house?.root) does('films'); }
  draw();
});
// Shows an idea; wish: ready to write what is to be another in its film.
export function showIdea(id, { wish = false } = {}) { [chosen, picked] = [id, true]; turn('studio'); if (wish) $('#wish textarea')?.focus(); }
$('#leavefilm').onclick = () => act('open', { dir: state.house.root });
let [root, film] = [null, null];
on(['house'], () => {
  const { open, root: next = null, film: { id } = { id: null } } = { ...state.house, film: state.house?.film ?? undefined };
  $('#leavefilm').hidden = !id;
  const other = next !== root;
  if (other) { [root, film, chosen, picked] = [next, id, null, false]; drawn.clear(); }
  // A film that is opened is on the timeline; who leaves it comes from here.
  if (id !== film) { film = id; turn(id ? 'edit' : 'studio'); } else if (other && open && next && viewNow() !== 'edit') does('films');
  if (!open || !next) turn('edit');
});

// ---- the ideas

const choose = (id) => { [chosen, picked] = [id, true]; draw(); };
const ideaOf = (id) => state.studio?.ideas.find((i) => i.id === id);
const isMade = (i) => state.studio.run?.id === i.id;
const GROUPS = [
  ['Yapılıyor', (i) => i.state === 'making'], ['Sırada', (i) => i.state === 'approved'], ['Fikirler', (i) => i.state === 'new'],
  ['Yapılamadı', (i) => i.state === 'failed'], ['Yapılan filmler', (i) => i.state === 'done' && !isPost(i)], ['Yapılan postlar', (i) => i.state === 'done' && isPost(i)], ['Kenara atılanlar', (i) => i.state === 'dropped'],
];
let away = false; // whether those that were dropped are shown
function list() {
  const { ideas, order, known, talk, films } = state.studio;
  const at = (i) => order.indexOf(i.id);
  const row = (i) => el('li', {}, el('button', { type: 'button', class: chosen === i.id ? 'on' : '', 'data-idea': i.id, onclick: () => choose(i.id) },
    el('b', {}, i.title), el('small', {}, [i.style, sizeOf(i, 'sn'), i.by === 'loop' && 'döngüden'].filter(Boolean).join(' · '))));
  redraw('#ideas', [ideas.map((i) => [i.id, i.title, i.style, sizeOf(i, 'sn'), i.state, i.by]), order, known, chosen, away, talk.busy, films?.length], () => [
    el('button', { type: 'button', id: 'outputs', class: chosen === 'films' ? 'on' : '', onclick: () => choose('films') }, 'Çıktılar', films ? el('small', {}, String(films.length)) : null),
    el('div', { class: 'known' },
      el('p', {}, !known.files ? 'Bu klasörde daha video yok. Önce “Çizelge” ekranından dosyalarını ekle.' : `${known.files} çekim burada. ${!known.fresh.length ? 'Yapay zekâ hepsini izledi.' : known.noted ? `Yapay zekâ ${known.noted} tanesini izledi, ${talk.busy ? 'kalanını izliyor.' : 'kalanını fikir ararken izleyecek.'}` : 'Yapay zekâ daha hiçbirini izlemedi; fikir ararken izleyecek.'}`),
      button(known.fresh.length ? 'Çekimleri tanı, fikir üret' : 'Yeni fikir üret', () => withWay(() => does('think')), { id: 'think', class: ideas.length ? '' : 'main', disabled: !known.files || talk.busy }),
      button('Post fikri üret', () => withWay(() => does('think', { kind: 'post' })), { id: 'thinkpost', disabled: talk.busy, title: 'Tek görsel ya da kaydırmalı post: görselleri kendisi çizer. Çekim gerekmez' })),
    ...GROUPS.flatMap(([name, is], k) => {
      const mine = ideas.filter(is).sort((a, b) => (k < 2 ? at(a) - at(b) : b.at.localeCompare(a.at) || 0));
      if (!mine.length) return [];
      if (k === GROUPS.length - 1) return [el('h3', {}, button(`${name} (${mine.length})`, () => { away = !away; draw(); }, { class: 'plain', 'aria-expanded': String(away) })), away && el('ul', {}, mine.map(row))];
      return [el('h3', {}, name), el('ul', {}, mine.map(row))];
    }),
  ]);
}

// ---- the concept

const STEPS = [['make', 'Kurguluyor'], ['scenes', 'Sahneleri tek tek çiziyor'], ['draw', 'Sahneleri aynı anda çiziyorlar'], ['join', 'Sahneleri birleştiriyor'], ['change', 'İstediğini değiştiriyor'], ['critic', 'Başka bir göz ilk kez izliyor'], ['mend', 'Bulduğu kusurları düzeltiyor'], ['raise', 'Daha iyisini deniyor'], ['weigh', 'İki hali karşılaştırıyor'], ['render', 'Dosyaları hazırlıyor']];
// The same steps of a post, in its own words.
const POST_STEPS = [['make', 'Çiziyor'], ['change', 'İstediğini değiştiriyor'], ['critic', 'Başka bir göz telefonda ilk kez görüyor'], ['mend', 'Bulduğu kusurları düzeltiyor'], ['render', 'Görselleri hazırlıyor']];
const STEP = { think: 'Yeni fikir arıyor', done: 'Bitti', ...Object.fromEntries(STEPS) };
const wishes = new Map(); // where something is written about a film; it stays the same, so nothing that happens around it gets in the way
const nameOf = (file) => file.name.split('/').at(-1);
const nameIn = (file) => file.name.replace(/^[^/]+\//, ''); // below Bitenler
function wishBox({ id, ...i }) {
  const of = isPost(i) ? ['Bu postta', 'Mesela: yazı büyüsün, ikinci görsel daha koyu olsun'] : ['Bu filmde', 'Mesela: müzik biraz kısılsın, sonu daha uzun kalsın'];
  const key = `${root}|${id}`;
  if (!wishes.has(key)) {
    const box = el('textarea', { rows: 2, placeholder: of[1], 'aria-label': `${of[0]} ne değişsin?` });
    wishes.set(key, el('form', { id: 'wish', onsubmit: async (e) => { e.preventDefault(); const text = box.value.trim(); if (!text) { box.focus(); return; } box.value = ''; await does('wish', { id, text }); } },
      el('h3', {}, `${of[0]} ne değişsin?`), box, el('button', { class: 'main' }, 'Değiştir')));
  }
  return wishes.get(key);
}
const filesOf = (i) => (i.files ?? []).map((f) => el('div', { class: 'file' }, el('span', {}, nameOf(f), el('small', {}, ` ${SHAPES[f.shape]}, ${Math.round(f.seconds)} sn`)),
  button('İzle', () => playFilm(nameIn(f))), button('Klasörde göster', () => act('showFilm', { root: state.house.root, name: nameIn(f) }))));

// The pictures of a post side by side, each as it is now: the last file of every number.
function picturesOf(i) {
  const last = i.scenes.map((_, n) => (i.files ?? []).findLast((f) => f.n === n + 1)).filter(Boolean);
  if (!last.length) return null;
  const root = state.house.root;
  return el('ul', { class: 'pictures' }, last.map((f) => el('li', {},
    el('button', { type: 'button', title: 'Büyük aç', onclick: () => act('showPicture', { root, name: f.name, large: true }) },
      el('img', { src: address('picture', { name: f.name, mark: f.cut }), alt: i.scenes[f.n - 1].see, loading: 'lazy' })),
    el('div', { class: 'row' }, el('span', { class: 'soft' }, `${f.n}.`),
      f.knobs && button('Düzenle', () => openDrawer({ id: f.drawing, name: last.length > 1 ? `${f.n}. görsel` : 'Görsel', kind: 'image' }, i.id), { title: 'Yazısını, renklerini, boyunu değiştir', disabled: isMade(i) })))));
}
const openFolder = (i) => button('Klasörü aç', () => act('showPicture', { root: state.house.root, name: i.files.at(-1).name }), { id: 'openfolder' });

// For how long a film is made better, in minutes.
const EFFORTS = [[0, 'Bir kez yap'], [60, '1 saat uğraş'], [180, '3 saat uğraş'], [480, 'Sabaha kadar uğraş']];
const efforts = new Map(); // what is chosen beside a film outlives what is drawn anew around it
function effortBox({ id }, from = 0) {
  const key = `${root}|${id}|${from}`;
  const list = EFFORTS.slice(from);
  const box = el('select', { id: 'effort', title: 'Süre dolana kadar yeniden dener, yalnız daha iyi olanı tutar. Uzun süre, aboneliğinin sınırından çok yer.', 'aria-label': 'Ne kadar uğraşsın?', onchange: () => efforts.set(key, box.value) },
    list.map(([n, name]) => el('option', { value: String(n) }, name)));
  box.value = efforts.get(key) ?? String(list[0][0]);
  return box;
}
const chosenEffort = () => Number($('#effort')?.value ?? 0);

function answerFor(i) {
  const place = state.studio.order.indexOf(i.id);
  const go = () => { const effort = chosenEffort(); withWay(() => does('approve', { id: i.id, effort })); };
  if (i.state === 'new') return [button('Onayla ve yap', go, { id: 'approve', class: 'main', disabled: !i.scenes.length }), !isPost(i) && effortBox(i), button('Kenara at', () => does('drop', { id: i.id }))];
  if (i.state === 'approved') return [el('span', { class: 'soft' }, state.studio.run ? `Sırada, ${place + 1}. ${isPost(i) ? 'iş' : 'film'}` : 'Sırada bekliyor'), !state.studio.run && button('Başlat', () => withWay(() => does('start')), { class: 'main' }), button('Sıradan çıkar', () => does('hold', { id: i.id }))];
  if (i.state === 'making' && !isMade(i)) return [el('span', { class: 'soft' }, 'Yarım kaldı.'), !state.studio.run && button('Sürdür', () => withWay(() => does('start')), { class: 'main' }), button('Kenara at', () => does('drop', { id: i.id }))];
  if (i.state === 'making' && i.effort) return [i.turns?.enough ? el('span', { class: 'soft' }, 'Bu turdan sonra bitiyor.') : button('Bu yeter, bitir', () => does('enough', { id: i.id }), { id: 'enough' })];
  if (i.state === 'failed') return [button('Yeniden dene', go, { class: 'main' }), !isPost(i) && effortBox(i), button('Kenara at', () => does('drop', { id: i.id }))];
  // A post has no timeline, and the calendar does not know it yet.
  if (i.state === 'done' && isPost(i)) return [i.files?.length && openFolder(i), button('Kenara at', () => does('drop', { id: i.id }))];
  if (i.state === 'done') return [button('Çizelgede aç', () => (state.house.film?.id === i.id ? turn('edit') : act('openFilm', { root: state.house.root, id: i.id })), { id: 'openfilm' }), i.files?.length && button('Paylaş', () => shareFilm(nameIn(i.files[0])), { id: 'sharethis' }), button('Kenara at', () => does('drop', { id: i.id }))];
  if (i.state === 'dropped') return [button('Geri getir', () => does('bringBack', { id: i.id }))];
  return [];
}
const lasts = (min) => (min >= 60 ? `${Math.floor(min / 60)} saat${min % 60 ? ` ${min % 60} dakika` : ''}` : `${min} dakika`);
const now = (i) => isMade(i) && el('ol', { class: 'steps' }, (isPost(i) ? POST_STEPS : STEPS).filter(([k]) => (i.wishes?.length ? ['change', 'render'] : ['make', ...['scenes', 'draw', 'join'].filter((k) => k === state.studio.run.step), 'critic', 'mend', ...(i.effort ? ['raise', 'weigh'] : []), 'render']).includes(k)).map(([k, name], n, all) => {
  const at = all.findIndex(([x]) => x === state.studio.run.step);
  return el('li', { class: n < at ? 'past' : n === at ? 'now' : '' }, name);
}));
function concept(i) {
  const { run, order } = state.studio;
  redraw('#concept', [i, order.indexOf(i.id), !!run, run?.id === i.id && run.step], () => [
    el('header', {}, el('h1', {}, i.title), el('p', {}, i.line),
      el('p', { class: 'soft' }, [i.style, sizeOf(i, 'saniye'), i.shapes.map((s) => SHAPES[s]).join(' ve ')].filter(Boolean).join(' · ')),
      el('div', { class: 'row' }, answerFor(i))),
    now(i),
    isMade(i) && i.turns && el('p', { class: 'soft' }, `${i.turns.round}. tur, ${i.turns.kept} kez daha iyisi çıktı, ${lasts(Math.max(0, i.effort - i.turns.spent))} kaldı.`),
    i.tour && i.state === 'done' ? el('p', { class: 'soft' }, i.tour.kept ? `${i.tour.rounds} kez yeniden denendi, ${i.tour.kept} kez daha iyisi çıktı.` : `${i.tour.rounds} kez yeniden denendi, ilk hali daha iyi kaldı.`) : null,
    i.note && el('p', { class: 'bad' }, i.note),
    i.wishes?.length ? el('p', { class: 'soft' }, `Değişecek: ${i.wishes.join(' · ')}`) : null,
    isPost(i) && picturesOf(i),
    i.said && i.state === 'done' ? el('p', { class: 'said' }, plain(i.said)) : null,
    ...(isPost(i) ? [] : filesOf(i)),
    i.state === 'done' && wishBox(i),
    i.state === 'done' && i.files?.length && !isPost(i) ? el('div', { class: 'row' }, effortBox(i, 1), button('Daha iyisini ara', () => { const effort = chosenEffort(); withWay(() => does('more', { id: i.id, effort })); }, { id: 'more' })) : null,
    i.scenes.length ? el('ol', { class: 'scenes' }, i.scenes.map((x, n) => el('li', {}, el('b', {}, isPost(i) ? `${n + 1}. görsel` : x.at ? `${x.at} sn` : ''), el('div', {}, el('p', {}, x.see),
      x.say && el('p', { class: 'says' }, `“${x.say}”`), (x.sound || x.from) && el('small', {}, [x.sound && `Ses: ${x.sound}`, x.from && `Kaynak: ${x.from}`].filter(Boolean).join(' · ')))))) : el('p', { class: 'soft' }, isPost(i) ? 'Görselleri daha yazılmadı. Sağdan fikirciyle konuşup çıkarabilirsin.' : 'Sahneleri daha yazılmadı. Sağdan fikirciyle konuşup çıkarabilirsin.'),
  ]);
}

function middle() {
  const { ideas, run } = state.studio;
  if (!picked && run?.id) chosen = run.id;
  if (!ideaOf(chosen) && !(picked && chosen === 'films')) chosen = ideas.findLast((i) => i.state === 'new')?.id ?? 'films';
  const i = ideaOf(chosen);
  $('#concept').hidden = !i;
  $('#films').hidden = !!i;
  if (i) concept(i); else drawFilms(ideas, { change: choose });
}

// ---- how films are made

let then = null; // what waits for the answer
export function withWay(fn) {
  if (state.studio.way) { fn(); return; }
  then = fn;
  askWay();
}
// What was ticked and then left by the other door is not meant any more.
function askWay() { $('#always').checked = false; $('#ways').showModal(); }
for (const b of document.querySelectorAll('#ways [data-way]')) b.onclick = async () => {
  const done = then;
  then = null;
  $('#ways').close();
  if (await post('studio', { root: state.house.root, does: 'way', way: b.dataset.way, sure: true, always: $('#always').checked }).then(() => true, (e) => { toast(e.message); return false; })) done?.();
};
$('#ways').onclose = () => { then = null; };
$('#noway').onclick = () => $('#ways').close();
for (const id of ['#way', '#code']) $(id).onclick = askWay;
on(['studio', 'house'], () => {
  const way = state.studio?.way;
  $('#code').hidden = !state.studio;
  $('#code').textContent = way === 'free' ? 'Serbest kod açık' : 'Serbest kodu aç';
  $('#code').title = way === 'free' ? `${talker().name} kendi programlarını yazıp çalıştırabilir. Değiştirmek için bas.` : `${talker().name} burada da kendi programlarını yazıp çalıştırsın`;
});

// ---- what is being made

function waits({ why, until }) {
  return { limit: `${maker().of} kullanım sınırı doldu, ${time(until)} gibi kendiliğinden sürecek`, server: `${maker().to} ulaşılamadı, ${time(until)} gibi yeniden denenecek`, open: 'Bu film çizelgede açık; oradan çıkınca başlayacak', talk: 'Fikirci cevap veriyor, bitmesini bekliyor' }[why];
}
const long = (ms) => { const m = Math.floor(ms / 60_000); return m < 1 ? 'yeni başladı' : m < 60 ? `${m} dakikadır` : `${Math.floor(m / 60)} saat ${m % 60} dakikadır`; };
function bar() {
  const { run, loop, note, order, way, ideas } = state.studio;
  $('#way').textContent = { closed: 'Yol: kapalı alan', free: 'Yol: serbest kod', plain: 'Yol: çizimsiz' }[way] ?? 'Filmler nasıl yapılsın?';
  $('#tolerate').hidden = !!loop;
  const draws = typeof run?.share === 'number';
  redraw('#run', [run && { ...run, text: 0, share: draws }, loop, note, order.length, run && Math.floor((Date.now() - run.since) / 60_000)], () => {
    const ends = loop && el('span', { class: 'soft' }, loop.ending ? 'Bu film bitince döngü de bitecek' : `Döngü ${time(loop.until)} olunca${loop.count ? ` ya da ${loop.left} film sonra` : ''} bitecek`);
    if (!run) {
      const half = ideas.some((i) => i.state === 'making');
      return [el('p', { class: note ? '' : 'soft' }, note ? [el('span', { class: 'soft' }, `${day(note.at)}: `), note.text] : (order.length ? (half ? 'Yarım kalan film var.' : `${order.length} film sırada bekliyor.`) : 'Şu an film yapılmıyor.')), note?.kind === 'login' && button('Girişi yenile', () => act('login'), { class: 'main' }), order.length > 0 && button(half ? 'Sürdür' : 'Başlat', () => withWay(() => does('start')), { id: 'goon', class: note?.kind === 'login' ? '' : 'main' })];
    }
    const doing = run.wait ? waits(run.wait) : [(isPost(ideaOf(run.id)) && Object.fromEntries(POST_STEPS)[run.step]) || (STEP[run.step] ?? 'Hazırlanıyor'), run.doing].filter(Boolean).join(': ');
    return [el('p', { class: run.wait ? '' : 'doing' }, el('b', {}, run.title ?? 'Stüdyo'), ` ${doing}`, el('span', { class: 'soft' }, ` ${long(Date.now() - run.since)}`)),
      draws && el('progress', { max: 1 }), ends,
      loop && !loop.ending && button('Döngüyü bitir', () => { does('endLoop'); toast('Eldeki film tamamlanınca duracak.'); }, { title: 'Eldeki film tamamlanır, yenisine başlanmaz' }),
      button('Durdur', () => does('stop'), { id: 'halt', title: 'Hemen durur; sonra kaldığı yerden sürer' })];
  });
  // It grows many times a second; what lies beside it has to stay where it can be clicked.
  if (draws) $('#run progress').value = run.share;
}
setInterval(() => { if (inStudio() && state.studio?.run) bar(); }, 15_000);
$('#tolerate').onclick = () => popup($('#looping'), $('#tolerate'));
$('#looping').onsubmit = (e) => {
  e.preventDefault();
  const [h, m] = $('#endtime').value.split(':').map(Number);
  if (!Number.isFinite(h)) { toast('Kaçta bitsin? Bir saat yaz.'); $('#endtime').focus(); return; }
  const end = new Date();
  end.setHours(h, m || 0, 0, 0);
  if (end <= Date.now()) end.setDate(end.getDate() + 1);
  const count = Number($('#count').value) || null;
  $('#looping').hidden = true;
  withWay(() => does('loop', { until: end.getTime(), ...(count ? { count } : {}) }));
};

// ---- the talk

const [talk, words] = [$('#ideatalk'), $('#ideawords')];
const EXAMPLES = ['Genç çiftçilere hitap eden komik bir şey düşün', 'Bunu daha kısa yap, sonunu değiştir', 'Bununla ilgili üç görsellik bir post düşün', 'Hiç konuşma olmasın, yalnız sesler', '/döngü 3 film hepsi kısa ve komik olsun'];
// What was cut short, stopped or refused can be asked for once more, as long as nothing else was said since.
const goesOn = (n, all) => (n === all.length - 1 && all[n - 1]?.who === 'you' ? el('div', {}, button('Sürdür', () => withWay(() => does('goOn')), { id: 'goon', class: 'main', title: 'Aynı işi kaldığı yerden sürdürür; yazdığı notlar duruyor' })) : null);
function bubble(x, n, all) {
  const about = x.about && ideaOf(x.about);
  const tag = about && el('div', { class: 'of' }, button(about.title, () => choose(about.id)));
  if (x.who === 'you') return el('div', { class: 'you' }, x.text, tag);
  if (x.who === 'loop') return el('small', { class: 'soft' }, x.text);
  if (x.trouble) return el('div', { class: 'claude trouble' }, whyOf(x), x.trouble === 'login' && !x.by && n === all.length - 1 ? el('div', {}, button('Girişi yenile', () => act('login'), { class: 'main' })) : goesOn(n, all));
  if (x.cut) return el('div', { class: 'claude trouble' }, 'Kurgu ya da bilgisayar kapandığı için bu iş yarıda kaldı. Yazılan notlar duruyor.', goesOn(n, all));
  const added = (x.added ?? []).map(ideaOf).filter(Boolean);
  return el('div', { class: 'claude' }, signed(all, n), plain(x.text) || (x.stopped ? 'Durduruldu.' : 'Tamam.'), x.stopped ? goesOn(n, all) : null, added.length ? el('div', { class: 'of' }, added.map((i) => button(i.title, () => choose(i.id)))) : null);
}
const asks = () => el('div', { class: 'claude asks', role: 'group' }, 'Fikirci, çekimleri Google’ın Neon’una izletmek istiyor. Neon görüntüyü izler, sesi ve tonlamayı duyar.\n\nBunun için küçük kopyalar, sesleriyle birlikte Google’a gönderilir ve Google aboneliğinin sınırından harcar. İzin bu klasör ve ondan yapılan filmler için geçerli olur.\n',
  el('div', {}, button('İzin ver', () => does('neon', { yes: true }), { class: 'main' }), button('Hayır', () => does('neon', { yes: false }))));
function drawTalk() {
  const { items, busy, live, asking } = state.studio.talk;
  const low = talk.scrollHeight - talk.scrollTop - talk.clientHeight < 60;
  const fresh = redraw('#ideatalk', [items, busy, live, asking, state.studio.ideas.map((i) => i.title)], () => [
    ...items.map(bubble),
    busy && el('div', { class: 'claude' }, plain(live?.text ?? '') || null, live?.doing ? el('div', { class: 'doing' }, live.doing) : null),
    asking === 'neon' && asks(),
    !items.length && el('div', { class: 'ideas' }, 'Fikirci çekimlerini tanır, fikir bulur ve seninle konsepti çıkarır. Aklındakini kendi sözlerinle yaz. Mesela:', EXAMPLES.map((t) => button(t, () => { words.value = t; grow(); words.focus(); }))),
  ]);
  if (fresh && low) talk.scrollTop = talk.scrollHeight;
  const open = ideaOf(chosen);
  $('#ideaabout').hidden = !open;
  $('#ideaabout').textContent = open ? `Üstünde konuşulan: ${open.title}` : '';
  $('#newtalk').disabled = busy || !items.length;
  buttons();
}
function buttons() {
  const stop = state.studio?.talk.busy;
  $('#ideasend').classList.toggle('stop', !!stop);
  $('#ideasend').setAttribute('aria-label', stop ? 'Durdur' : 'Gönder');
  $('#ideasend').disabled = !stop && !words.value.trim();
}
function grow() { words.style.height = 'auto'; words.style.height = words.scrollHeight ? `${words.scrollHeight}px` : ''; buttons(); }
words.oninput = grow;
words.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#ideaask').requestSubmit(); } };
$('#ideaask').onsubmit = async (e) => {
  e.preventDefault();
  // A loop is ended also while somebody is at work.
  const isEnd = /^\/(dur|bitir|stop)$/i.test(words.value.trim());
  if (state.studio.talk.busy && !isEnd) { if (words.value.trim() && document.activeElement === words) { toast('Cevap bitince gönder.'); return; } does('stopTalk'); return; }
  const text = words.value.trim();
  if (!text) return;
  words.value = '';
  grow();
  try { await post('studio', { root: state.house.root, does: 'say', text, ...(ideaOf(chosen) ? { id: chosen } : {}) }); } catch (err) { toast(err.message); words.value = [text, words.value].filter(Boolean).join('\n'); grow(); }
};
let sure = null;
$('#newtalk').onclick = () => {
  const calm = () => { clearTimeout(sure); sure = null; $('#newtalk').textContent = 'Yeni yazışma'; };
  if (sure) { calm(); does('newTalk'); return; }
  $('#newtalk').textContent = 'Silinsin mi?';
  sure = setTimeout(calm, 3000);
};

// ---- all of it

function draw() {
  // A dot tells on the other side that something is being made.
  $('#views [data-view="studio"]').classList.toggle('busy', !!state.studio?.run || !!state.studio?.talk.busy);
  $('#views').hidden = !state.studio;
  if (!state.studio || !inStudio()) return;
  middle();
  list();
  bar();
  drawTalk();
}
on(['studio'], draw);
