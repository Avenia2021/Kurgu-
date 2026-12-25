// The accounts: taken from the panel, kept behind the lock of Windows.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { findPanels, readPanel } from '../src/app/panel.mjs';
import { openVault } from '../src/app/vault.mjs';
import * as windows from '../src/app/windows.mjs';
import { tempDir } from './helpers.mjs';
import { makePanel } from './stand-in-panel.mjs';

const ACCOUNTS = [
  { platform: 'instagram', name: '@ornek', remote: '1784', creds: { accessToken: 'SAYFA-1', apiHost: 'graph.facebook.com' } },
  { platform: 'youtube', name: 'Örnek Kanal', remote: 'UC1', creds: { accessToken: 'YT-1', refreshToken: 'YTR-1' }, expires: 5 },
  { platform: 'x', name: 'başka', remote: '9', creds: { accessToken: 'X-1' } },
  { platform: 'tiktok', name: 'boş', remote: '3', creds: {} },
];
const APPS = { youtube: { id: 'yt-uygulama', secret: 'yt-gizli' }, linkedin: { id: 'li', secret: 'li-gizli' } };
// Stands in for the lock of Windows.
const seal = async (b) => Buffer.from(b.map((x) => x ^ 90));

describe('the panel', () => {
  test('is found beside other folders, and only read', async () => {
    const desk = tempDir();
    mkdirSync(join(desk, 'Fotoğraflar', 'data'), { recursive: true });
    writeFileSync(join(desk, 'not.txt'), 'x');
    const { dir, data, db } = makePanel(desk, { accounts: ACCOUNTS, apps: APPS });
    assert.deepEqual(findPanels([desk]), [dir]);
    assert.deepEqual(findPanels([dir]), [dir]);
    assert.deepEqual(findPanels([join(desk, 'yok')]), []);
    const before = readdirSync(data).map((f) => [f, statSync(join(data, f)).mtimeMs, statSync(join(data, f)).size]);
    // It is running all the while.
    const got = await readPanel(dir);
    assert.deepEqual(got.accounts.map((a) => [a.platform, a.name, a.remote, a.creds, a.expires]), [
      ['instagram', '@ornek', '1784', { accessToken: 'SAYFA-1', apiHost: 'graph.facebook.com' }, null],
      ['youtube', 'Örnek Kanal', 'UC1', { accessToken: 'YT-1', refreshToken: 'YTR-1' }, 5],
    ]);
    assert.deepEqual(got.apps, { youtube: { id: 'yt-uygulama', secret: 'yt-gizli' } });
    assert.deepEqual(readdirSync(data).map((f) => [f, statSync(join(data, f)).mtimeMs, statSync(join(data, f)).size]), before);
    db.close();
    assert.equal((await readPanel(dir)).accounts.length, 2);
  });
  test('says so when it cannot be read', async () => {
    const desk = tempDir();
    const { dir, data, db } = makePanel(desk, { accounts: ACCOUNTS });
    db.close();
    writeFileSync(join(data, 'secret.key'), randomBytes(32).toString('base64'));
    await assert.rejects(readPanel(dir), /the keys of the panel cannot be opened/);
    writeFileSync(join(data, 'morvan.db'), 'bozuk');
    await assert.rejects(readPanel(dir), /the panel cannot be read/);
    await assert.rejects(readPanel(join(desk, 'yok')), /there is no panel in/);
  });
});

