// The calendar: what waits for the user, what goes out on which day, and on the right the rules and the accounts.
import { datesOf, dayOf, slotOf } from '/kurgu/dates.mjs';
import { $, address, button, el, redraw, toast, twice } from './tools.js';
import { on, state } from './store.js';
import { withWay } from './studio.js';
import { accountsNow, calendar, isHere, needsYou, phaseOf, PLACE, showPost, TAKE, takeAccounts } from './share.js';
import { CONNECT, connectAccount } from './signin.js';
import { onTurn, turn, viewNow } from './view.js';

const DAY = 86_400_000;
const AHEAD = 28; // days of the rules that are shown before anything is made for them
const time = (ms) => new Date(ms).toLocaleTimeString('tr', { hour: '2-digit', minute: '2-digit' });
const date = (ms) => new Date(ms).toLocaleDateString('tr', { day: 'numeric', month: 'long' });
function dayName(ms) {
  const n = Math.round((new Date(new Date(ms).toDateString()) - new Date(new Date().toDateString())) / DAY);
  const day = new Date(ms).toLocaleDateString('tr', { weekday: 'long' });
  return `${{ 0: 'Bugün', 1: 'Yarın', '-1': 'Dün' }[n] ?? day.charAt(0).toLocaleUpperCase('tr') + day.slice(1)}, ${date(ms)}`;
}
const run = (what, more) => calendar(what, more).catch((e) => { toast(e.message); return null; });

// ---- the days

const ruleOf = (id) => state.calendar.rules.find((r) => r.id === id);
const film = (p) => (isHere(p.root) ? state.studio?.films?.find((f) => f.name === p.sends[0]?.name) : null);
function row(p, withDay) {
  const f = film(p);
  return el('li', {}, el('button', { type: 'button', 'data-post': p.id, class: needsYou(p) ? 'needs' : p.sends.length && p.sends.every((s) => ['posted', 'draft'].includes(s.state)) ? 'done' : '', onclick: () => showPost(p.id) },
    el('time', {}, withDay ? `${dayName(p.at)} ` : '', time(p.at)),
    f ? el('img', { src: address('poster', f), alt: '', loading: 'lazy' }) : el('i', { class: 'nopicture' }),
    el('span', { class: 'what' }, el('b', {}, p.film || ruleOf(p.rule)?.like || 'Film'), el('small', {}, [...new Set(p.sends.map((s) => PLACE[s.platform]))].join(', ') || (p.rule ? 'Kuralın filmi' : ''))),
    el('span', { class: 'how' }, phaseOf(p))));
}
// The turns of the rules nothing is made for yet.
function turns() {
  const { rules, posts } = state.calendar;
  const there = new Set(posts.map((p) => p.slot));
  return rules.filter((r) => r.on).flatMap((r) => datesOf(r, Date.now(), Date.now() + AHEAD * DAY).filter((at) => !there.has(slotOf(r, at))).map((at) => ({ at, r })));
}
const ghost = ({ at, r }) => el('li', { class: 'ghost' }, el('time', {}, time(at)), el('i', { class: 'nopicture' }), el('span', { class: 'what' }, el('b', {}, r.like), el('small', {}, 'Kuralın filmi')),
  el('span', { class: 'how' }, at - r.ahead * DAY > Date.now() ? `${dayName(at - r.ahead * DAY)} yapılacak` : 'Bu tarihe yetişmez, geçilecek'));
