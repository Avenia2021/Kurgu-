// Connecting an account: the user's own program at the place, its page to sign in on, and what comes back.
import { $, button, el, post, redraw, toast } from './tools.js';
import { on, state } from './store.js';

const calendar = (what, more = {}) => post('calendar', { does: what, ...more });
const RETURN = (where) => (back) => [where, ' alanına şu adresi ekle: ', back()];
// name; id, secret: what the place calls them; site: where its programs are made; steps: how one is made; hand: where a key can be had by hand.
const DOOR = {
  meta: {
    name: 'Instagram ve Facebook', id: 'Uygulama kimliği (App ID)', secret: 'Gizli anahtar (App Secret)', site: 'Meta geliştirici sayfası',
    steps: ['Bir uygulama oluştur, türü “İşletme” olsun. “Facebook Login for Business” ve “Instagram” ürünlerini ekle.', RETURN('Facebook Login ayarlarında “Geçerli OAuth yönlendirme URI’leri”'), 'Uygulama ayarları > Temel sayfasındaki iki değeri aşağıya yaz.', 'Instagram hesabın İşletme ya da İçerik Üretici türünde olmalı ve Facebook sayfana bağlı durmalı.'],
    hand: 'Graph API Explorer’dan aldığın anahtar. Uygulamanın kimliği ve gizli anahtarı da gerekir.',
  },
  youtube: {
    name: 'YouTube', id: 'İstemci kimliği (Client ID)', secret: 'İstemci sırrı (Client secret)', site: 'Google Cloud sayfası',
    steps: ['Bir proje oluştur ve “YouTube Data API v3”ü etkinleştir. İzin ekranında kendini test kullanıcısı yap.', 'Kimlik bilgilerinden bir OAuth istemcisi oluştur; türü “Masaüstü uygulaması” olsun. “Web uygulaması” seçersen aşağıdaki dönüş adresini de oraya ekle.', 'Verdiği iki değeri aşağıya yaz.', 'Uygulama “Test” durumunda kalırsa Google girişi 7 günde bir yeniden ister; “Yayında” yaparsan istemez.'],
  },
  linkedin: {
    name: 'LinkedIn', id: 'Client ID', secret: 'Client Secret', site: 'LinkedIn geliştirici sayfası',
    steps: ['Bir uygulama oluştur. Products bölümünden “Share on LinkedIn” ve “Sign In with LinkedIn using OpenID Connect”i ekle.', RETURN('Auth bölümünde “Authorized redirect URLs”'), 'Auth bölümündeki iki değeri aşağıya yaz.', 'LinkedIn girişi 60 günde bir yeniden ister; Kurgu bir hafta kala haber verir.'],
    hand: 'LinkedIn geliştirici sayfasındaki “OAuth token tools”dan aldığın anahtar. openid, profile ve w_member_social izinleri seçili olmalı.', alone: true, firm: true,
  },
  tiktok: {
    name: 'TikTok', id: 'Client key', secret: 'Client secret', site: 'TikTok geliştirici sayfası',
    steps: ['Masaüstü (Desktop) için bir uygulama oluştur. “Login Kit” ve “Content Posting API”yi ekle; izinler: user.info.basic ve video.upload.', RETURN('Login Kit’te “Redirect URI”'), 'Verdiği iki değeri aşağıya yaz.'],
  },
};
const OF = { instagram: 'meta', facebook: 'meta' };

const sheet = $('#signin');
let [door, form, seen] = [null, null, null];
const status = el('p', { class: 'status', role: 'status' });
const say = (text, bad = false) => { status.textContent = text; status.classList.toggle('bad', bad); };
const during = async (b, what, fn) => { b.disabled = true; say(what); try { await fn(); if (status.textContent === what) say(''); } catch (e) { say(e.message, true); } finally { b.disabled = false; } };
const field = (label, more) => { const i = el('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', ...more }); return [i, el('label', {}, label, i)]; };

