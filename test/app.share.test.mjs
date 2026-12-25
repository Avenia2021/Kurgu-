// Posting from the window: the accounts of the panel, a film with its words, and a rule that works while no window is open.
import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dayOf } from '../src/dates.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { media, tempDir } from './helpers.mjs';
import { startHouse } from './house.mjs';
import { makePanel } from './stand-in-panel.mjs';
import { openPlaces } from './stand-in-places.mjs';

const ACCOUNTS = [
  { platform: 'facebook', name: 'Örnek Sayfa', remote: '55', creds: { accessToken: 'SAYFA-ANAHTARI-0123456789012345' } },
  { platform: 'youtube', name: 'Örnek Kanal', remote: 'UC1', creds: { accessToken: 'YT-ANAHTARI-0123456789012345', refreshToken: 'YTR-0123456789012345' }, expires: Date.now() + 9e9 },
];
const RUN = (...args) => `RUN ${JSON.stringify(args)}`;
const IDEA = JSON.stringify({ title: 'Kural filmi', line: 'x', seconds: 10, shapes: ['9:16'], scenes: [{ at: '0-10', see: 'sayaç' }] });
let net;
before(async () => { net = await openPlaces({}); process.env.KURGU_POST = net.url; });
after(() => net.close());

// A folder with a finished film, an app with the panel on the desktop, and a plan for Claude.
async function app(work, { plan = [], panel = true, ...options } = {}) {
  const dir = tempDir(['say.mp4']);
  await ingestFile(dir, join(dir, 'say.mp4'));
  mkdirSync(join(dir, 'Bitenler', 'Sayaç'), { recursive: true });
  copyFileSync(media('say.mp4'), join(dir, 'Bitenler', 'Sayaç', 'Sayaç_dik.mp4'));
  const script = join(tempDir(), 'plan.json');
  writeFileSync(script, JSON.stringify(plan));
  const a = await startHouse({ env: { STAND_IN_PLAN: script }, every: 100, ...options });
  const made = panel ? makePanel(join(a.home, 'Masaüstü'), { accounts: ACCOUNTS, apps: { youtube: { id: 'u', secret: 'COK-GIZLI-SIFRE-0123456789' } } }) : null;
  const w = a.watch();
  const does = (what, body = {}) => a.post('calendar', { does: what, ...body });
  try { await work({ ...a, dir, w, panel: made, does, state: w.state, until: w.until }); } finally { made?.db.close(); w.stop(); await a.house.close(); }
}

describe('posting from the window', () => {
  test('takes the accounts out of the panel when it is asked to, and posts with them', () => app(async ({ home, dir, w, does, post, until, state, panel }) => {
    await until((s) => s.calendar);
    assert.deepEqual([state.calendar.accounts, state.calendar.posts], [[], []]);
    await post('open', { dir });
    assert.deepEqual((await does('takeAccounts')).body, { fresh: 2, renewed: 0 });
    await until((s) => s.calendar.accounts.length === 2);
    assert.deepEqual(state.calendar.accounts.map((a) => [a.platform, a.name]), [['facebook', 'Örnek Sayfa'], ['youtube', 'Örnek Kanal']]);
    // Once more: the keys are new, the accounts the same.
    panel.put([{ ...ACCOUNTS[0], creds: { accessToken: 'YENI-ANAHTAR-0123456789012345' } }]);
    assert.deepEqual((await does('takeAccounts')).body, { fresh: 0, renewed: 2 });

    const [{ id: fb }, { id: yt }] = state.calendar.accounts;
    const film = 'Sayaç/Sayaç_dik.mp4';
    const words = await does('words', { root: dir, name: film, accounts: [fb] });
    assert.deepEqual(words.body, { title: 'Sayaç', text: 'Say bakalım' });
    const bad = await does('check', { root: dir, sends: { [yt]: film }, title: '', text: 'x' });
    assert.deepEqual(bad.body, { [yt]: ['YouTube bir başlık istiyor.'] });
    const no = await does('share', { root: dir, sends: { [yt]: film }, title: '', text: 'x' });
    assert.deepEqual([no.status === 200, /YouTube bir başlık istiyor/.test(no.body.error)], [false, true]);
    assert.equal((await does('share', { root: dir, sends: { [fb]: film }, title: 'Sayaç', text: 'Say bakalım', at: null })).status, 200);
    await until((s) => s.calendar.posts[0]?.sends[0].state === 'posted');
    assert.deepEqual([net.posts.length, net.posts[0].text], [1, 'Say bakalım']);
    assert.equal((await does('yok')).status === 200, false);
    // No key ever came to the page, and none lies about unlocked.
    const all = JSON.stringify(w.history) + readFileSync(join(home, 'accounts.json'), 'utf8') + readFileSync(join(home, 'calendar.json'), 'utf8');
    for (const secret of ['SAYFA-ANAHTARI', 'YENI-ANAHTAR', 'YT-ANAHTARI', 'YTR-0123', 'COK-GIZLI']) assert.equal(all.includes(secret), false, secret);
    await does('forget', { id: yt });
    await until((s) => s.calendar.accounts.length === 1);
  }, { plan: [['TITLE', 'SAY TITLE: Sayaç\\nTEXT: Say bakalım']] }));

  test('asks for the folder of the panel when there is none on the desktop', () => app(async ({ does, asked }) => {
    assert.deepEqual((await does('takeAccounts')).body, { none: true });
    assert.deepEqual(asked.at(-1), ['pick']);
    // The box for the start with Windows is the user's own.
    await does('quiet', { on: true });
    assert.deepEqual(asked.at(-1), ['startWithWindows', true]);
  }, { panel: false }));
});