let older = false;
function days() {
  const { posts } = state.calendar;
  const yours = posts.filter(needsYou).sort((a, b) => a.at - b.at);
  const rest = posts.filter((p) => !needsYou(p));
  const isComing = (p) => p.phase === 'making' || (p.phase === 'skipped' && p.at > Date.now()) || p.sends.some((s) => ['waiting', 'sending', 'planned'].includes(s.state));
  const coming = [...rest.filter(isComing).map((p) => ({ at: p.at, p })), ...turns()].sort((a, b) => a.at - b.at);
  const past = rest.filter((p) => !isComing(p)).sort((a, b) => b.at - a.at);
  const byDay = Map.groupBy(coming, (x) => dayOf(x.at));
  return [
    el('header', {}, el('h1', {}, 'Takvim'), button('Film paylaş', () => { turn('studio'); $('#outputs')?.click(); }, { id: 'sharefilm', class: 'main', title: 'Çıktılardan bir film seç' })),
    yours.length ? [el('h2', {}, 'Seni bekleyenler'), el('ul', { id: 'yours' }, yours.map((p) => row(p, true)))] : null,
    [...byDay.values()].map((list) => [el('h3', {}, dayName(list[0].at)), el('ul', {}, list.map((x) => (x.p ? row(x.p) : ghost(x))))]),
    !yours.length && !coming.length ? el('p', { class: 'empty' }, state.calendar.accounts.length ? 'Takvimde bir şey yok. Bir filmi paylaşmak için “Film paylaş”a bas ya da sağdan bir kural koy: Kurgu, o günler için filmi kendisi yapsın.' : 'Önce sağdaki düğmeyle hesaplarını bağla. Sonra filmlerini buradan paylaşır, istersen kurala bağlarsın.') : null,
    past.length ? [el('h2', {}, button(`Geçmiş (${past.length})`, () => { older = !older; draw(); }, { class: 'plain', 'aria-expanded': String(older) })), older && el('ul', { id: 'past' }, past.slice(0, 60).map((p) => row(p, true)))] : null,
  ];
}

// ---- the rules and the accounts

function side() {
  const { rules, accounts, lost, aside, itself, posts } = state.calendar;
  const names = (ids) => accountsNow().filter((a) => ids.includes(a.id)).map((a) => PLACE[a.platform]).join(', ') || 'hesabı yok';
  const waits = rules.some((r) => r.on) || posts.some((p) => p.phase === 'set' && p.sends.some((s) => s.state === 'waiting'));
  return [
    aside && el('p', { class: 'bad', id: 'aside' }, `Takvimin dosyası bozulmuştu, takvim boş başladı. Eskisi silinmedi, “${aside}” adıyla duruyor.`),
    el('section', { id: 'rules' }, el('h2', {}, 'Kurallar'),
      rules.length ? el('ul', {}, rules.map((r) => el('li', { class: r.on ? '' : 'off', 'data-rule': r.id },
        el('b', {}, r.says), el('p', {}, r.like), el('small', {}, `${names(r.accounts)}. ${r.self ? 'Kendiliğinden paylaşır' : 'Her filmde onayını sorar'}.`),
        r.missing ? el('p', { class: 'bad' }, `${r.missing === 1 ? 'Bir hesabı' : `${r.missing} hesabı`} artık burada değil. Hesabı yeniden bağla ya da kuralı değiştir.`) : null,
        el('small', {}, r.on ? (r.next ? `Sıradaki: ${date(r.next)}` : '') : 'Kapalı'),
        el('div', { class: 'row' }, button('Değiştir', () => ruleSheet(r)), button(r.on ? 'Kapat' : 'Aç', () => run('rule', { id: r.id, on: !r.on })), twice('Sil', 'Silinsin mi?', () => run('dropRule', { id: r.id })))))) : el('p', { class: 'soft' }, 'Mesela: her salı 19:00’da bir ürün filmi. Kurgu filmi birkaç gün önceden yapar, aynı fikri tekrarlamaz.'),
      button('Kural koy', () => ruleSheet(null), { id: 'newrule', disabled: !accounts.length, title: accounts.length ? null : 'Önce bir hesap bağla' })),
    el('section', { id: 'accounts' }, el('h2', {}, 'Hesaplar'),
      lost && el('p', { class: 'bad' }, 'Kayıtlı hesaplar bu Windows kullanıcısında açılamıyor. Yeniden bağla.'),
      accounts.length ? el('ul', {}, accountsNow().map((a) => el('li', {}, el('div', {}, el('b', {}, PLACE[a.platform]), ` ${a.name}`),
        a.trouble ? el('p', { class: 'bad' }, 'Girişi geçersiz olmuş.')
          : a.ends && a.ends < Date.now() + 7 * DAY ? el('p', { class: 'bad' }, a.ends < Date.now() ? 'Girişinin süresi dolmuş.' : `Girişi ${date(a.ends)} günü bitiyor.`) : null,
        (a.trouble || (a.ends && a.ends < Date.now() + 7 * DAY)) && button('Yeniden bağla', () => connectAccount(a.platform), { 'data-again': a.id }),
        twice('Çıkar', 'Çıkarılsın mı?', () => run('forget', { id: a.id }), { class: 'plain' })))) : null,
      el('p', { class: 'soft' }, 'Giriş, kendi tarayıcında platformun sayfasında yapılır. Anahtarlar bu bilgisayarda kilitli durur.'),
      el('div', { class: 'row' }, button(CONNECT, () => connectAccount(), { id: 'connect', class: accounts.length ? '' : 'main' }),
        button(TAKE, takeAccounts, { id: 'take', class: 'plain', title: 'Sosyal medya panelini kullanıyorsan oradaki hesapları buraya kopyalar' }))),
    waits || itself ? el('section', { id: 'quiet' }, el('h2', {}, 'Kurgu kapalıyken'),
      el('label', {}, el('input', { type: 'checkbox', checked: itself === true, onchange: async ({ target: b }) => { if (!await run('quiet', { on: b.checked })) b.checked = !b.checked; } }), 'Bilgisayar açılınca arkada çalışsın'),
      el('p', { class: 'soft' }, itself ? 'Windows açılınca Kurgu pencere açmadan başlar, saati gelenleri paylaşır, kuralların filmlerini yapar. Bilgisayar kapalıysa bir şey paylaşılmaz.' : 'Şu an pencereyi kapatsan da Kurgu bekleyenler bitene kadar arkada çalışır. Ama bilgisayarı yeniden başlatırsan, sen Kurgu’yu açana kadar bir şey paylaşılmaz.')) : null,
  ];
}