function formOf(d) {
  const it = DOOR[d];
  const known = state.calendar.doors[d];
  const [id, idBox] = field(it.id, { id: 'appid' });
  // Not a password to the browser: it would offer to remember it.
  const [secret, secretBox] = field(it.secret, { id: 'appsecret' });
  const [back, backBox] = field('Dönüş adresi', { id: 'backto' });
  back.value = known.back;
  const [org, orgBox] = field('Şirket sayfasının numarası (istersen)', { id: 'org', placeholder: 'Mesela: 12345678' });
  org.value = known.org ?? '';
  const [key, keyBox] = field('Anahtar', { id: 'handkey' });
  const mine = el('div', { class: 'fields', hidden: known.has }, idBox, secretBox);
  const shown = el('code');
  const follow = () => { shown.textContent = back.value.trim(); };
  back.oninput = follow;
  follow();
  const app = () => (mine.hidden ? {} : { id: id.value, secret: secret.value });
  const go = el('button', { class: 'main', id: 'gosign' }, 'Giriş sayfasını aç');
  const f = el('form', { onsubmit: (e) => { e.preventDefault(); during(go, 'Giriş sayfası açılıyor…', () => calendar('connect', { door: d, ...app(), back: back.value, ...(it.firm ? { org: org.value } : {}) })); } },
    el('details', { open: !known.has }, el('summary', {}, 'Nasıl alınır?'),
      el('ol', {}, it.steps.map((s) => el('li', {}, typeof s === 'function' ? s(() => shown) : s))),
      el('div', { class: 'row' }, button(`${it.site}nı aç`, () => calendar('site', { door: d }).catch((e) => say(e.message, true)), { id: 'site' }), button('Dönüş adresini kopyala', async () => { try { await navigator.clipboard.writeText(back.value.trim()); toast('Kopyalandı.'); } catch { back.focus(); back.select(); } }))),
    known.has && el('p', { class: 'row' }, 'Uygulaman kayıtlı, yeniden yazman gerekmez.', button('Başka uygulama yaz', (e) => { mine.hidden = false; e.target.parentElement.remove(); id.focus(); }, { class: 'plain', id: 'otherapp' })),
    mine, it.firm && orgBox, it.firm && el('p', { class: 'soft' }, 'Şirket sayfası adına paylaşmak için LinkedIn’in “Community Management API” onayı gerekir. Onayın yoksa boş bırak.'),
    backBox, el('p', { class: 'soft' }, 'Platformdakiyle harfi harfine aynı olmalı; orada kayıtlı bir adresin varsa onu da yazabilirsin. Platform http ile başlayanı kabul etmezse iki yere de https://localhost/ yaz: girişten sonra sayfa açılmaz, adres çubuğundaki adresi buraya yapıştırman yeter.'),
    el('div', { class: 'row' }, go, button('Geri', () => { door = null; say(''); draw(); }, { class: 'plain' })),
    it.hand && el('details', { id: 'byhand' }, el('summary', {}, 'Elimde hazır anahtar var'), el('p', { class: 'soft' }, it.hand), keyBox,
      button('Anahtarla bağla', (e) => during(e.target, 'Anahtar deneniyor…', async () => { const { names } = await calendar('withKey', { door: d, ...(it.alone ? {} : app()), key: key.value, ...(it.firm ? { org: org.value } : {}) }); key.value = ''; sheet.close(); toast(`Bağlandı: ${names.join(', ')}`); }), { id: 'gokey' })));
  return f;
}
const list = () => [el('p', {}, 'Hangi hesabı bağlayacaksın? Platformun sayfasından aldığın iki kodu yazarsın, sonra kendi tarayıcında giriş yaparsın. Şifreni Kurgu görmez.'),
  el('div', { class: 'doors' }, Object.entries(DOOR).map(([d, { name }]) => button(name, () => { door = d; draw(); }, { 'data-door': d })))];
function waiting({ step, listens, url }) {
  if (step === 'works') return [el('p', {}, 'Kod geldi, hesapların alınıyor…')];
  const [text, box] = field('Adres ya da kod', { id: 'pasted' });
  const go = el('button', { id: 'gopaste' }, 'Bununla bağla');
  return [el('p', {}, 'Tarayıcında açılan sayfada giriş yap ve izin ver.', listens ? ' Sonrası kendiliğinden olur.' : ''),
    el('form', { onsubmit: (e) => { e.preventDefault(); during(go, '', async () => { await calendar('pasted', { text: text.value }); }); } },
      el('p', { class: 'soft' }, listens ? 'Kurgu devam etmezse tarayıcının adres çubuğundaki adresin tamamını buraya yapıştır.' : 'İzin verince tarayıcı dönüş adresine gider; sayfa açılmasa da olur. Adres çubuğundaki adresin tamamını buraya yapıştır.'), box, el('div', { class: 'row' }, go,
        button('Giriş adresini kopyala', async () => { try { await navigator.clipboard.writeText(url); toast('Kopyalandı. Tarayıcına yapıştırabilirsin.'); } catch { toast('Kopyalanamadı.'); } }, { title: 'Sayfa açılmadıysa' }),
        button('Vazgeç', () => calendar('unconnect').catch((e) => say(e.message, true)), { class: 'plain', id: 'nosign' })))];
}
const finished = ({ names }) => [el('p', { id: 'signed' }, `Bağlandı: ${names.join(', ')}`), el('div', { class: 'row' }, button('Tamam', () => sheet.close(), { class: 'main' }), button('Başka hesap bağla', () => { door = null; calendar('unconnect').catch((e) => say(e.message, true)); }))];

function draw() {
  const s = state.calendar?.signing ?? null;
  // How it ended is told once, also when the sheet is closed.
  const mark = s && `${s.url}|${s.step}`;
  if (s && mark !== seen) {
    if (s.step === 'over') { if (sheet.open) say(s.error, true); else toast(s.error); }
    if (s.step === 'done' && !sheet.open) toast(`Bağlandı: ${s.names.join(', ')}`);
    if (s.step === 'done' || s.step === 'waits') say('');
  }
  seen = mark;
  if (!sheet.open || !state.calendar) return;
  const at = s && s.step !== 'over' ? s : null;
  if (at) door = at.door;
  if (!door) form = null; else if (form?.door !== door) form = { door, f: formOf(door) };
  $('#signinname').textContent = door ? `${DOOR[door].name} bağla` : 'Hesap bağla';
  redraw('#signinbody', at ? [at.url, at.step] : [door, form?.f ? 'form' : null], () => (at?.step === 'done' ? finished(at) : at ? waiting(at) : door ? form.f : list()));
}
sheet.onclose = () => { [door, form] = [null, null]; if (['done', 'over'].includes(state.calendar?.signing?.step)) calendar('unconnect').catch(() => {}); };
sheet.append(el('header', {}, el('h1', { id: 'signinname' }), button('Kapat', () => sheet.close(), { class: 'plain' })), el('div', { id: 'signinbody' }), status);
on(['calendar'], draw);

export const CONNECT = 'Hesap bağla';
export function connectAccount(platform) {
  door = typeof platform === 'string' ? OF[platform] ?? platform : null;
  form = null;
  say('');
  sheet.showModal();
  draw();
}
