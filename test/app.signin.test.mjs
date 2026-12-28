// Signing in to the places without the panel: the user's own program there, their browser, and the way back.
import test, { after, before, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tempDir } from './helpers.mjs';
import { startHouse } from './house.mjs';
import { openPlaces } from './stand-in-places.mjs';

const APP = { id: 'uygulama', secret: 'uygulama-sirri' };
let net, openVault, idOf;
before(async () => { net = await openPlaces(); process.env.KURGU_POST = net.url; ({ openVault, idOf } = await import('../src/app/vault.mjs')); });
beforeEach(() => net.clear());
after(() => net.close());
const freePort = async () => { const s = createServer(); await new Promise((done) => { s.listen(0, '127.0.0.1', done); }); const { port } = s.address(); await new Promise((done) => { s.close(done); }); return port; };

const app = (work, options) => async () => {
  const a = await startHouse({ every: 100, ...options });
  const w = a.watch();
  const does = (what, body = {}) => a.post('calendar', { does: what, ...body });
  const back = `http://localhost:${await freePort()}/baglan/`;
  // Begins, and says what the browser was sent to.
  const begin = async (door, more = {}) => {
    const r = await does('connect', { door, ...APP, back, ...more });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    await w.until((s) => s.calendar.signing?.step === 'waits');
    return new URL(a.asked.findLast(([what]) => what === 'openPage')[1]);
  };
  // What the place does when the user has said yes there.
  const comeBack = (url, more = {}) => { const to = new URL(url.searchParams.get('redirect_uri')); for (const [k, v] of Object.entries({ code: `kod-${Math.random()}`, state: url.searchParams.get('state'), ...more })) to.searchParams.set(k, v); return to.href; };
  const done = () => w.until((s) => s.calendar?.signing?.step === 'done' || s.calendar?.signing?.error);
  try { await w.until((s) => s.calendar); await work({ ...a, does, begin, comeBack, back, done, state: w.state, until: w.until, w }); } finally { w.stop(); await a.house.close(); }
};