describe('a rule', () => {
  test('opens its folder by itself when no window is open, makes the film, and tells that it waits', () => app(async ({ house, dir, w, does, asked, state, until }) => {
    await until((s) => s.calendar);
    await does('takeAccounts');
    await until((s) => s.calendar.accounts.length === 2);
    const soon = new Date(Date.now() + 26 * 3_600_000);
    const day = ((soon.getDay() + 6) % 7) + 1;
    const time = `${String(soon.getHours()).padStart(2, '0')}:${String(soon.getMinutes()).padStart(2, '0')}`;
    assert.equal((await does('rule', { root: dir, days: [day], time, like: 'sayaçlı', accounts: [state.calendar.accounts[0].id] })).status, 200);
    await until((s) => s.calendar.posts[0]?.why === 'Bu kuralın klasörü açılınca başlayacak.');
    assert.deepEqual([house.waiting, house.studio], [true, null]);
    w.stop(); // the window is closed
    const end = Date.now() + 80_000;
    while (!asked.some(([what]) => what === 'notify') && Date.now() < end) await new Promise((r) => { setTimeout(r, 100); });
    assert.match(asked.find(([what]) => what === 'notify')?.[1] ?? '', /Kural filmi.*onay/);
    assert.equal(house.studio.root, dir);
    assert.equal(net.posts.length <= 1, true);
    const again = house.calendar.parts.posts[0];
    assert.deepEqual([again.phase, again.film, again.text, dayOf(again.at)], ['asks', 'Kural filmi', 'Metin', dayOf(soon.getTime())]);
  }, { plan: [['The user has set a rule', `${RUN('idea', 'add', IDEA)}\nSAY Buldum`], ['Make this film, from', `${RUN('do', 'canvas 180x320; add say 0-3')}\nSAY Hazır`, true], ['^Look at this film', 'SAY NOTHING', true], ['TITLE', 'SAY TITLE: Kural\\nTEXT: Metin', true]] }));
});

test('a calendar that cannot be read when kurgu comes up: it stays and tries again, and what waits in it is not forgotten', async () => {
  const home = tempDir();
  const file = join(home, 'calendar.json');
  mkdirSync(file); // reads like a file that another program holds
  const { house, post, watch } = await startHouse({ home, every: 200 });
  const w = watch();
  try {
    const no = await post('calendar', { does: 'check' });
    assert.deepEqual([no.status === 200, /denemeye devam ediyor/.test(no.body.error), house.waiting], [false, true, true]);
    rmSync(file, { recursive: true });
    const sends = [{ account: 'h1', platform: 'facebook', name: 'x/x.mp4', mark: '1:1', state: 'waiting' }];
    writeFileSync(file, JSON.stringify({ next: 2, rules: [], posts: [{ id: 'p1', root: home, film: 'x', title: 't', text: 'y', at: Date.now() + 9e7, ok: 'user', phase: 'set', sends }] }));
    await w.until((s) => s.calendar?.posts.length === 1);
    assert.equal(house.waiting, true);
    assert.equal((await post('calendar', { does: 'withdraw', id: 'p1' })).status, 200);
    assert.equal(house.waiting, false);
  } finally { w.stop(); await house.close(); }
});
