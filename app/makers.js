// Who does the work: Claude, ChatGPT or Gemini. Before one that is not Claude gets anything, the user reads what goes where.
import { byOf, namesOf } from '/kurgu/names.mjs';
import { $, el, post, toast } from './tools.js';
import { on, state } from './store.js';

// Who the user talks with beside the timeline, and who thinks up and makes the films.
export const talker = () => namesOf(byOf(state.house?.model));
export const maker = () => namesOf(byOf(state.house?.studioModel));

const ABOUT = {
  gpt: ['Bilgisayarındaki ChatGPT uygulamasının hesabını kullanır ve o aboneliğin sınırından harcar.'],
  gemini: ['Bilgisayarındaki Google programının (agy) hesabını kullanır ve o aboneliğin sınırından harcar. Neon da aynı sınırdan harcar.',
    'Serbest kod kapalıyken bilgisayarındaki dosyaları ne okuyabilir ne değiştirebilir: Kurgu her adımına önce kendisi bakar.'],
};
const MISSING = {
  gpt: 'ChatGPT uygulaması bu bilgisayarda bulunamadı. Microsoft Store’dan kurup hesabınla gir, sonra mesajını yaz.',
  gemini: 'Google’ın programı (agy) bu bilgisayarda bulunamadı. Kurulmadan Gemini cevap veremez.',
};

// The folder with the videos, also while one of its films is open.
const rootNow = () => state.house?.root ?? state.house?.open ?? undefined;

// Asks once for a folder, or for all of them: null when the user would rather not.
const sheet = $('#firm');
let asked = null; // the folder the open question is about
const ask = (by) => new Promise((done) => {
  asked = rootNow();
  const { name, to, at } = namesOf(by);
  $('h1', sheet).textContent = `${name} çalışsın mı?`;
  $('div', sheet).replaceChildren(...[
    `Bundan sonra yazdıkların, çekimlerinden küçük resimler, yazıya dökülmüş konuşmalar ve çizelgenin hali ${at} gider. Videoların kendisi ${to} verilmez.`,
    ...ABOUT[by], 'Bu klasör ve ondan yapılan filmler için geçerli olur. İstediğin an aynı kutudan geri dönebilirsin.',
  ].map((t) => el('p', {}, t)));
  $('#everywhere-too').checked = false;
  let said = null;
  $('#usefirm').textContent = `${name} çalışsın`;
  $('#usefirm').onclick = () => { said = { yes: true, always: $('#everywhere-too').checked }; sheet.close(); };
  $('#nofirm').onclick = () => sheet.close();
  sheet.onclose = () => done(said);
  sheet.showModal();
});

async function choose(what, box) {
  const model = box.value;
  const [by, root] = [byOf(model), rootNow()];
  const said = state.house.asks?.includes(by) ? await ask(by) : {};
  try { if (said) { const { missing } = await post(what, { model, root, ...said }); if (missing) toast(MISSING[missing]); } } catch (e) { toast(e.message); }
  draw();
}
const BOXES = [['#model', 'model'], ['#ideamodel', 'studioModel']];
function draw() {
  if (sheet.open && asked !== rootNow()) sheet.close();
  for (const [box, what] of BOXES) $(box).replaceChildren(...(state.house?.models ?? []).map((m) => el('option', { value: m.id, selected: m.id === state.house[what] }, m.name)));
  const { name, to } = talker();
  $('#chat-tab').textContent = name;
  $('#words').setAttribute('aria-label', `${to} yaz`);
}
for (const [box, what] of BOXES) $(box).onchange = (e) => choose(what, e.target);
on(['house'], draw);

// Why there was no answer, in words for the user.
const LOGIN = {
  claude: 'Düğmeye bas, açılan sayfada hesabını onayla, sonra mesajını yeniden gönder.',
  gpt: 'Bilgisayarındaki ChatGPT uygulamasını açıp hesabınla gir, sonra mesajını yeniden gönder.',
  gemini: 'Başlat’tan PowerShell’i aç, “agy login” yazıp Enter’a bas, açılan sayfada Google hesabınla gir, sonra mesajını yeniden gönder.',
};
export function whyOf(item) {
  const at = item.resets ? new Date(item.resets * 1000).toLocaleString('tr', { weekday: 'long', hour: '2-digit', minute: '2-digit' }) : null;
  const by = item.by ?? 'claude';
  const { name, of } = namesOf(by);
  return {
    login: `${of} girişi yenilenmeli. ${LOGIN[by]}`,
    limit: `${name} kullanım limitin doldu${at ? `, ${at} yenileniyor` : ''}. O zamana kadar yukarıdaki kutudan başka birini seçebilir ya da fareyle düzeltmeye devam edebilirsin.${at || !item.text ? '' : `\n(${item.text})`}`,
    missing: MISSING[by] ?? 'Bu bilgisayarda Claude Code bulunamadı. Kurulu olması ve hesabına girilmiş olması gerekiyor. Fareyle düzeltme onsuz da çalışır.',
    server: `${name} şu an cevap veremiyor. Biraz sonra yeniden dene.`,
    refused: `${name} bunu yapmak istemedi. Başka türlü anlatmayı ya da yukarıdaki kutudan başka birini dene.`,
    loose: `${name} izin verilmeyen bir iş yaptı, bu yüzden Kurgu onu durdurdu. Şimdilik yukarıdaki kutudan başka birini seç.`,
    broken: by === 'claude' ? 'Claude Code bu bilgisayarda çalışmıyor. Yeniden kurman gerekebilir. Fareyle düzeltme onsuz da çalışır.' : `${of} programı bu bilgisayarda çalışmadı. Güncel olduğuna bak ya da yukarıdaki kutudan başka birini seç.`,
  }[item.trouble] ?? `${name} cevap veremedi: ${item.text}`;
}
// Whose answer that is, where another one answered before it.
export function signed(items, i) {
  const [by, before] = [items[i], items.slice(0, i).findLast((x) => x.who === 'claude')].map((x) => x?.by ?? 'claude');
  return by !== before && el('small', { class: 'by' }, namesOf(by).name);
}
