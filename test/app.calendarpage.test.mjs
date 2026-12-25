// The calendar and the sheet a film is posted from, as they are seen and used, in a real browser. The places are a stand-in.
import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { media, tempDir } from './helpers.mjs';
import { eventually, pages, skip } from './page.mjs';
import { makePanel } from './stand-in-panel.mjs';
import { openPlaces } from './stand-in-places.mjs';

const { open } = pages('say.mp4');
const ACCOUNTS = [
  { platform: 'youtube', name: 'Örnek Kanal', remote: 'UC1', creds: { accessToken: 'YT-ANAHTARI-0123456789012345', refreshToken: 'YTR-0123456789012345' }, expires: Date.now() + 9e9 },
  { platform: 'facebook', name: 'Örnek <b>Sayfa</b>', remote: '55', creds: { accessToken: 'SAYFA-ANAHTARI-0123456789012345' } },
];
const has = (page, query, words) => page.until((q, w) => { const e = document.querySelector(q); return e && !e.closest('[hidden]') && e.innerText.includes(w); }, query, words);
const press = (page, box, words) => page.until((q, w) => { const b = [...document.querySelectorAll(`${q} button`)].find((x) => x.innerText.trim() === w && !x.disabled); b?.click(); return !!b; }, box, words);
const shut = (page, id) => page.until((i) => !document.querySelector(i).open, id);
const fill = (page, query, value) => page.evaluate((q, v) => { const e = document.querySelector(q); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, query, value);
const shot = async (page, name) => { if (process.env.SHOTS) await page.shot(join(process.env.SHOTS, `${name}.png`)); };
const two = (n) => String(n).padStart(2, '0');
const local = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`; };
const planned = (plan) => { const file = join(tempDir(), 'plan.json'); writeFileSync(file, JSON.stringify(plan)); return { env: { STAND_IN_PLAN: file }, every: 200 }; };
const made = (dir, folder, ...files) => { mkdirSync(join(dir, 'Bitenler', folder), { recursive: true }); for (const [name, from] of files) copyFileSync(media(from), join(dir, 'Bitenler', folder, name)); };
const ready = async ({ page, home, dir }) => {
  makePanel(join(home, 'Masaüstü'), { accounts: ACCOUNTS }).db.close();
  made(dir, 'Sayaç', ['Sayaç_yatay.mp4', 'say.mp4']);
  await page.click('#views [data-view="calendar"]');
};

let net;
before(async () => { net = await openPlaces({}); process.env.KURGU_POST = net.url; });
after(() => net?.close());

describe('the calendar', { concurrency: 2, skip }, () => {
  test('the accounts are taken, and a film goes out with the words Claude wrote and the user changed', open('add say 0-3', async ({ page, home, dir, asked }) => {
    await ready({ page, home, dir });
    await has(page, '#days', 'Önce sağdaki düğmeyle hesaplarını al');
    await shot(page, '1-boş');
    await page.click('#take');
    await has(page, '#accounts', 'Örnek <b>Sayfa</b>');
    assert.equal(await page.evaluate(() => document.querySelector('#take').innerText), 'Panelden yeniden al');
    await page.click('#sharefilm');
    await press(page, '#films li', 'Paylaş');
    await has(page, '#share', 'Sayaç');
    // Nothing is chosen by itself, and nothing goes out without an account.
    await page.click('#shareit');
    await has(page, '#toast', 'En az bir hesap seç');
    await page.click('#share .accounts li:nth-child(2) input');
    await has(page, '#share .accounts li:nth-child(2)', 'YouTube bir başlık istiyor');
    await has(page, '#share .remarks', 'YouTube Studio');
    await page.click('#share .accounts li:nth-child(2) input');
    await page.click('#share .accounts li:nth-child(1) input');
    // While Claude writes nobody else does.
    assert.equal(await page.evaluate(() => { document.querySelector('#claudewrites').click(); return document.querySelector('#sharetext').readOnly; }), true);
    await page.until(() => document.querySelector('#sharetext')?.value === 'Say bakalım');
    await fill(page, '#sharetext', 'Say bakalım. #sayaç');
    await shot(page, '2-paylaş');
    await page.click('#shareit');
    await shut(page, '#share');
    await page.until(() => window.kurgu.state.calendar.posts[0]?.sends[0].state === 'posted');
    assert.equal(net.posts.at(-1).text, 'Say bakalım. #sayaç');
    await page.click('#views [data-view="calendar"]');
    await press(page, '#days', 'Geçmiş (1)');
    await has(page, '#past', 'Paylaşıldı');
    await page.click('#past button');
    await press(page, '#share', 'Sayfada gör');
    await eventually(() => asked.at(-1)?.[0] === 'openPage');
    assert.match(asked.at(-1)[1], /^https:\/\/www\.facebook\.com\//);
    // The other account goes with two presses.
    await page.key('Escape');
    await press(page, '#accounts li:nth-child(2)', 'Çıkar');
    assert.equal(await page.evaluate(() => window.kurgu.state.calendar.accounts.length), 2);
    await press(page, '#accounts li:nth-child(2)', 'Çıkarılsın mı?');
    await page.until(() => window.kurgu.state.calendar.accounts.length === 1);
  }, { options: planned([['TITLE', 'SAY TITLE: Sayaç\\nTEXT: Say bakalım']]) }));

  test('a film waits for its day, is given another one, and is taken back', open('add say 0-3', async ({ page, home, dir }) => {
    await ready({ page, home, dir });
    await page.click('#take');
    await page.until(() => window.kurgu.state.calendar.accounts.length === 2);
    await page.click('#sharefilm');
    await press(page, '#films li', 'Paylaş');
    await page.click('#share .accounts li:nth-child(1) input');
    await fill(page, '#sharetext', 'Bekler');
    await page.click('#later');
    const [first, second] = [Date.now() + 10 * 86_400_000, Date.now() + 12 * 86_400_000];
    await fill(page, '#shareat', local(first));
    assert.equal(await page.evaluate(() => document.querySelector('#shareit').innerText), 'Takvime koy');
    assert.equal(await page.evaluate(() => document.querySelector('#sharetext').readOnly), false);
    await page.click('#shareit');
    await shut(page, '#share');
    await page.click('#views [data-view="calendar"]');
    await has(page, '#days', 'Saatini bekliyor');
    await has(page, '#quiet', 'Bilgisayar açılınca arkada çalışsın');
    await shot(page, '3-bekleyen');
    await page.click('#days [data-post]');
    await page.until(() => document.querySelector('#sharetext')?.value === 'Bekler');
    await fill(page, '#shareat', local(second));
    await press(page, '#share', 'Kaydet');
    await shut(page, '#share');
    await page.until((d) => new Date(window.kurgu.state.calendar.posts[0].at).getDate() === d, new Date(second).getDate());
    await page.click('#days [data-post]');
    await press(page, '#share', 'Paylaşmaktan vazgeç');
    await press(page, '#share', 'Emin misin?');
    await page.until(() => !window.kurgu.state.calendar.posts.length && !document.querySelector('#share').open);
  }, { options: planned([]) }));

  test('a rule is made, shows its days, is switched off and removed', open('add say 0-3', async ({ page, home, dir, asked }) => {
    await ready({ page, home, dir });
    await has(page, '#rules', 'Mesela');
    assert.equal(await page.evaluate(() => document.querySelector('#newrule').disabled), true);
    await page.click('#take');
    await page.until(() => window.kurgu.state.calendar.accounts.length === 2);
    await page.click('#newrule');
    // A day four days from now, so that nothing is made for it yet.
    const far = new Date(Date.now() + 5 * 86_400_000);
    const day = ((far.getDay() + 6) % 7) + 1;
    await page.evaluate((d) => { for (const i of document.querySelectorAll('[name="day"]')) if (i.checked !== (Number(i.value) === d)) i.click(); }, day);
    await page.click('#saverule');
    await has(page, '#toast', 'Nasıl bir film');
    await fill(page, '#like', 'Kısa, eğlenceli bir ürün filmi');
    await page.click('#rulesheet [value="self"]');
    await has(page, '#rulesheet .self', 'sen izlemeden');
    await shot(page, '4-kural');
    await page.click('#rulesheet [value="ask"]');
    await page.click('#saverule');
    await page.until(() => document.querySelector('#ways').open); // how films are made was not said yet
    await page.click('[data-way="plain"]');
    await shut(page, '#rulesheet');
    await has(page, '#rules', '19:00');
    await has(page, '#rules', 'Her filmde onayını sorar');
    assert.equal(await page.evaluate(() => document.querySelectorAll('#days .ghost').length), 4);
    await has(page, '#days .ghost', 'yapılacak');
    await shot(page, '5-takvim');
    await page.click('#quiet input');
    await eventually(() => asked.some(([what, on]) => what === 'startWithWindows' && on === true));
    await press(page, '#rules', 'Kapat');
    await page.until(() => !document.querySelector('#days .ghost') && window.kurgu.state.calendar.rules[0].on === false);
    await press(page, '#rules', 'Değiştir');
    await page.evaluate(() => { document.querySelector('[name="how"][value="month"]').click(); document.querySelector('#dates').value = '1, 15'; });
    await page.click('#saverule');
    await has(page, '#rules', 'Her ayın 1. ve 15. günü 19:00');
    await press(page, '#rules', 'Sil');
    await press(page, '#rules', 'Silinsin mi?');
    await page.until(() => !window.kurgu.state.calendar.rules.length);
    assert.equal(JSON.parse(readFileSync(join(home, 'calendar.json'), 'utf8')).rules.length, 0);
  }, { options: planned([]) }));
});