// ---- the sheet of a rule

const sheet = $('#rulesheet');
const WEEK = [['Pzt', 'pazartesi'], ['Sal', 'salı'], ['Çar', 'çarşamba'], ['Per', 'perşembe'], ['Cum', 'cuma'], ['Cmt', 'cumartesi'], ['Paz', 'pazar']];
function ruleSheet(r) {
  const x = r ?? { days: [2], dates: [], every: 1, time: '19:00', like: '', accounts: accountsNow().map((a) => a.id), self: false, ahead: 3, root: state.house.root };
  const monthly = x.dates.length > 0;
  const box = (name, value, on, ...text) => el('label', {}, el('input', { type: name === 'ask' || name === 'how' ? 'radio' : 'checkbox', name, value, checked: on, onchange: follow }), ...text);
  const f = el('form', { method: 'dialog' },
    el('h1', { id: 'rulename' }, r ? 'Kuralı değiştir' : 'Yeni kural'),
    el('fieldset', {}, el('legend', {}, 'Hangi günler'), el('div', { class: 'row' }, box('how', 'week', !monthly, 'Haftanın günleri'), box('how', 'month', monthly, 'Ayın günleri')),
      el('div', { class: 'week row' }, WEEK.map(([short, long], k) => el('label', { class: 'day', title: long }, el('input', { type: 'checkbox', name: 'day', value: k + 1, checked: x.days.includes(k + 1) }), short)),
        el('select', { id: 'every', 'aria-label': 'Ne sıklıkla' }, [1, 2, 3, 4].map((n) => el('option', { value: n, selected: n === x.every }, n === 1 ? 'her hafta' : `${n} haftada bir`)))),
      el('label', { class: 'month' }, 'Ayın şu günleri ', el('input', { id: 'dates', placeholder: '1, 15', value: x.dates.join(', ') })),
      el('label', {}, 'Saat ', el('input', { type: 'time', id: 'ruletime', value: x.time, required: true }))),
    el('label', {}, 'Nasıl bir film', Object.assign(el('textarea', { id: 'like', rows: 3, maxlength: 2000, placeholder: 'Mesela: ürünü tarlada gösteren kısa, eğlenceli bir film; konuşma olmasın' }), { value: x.like })),
    el('p', { class: 'soft' }, `Filmler “${x.root.replace(/[\\/]+$/, '').split(/[\\/]/).at(-1)}” klasöründeki çekimlerden yapılır. Her seferinde başka bir fikir bulunur.`),
    el('fieldset', {}, el('legend', {}, 'Hesaplar'), accountsNow().map((a) => box('account', a.id, x.accounts.includes(a.id), el('b', {}, PLACE[a.platform]), ` ${a.name}`))),
    el('label', {}, 'Film kaç gün önceden hazır olsun ', el('input', { type: 'number', id: 'ahead', min: 1, max: 14, value: x.ahead, required: true })),
    el('fieldset', {}, el('legend', {}, 'Film hazır olunca'), box('ask', 'ask', !x.self, 'Bana sor, onaylarsam paylaş'), box('ask', 'self', x.self, 'Kendiliğinden paylaş'),
      el('p', { class: 'bad self' }, 'Bu kuralın filmleri sen izlemeden herkese açık paylaşılır. Önce birkaç kez “Bana sor” ile denemek iyi olur.')),
    el('div', { class: 'row foot' }, el('button', { class: 'main', id: 'saverule' }, r ? 'Kaydet' : 'Kuralı koy'), button('Vazgeç', () => sheet.close())));
  function follow() {
    const month = $('[name="how"][value="month"]', f).checked;
    $('.week', f).hidden = month;
    $('.month', f).hidden = !month;
    $('.self', f).hidden = !$('[name="ask"][value="self"]', f).checked;
  }
  const checked = (name) => [...f.querySelectorAll(`[name="${name}"]:checked`)].map((i) => i.value);
  f.onsubmit = (e) => {
    e.preventDefault();
    const month = checked('how')[0] === 'month';
    const what = {
      ...(r ? { id: r.id } : { root: x.root }), time: $('#ruletime', f).value, like: $('#like', f).value, accounts: checked('account'), self: checked('ask')[0] === 'self', ahead: Number($('#ahead', f).value), every: month ? 1 : Number($('#every', f).value),
      days: month ? [] : checked('day').map(Number), dates: month ? $('#dates', f).value.split(/[\s,.;]+/).filter(Boolean).map(Number) : [],
    };
    const lacks = !(what.days.length || what.dates.length) ? 'Hangi günler? En az bir gün seç.' : !what.like.trim() ? 'Nasıl bir film olsun? Birkaç sözle yaz.' : !what.accounts.length ? 'En az bir hesap seç.' : null;
    if (lacks) { toast(lacks); return; }
    // Films can only be made once it is said how; that is asked over this sheet.
    withWay(async () => { try { await calendar('rule', what); sheet.close(); } catch (err) { toast(err.message); } });
  };
  sheet.replaceChildren(f);
  touched = false;
  follow();
  sheet.showModal();
}
let touched = false;
sheet.oninput = () => { touched = true; };
sheet.oncancel = (e) => { if (!touched) return; e.preventDefault(); touched = false; toast('Kural kaydedilmedi. Yine de kapatmak için bir daha Escape’e bas.'); };
sheet.onclose = () => { touched = false; sheet.replaceChildren(); };

// ---- all of it

function draw() {
  const { calendar: c } = state;
  const n = c?.posts.filter(needsYou).length ?? 0;
  const tab = $('#views [data-view="calendar"]');
  tab.classList.toggle('busy', n > 0);
  tab.title = n ? `${n} film seni bekliyor` : '';
  if (viewNow() !== 'calendar') return;
  if (!c) { redraw('#days', 'none', () => el('p', { class: 'empty' }, 'Takvim açılıyor…')); return; }
  redraw('#days', [c.posts, c.rules, c.accounts.length, older, state.studio?.films?.map((f) => f.mark), Math.floor(Date.now() / 600_000), state.house?.root], days);
  redraw('#ruleside', [c.rules, c.accounts, c.lost, c.aside, c.itself, c.posts.map((p) => p.phase), dayOf(Date.now())], side);
}
on(['calendar', 'studio', 'house'], draw);
onTurn((to) => { if (to === 'calendar') draw(); });
setInterval(draw, 60_000);
