// Connecting an account as it is seen and used, in a real browser. The places are a stand-in.
import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { eventually, pages, skip } from './page.mjs';
import { openPlaces } from './stand-in-places.mjs';

const { open } = pages('say.mp4');
const has = (page, query, words) => page.until((q, w) => { const e = document.querySelector(q); return e && !e.closest('[hidden]') && e.innerText.includes(w); }, query, words);
const press = (page, box, words) => page.until((q, w) => { const b = [...document.querySelectorAll(`${q} button`)].find((x) => x.innerText.trim() === w && !x.disabled); b?.click(); return !!b; }, box, words);
const fill = (page, query, value) => page.evaluate((q, v) => { const e = document.querySelector(q); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, query, value);
const shot = async (page, name) => { if (process.env.SHOTS) await page.shot(join(process.env.SHOTS, `${name}.png`)); };
const freePort = async () => { const s = createServer(); await new Promise((done) => { s.listen(0, '127.0.0.1', done); }); const { port } = s.address(); await new Promise((done) => { s.close(done); }); return port; };
const sent = async (asked, n = 1) => { await eventually(() => asked.filter(([w, u]) => w === 'openPage' && /oauth|auth/.test(u)).length === n); return new URL(asked.findLast(([w]) => w === 'openPage')[1]); };
const backWith = (url, code) => { const to = new URL(url.searchParams.get('redirect_uri')); to.searchParams.set('code', code); to.searchParams.set('state', url.searchParams.get('state')); return to.href; };

let net;
before(async () => { net = await openPlaces({}); process.env.KURGU_POST = net.url; });
after(() => net?.close());

describe('connecting an account', { concurrency: 2, skip }, () => {
  test('two values and a sign-in in the browser are all it takes', open('add say 0-3', async ({ page, asked }) => {
    await page.click('#views [data-view="calendar"]');
    await page.click('#connect');
    await has(page, '#signin', 'Şifreni Kurgu görmez');
    await shot(page, 'giriş-1');
    await page.click('#signin [data-door="meta"]');
    await page.click('#site');
    await eventually(() => asked.some(([, u]) => u === 'https://developers.facebook.com/apps'));
    // The address in the steps is the one in the box.
    const back = `http://localhost:${await freePort()}/baglan/`;
    await fill(page, '#backto', back);
    await has(page, '#signin ol', back);
    await shot(page, 'giriş-2');
    await page.click('#gosign');
    await has(page, '#signin .status', 'birlikte yaz');
    page.troubles.length = 0; // the refusal that was asked for
    await fill(page, '#appid', 'uygulama');
    await fill(page, '#appsecret', 'uygulama-sirri');
    await page.click('#gosign');
    const url = await sent(asked);
    await has(page, '#signin', 'Sonrası kendiliğinden olur');
    await shot(page, 'giriş-3');
    await fetch(backWith(url, 'kod-1'));
    await has(page, '#signed', '@ornek');
    await shot(page, 'giriş-4');
    await press(page, '#signin', 'Tamam');
    await has(page, '#accounts', 'Örnek Sayfa');
    // The secret is nowhere on the page, and it is not asked for again.
    assert.equal(await page.evaluate(() => document.documentElement.outerHTML.includes('uygulama-sirri')), false);
    await page.click('#connect');
    await page.click('#signin [data-door="meta"]');
    await has(page, '#signin', 'Uygulaman kayıtlı');
    assert.equal(await page.evaluate(() => document.querySelector('#appid').closest('[hidden]') !== null), true);
    await page.click('#otherapp');
    assert.equal(await page.evaluate(() => document.querySelector('#appid').closest('[hidden]')), null);
  }));

  test('what the browser ended at is pasted, a wrong one is said, and a refusal keeps what was written', open('add say 0-3', async ({ page, asked }) => {
    await page.click('#views [data-view="calendar"]');
    await page.click('#connect');
    await page.click('#signin [data-door="linkedin"]');
    await fill(page, '#backto', 'https://ornek.test/geri');
    await fill(page, '#appid', 'uygulama');
    await fill(page, '#appsecret', 'yanlis-sir');
    await page.click('#gosign');
    await page.until(() => { const e = document.querySelector('#pasted'); if (e) e.value = 'https://ornek.test/geri?code=x&state=baska'; return !!e; });
    await page.click('#gopaste');
    await has(page, '#signin .status', 'şimdiki girişten değil');
    page.troubles.length = 0; // the refusal that was asked for
    await fill(page, '#pasted', backWith(await sent(asked), 'kod-2'));
    await page.click('#gopaste');
    await has(page, '#signin .status', 'LinkedIn kabul etmedi');
    assert.equal(await page.evaluate(() => document.querySelector('#appid').value), 'uygulama');
    await fill(page, '#appsecret', 'uygulama-sirri');
    await page.click('#gosign');
    const url = await sent(asked, 2);
    await page.until(() => !!document.querySelector('#pasted'));
    await fill(page, '#pasted', backWith(url, 'kod-3'));
    await page.click('#gopaste');
    await has(page, '#signed', 'Örnek Kişi');
    await press(page, '#signin', 'Tamam');
    // A key by hand, for the same account.
    await page.click('#connect');
    await page.click('#signin [data-door="linkedin"]');
    await page.click('#byhand summary');
    await fill(page, '#handkey', 'li-elden');
    await page.click('#gokey');
    await page.until(() => !document.querySelector('#signin').open);
    assert.equal(await page.evaluate(() => document.querySelectorAll('#accounts li').length), 1);
  }));
});
