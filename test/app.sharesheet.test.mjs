// The sheet of a post that is there already: what its buttons say and do, and that nothing the user wrote is lost. In a real browser,
// with a stand-in for the places.
import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { changeStudio } from '../src/studio.mjs';
import { idOf, openVault } from '../src/app/vault.mjs';
import { markOf } from '../src/app/outputs.mjs';
import { media, tempDir } from './helpers.mjs';
import { startHouse } from './house.mjs';
import { pages, skip } from './page.mjs';
import { makePanel } from './stand-in-panel.mjs';
import { openPlaces } from './stand-in-places.mjs';
import { openPage } from './window.mjs';

const { copy } = pages('say.mp4');
const HOUR = 3_600_000;
const ACCOUNTS = [
  { platform: 'facebook', name: 'Örnek Sayfa', remote: '55', creds: { accessToken: 'SAYFA-0123456789012345' } },
  { platform: 'youtube', name: 'Örnek Kanal', remote: 'UC1', creds: { accessToken: 'YT-0123456789012345', refreshToken: 'YTR' }, expires: Date.now() + 9e9 },
  { platform: 'tiktok', name: 'ornek', remote: '3', creds: { accessToken: 'TT-0123456789012345' }, expires: Date.now() + 9e9 },
];
const [FB, YT, TT] = ACCOUNTS.map(idOf);
const OTHER = idOf({ platform: 'facebook', remote: '77' });
const FILM = 'Kural filmi/Kural filmi_dikey.mp4';
const seal = async (b) => Buffer.from(b.map((x) => x ^ 90));
const has = (page, query, words) => page.until((q, w) => { const e = document.querySelector(q); return e && !e.closest('[hidden]') && e.innerText.includes(w); }, query, words);
const press = (page, box, words) => page.until((q, w) => { const b = [...document.querySelectorAll(`${q} button`)].find((x) => x.innerText.trim() === w && !x.disabled); b?.click(); return !!b; }, box, words);
const fill = (page, query, value) => page.evaluate((q, v) => { const e = document.querySelector(q); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, query, value);
const text = (page, query) => page.evaluate((q) => document.querySelector(q)?.innerText ?? '', query);
const buttons = (page) => page.evaluate(() => [...document.querySelectorAll('#share .foot button')].map((b) => b.innerText));
const row = (page, id) => page.click(`#days [data-post="${id}"]`);

let net;
before(async () => { net = await openPlaces({}); process.env.KURGU_POST = net.url; });
after(() => net?.close());

// posts(mark): what is in the calendar when it opens, of a film that was made for a rule.
const sheet = (posts, work, { rules = true, accounts = ACCOUNTS, options } = {}) => async () => {
  const dir = await copy('add say 0-3');
  const home = tempDir();
  mkdirSync(join(dir, 'Bitenler', 'Kural filmi'), { recursive: true });
  for (const n of ['dikey', 'yatay']) copyFileSync(media('say.mp4'), join(dir, 'Bitenler', 'Kural filmi', `Kural filmi_${n}.mp4`));
  await changeStudio(dir, (s) => { s.ideas.push({ id: 'f1', title: 'Kural filmi', line: 'Bir satır', style: 'komik', seconds: 6, shapes: ['9:16'], scenes: [{ at: '0-6', see: 'sayaç' }], state: 'done', by: 'rule', slot: 'r1:2030-01-01', at: new Date().toISOString(), files: [{ name: `Bitenler/${FILM}`, shape: '9:16', seconds: 6 }] }); s.next = 2; });
  if (accounts.length) await (await openVault({ home, seal, unseal: seal })).put(accounts);
  const mark = markOf(join(dir, 'Bitenler', FILM));
  const send = (account, more) => ({ account, platform: { [FB]: 'facebook', [YT]: 'youtube', [TT]: 'tiktok' }[account], name: FILM, mark, state: 'waiting', ...more });
  const of = (id, more) => ({ id, root: dir, idea: 'f1', film: 'Kural filmi', title: 'Başlık', text: 'ESKİ metin', at: Date.now() + 60 * HOUR, ok: 'user', phase: 'set', sends: [send(FB)], ...more });
  const rule = { id: 'r1', root: dir, days: [], dates: [31], time: '19:00', every: 1, like: 'Kısa bir film', accounts: [FB], self: false, ahead: 1, on: false, from: '2026-12-24' };
  writeFileSync(join(home, 'calendar.json'), JSON.stringify({ next: 9, rules: rules ? [rule] : [], posts: posts(of, send) }));
  const app = await startHouse({ home, every: 400, ...options });
  let page;
  try {
    page = await openPage(app.house.door());
    await app.post('open', { dir });
    await page.until((d) => window.kurgu?.state.house?.open === d && !!window.kurgu.state.calendar && !!window.kurgu.state.studio, dir);
    await page.click('#views [data-view="calendar"]');
    await page.until(() => window.kurgu.state.studio.films?.length > 0);
    await work({ ...app, dir, home, page });
    assert.deepEqual(page.troubles, []);
  } finally { await page?.close(); await app.house.close(); }
};

describe('the sheet of a post', { concurrency: 2, skip }, () => {
  test('its button says whether it goes out at once, and what goes out is what stands in the boxes', sheet((of, send) => [
    of('p1', { rule: 'r1', slot: 'r1:2030-01-01', ok: false, phase: 'asks' }),
    of('p2', { at: Date.now() - HOUR, text: 'BAYAT metin', sends: [send(FB, { state: 'failed', why: 'Olmadı.' })] }),
  ], async ({ page }) => {
    await row(page, 'p1');
    await has(page, '#approvepost', 'Onayla');
    assert.deepEqual([await text(page, '#approvepost'), await text(page, '#share .status')], ['Onayla', '']);
    await page.click('#atonce');
    assert.equal(await text(page, '#approvepost'), 'Onayla, şimdi paylaş');
    // Escape does not throw away what was changed at the first press.
    await page.key('Escape');
    await has(page, '#toast', 'bir daha Escape');
    assert.equal(await page.evaluate(() => document.querySelector('#share').open), true);
    await press(page, '#share', 'Kapat');
    await row(page, 'p2');
    await page.until(() => document.querySelector('#sharetext')?.value === 'BAYAT metin');
    assert.deepEqual(await buttons(page), ['Şimdi paylaş', 'Paylaşmaktan vazgeç', 'Kapat']);
    await fill(page, '#sharetext', 'YENİ metin');
    await page.click('#later');
    assert.equal(await text(page, '#savepost'), 'Kaydet');
    await page.click('#atonce');
    await page.click('#savepost');
    await page.until(() => window.kurgu.state.calendar.posts.find((p) => p.id === 'p2').sends[0].state === 'posted');
    assert.deepEqual(net.posts.filter((p) => /^(BAYAT|YENİ)/.test(p.text)).map((p) => p.text), ['YENİ metin']);
  }));

  test('a film that YouTube has: that it has to be removed there is said, and believed only once it is gone', sheet((of, send) => {
    const due = Date.now() + 60 * HOUR;
    net.things.set('yt-orada', { id: 'yt-orada', kind: 'yt', posted: { due } });
    return [of('p1', { at: due, sends: [send(YT, { state: 'planned', remote: { video: 'yt-orada' } })] })];
  }, async ({ page }) => {
    await row(page, 'p1');
    await has(page, '#share .status', 'Orada bekliyor');
    // Nothing is offered that could not be done.
    assert.deepEqual([await buttons(page), await page.evaluate(() => !!document.querySelector('#sharetext'))], [['Kapat'], false]);
    await press(page, '#share .status', 'Orada sildim');
    await has(page, '#toast', 'hâlâ YouTube');
    page.troubles.length = 0; // the refusal that was asked for
    net.things.get('yt-orada').posted = undefined;
    await press(page, '#share .status', 'Orada sildim');
    await page.until(() => !document.querySelector('#share').open && !window.kurgu.state.calendar.posts.length);
  }));

  test('taking back what YouTube does not give back is not passed over in silence', sheet((of, send) => {
    const due = Date.now() + 60 * HOUR;
    net.things.set('yt-kalan', { id: 'yt-kalan', kind: 'yt', posted: { due } });
    return [of('p1', { at: due, sends: [send(YT, { state: 'planned', remote: { video: 'yt-kalan' } }), send(FB)] })];
  }, async ({ page }) => {
    await row(page, 'p1');
    await has(page, '#share .who', 'Burada değiştirdiğin ona geçmez');
    await press(page, '#share .foot', 'Paylaşmaktan vazgeç');
    await press(page, '#share .foot', 'Emin misin?');
    await has(page, '#toast', 'Oradan sen sil');
    await has(page, '#share .status', 'YouTube Studio');
    assert.equal(await page.evaluate(() => document.querySelector('#share').open), true);
    await press(page, '#share .foot', 'Kapat');
    await has(page, '#yours', 'Sen oradan silmezsen');
  }));

  test('what is being written stays when something is different around it', sheet((of, send) => [of('p1', { at: Date.now() + 240 * HOUR, sends: [send(OTHER, { platform: 'facebook' })] })], async ({ page, post }) => {
    net.next(/\/77\/video/, { status: 503, body: { error: { message: 'later', code: 2 } } });
    await row(page, 'p1');
    await page.until(() => document.querySelector('#sharetext')?.value === 'ESKİ metin');
    await fill(page, '#sharetext', 'Yazıyorum');
    // It is sent just now, and does not get there.
    assert.equal((await post('calendar', { does: 'share', id: 'p1', sends: { [OTHER]: FILM }, title: 'Başlık', text: 'ESKİ metin', at: null })).status, 200);
    await page.until(() => { const [s] = window.kurgu.state.calendar.posts[0].sends; return s.state === 'waiting' && s.again > 0; });
    assert.equal(await page.evaluate(() => document.querySelector('#sharetext')?.value), 'Yazıyorum');
    await has(page, '#savepost', 'Kaydet');
    await has(page, '#share .status', 'yeniden denenecek');
  }, { accounts: [{ ...ACCOUNTS[0], remote: '77' }] }));

  test('accounts that come while a text is being written leave it alone', sheet(() => [], async ({ page, home, post }) => {
    makePanel(join(home, 'Masaüstü'), { accounts: ACCOUNTS }).db.close();
    await page.click('#sharefilm');
    await press(page, '#films li', 'Paylaş');
    await fill(page, '#sharetext', 'Baştan yazdım');
    await press(page, '#share .who', 'Hesap bağla');
    await has(page, '#signin', 'YouTube');
    await press(page, '#signin', 'Kapat');
    assert.equal((await post('calendar', { does: 'takeAccounts' })).status, 200);
    await page.until(() => document.querySelectorAll('#share .accounts li').length === 3);
    assert.equal(await page.evaluate(() => document.querySelector('#sharetext').value), 'Baştan yazdım');
    await has(page, '#shareit', 'Şimdi paylaş');
    await page.click('#share .accounts li:nth-child(3) input');
    await has(page, '#share .remarks', 'metni almaz');
  }, { accounts: [] }));

  test('a film whose accounts are gone gets others, and what no rule stands behind is not made anew', sheet((of) => [
    of('p1', { rule: 'r1', slot: 'r1:2030-01-01', ok: false, phase: 'asks', sends: [], why: 'Kuralın hesapları artık burada değil.' }),
    of('p2', { rule: 'r1', slot: 'r1:2030-01-02', ok: false, phase: 'skipped', sends: [], film: null, idea: null }),
  ], async ({ page }) => {
    // A turn that is still to come does not lie among what is over.
    await has(page, '#days', 'Bu sefer geçildi');
    await row(page, 'p2');
    assert.deepEqual(await buttons(page), ['Kapat']);
    await press(page, '#share', 'Kapat');
    await row(page, 'p1');
    await page.until(() => !!document.querySelector('#share video'));
    await page.click('#share .accounts li:nth-child(1) input');
    await page.click('#approvepost');
    await page.until(() => window.kurgu.state.calendar.posts.find((p) => p.id === 'p1').phase === 'set');
  }, { rules: false }));

  test('a box that could not do what it says does not stay ticked, and a picture pasted here goes nowhere unseen', sheet((of) => [of('p1', { at: Date.now() + 240 * HOUR })], async ({ page }) => {
    await page.click('#quiet input');
    await has(page, '#toast', 'Olmadı');
    assert.equal(await page.evaluate(() => document.querySelector('#quiet input').checked), false);
    page.troubles.length = 0; // the refusal that was asked for
    const taken = await page.evaluate(() => { const d = new DataTransfer(); d.items.add(new File([new Uint8Array(9)], 'x.png', { type: 'image/png' })); const e = new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }); document.body.dispatchEvent(e); return e.defaultPrevented; });
    assert.equal(taken, false);
  }, { options: { windows: { startWithWindows: async () => { throw new Error('no'); } } } }));
});