describe('signing in', () => {
  test('Instagram and Facebook come together, and the browser brings the answer by itself', app(async ({ begin, comeBack, back, done, state, home, w }) => {
    const url = await begin('meta');
    assert.deepEqual([url.host, url.searchParams.get('client_id'), url.searchParams.get('redirect_uri')], ['www.facebook.com', 'uygulama', back]);
    assert.match(url.searchParams.get('scope'), /instagram_content_publish/);
    assert.equal(url.href.includes(APP.secret), false);
    assert.equal(state.calendar.signing.step, 'waits');
    const page = await fetch(comeBack(url));
    assert.match(await page.text(), /Kurgu/);
    await done();
    assert.equal(state.calendar.signing.error ?? null, null);
    assert.deepEqual(state.calendar.accounts.map((a) => [a.platform, a.name, a.ends]).sort(), [['facebook', 'Öteki Sayfa', null], ['facebook', 'Örnek Sayfa', null], ['instagram', '@ornek', null]].sort());
    // The same as when they came out of the panel: films wait for them by that name.
    assert.ok(state.calendar.accounts.some((a) => a.id === idOf({ platform: 'instagram', remote: '66' })));
    assert.equal(state.calendar.doors.meta.has, true);
    // No key and no secret comes to the page or lies about.
    const all = JSON.stringify(w.history) + readFileSync(join(home, 'accounts.json'), 'utf8');
    for (const s of [APP.secret, 'sayfa-55-anahtari', 'uzun-', 'kod-']) assert.equal(all.includes(s), false, s);
  }));

  test('YouTube: a key that renews itself, and the check that only we can use the code', app(async ({ begin, comeBack, done, state }) => {
    const url = await begin('youtube');
    assert.deepEqual([url.host, url.searchParams.get('access_type'), url.searchParams.get('prompt'), url.searchParams.get('code_challenge_method')], ['accounts.google.com', 'offline', 'consent', 'S256']);
    await fetch(comeBack(url));
    await done();
    assert.deepEqual(state.calendar.accounts.map((a) => [a.platform, a.name, a.ends, a.id]), [['youtube', 'Örnek Kanal', null, idOf({ platform: 'youtube', remote: 'kanal' })]]);
    const { form } = net.asked.find((a) => a.name.includes('oauth2.googleapis.com'));
    assert.equal(createHash('sha256').update(form.code_verifier).digest('base64url'), url.searchParams.get('code_challenge'));
  }));

  test('TikTok: its own way of the same check', app(async ({ begin, comeBack, done, state }) => {
    const url = await begin('tiktok');
    assert.deepEqual([url.host, url.searchParams.get('client_key'), url.searchParams.get('scope')], ['www.tiktok.com', 'uygulama', 'user.info.basic,video.upload']);
    await fetch(comeBack(url));
    await done();
    assert.deepEqual(state.calendar.accounts.map((a) => [a.platform, a.name, a.id]), [['tiktok', 'Örnek', idOf({ platform: 'tiktok', remote: 'acik' })]]);
    const { form } = net.asked.find((a) => a.name.includes('/oauth/token/'));
    assert.equal(createHash('sha256').update(form.code_verifier).digest('hex'), url.searchParams.get('code_challenge'));
  }));

  test('LinkedIn: the profile, and the page of the firm with the same key; its number is remembered', app(async ({ begin, comeBack, done, state }) => {
    const url = await begin('linkedin', { org: 'https://www.linkedin.com/company/12345/admin/' });
    assert.match(url.searchParams.get('scope'), /w_member_social.*w_organization_social/);
    await fetch(comeBack(url));
    await done();
    assert.deepEqual(state.calendar.accounts.map((a) => [a.name, a.id, a.ends > Date.now() + 50 * 86_400_000]).sort(), [['Örnek Kişi', idOf({ platform: 'linkedin', remote: 'urn:li:person:kisi' }), true], ['Örnek Şirket', idOf({ platform: 'linkedin', remote: 'urn:li:organization:12345' }), true]].sort());
    assert.equal(state.calendar.doors.linkedin.org, '12345');
  }));

  test('the address can be pasted when the browser does not find the way back', app(async ({ begin, comeBack, does, done, state, until }) => {
    const url = await begin('linkedin', { back: 'https://ornek.test/geri' });
    // Of another try, or none at all: it goes on waiting.
    for (const bad of [comeBack(url, { state: 'baska' }), 'https://ornek.test/geri?state=x', '  ']) assert.notEqual((await does('pasted', { text: bad })).status, 200, bad);
    assert.equal(state.calendar.signing.step, 'waits');
    assert.equal((await does('pasted', { text: `  ${comeBack(url)}#_=_ ` })).status, 200);
    await done();
    assert.equal(state.calendar.accounts.length, 1);
    await does('unconnect');
    await until((s) => s.calendar.signing === null);
  }));

  test('the bare code does as well', app(async ({ begin, does, done, state }) => {
    await begin('youtube');
    assert.equal((await does('pasted', { text: 'kod-yalniz' })).status, 200);
    await done();
    assert.equal(state.calendar.accounts.length, 1);
  }));

  test('an answer nobody asked for changes nothing, and a no is told', app(async ({ begin, comeBack, back, state, until }) => {
    const url = await begin('meta');
    assert.equal((await fetch(comeBack(url, { state: 'baska' }))).status, 400);
    assert.equal((await fetch(new URL('/baska', back))).status, 404);
    assert.equal(state.calendar.signing.step, 'waits');
    await fetch(comeBack(url, { error: 'access_denied', code: '' }));
    await until((s) => s.calendar.signing?.error);
    assert.match(state.calendar.signing.error, /izin verilmedi/);
    assert.equal(state.calendar.accounts.length, 0);
    await assert.rejects(fetch(back)); // nobody listens any more
  }));

  test('what the place refuses is told without the secret, and the program is not kept', app(async ({ begin, comeBack, state, until, w }) => {
    const url = await begin('meta', { secret: 'yanlis-sir' });
    await fetch(comeBack(url));
    await until((s) => s.calendar.signing?.error);
    assert.match(state.calendar.signing.error, /Facebook kabul etmedi/);
    assert.equal(JSON.stringify(w.history).includes('yanlis-sir'), false);
    assert.equal(state.calendar.doors.meta.has, false);
  }));

  test('the next time neither the number nor the secret is asked for', app(async ({ begin, comeBack, done, does, back, state, asked, until }) => {
    await fetch(comeBack(await begin('youtube')));
    await done();
    await does('unconnect');
    await until((s) => s.calendar.signing === null);
    assert.equal(state.calendar.doors.youtube.back, back);
    const url = await begin('youtube', { id: '', secret: '', back: undefined });
    assert.deepEqual([url.searchParams.get('client_id'), url.searchParams.get('redirect_uri')], ['uygulama', back]);
    await fetch(comeBack(url));
    await until((s) => s.calendar.signing?.step === 'done');
    assert.equal(state.calendar.accounts.length, 1);
    assert.equal(asked.filter(([what]) => what === 'openPage').length, 2);
  }));

  test('what lacks or cannot be is said before the browser opens', app(async ({ does, asked, back }) => {
    for (const [more, says] of [[{ door: 'yok' }, /./], [{ door: 'meta', id: 'x' }, /gizli/], [{ door: 'meta', ...APP, back: 'baglan' }, /adres/], [{ door: 'linkedin', ...APP, back, org: 'morvan' }, /numara/]]) {
      const r = await does('connect', more);
      assert.notEqual(r.status, 200);
      assert.match(r.body.error, says);
    }
    const port = new URL(back).port;
    const s = createServer();
    await new Promise((done) => { s.listen(port, '127.0.0.1', done); });
    try { assert.match((await does('connect', { door: 'meta', ...APP, back })).body.error, /başka bir program/); } finally { s.close(); }
    assert.equal(asked.some(([what]) => what === 'openPage'), false);
  }));

  test('a key from the page of the place is enough for LinkedIn, and with the program for Meta', app(async ({ does, state, until }) => {
    assert.equal((await does('withKey', { door: 'linkedin', key: 'li-hazir' })).status, 200);
    assert.notEqual((await does('withKey', { door: 'meta', key: 'hazir-1' })).status, 200);
    assert.equal((await does('withKey', { door: 'meta', key: 'hazir-1', ...APP })).status, 200);
    await until((s) => s.calendar.accounts.length === 4);
    assert.deepEqual(state.calendar.accounts.map((a) => a.platform).sort(), ['facebook', 'facebook', 'instagram', 'linkedin']);
    assert.notEqual((await does('withKey', { door: 'youtube', key: 'x' })).status, 200);
  }));

  test('no page of the user is told as that', app(async ({ begin, comeBack, state, until }) => {
    net.pages = [];
    try {
      await fetch(comeBack(await begin('meta')));
      await until((s) => s.calendar.signing?.error);
      assert.match(state.calendar.signing.error, /Facebook sayfası/);
    } finally { net.pages = [{ id: '55', name: 'Örnek Sayfa', access_token: 'sayfa-55-anahtari' }]; }
  }));
});

describe('the programs of the user', () => {
  const lock = async (b) => Buffer.from(b.map((x) => x ^ 90));
  test('an account goes on renewing its key with the program it was given to', async () => {
    const vault = await openVault({ home: tempDir(), seal: lock, unseal: lock });
    const yt = (remote) => ({ platform: 'youtube', name: remote, remote, creds: { accessToken: 'a', refreshToken: 'b' } });
    await vault.put([yt('eski')], { youtube: { id: 'panelin', secret: '1' } });
    await vault.put([yt('yeni')], { youtube: { id: 'benim', secret: '2' } });
    const appOf = (remote) => vault.get(idOf({ platform: 'youtube', remote })).app.id;
    assert.deepEqual([appOf('eski'), appOf('yeni')], ['panelin', 'benim']);
    await vault.put([yt('eski')], { youtube: { id: 'benim', secret: '3' } });
    assert.deepEqual([appOf('eski'), vault.get(idOf({ platform: 'youtube', remote: 'yeni' })).app.secret], ['benim', '3']);
  });
});