describe('the vault', () => {
  const list = [{ platform: 'instagram', name: '@ornek', remote: '1784', creds: { accessToken: 'SAYFA-1' }, expires: null }, { platform: 'linkedin', name: 'Örnek', remote: 'urn:li:person:5', creds: { accessToken: 'LI-1', authorUrn: 'urn:li:person:5' }, expires: 900 }];
  test('keeps the keys unread, and an account is itself whenever it is taken again', async () => {
    const home = tempDir();
    const v = await openVault({ home, seal, unseal: seal });
    assert.deepEqual(v.list(), []);
    assert.deepEqual(await v.put(list, { youtube: { id: 'u', secret: 'COK-GIZLI' } }), { fresh: 2, renewed: 0 });
    const [ig, li] = v.list();
    assert.deepEqual([ig.platform, ig.name, li.ends, ig.ends], ['instagram', '@ornek', 900, null]);
    assert.equal(JSON.stringify(v.list()).includes('SAYFA-1'), false);
    const kept = readdirSync(home).map((f) => readFileSync(join(home, f), 'utf8')).join();
    for (const secret of ['SAYFA-1', 'LI-1', 'COK-GIZLI']) assert.equal(kept.includes(secret), false, secret);
    await v.change(ig.id, { trouble: 'login' });
    assert.equal(v.list()[0].trouble, 'login');

    const again = await openVault({ home, seal, unseal: seal });
    assert.equal(again.get(ig.id).creds.accessToken, 'SAYFA-1');
    assert.deepEqual(await again.put([{ ...list[0], name: '@yeni', creds: { accessToken: 'SAYFA-2' } }, { ...list[1], remote: 'urn:li:organization:7', creds: { accessToken: 'LI-1', authorUrn: 'urn:li:organization:7' } }], {}), { fresh: 1, renewed: 1 });
    const after = again.list();
    assert.deepEqual([after.length, after[0].id, after[0].name, after[0].trouble], [3, ig.id, '@yeni', null]);
    assert.equal(again.get(ig.id).creds.accessToken, 'SAYFA-2');
    assert.equal(again.get(ig.id).app, undefined);
    await again.forget(ig.id);
    assert.equal(again.list().length, 2);
    assert.equal(again.get(ig.id), null);
    // Films wait for it by its name: it comes back under the same one, and no other account ever gets that.
    await again.put(list, {});
    assert.deepEqual([again.get(ig.id).name, new Set(again.list().map((a) => a.id)).size], ['@ornek', 3]);
  });
  test('a lock that Windows does not open at once is tried again before anything counts as lost', async () => {
    const home = tempDir();
    await (await openVault({ home, seal, unseal: seal })).put(list, {});
    let [n, waited] = [0, 0];
    const v = await openVault({ home, seal, unseal: async (b) => { if (n++ < 2) throw new Error('no answer'); return seal(b); }, wait: async (ms) => { waited += ms; } });
    assert.deepEqual([v.list().length, v.lost, waited > 0], [list.length, false, true]);
  });
  test('that cannot be opened any more says so and can be filled anew', async () => {
    const home = tempDir();
    await (await openVault({ home, seal, unseal: seal })).put(list, {});
    const other = await openVault({ home, seal, unseal: async () => { throw new Error('not yours'); }, wait: async () => {} });
    assert.deepEqual([other.list(), other.lost], [[], true]);
    await other.put(list, {});
    assert.equal(other.lost, false);
    assert.equal((await openVault({ home, seal, unseal: seal })).list().length, 2);
    // Those that could not be opened are not gone.
    assert.equal(readdirSync(home).filter((f) => f.endsWith('.old')).length, 1);
  });
  test('or at the second try, when the lock of Windows did not answer at first', async () => {
    const home = tempDir();
    await (await openVault({ home, seal, unseal: seal })).put(list, {});
    let n = 0;
    const other = await openVault({ home, seal: async (b) => { if (n++ === 0) throw new Error('no answer'); return seal(b); }, unseal: async () => { throw new Error('not yours'); }, wait: async () => {} });
    await assert.rejects(other.put(list, {}), /no answer/);
    assert.deepEqual([readdirSync(home), other.list()], [['accounts.json'], []]);
    await other.put(list, {});
    assert.deepEqual([other.lost, (await openVault({ home, seal, unseal: seal })).list().length], [false, 2]);
  });
  test('that cannot be understood is put aside, not written over', async () => {
    const home = tempDir();
    await (await openVault({ home, seal, unseal: seal })).put(list, {});
    writeFileSync(join(home, 'accounts.json'), '{"half');
    const v = await openVault({ home, seal, unseal: seal });
    assert.deepEqual([v.list(), v.lost], [[], true]);
    await v.put(list, {});
    const [old] = readdirSync(home).filter((f) => f.endsWith('.old'));
    assert.equal(readFileSync(join(home, old), 'utf8'), '{"half');
  });
  test('has a real lock on this computer', { skip: process.platform !== 'win32' }, async () => {
    const key = randomBytes(32);
    const locked = await windows.seal(key);
    assert.equal(locked.includes(key), false);
    assert.deepEqual(await windows.unseal(locked), key);
    await assert.rejects(windows.unseal(Buffer.from('bu bir kilit değil')));
  });
});
