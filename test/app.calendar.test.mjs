// What is posted when: the calendar with a clock of its own, stand-ins for the places and for the studio.
import test, { after, before, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tempDir } from './helpers.mjs';
import { openPlaces } from './stand-in-places.mjs';
import { idOf } from '../src/app/vault.mjs';

const [MIN, HOUR, DAY] = [60_000, 3_600_000, 86_400_000];
const START = new Date(2026, 11, 24, 12, 0).getTime(); // a Thursday
const folder = tempDir();
let clock = START;
let net, openCalendar, openVault;
before(async () => {
  net = await openPlaces({ now: () => clock });
  process.env.KURGU_POST = net.url;
  ({ openCalendar } = await import('../src/app/calendar.mjs'));
  ({ openVault } = await import('../src/app/vault.mjs'));
});
beforeEach(() => { net.clear(); net.slow = 0; net.shy = false; clock = START; });
// Does something the moment a request comes in that matches.
const during = (match, fn) => { let was = false; net.next(match, null, (it) => { if (!was && fn(it) !== false) was = true; return false; }); };
const DEAD = 'http://127.0.0.1:9'; // nobody listens there
after(() => net.close());

const seal = async (b) => Buffer.from(b.map((x) => x ^ 90));
const ACCOUNTS = [
  { platform: 'instagram', name: '@ornek', remote: '1784', creds: { accessToken: 'IG-ANAHTAR-0123456789012345', apiHost: 'graph.facebook.com' } },
  { platform: 'facebook', name: 'Örnek Sayfa', remote: '55', creds: { accessToken: 'FB-ANAHTAR-0123456789012345' } },
  { platform: 'youtube', name: 'Kanal', remote: 'UC1', creds: { accessToken: 'YT', refreshToken: 'YTR' }, expires: START + 400 * DAY },
  { platform: 'linkedin', name: 'Şirket', remote: 'urn:li:organization:7', creds: { accessToken: 'LI', authorUrn: 'urn:li:organization:7' }, expires: START + 30 * DAY },
];
const [IG, FB, YT, LI] = ACCOUNTS.map(idOf);
let n = 0;
// A folder with finished films in two shapes; the facts of them are told, as listFilms does.
function films(name = 'Tarla') {
  const root = join(folder, `k${++n}`);
  mkdirSync(join(root, 'Bitenler', name), { recursive: true });
  for (const s of ['dik', 'yatay']) writeFileSync(join(root, 'Bitenler', name, `${name}_${s}.mp4`), `${s} ${name}`.repeat(50));
  return { root, dik: `${name}/${name}_dik.mp4`, yatay: `${name}/${name}_yatay.mp4` };
}
// Stands in for the studio of a folder: its films come about when the test says so.
function aStudio(root) {
  const s = {
    root, ideas: [], asked: [], worded: [], rest: 0, working: false,
    commission: async (order) => { s.asked.push(order); const id = `f${s.ideas.length + 1}`; s.ideas.push({ id, title: `Film ${id}`, slot: order.slot, state: 'approved' }); return id; },
    ideaFor: (slot) => s.ideas.findLast((i) => i.slot === slot && i.state !== 'dropped') ?? null,
    release: async (id) => { delete s.ideas.find((i) => i.id === id).slot; },
    start: () => { s.started = (s.started ?? 0) + 1; },
    words: async (x) => { s.worded.push(x); if (s.mute) throw new Error('no Claude'); return { title: 'Yazılan başlık', text: `Yazılan metin ${s.worded.length} #drone` }; },
    facts: async () => ({ seconds: 30, w: 1080, h: 1920 }),
    done(id, name = `Film ${id}`) {
      const i = s.ideas.find((x) => x.id === id);
      mkdirSync(join(root, 'Bitenler', name), { recursive: true });
      const files = [['16:9', 'yatay'], ['9:16', 'dik']].map(([shape, end]) => { writeFileSync(join(root, 'Bitenler', name, `${name}_${end}.mp4`), `${id} ${end} ${s.asked.length}`.repeat(40)); return { shape, name: `Bitenler/${name}/${name}_${end}.mp4`, seconds: 30 }; });
      Object.assign(i, { state: 'done', files, doneAt: new Date(clock).toISOString() });
    },
  };
  return s;
}
async function calendar(work, { studio = null, facts = async () => {} } = {}) {
  const home = tempDir();
  const told = [];
  const vault = await openVault({ home, seal, unseal: seal });
  await vault.put(ACCOUNTS, { youtube: { id: 'u', secret: 'g' } });
  let shown = null;
  const open = () => openCalendar({ home, vault, now: () => clock, wait: async () => {}, every: 0, notify: (t) => { told.push(t); }, tell: (p) => { shown = p; it?.onTell?.(p); }, studioOf: async (root) => (typeof studio === 'function' ? studio(root) : studio?.root === root ? studio : null), facts: async () => { await facts(); return { seconds: 30, w: 1080, h: 1920 }; } });
  let it = null;
  it = { home, vault, told, c: await open(), open };
  // Lets time go by, and everything be done that is due then.
  it.at = async (ms) => { clock = ms; for (let i = 0; i < 4; i++) { await it.c.look(); await it.c.idle(); } return shown; };
  it.shown = () => shown;
  it.kept = () => JSON.parse(readFileSync(join(home, 'calendar.json'), 'utf8'));
  try { await work(it); } finally { await it.c.close(); }
}
const states = (p) => p.sends.map((s) => s.state);
// The user has it sent at once.
const again = (c, { id, title, text, sends }) => c.share({ id, title, text, at: null, sends: Object.fromEntries(sends.map((s) => [s.account, s.name])) });

describe('a film that is posted by hand', () => {
  test('goes out at its time, once, and is on the list with its address', () => calendar(async ({ c, at, shown, kept, home }) => {
    const f = films();
    await c.share({ root: f.root, sends: { [IG]: f.dik, [LI]: f.yatay }, title: 'Tarla Bekçisi', text: 'Merhaba #drone', at: START + 5 * HOUR });
    await at(START + 5 * HOUR - MIN);
    assert.deepEqual([net.posts.length, states(shown().posts[0]), c.waiting], [0, ['waiting', 'waiting'], true]);
    await at(START + 5 * HOUR + MIN);
    assert.deepEqual(net.posts.map((p) => p.place).sort(), ['instagram', 'linkedin']);
    assert.equal(net.posts.find((p) => p.place === 'instagram').text, 'Merhaba #drone');
    const [p] = shown().posts;
    assert.deepEqual([states(p), p.sends[0].url.startsWith('https://www.instagram.com/reel/'), c.waiting], [['posted', 'posted'], true, false]);
    await at(START + 6 * HOUR);
    assert.equal(net.posts.length, 2);
    // Neither what the page sees nor what is written down holds a key.
    const all = JSON.stringify(shown()) + readFileSync(join(home, 'calendar.json'), 'utf8');
    for (const a of ACCOUNTS.slice(0, 2)) assert.equal(all.includes(a.creds.accessToken), false);
    assert.equal(kept().posts.length, 1);
  }));
  test('goes at once when no time is given', () => calendar(async ({ c, at, shown }) => {
    const f = films();
    await c.share({ root: f.root, sends: { [IG]: f.dik }, title: 'x', text: 'y', at: null });
    await at(START);
    assert.deepEqual([net.posts.length, states(shown().posts[0])], [1, ['posted']]);
  }));
  test('is with those that wait by themselves three days before, and there only once', () => calendar(async ({ c, at, shown }) => {
    const f = films();
    const when = START + 10 * DAY;
    await c.share({ root: f.root, sends: { [FB]: f.dik, [YT]: f.yatay, [IG]: f.dik }, title: 'x', text: 'y', at: when });
    await at(when - 3 * DAY - HOUR);
    assert.equal(net.posts.length, 0);
    await at(when - 3 * DAY + MIN);
    assert.deepEqual(net.posts.map((p) => [p.place, p.due]).sort(), [['facebook', when], ['youtube', when]]);
    assert.deepEqual(states(shown().posts[0]), ['planned', 'planned', 'waiting']);
    await at(when + 6 * MIN);
    assert.deepEqual(states(shown().posts[0]), ['posted', 'posted', 'posted']);
    assert.equal(net.posts.length, 3);
  }));
  test('is refused before anything goes out when a place does not take it, or the film or the account is not there', () => calendar(async ({ c, shown }) => {
    const f = films();
    const base = { root: f.root, title: 'x', text: 'y', at: null };
    await assert.rejects(c.share({ ...base, sends: { [IG]: f.dik }, text: 'a'.repeat(2300) }), /2200 letters/);
    await assert.rejects(c.share({ ...base, sends: { [IG]: '../../gizli.mp4' } }), /no such file/);
    await assert.rejects(c.share({ ...base, sends: { h9: f.dik } }), /no such account/);
    await assert.rejects(c.share({ ...base, sends: {} }), /at least one account/);
    await assert.rejects(c.share({ ...base, sends: { [IG]: f.dik }, at: START - HOUR }), /that time is over/);
    assert.equal(shown().posts.length, 0);
    assert.deepEqual(await c.check({ ...base, sends: { [YT]: f.yatay }, title: '' }), { [YT]: ['YouTube bir başlık istiyor.'] });
  }));
});

describe('when the computer was not there', () => {
  test('it still goes an hour late, and five hours late it does not', () => calendar(async ({ c, at, shown }) => {
    const f = films();
    await c.share({ root: f.root, sends: { [IG]: f.dik }, title: 'x', text: 'ilk', at: START + HOUR });
    await c.share({ root: f.root, sends: { [IG]: f.dik }, title: 'x', text: 'ikinci', at: START + 10 * HOUR });
    await at(START + 2 * HOUR);
    assert.deepEqual(net.posts.map((p) => p.text), ['ilk']);
    await at(START + 15 * HOUR);
    assert.equal(net.posts.length, 1);
    const p = shown().posts.find((x) => x.text === 'ikinci');
    assert.deepEqual([states(p), c.waiting], [['missed'], false]);
    // The user decides.
    await again(c, p);
    await at(START + 15 * HOUR);
    assert.deepEqual(net.posts.map((x) => x.text), ['ilk', 'ikinci']);
  }));
  test('without internet it goes on trying until it is too late', () => calendar(async ({ c, at, shown }) => {
    const f = films();
    await c.share({ root: f.root, sends: { [IG]: f.dik }, title: 'x', text: 'y', at: START + HOUR });
    const was = process.env.KURGU_POST;
    process.env.KURGU_POST = 'http://127.0.0.1:9';
    try { for (let m = 0; m < 60; m += 6) await at(START + HOUR + m * MIN); } finally { process.env.KURGU_POST = was; }
    assert.deepEqual(states(shown().posts[0]), ['waiting']);
    await at(START + HOUR + 66 * MIN);
    assert.deepEqual([states(shown().posts[0]), net.posts.length], [['posted'], 1]);
  }));
});

describe('never twice', () => {
  test('the answer was lost: the place is asked, and only what surely did not go out goes again', () => calendar(async ({ c, at, shown }) => {
    const f = films();
    net.next(/media_publish/, 'lose');
    net.next(/rest\/posts/, 'lose');
    await c.share({ root: f.root, sends: { [IG]: f.dik, [LI]: f.yatay }, title: 'x', text: 'y', at: null });
    await at(START);
    const [p] = shown().posts;
    assert.deepEqual(states(p), ['posted', 'unclear']);
    for (let h = 1; h < 5; h++) await at(START + h * HOUR);
    assert.equal(net.posts.length, 2);
    await c.settled({ id: p.id, account: LI, went: true });
    assert.deepEqual(states(shown().posts[0]), ['posted', 'posted']);
  }));
  test('what was cut before it arrived goes again', () => calendar(async ({ c, at, shown }) => {
    const f = films();
    net.next(/media_publish/, 'cut');
    await c.share({ root: f.root, sends: { [IG]: f.dik }, title: 'x', text: 'y', at: null });
    await at(START);
    await at(START + 3 * MIN);
    await at(START + 9 * MIN);
    assert.deepEqual([net.posts.length, states(shown().posts[0])], [1, ['posted']]);
  }));
  test('kurgu itself died in between', () => calendar(async (it) => {
    const f = films();
    await it.c.share({ root: f.root, sends: { [IG]: f.dik, [LI]: f.yatay, [FB]: f.dik }, title: 'x', text: 'y', at: START + HOUR });
    await it.c.close();
    // As it was written down just before the step that counts, and long before it.
    const file = join(it.home, 'calendar.json');
    const s = JSON.parse(readFileSync(file, 'utf8'));
    const box = { id: 'ig-yarim', kind: 'ig', place: 'instagram', got: 5, polls: 0, posted: { due: 0 } };
    net.things.set(box.id, box);
    Object.assign(s.posts[0].sends[0], { state: 'sending', sure: true, remote: { container: box.id } });
    Object.assign(s.posts[0].sends[1], { state: 'sending', sure: true, remote: { video: 'x' } });
    Object.assign(s.posts[0].sends[2], { state: 'sending', sure: false });
    writeFileSync(file, JSON.stringify(s));
    it.c = await it.open();
    await it.at(START + HOUR + MIN);
    assert.deepEqual(states(it.shown().posts[0]), ['posted', 'unclear', 'posted']);
    assert.deepEqual(net.posts.map((p) => p.place), ['facebook']);
  }));
  test('what the place does not want is not tried again, and why is said', () => calendar(async ({ c, at, shown, vault }) => {
    const f = films();
    net.next(/\/media$/, { status: 400, body: { error: { message: 'The video is too strange', code: 352 } } });
    net.next(/video_reels/, { status: 400, body: { error: { message: 'Session has expired', code: 190 } } });
    await c.share({ root: f.root, sends: { [IG]: f.dik, [FB]: f.dik }, title: 'x', text: 'y', at: null });
    await at(START);
    await at(START + HOUR);
    const [p] = shown().posts;
    assert.deepEqual([states(p), net.posts.length], [['failed', 'failed'], 0]);
    assert.match(p.sends[0].why, /Instagram kabul etmedi.*too strange/);
    assert.match(p.sends[1].why, /yeniden bağla/);
    assert.equal(vault.list().find((a) => a.id === FB).trouble, 'login');
    // Once more, by the user; what is out already stays out.
    await again(c, p);
    await at(START + HOUR);
    assert.deepEqual([states(shown().posts[0]), net.posts.length], [['posted', 'posted'], 2]);
    await assert.rejects(again(c, p), /is out already/);
  }));
  test('the film was made anew after the yes: the user is asked again', () => calendar(async ({ c, at, shown }) => {
    const f = films();
    await c.share({ root: f.root, sends: { [IG]: f.dik }, title: 'x', text: 'y', at: START + HOUR });
    writeFileSync(join(f.root, 'Bitenler', f.dik), 'başka bir film');
    await at(START + HOUR);
    const [p] = shown().posts;
    assert.deepEqual([net.posts.length, p.phase, p.why], [0, 'asks', 'Film sen onayladıktan sonra değişti.']);
    await c.approve({ id: p.id });
    await at(START + HOUR);
    assert.equal(net.posts.length, 1);
    rmSync(join(f.root, 'Bitenler', f.dik));
    await assert.rejects(c.share({ root: f.root, sends: { [IG]: f.dik }, title: 'x', text: 'y', at: null }), /no such file/);
  }));
});

describe('changing one\'s mind', () => {
  test('before it is anywhere it is simply gone', () => calendar(async ({ c, at, shown }) => {
    const f = films();
    await c.share({ root: f.root, sends: { [IG]: f.dik }, title: 'x', text: 'y', at: START + HOUR });
    await c.withdraw({ id: shown().posts[0].id });
    await at(START + 2 * HOUR);
    assert.deepEqual([shown().posts.length, net.posts.length], [0, 0]);
  }));
  test('Facebook gives it back, YouTube is told by the user', () => calendar(async ({ c, at, shown }) => {
    const f = films();
    await c.share({ root: f.root, sends: { [FB]: f.dik, [YT]: f.yatay, [IG]: f.dik }, title: 'x', text: 'y', at: START + DAY });
    await at(START + MIN);
    const { id } = shown().posts[0];
    await assert.rejects(c.share({ id, sends: { [YT]: f.yatay }, title: 'x', text: 'z', at: START + 2 * DAY }), /YouTube has this film already/);
    await c.withdraw({ id });
    const [p] = shown().posts;
    assert.deepEqual([p.sends.length, p.sends[0].platform, p.sends[0].state], [1, 'youtube', 'planned']);
    assert.match(p.sends[0].why, /YouTube Studio/);
    assert.equal(net.things.get(net.posts.find((x) => x.place === 'facebook').id).gone, true);
    await at(START + DAY + MIN);
    assert.equal(net.posts.some((x) => x.place === 'instagram'), false);
  }));
  test('another time, another text: it is the same post', () => calendar(async ({ c, at, shown }) => {
    const f = films();
    await c.share({ root: f.root, sends: { [IG]: f.dik }, title: 'x', text: 'eski', at: START + HOUR });
    const { id } = shown().posts[0];
    await c.share({ id, root: f.root, sends: { [LI]: f.yatay }, title: 'x', text: 'yeni', at: START + 3 * HOUR });
    await at(START + HOUR);
    await at(START + 3 * HOUR);
    assert.deepEqual([shown().posts.length, net.posts.map((p) => [p.place, p.text])], [1, [['linkedin', 'yeni']]]);
  }));
});

describe('a film that is partly out', () => {
  test('is not sent on when its file was made anew since the yes', () => calendar(async ({ c, at, shown }) => {
    const f = films();
    const when = START + 2 * DAY;
    await c.share({ root: f.root, sends: { [FB]: f.dik, [IG]: f.dik }, title: 'x', text: 'y', at: when });
    await at(START);
    assert.deepEqual(states(shown().posts[0]), ['planned', 'waiting']);
    writeFileSync(join(f.root, 'Bitenler', f.dik), 'another film altogether');
    await at(when + MIN);
    const [, ig] = shown().posts[0].sends;
    assert.deepEqual([ig.state, /onayladıktan sonra değişti/.test(ig.why), net.posts.map((p) => p.place)], ['failed', true, ['facebook']]);
    // Seen and wanted all the same, it goes.
    await again(c, { ...shown().posts[0], sends: [ig] });
    await at(when + 2 * MIN);
    assert.equal(net.posts.length, 2);
  }));
  test('can still be given other words for what is left, and what is out stays as it is', () => calendar(async ({ c, at, shown }) => {
    const f = films();
    const when = START + HOUR;
    await c.share({ root: f.root, sends: { [IG]: f.dik, [LI]: f.yatay }, title: 'x', text: 'eski', at: when });
    net.next(/rest\/posts/, { status: 400, body: { message: 'not like this' } });
    await at(when);
    const [p] = shown().posts;
    assert.deepEqual(states(p), ['posted', 'failed']);
    await c.share({ id: p.id, sends: { [LI]: f.yatay, [IG]: f.dik }, title: 'x', text: 'yeni', at: when + HOUR });
    assert.deepEqual([shown().posts.length, states(shown().posts[0])], [1, ['posted', 'waiting']]);
    await at(when + HOUR);
    assert.deepEqual(net.posts.map((x) => [x.place, x.text]), [['instagram', 'eski'], ['linkedin', 'yeni']]);
  }));
});

describe('a rule', () => {
  const RULE = { days: [2], time: '19:00', like: 'oyun gibi, komik', accounts: [IG, YT] };
  const TUESDAY = new Date(2026, 11, 29, 19, 0).getTime();
  const root = () => films().root;

  test('has a film made days before, asks, and posts it at its time', async () => {
    const r = root();
    const studio = aStudio(r);
    await calendar(async ({ c, at, shown }) => {
      await c.rule({ root: r, ...RULE });
      assert.equal(shown().rules[0].says, 'Her salı 19:00');
      assert.deepEqual([shown().rules[0].next, c.waiting], [TUESDAY, true]);
      await at(TUESDAY - 3 * DAY - HOUR);
      assert.equal(studio.asked.length, 0);
      await at(TUESDAY - 3 * DAY + MIN);
      assert.equal(studio.asked.length, 1);
      assert.match(studio.asked[0].text, /oyun gibi, komik/);
      assert.match(studio.asked[0].text, /Tuesday, 29 December 2026/);
      assert.equal(shown().posts[0].phase, 'making');
      studio.done('f1');
      await at(TUESDAY - 2 * DAY);
      const [p] = shown().posts;
      assert.deepEqual([p.phase, p.film, p.title, p.text, p.sends.map((s) => s.name.split('_').at(-1))], ['asks', 'Film f1', 'Yazılan başlık', 'Yazılan metin 1 #drone', ['dik.mp4', 'yatay.mp4']]);
      assert.equal(net.posts.length, 0);
      await c.approve({ id: p.id, text: 'Benim metnim' });
      await at(TUESDAY + MIN);
      assert.deepEqual(net.posts.map((x) => [x.place, x.text]).sort(), [['instagram', 'Benim metnim'], ['youtube', 'Benim metnim']]);
      // The next one knows of this one.
      await at(TUESDAY + 5 * DAY);
      assert.equal(studio.asked.length, 2);
      assert.match(studio.asked[1].text, /Film f1/);
    }, { studio });
  });
  test('without a yes nothing goes out', async () => {
    const r = root();
    const studio = aStudio(r);
    await calendar(async ({ c, at, shown }) => {
      await c.rule({ root: r, ...RULE });
      await at(TUESDAY - 2 * DAY);
      studio.done('f1');
      for (const h of [-24, 0, 1, 3]) await at(TUESDAY + h * HOUR);
      assert.deepEqual([net.posts.length, shown().posts[0].phase, shown().posts[0].late], [0, 'asks', true]);
      await c.approve({ id: shown().posts[0].id });
      await at(TUESDAY + 4 * HOUR);
      assert.equal(net.posts.length, 2);
    }, { studio });
  });
  test('posts by itself only when the user said so, the film was there in time and has words', async () => {
    const r = root();
    const studio = aStudio(r);
    await calendar(async ({ c, at, shown }) => {
      await c.rule({ root: r, ...RULE, accounts: [IG], self: true });
      await at(TUESDAY - 2 * DAY);
      studio.done('f1');
      await at(TUESDAY - DAY);
      assert.deepEqual([shown().posts[0].phase, shown().posts[0].byRule], ['set', true]);
      await at(TUESDAY + MIN);
      assert.equal(net.posts.length, 1);
      // The next one is late.
      await at(TUESDAY + 5 * DAY);
      await at(TUESDAY + 7 * DAY + HOUR);
      studio.done('f2');
      await at(TUESDAY + 7 * DAY + HOUR + MIN);
      assert.deepEqual([net.posts.length, shown().posts.find((p) => p.film === 'Film f2').phase], [1, 'asks']);
      // And the one after that has no words.
      await at(TUESDAY + 12 * DAY);
      studio.done('f3');
      studio.mute = true;
      for (const h of [1, 2, 3, 4]) await at(TUESDAY + 12 * DAY + h * HOUR);
      const third = shown().posts.find((p) => p.film === 'Film f3');
      assert.deepEqual([third.phase, third.text], ['asks', '']);
      await at(TUESDAY + 14 * DAY + MIN);
      assert.equal(net.posts.length, 1);
    }, { studio });
  });
  test('that was taken away or switched off posts nothing by itself', async () => {
    const r = root();
    const studio = aStudio(r);
    await calendar(async ({ c, at, shown }) => {
      await c.rule({ root: r, ...RULE, accounts: [IG], self: true });
      await at(TUESDAY - 2 * DAY);
      const [{ id }] = shown().rules;
      await c.rule({ id, on: false });
      studio.done('f1');
      await at(TUESDAY + MIN);
      assert.deepEqual([net.posts.length, shown().posts[0]?.phase], [0, 'asks']);
      await c.dropRule({ id });
      assert.deepEqual(shown().rules, []);
      await at(TUESDAY + 7 * DAY);
      assert.deepEqual([net.posts.length, studio.asked.length], [0, 1]);
    }, { studio });
  });
  test('switched off after the film was cleared to go by itself: it does not go', async () => {
    const r = root();
    const studio = aStudio(r);
    await calendar(async ({ c, at, shown }) => {
      await c.rule({ root: r, ...RULE, accounts: [IG], self: true });
      await at(TUESDAY - 2 * DAY);
      studio.done('f1');
      await at(TUESDAY - DAY);
      assert.equal(shown().posts[0].phase, 'set');
      await c.rule({ id: shown().rules[0].id, on: false });
      await at(TUESDAY + MIN);
      assert.deepEqual([net.posts.length, shown().posts[0].phase], [0, 'asks']);
    }, { studio });
  });
  test('leaves out a turn, or has another film made for it', async () => {
    const r = root();
    const studio = aStudio(r);
    await calendar(async ({ c, at, shown }) => {
      await c.rule({ root: r, ...RULE, accounts: [IG] });
      await at(TUESDAY - 2 * DAY);
      studio.done('f1');
      await at(TUESDAY - 2 * DAY + MIN);
      await c.another({ id: shown().posts[0].id });
      await at(TUESDAY - 2 * DAY + 2 * MIN);
      assert.deepEqual([studio.asked.length, shown().posts.length, shown().posts[0].phase], [2, 1, 'making']);
      await c.withdraw({ id: shown().posts[0].id });
      await at(TUESDAY - DAY);
      assert.deepEqual([studio.asked.length, shown().posts[0].phase, net.posts.length], [2, 'skipped', 0]);
    }, { studio });
  });
  test('gives up after two films that did not come about, and says so', async () => {
    const r = root();
    const studio = aStudio(r);
    await calendar(async ({ c, at, shown }) => {
      await c.rule({ root: r, ...RULE });
      await at(TUESDAY - 2 * DAY);
      studio.ideas[0].state = 'failed';
      await at(TUESDAY - 2 * DAY + MIN);
      assert.equal(studio.asked.length, 2);
      studio.ideas[1].state = 'failed';
      await at(TUESDAY - 2 * DAY + 2 * MIN);
      await at(TUESDAY - DAY);
      assert.deepEqual([studio.asked.length, shown().posts[0].phase], [2, 'nofilm']);
    }, { studio });
  });
  test('waits for its folder, and does not make up for weeks nobody was there', async () => {
    const r = root();
    const studio = aStudio(r);
    let there = false;
    await calendar(async ({ c, at, shown }) => {
      await c.rule({ root: r, ...RULE });
      await at(TUESDAY - 2 * DAY);
      assert.deepEqual([studio.asked.length, shown().posts[0].why], [0, 'Bu kuralın klasörü açılınca başlayacak.']);
      there = true;
      await at(TUESDAY + 27 * DAY);
      // The old turn is over; the coming one is made.
      assert.deepEqual(shown().posts.map((p) => p.phase).sort(), ['making', 'skipped']);
      assert.equal(studio.asked.length, 1);
    }, { studio: () => (there ? studio : null) });
  });
  test('that the studio was told to rest waits, and says what is wrong with a rule', async () => {
    const r = root();
    const studio = aStudio(r);
    await calendar(async ({ c, at }) => {
      for (const [bad, why] of [[{ days: [] }, /at least one day/], [{ time: '25:00' }, /time like 19:00/], [{ like: ' ' }, /what kind of film/], [{ accounts: [] }, /at least one account/], [{ accounts: ['h77'] }, /no such account/], [{ every: 0 }, /every/], [{ dates: [32], days: [] }, /1 to 31/]]) await assert.rejects(c.rule({ root: r, ...RULE, ...bad }), why);
      await c.rule({ root: r, ...RULE });
      studio.rest = TUESDAY - 2 * DAY + HOUR;
      await at(TUESDAY - 2 * DAY);
      assert.equal(studio.asked.length, 0);
      await at(TUESDAY - 2 * DAY + HOUR + MIN);
      assert.equal(studio.asked.length, 1);
    }, { studio });
  });
  test('that is given another hour or other accounts takes the film that waits along', async () => {
    const { root } = films();
    const studio = aStudio(root);
    await calendar(async ({ c, at, shown }) => {
      const { id } = await c.rule({ root, days: [6], time: '19:00', like: 'x', accounts: [IG] });
      await at(START);
      studio.done('f1');
      await at(START + HOUR);
      assert.equal(shown().posts[0].phase, 'asks');
      await c.rule({ id, time: '20:30' });
      assert.deepEqual([new Date(shown().posts[0].at).getHours(), shown().posts[0].phase, shown().posts.length], [20, 'asks', 1]);
      await c.rule({ id, accounts: [IG, LI] });
      await at(START + 2 * HOUR);
      const [p] = shown().posts;
      assert.deepEqual([p.phase, p.sends.map((s) => s.platform), studio.asked.length], ['asks', ['instagram', 'linkedin'], 1]);
    }, { studio });
  });
  test('waits a moment when the one with the ideas is busy, and longer when something is wrong', async () => {
    const { root } = films();
    const studio = aStudio(root);
    const { commission } = studio;
    let [tries, code] = [0, 'BUSY'];
    studio.commission = async (x) => { tries++; if (code) throw Object.assign(new Error('Claude is still answering here'), { code }); return commission(x); };
    await calendar(async ({ c, at, shown }) => {
      await c.rule({ root, days: [6], time: '19:00', like: 'x', accounts: [IG] });
      await at(START);
      assert.equal(tries, 1);
      await at(START + 2 * MIN);
      assert.equal(tries, 2);
      code = null;
      await at(START + 4 * MIN);
      assert.equal(studio.asked.length, 1);
      // The file of the film is not where it should be: not every few seconds, and the user can read why.
      studio.done('f1');
      rmSync(join(root, 'Bitenler', 'Film f1'), { recursive: true });
      await at(START + HOUR);
      const words = studio.worded.length;
      await at(START + HOUR + MIN);
      assert.deepEqual([studio.worded.length, shown().posts[0].phase, typeof shown().posts[0].why], [words, 'making', 'string']);
      studio.done('f1');
      await at(START + HOUR + 16 * MIN);
      assert.equal(shown().posts[0].phase, 'asks');
    }, { studio });
  });
  test('whose idea the user put back says so, and is over with its day', async () => {
    const { root } = films();
    const studio = aStudio(root);
    await calendar(async ({ c, at, shown }) => {
      await c.rule({ root, days: [6], time: '19:00', like: 'x', accounts: [IG] });
      await at(START);
      studio.ideas[0].state = 'new';
      studio.started = 0;
      await at(START + HOUR);
      assert.match(shown().posts[0].why, /sıradan çıkardın/);
      assert.ok(!studio.started);
      await at(shown().posts[0].at + HOUR);
      assert.equal(shown().posts[0].phase, 'skipped');
    }, { studio });
  });
  test('a change that the user wants in the film comes back with the new film', async () => {
    const r = root();
    const studio = aStudio(r);
    await calendar(async ({ c, at, shown }) => {
      await c.rule({ root: r, ...RULE, accounts: [IG], self: true });
      await at(TUESDAY - 2 * DAY);
      studio.done('f1');
      await at(TUESDAY - 2 * DAY + MIN);
      assert.equal(shown().posts[0].phase, 'set');
      studio.ideas[0].state = 'approved'; // a wish was written in the studio
      await at(TUESDAY - 2 * DAY + 2 * MIN);
      assert.equal(shown().posts[0].phase, 'making');
      await at(TUESDAY + MIN);
      assert.equal(net.posts.length, 0);
      studio.asked.push('new');
      studio.done('f1');
      await at(TUESDAY + 2 * MIN);
      assert.deepEqual([shown().posts[0].phase, net.posts.length], ['asks', 0]);
    }, { studio });
  });
});

describe('a rule that says something else than before', () => {
  const RULE = { days: [2], time: '19:00', like: 'oyun gibi', self: true };
  const TUESDAY = new Date(2026, 11, 29, 19, 0).getTime();
  // A film of the rule that is ready and has gone ahead to the places that keep it.
  const withFilm = (accounts, work, { before = () => {}, facts } = {}) => {
    const { root } = films();
    const studio = aStudio(root);
    return calendar(async (it) => {
      const { id } = await it.c.rule({ root, ...RULE, accounts });
      await it.at(TUESDAY - 2 * DAY);
      before({ ...it, id });
      studio.done('f1');
      await it.at(TUESDAY - 2 * DAY + MIN);
      await work({ ...it, c: it.c, id, studio, root });
    }, { studio, facts });
  };
  const there = () => net.posts.filter((p) => !net.things.get(p.id)?.gone).map((p) => p.place);

  for (const [name, how] of [['switched off', (c, id) => c.rule({ id, on: false })], ['told to ask', (c, id) => c.rule({ id, self: false })], ['removed', (c, id) => c.dropRule({ id })]]) {
    test(`${name}: what it had sent ahead comes back, and nothing goes out`, () => withFilm([IG, FB], async ({ c, id, at, shown }) => {
      assert.deepEqual([states(shown().posts[0]), there()], [['waiting', 'planned'], ['facebook']]);
      await how(c, id);
      await at(TUESDAY - DAY);
      assert.deepEqual([shown().posts[0].phase, states(shown().posts[0]), there()], ['asks', ['waiting', 'waiting'], []]);
      await at(TUESDAY + MIN);
      assert.deepEqual(there(), []);
    }));
  }
  test('it is taken back as soon as the place can be reached, and what does not come back is said', () => withFilm([IG, FB, YT], async ({ c, id, at, shown }) => {
    net.next(/^DELETE /, 'cut');
    await c.rule({ id, on: false });
    await at(TUESDAY - DAY);
    assert.deepEqual(there().sort(), ['facebook', 'youtube']);
    await at(TUESDAY - DAY + 2 * MIN);
    const [p] = shown().posts;
    assert.deepEqual([there(), states(p)], [['youtube'], ['waiting', 'waiting', 'planned']]);
    assert.match(p.sends[2].why, /YouTube Studio/);
  }));
  test('an account is taken out: it does not get the film, the others do', () => withFilm([IG, FB], async ({ c, id, at }) => {
    await c.rule({ id, accounts: [FB] });
    await at(TUESDAY + 10 * MIN);
    assert.deepEqual(there(), ['facebook']);
  }));
  test('or while it is on its way there', async () => {
    const { root } = films();
    const studio = aStudio(root);
    await calendar(async ({ c, at, shown }) => {
      const { id } = await c.rule({ root, ...RULE, accounts: [IG, LI] });
      await at(TUESDAY - 2 * DAY);
      studio.done('f1');
      await at(TUESDAY - 2 * DAY + MIN);
      during(/rupload/, () => { c.rule({ id, accounts: [LI] }); });
      await at(TUESDAY);
      assert.deepEqual([there(), shown().posts[0].sends.map((s) => s.platform)], [['linkedin'], ['linkedin']]);
    }, { studio });
  });
  test('and the one that had it already gives it back', () => withFilm([IG, FB], async ({ c, id, at }) => {
    await c.rule({ id, accounts: [IG] });
    await at(TUESDAY - DAY);
    await at(TUESDAY + 10 * MIN);
    assert.deepEqual(there(), ['instagram']);
  }));
  test('another hour: it goes out once, at the new one', () => withFilm([IG, FB], async ({ c, id, at, shown }) => {
    await c.rule({ id, time: '21:00' });
    await at(TUESDAY - DAY);
    await at(TUESDAY + 10 * MIN);
    assert.deepEqual([there(), net.posts.at(-1).due], [['facebook'], TUESDAY + 2 * HOUR]);
    await at(TUESDAY + 2 * HOUR + 10 * MIN);
    assert.deepEqual([there().sort(), states(shown().posts[0])], [['facebook', 'instagram'], ['posted', 'posted']]);
  }));
  test('or while it is on its way: ahead, at its time, or already past the step that counts', async () => {
    const later = ({ c, id }) => c.rule({ id, time: '21:00' });
    const right = async ({ at, shown }, places) => {
      await at(TUESDAY - DAY);
      await at(TUESDAY + 10 * MIN);
      assert.deepEqual(net.posts.filter((p) => !net.things.get(p.id)?.gone && !(p.due > clock)), []);
      await at(TUESDAY + 2 * HOUR + 10 * MIN);
      assert.deepEqual([there().sort(), net.posts.filter((p) => !net.things.get(p.id)?.gone).every((p) => (p.due ?? p.at) >= TUESDAY + 2 * HOUR), states(shown().posts[0])], [places, true, places.map(() => 'posted')]);
    };
    await withFilm([FB], (it) => right(it, ['facebook']), { before: (it) => during(/rupload/, () => { later(it); }) });
    net.clear();
    clock = START;
    await withFilm([FB], (it) => right(it, ['facebook']), { before: (it) => during(/video_reels/, (x) => (x.form.upload_phase === 'finish' ? void later(it) : false)) });
    net.clear();
    clock = START;
    await withFilm([IG], async (it) => { during(/rupload/, () => { later(it); }); await right(it, ['instagram']); });
  });
  test('YouTube has it and does not give it back: it comes out at the old hour, and that is said', () => withFilm([YT], async ({ at, shown }) => {
    const [s] = shown().posts[0].sends;
    assert.deepEqual([s.state, s.at, /eski saatinde/.test(s.why), net.posts.length], ['planned', TUESDAY, true, 1]);
    await at(TUESDAY + 2 * HOUR + 10 * MIN);
    assert.deepEqual([net.posts.length, states(shown().posts[0])], [1, ['posted']]);
  }, { before: ({ c, id }) => { let was = false; net.next(/upload\/youtube/, null, (it) => { if (!was && it.query.has('upload_id')) { was = true; c.rule({ id, time: '21:00' }); } return false; }); } }));
  test('switched off while YouTube is getting the film for now: nobody gets to see it', async () => {
    const { root } = films();
    const studio = aStudio(root);
    await calendar(async (it) => {
      const { id } = await it.c.rule({ root, ...RULE, accounts: [YT] });
      await it.at(TUESDAY - 2 * DAY);
      clock = TUESDAY - 30 * MIN;
      studio.done('f1');
      await it.at(TUESDAY - 30 * MIN);
      it.onTell = () => { if (it.kept().posts[0].sends[0].sure) { it.onTell = null; it.c.rule({ id, on: false }); } };
      await it.at(TUESDAY + MIN);
      assert.deepEqual([it.onTell, net.posts, states(it.shown().posts[0]), it.shown().posts[0].phase], [null, [], ['waiting'], 'asks']);
    }, { studio });
  });
  test('switched off before Facebook has said what became of it: kurgu stays until it is called back', () => withFilm([FB], async ({ c, id, at, shown }) => {
    assert.deepEqual(states(shown().posts[0]), ['sending']);
    await c.rule({ id, on: false });
    assert.equal(c.waiting, true);
    net.things.get(net.posts[0].id).working = false;
    await at(TUESDAY - DAY);
    await at(TUESDAY - DAY + 3 * MIN);
    assert.deepEqual([there(), states(shown().posts[0]), c.waiting], [[], ['waiting'], false]);
  }, { before: () => net.next(/video_reels/, 'lose', (it) => it.form.upload_phase === 'finish' && !!(net.things.get(it.form.video_id).working = true)) }));
  test('an account is put in after Facebook has the film: it gets it, too', () => withFilm([FB], async ({ c, id, at, shown }) => {
    await c.rule({ id, accounts: [IG, FB] });
    await at(TUESDAY + 10 * MIN);
    assert.deepEqual([there().sort(), states(shown().posts[0])], [['facebook', 'instagram'], ['posted', 'posted']]);
    // What is over is not begun again.
    await c.rule({ id, accounts: [IG, FB, LI] });
    await at(TUESDAY + HOUR);
    assert.equal(there().length, 2);
  }));
  test('an account is taken out and put in again while Facebook cannot be reached: it goes out there after all, once', () => withFilm([IG, FB], async ({ c, id, at, shown }) => {
    net.next(/^DELETE /, 'cut');
    await c.rule({ id, accounts: [IG] });
    await c.look();
    await c.idle();
    await c.rule({ id, accounts: [IG, FB] });
    await at(TUESDAY - DAY);
    await at(TUESDAY + 10 * MIN);
    assert.deepEqual([there().sort(), states(shown().posts[0])], [['facebook', 'instagram'], ['posted', 'posted']]);
  }));
  test('it loses an account while the film is being looked at: that one gets nothing', () => {
    let [n, it] = [0, null];
    return withFilm([IG, LI], async ({ at }) => {
      await at(TUESDAY + MIN);
      assert.deepEqual(there(), ['linkedin']);
    }, { before: (x) => { it = x; }, facts: async () => { if (it && n++ === 0) await it.c.rule({ id: it.id, accounts: [LI] }); } });
  });
  test('switched off and on again: the days to come get their films', async () => {
    const { root } = films();
    const studio = aStudio(root);
    await calendar(async ({ c, at, shown }) => {
      const { commission } = studio;
      studio.commission = async () => { throw Object.assign(new Error('busy'), { code: 'BUSY' }); };
      const { id } = await c.rule({ root, ...RULE, days: [1, 2, 3, 4, 5, 6, 7], accounts: [IG] });
      await at(START + MIN);
      const days = shown().posts.length;
      await c.withdraw({ id: shown().posts[0].id });
      await c.rule({ id, on: false });
      await at(START + 3 * MIN);
      assert.deepEqual(shown().posts.map((p) => p.phase), Array(days).fill('skipped'));
      studio.commission = commission;
      await c.rule({ id, on: true });
      await at(START + 5 * MIN);
      // The one the user left out stays left out.
      assert.deepEqual(shown().posts.sort((a, b) => a.at - b.at).map((p) => p.phase), ['skipped', ...Array(days - 1).fill('making')]);
    }, { studio });
  });
  test('switched off when a part of it is out: it does not wait for a yes for ever', async () => {
    await withFilm([YT], async ({ c, id, at, shown }) => {
      await c.rule({ id, on: false });
      await at(TUESDAY - DAY);
      const { id: post } = shown().posts[0];
      assert.deepEqual(await c.withdraw({ id: post }), { stays: ['YouTube'] });
      await at(TUESDAY + 6 * MIN);
      assert.deepEqual([shown().posts[0].phase, states(shown().posts[0]), shown().posts[0].late], ['set', ['posted'], false]);
    });
    net.clear();
    clock = START;
    await withFilm([IG, LI], async ({ c, id, at, shown }) => {
      for (let i = 0; i < 6; i++) net.next(/linkedin/, 'cut');
      await at(TUESDAY + MIN);
      await c.rule({ id, on: false });
      assert.deepEqual([shown().posts[0].phase, states(shown().posts[0])], ['asks', ['posted', 'waiting']]);
      await c.withdraw({ id: shown().posts[0].id });
      assert.deepEqual([shown().posts[0].phase, states(shown().posts[0])], ['set', ['posted']]);
    });
  });
  test('another day: the film for the old one waits for the user, and one that was not begun is not made', async () => {
    await withFilm([IG], async ({ c, id, at, shown }) => {
      await c.rule({ id, days: [4] });
      await at(TUESDAY + MIN);
      const old = shown().posts.find((p) => p.film);
      assert.deepEqual([net.posts.length, old.phase, /günü değişti/.test(old.why)], [0, 'asks', true]);
    });
    const { root } = films();
    const studio = aStudio(root);
    await calendar(async ({ c, at, shown }) => {
      const { id } = await c.rule({ root, ...RULE, accounts: [IG] });
      await at(TUESDAY - 2 * DAY);
      await c.rule({ id, days: [4] });
      await at(TUESDAY);
      assert.deepEqual([shown().posts.map((p) => new Date(p.at).getDay()), studio.ideas[0].slot], [[4], undefined]);
    }, { studio });
  });
  test('it can be switched off although one of its accounts is gone, and that one is missed', () => withFilm([IG, LI], async ({ c, id, at, shown, vault }) => {
    await vault.forget(IG);
    c.refresh();
    assert.equal(shown().rules[0].missing, 1);
    await c.rule({ id, on: false });
    await at(TUESDAY + MIN);
    assert.deepEqual([shown().rules[0].on, net.posts.length], [false, 0]);
  }));
});

describe('a rule that is changed at a bad moment', () => {
  const RULE = { days: [2], time: '19:00', like: 'oyun gibi', self: true };
  const TUESDAY = new Date(2026, 11, 29, 19, 0).getTime();
  const there = () => net.posts.filter((p) => !net.things.get(p.id)?.gone).map((p) => p.place);
  // here: whether the folder of the rule can be had. shortly: what happens just before the film is done.
  const withRule = (accounts, work, { shortly = () => {}, words } = {}) => {
    const { root } = films();
    const studio = aStudio(root);
    if (words) studio.words = async () => words;
    let here = true;
    return calendar(async (it) => {
      const { id } = await it.c.rule({ root, ...RULE, accounts });
      await it.at(TUESDAY - 2 * DAY);
      shortly(it, id);
      studio.done('f1');
      await it.at(TUESDAY - 2 * DAY + MIN);
      it.leave = () => { here = false; };
      await work(it, id);
    }, { studio: () => (here ? studio : null) });
  };
  // Facebook has it days ahead, the answer is lost, and it does not say what became of it.
  const unclear = () => {
    net.next(/video_reels/, 'lose', (it) => it.form.upload_phase === 'finish');
    net.next(/GET .*\/fb\d+$/, { status: 403, body: { error: { message: 'Requires permission', code: 10 } } });
  };

  test('an account is taken out while YouTube is getting the film: it does not come out there', () => withRule([IG, YT], async (it) => {
    assert.equal(it.onTell, null);
    await it.at(TUESDAY - DAY);
    assert.deepEqual([net.posts, it.shown().posts[0].sends.map((s) => s.platform)], [[], ['instagram']]);
  }, { shortly: (it, id) => { it.onTell = () => { if (it.kept().posts[0].sends.some((s) => s.sure)) { it.onTell = null; it.c.rule({ id, accounts: [IG] }); } }; } }));
  test('its accounts change while its folder is not open: the film goes to those it has now', async () => {
    for (const [first, then, places] of [[[IG], [IG, LI], ['instagram', 'linkedin']], [[IG, LI], [LI], ['linkedin']]]) {
      net.clear();
      clock = START;
      await withRule(first, async ({ c, at, shown, leave }, id) => {
        leave();
        await c.rule({ id, accounts: then });
        await at(TUESDAY + 2 * MIN);
        assert.deepEqual([there().sort(), states(shown().posts[0])], [places, places.map(() => 'posted')]);
      });
    }
  });
  test('and an account that does not take this film is named at once, not only when its hour has come', () => withRule([IG], async ({ c, at, shown, told }, id) => {
    await c.rule({ id, accounts: [IG, YT] });
    await at(TUESDAY - DAY);
    assert.deepEqual([shown().posts[0].sends.map((s) => [s.platform, s.state]), told.some((x) => /paylaşılamadı: .*YouTube/.test(x))], [[['instagram', 'waiting'], ['youtube', 'failed']], true]);
    await at(TUESDAY + 2 * MIN);
    assert.deepEqual(there(), ['instagram']);
  }, { words: { title: 'a < b', text: 'Metin' } }));
  for (const [name, how] of [['switched off', (c, id) => c.rule({ id, on: false })], ['removed', (c, id) => c.dropRule({ id })], ['set to another day', (c, id) => c.rule({ id, days: [4] })], ['left out by the user', (c, id, post) => c.withdraw({ id: post })]]) {
    test(`${name} while it is unclear whether Facebook has it: when it turns out to be there, it is called back`, () => withRule([FB], async ({ c, at, shown }, id) => {
      const { id: post } = shown().posts[0];
      const mine = () => shown().posts.find((p) => p.id === post);
      assert.deepEqual(states(mine()), ['unclear']);
      await how(c, id, post);
      c.settled({ id: post, account: FB, went: true });
      await at(TUESDAY - DAY);
      assert.deepEqual([there(), mine().sends.some((s) => s.state === 'planned')], [[], false]);
      await at(TUESDAY + 10 * MIN);
      assert.deepEqual(there(), []);
    }, { shortly: unclear }));
  }
  test('another hour while it is unclear whether Facebook has it: it comes out at the new one, once', () => withRule([FB], async ({ c, at, shown }, id) => {
    await c.rule({ id, time: '21:00' });
    c.settled({ id: shown().posts[0].id, account: FB, went: true });
    await at(TUESDAY - DAY);
    await at(TUESDAY + 2 * HOUR + 10 * MIN);
    assert.deepEqual([there(), net.posts.at(-1).due, states(shown().posts[0])], [['facebook'], TUESDAY + 2 * HOUR, ['posted']]);
  }, { shortly: unclear }));
  test('it gets other accounts after the hour, and nothing had gone out: the user is asked', () => withRule([IG], async ({ c, at, shown, told }, id) => {
    net.next(/graph/, { status: 400, body: { error: { code: 190, message: 'expired' } } });
    await at(TUESDAY + MIN);
    assert.deepEqual(states(shown().posts[0]), ['failed']);
    told.length = 0;
    await c.rule({ id, accounts: [LI] });
    await at(TUESDAY + 30 * MIN);
    const [p] = shown().posts;
    assert.deepEqual([p.phase, p.late, p.sends.map((s) => [s.platform, s.state]), told.length, net.posts.length], ['asks', true, [['linkedin', 'waiting']], 1, 0]);
    await c.approve({ id: p.id });
    await at(TUESDAY + 31 * MIN);
    assert.deepEqual(there(), ['linkedin']);
  }));
});

describe('a film that YouTube has already', () => {
  test('the rest of the post can still be changed, what is there stays as it is until the user has removed it there', () => calendar(async ({ c, at, shown }) => {
    const f = films();
    const when = START + 2 * DAY;
    await c.share({ root: f.root, sends: { [YT]: f.yatay, [IG]: f.dik }, title: 'x', text: 'y', at: when });
    await at(START);
    const { id } = shown().posts[0];
    await c.share({ id, sends: { [IG]: f.yatay }, title: 'x', text: 'z', at: when + HOUR });
    assert.deepEqual(states(shown().posts[0]).sort(), ['planned', 'waiting']);
    await assert.rejects(c.gone({ id, account: YT }), /YouTube still has this film/);
    await at(when + 6 * MIN);
    await at(when + HOUR);
    assert.deepEqual([net.posts.map((p) => [p.place, p.text]), states(shown().posts[0]).sort()], [[['youtube', 'y'], ['instagram', 'z']], ['posted', 'posted']]);
  }));
  test('removed there, it is gone here', () => calendar(async ({ c, at, shown }) => {
    const f = films();
    await c.share({ root: f.root, sends: { [YT]: f.yatay }, title: 'x', text: 'y', at: START + 2 * DAY });
    await at(START);
    const { id } = shown().posts[0];
    assert.deepEqual(await c.withdraw({ id }), { stays: ['YouTube'] });
    net.things.get(net.posts[0].id).posted = undefined;
    await c.gone({ id, account: YT });
    assert.equal(shown().posts.length, 0);
  }));
});

describe('what happens in between', () => {
  const RULE = { days: [2], time: '19:00', like: 'oyun gibi', self: true };
  const TUESDAY = new Date(2026, 11, 29, 19, 0).getTime();
  test('the day is left out, or the rule gets other accounts, while the text is being written', async () => {
    for (const skip of [true, false]) {
      net.clear();
      const { root } = films();
      const studio = aStudio(root);
      await calendar(async ({ c, at, shown }) => {
        const { id } = await c.rule({ root, ...RULE, accounts: [IG, LI] });
        await at(TUESDAY - 2 * DAY);
        studio.words = async () => { if (skip) await c.withdraw({ id: shown().posts[0].id }); else await c.rule({ id, accounts: [LI] }); return { title: 'a', text: 'b' }; };
        studio.done('f1');
        await at(TUESDAY - 2 * DAY + MIN);
        await at(TUESDAY + MIN);
        assert.deepEqual([shown().posts[0].phase === 'skipped', net.posts.map((p) => p.place)], [skip, skip ? [] : ['linkedin']]);
      }, { studio });
    }
  });
  test('the day is left out while an idea is thought up: no film is made of it', async () => {
    const { root } = films();
    const studio = aStudio(root);
    const { commission } = studio;
    await calendar(async ({ c, at, shown }) => {
      await c.rule({ root, ...RULE, accounts: [IG] });
      studio.commission = async (x) => { await new Promise(setImmediate); await c.withdraw({ id: shown().posts[0].id }); return commission(x); };
      await at(TUESDAY - 2 * DAY);
      assert.deepEqual([shown().posts[0].phase, studio.ideas[0].slot], ['skipped', undefined]);
    }, { studio });
  });
  test('no idea comes: it is not asked for without end', async () => {
    const { root } = films();
    const studio = aStudio(root);
    let n = 0;
    studio.commission = async () => { n++; throw new Error('ChatGPT had no idea this time'); };
    await calendar(async ({ c, at, shown }) => {
      await c.rule({ root, ...RULE, accounts: [IG] });
      for (let h = 0; h < 20; h++) await at(TUESDAY - 2 * DAY + h * HOUR);
      assert.deepEqual([n, shown().posts[0].phase, shown().posts[0].why], [4, 'nofilm', 'Fikir bulunamadı: ChatGPT bu sefer bir fikir üretmedi.']);
    }, { studio });
  });
  test('one that did what it may not do is not started again for that day', async () => {
    const { root } = films();
    const studio = aStudio(root);
    let n = 0;
    studio.commission = async () => { n++; throw Object.assign(new Error('Gemini izin verilmeyen bir iş yaptı, bu yüzden durduruldu.'), { code: 'TROUBLE', kind: 'loose', isTurkish: true }); };
    await calendar(async ({ c, at, shown }) => {
      await c.rule({ root, ...RULE, accounts: [IG] });
      for (let h = 0; h < 20; h++) await at(TUESDAY - 2 * DAY + h * HOUR);
      assert.deepEqual([n, shown().posts[0].phase, shown().posts[0].why], [1, 'nofilm', 'Fikir bulunamadı: Gemini izin verilmeyen bir iş yaptı, bu yüzden durduruldu.']);
    }, { studio });
  });
  test('the user changes a post, or takes it back, the moment its time comes', async () => {
    for (const change of [true, false]) {
      net.clear();
      clock = START;
      await calendar(async ({ c, at, shown }) => {
        const f = films();
        const when = START + 2 * DAY;
        await c.share({ root: f.root, sends: { [FB]: f.dik, [IG]: f.dik }, title: 'x', text: 'eski', at: when });
        await at(START);
        const { id } = shown().posts[0];
        clock = when - 2 * MIN;
        during(/^DELETE /, () => { clock = when + 1000; c.look(); });
        if (change) await c.share({ id, sends: { [FB]: f.dik, [IG]: f.dik }, title: 'x', text: 'yeni', at: when + HOUR }); else await c.withdraw({ id });
        await at(when + MIN);
        assert.equal(net.posts.filter((p) => p.place === 'instagram').length, 0);
        await at(when + HOUR + MIN);
        assert.deepEqual(net.posts.filter((p) => !net.things.get(p.id)?.gone).map((p) => p.text), change ? ['yeni', 'yeni'] : []);
      });
    }
  });
  test('it is taken back while one place cannot be reached: it goes out nowhere', () => calendar(async ({ c, at, shown }) => {
    const f = films();
    const when = START + 2 * DAY;
    await c.share({ root: f.root, sends: { [FB]: f.dik, [IG]: f.dik }, title: 'x', text: 'y', at: when });
    await at(START);
    net.next(/^DELETE /, 'cut');
    await assert.rejects(c.withdraw({ id: shown().posts[0].id }));
    assert.deepEqual([shown().posts[0].phase, shown().posts[0].sends[0].undo], ['asks', true]);
    await at(START + 3 * MIN);
    await at(when + MIN);
    assert.deepEqual(net.posts.filter((p) => !net.things.get(p.id)?.gone), []);
  }));
  test('what is out already is not taken away as if it still waited', () => calendar(async ({ c, at, shown }) => {
    const f = films();
    const when = START + 2 * DAY;
    await c.share({ root: f.root, sends: { [FB]: f.dik }, title: 'x', text: 'y', at: when });
    await at(START);
    await at(when + MIN);
    assert.deepEqual(states(shown().posts[0]), ['planned']);
    await c.withdraw({ id: shown().posts[0].id });
    assert.deepEqual([states(shown().posts[0]), net.things.get(net.posts[0].id).gone], [['posted'], undefined]);
  }));
  test('the film becomes another one while it is on its way', () => calendar(async ({ c, at, shown }) => {
    const f = films();
    await c.share({ root: f.root, sends: { [IG]: f.dik }, title: 'x', text: 'y', at: null });
    during(/rupload/, () => writeFileSync(join(f.root, 'Bitenler', f.dik), 'another film'));
    await at(START);
    assert.deepEqual([net.posts.length, states(shown().posts[0]), /değişti/.test(shown().posts[0].sends[0].why)], [0, ['failed'], true]);
  }));
  test('the computer sleeps while it is on its way: hours late it does not go out by itself', () => calendar(async ({ c, at, shown }) => {
    const f = films();
    await c.share({ root: f.root, sends: { [IG]: f.dik }, title: 'x', text: 'y', at: START + HOUR });
    during(/rupload/, () => { clock = START + 14 * HOUR; });
    await at(START + HOUR);
    assert.deepEqual([net.posts.length, states(shown().posts[0])], [0, ['missed']]);
  }));
  test('a slow line: what is on its way for hours goes on, and is not begun anew without end', () => calendar(async ({ c, at, shown }) => {
    const f = films();
    await c.share({ root: f.root, sends: { [YT]: f.yatay }, title: 'x', text: 'y', at: null });
    for (let i = 0; i < 3; i++) net.next(/upload\/youtube/, 'cut', (it) => it.query.has('upload_id') && it.body.length > 0 && !!(clock += 50 * MIN));
    await at(START);
    assert.deepEqual([clock >= START + 150 * MIN, states(shown().posts[0]), net.posts.length], [true, ['posted'], 1]);
  }));
  test('the window closes while it is on its way: what came of it is kept', () => calendar(async (it) => {
    const f = films();
    await it.c.share({ root: f.root, sends: { [LI]: f.yatay }, title: 'x', text: 'y', at: START + HOUR });
    let closing;
    during(/rest\/posts/, () => { closing = it.c.close(); });
    clock = START + HOUR;
    await it.c.look();
    await it.c.idle();
    await closing;
    it.c = await it.open();
    await it.at(START + HOUR + 5 * MIN);
    assert.deepEqual([states(it.shown().posts[0]), net.posts.length], [['posted'], 1]);
  }));
  test('the user agrees to the film they saw, not to the one that lies there by now', () => calendar(async ({ c, shown }) => {
    const f = films();
    const seen = { [f.dik]: 'as it was' };
    await assert.rejects(c.share({ root: f.root, sends: { [IG]: f.dik }, title: 'x', text: 'y', at: null, marks: seen }), /changed meanwhile/);
    assert.equal(shown().posts.length, 0);
  }));
});

describe('when the line breaks at the worst moment', () => {
  test('YouTube has the whole film, and then there is no internet: it is asked later, and nothing goes twice', () => calendar(async ({ c, at, shown }) => {
    const f = films();
    await c.share({ root: f.root, sends: { [YT]: f.yatay }, title: 'x', text: 'y', at: null });
    net.next(/upload\/youtube/, 'lose', (it) => it.body.length > 0 && it.query.has('upload_id') && !!(process.env.KURGU_POST = DEAD));
    try { await at(START); await at(START + 5 * MIN); } finally { process.env.KURGU_POST = net.url; }
    assert.deepEqual([net.posts.length, states(shown().posts[0])], [1, ['sending']]);
    await at(START + HOUR);
    assert.deepEqual([net.posts.length, states(shown().posts[0])], [1, ['posted']]);
  }));
  test('TikTok has it and does not want to be asked so often, or not with this key', async () => {
    for (const [status, code, end] of [[429, 'rate_limit_exceeded', 'draft'], [401, 'access_token_invalid', 'draft']]) {
      net.clear();
      await calendar(async ({ c, at, shown, vault }) => {
        await vault.put([{ platform: 'tiktok', name: 'tt', remote: 'acik', creds: { accessToken: 'TT' } }]);
        const tt = idOf({ platform: 'tiktok', remote: 'acik' });
        const f = films();
        await c.share({ root: f.root, sends: { [tt]: f.dik }, title: 'x', text: 'y', at: null });
        net.next(/status\/fetch/, { status, body: { error: { code, message: 'no' } } });
        await at(START);
        await at(START + 20 * MIN);
        assert.deepEqual([net.posts.length, states(shown().posts[0])], [1, [end]]);
      });
    }
  });
  test('Facebook is still at work on it: that is no reason to send it again', () => calendar(async ({ c, at, shown }) => {
    const f = films();
    net.next(/video_reels/, 'lose', (it) => it.form.upload_phase === 'finish' && !!(net.things.get(it.form.video_id).working = true));
    await c.share({ root: f.root, sends: { [FB]: f.dik }, title: 'x', text: 'y', at: null });
    await at(START);
    for (const m of [3, 6, 9, 30]) await at(START + m * MIN);
    assert.deepEqual([net.posts.length, states(shown().posts[0])], [1, ['sending']]);
    net.things.get(net.posts[0].id).working = false;
    await at(START + 40 * MIN);
    assert.deepEqual([net.posts.length, states(shown().posts[0])], [1, ['posted']]);
  }));
  test('a place that does not let kurgu look: it is not said that the film did not come out', () => calendar(async ({ c, at, shown, vault }) => {
    const f = films();
    const when = START + 2 * DAY;
    await c.share({ root: f.root, sends: { [FB]: f.dik }, title: 'x', text: 'y', at: when });
    await at(START);
    net.next(/\/fb\d+$/, { status: 403, body: { error: { message: 'Requires permission', code: 10 } } });
    await at(when + 10 * MIN);
    assert.deepEqual(states(shown().posts[0]), ['planned']);
    await vault.forget(FB);
    for (const h of [1, 2, 3]) await at(when + h * HOUR);
    assert.deepEqual([states(shown().posts[0]), net.posts.length], [['unclear'], 1]);
  }));
  test('days before its time, and the user says that it is not there: it goes there anew, for its time', () => calendar(async ({ c, at, shown }) => {
    const f = films();
    const when = START + 2 * DAY;
    for (const went of [false, true]) {
      net.clear();
      clock = START;
      const { id } = await c.share({ root: f.root, sends: { [FB]: f.dik }, title: 'x', text: 'y', at: when });
      const s = () => shown().posts.find((p) => p.id === id).sends[0];
      net.next(/video_reels/, 'lose', (it) => it.form.upload_phase === 'finish');
      net.next(/GET .*\/fb\d+$/, { status: 403, body: { error: { message: 'Requires permission', code: 10 } } });
      await at(START);
      assert.deepEqual([s().state, /planlanmış/.test(s().why)], ['unclear', true]);
      c.settled({ id, account: FB, went });
      await at(START + MIN);
      assert.deepEqual([s().state, net.posts.map((p) => p.due)], ['planned', went ? [when] : [when, when]]);
      await at(when + 10 * MIN);
      assert.equal(s().state, 'posted');
    }
  }));
  test('unclear at one place, and the others get another hour: what the user says of it is about its own hour', () => calendar(async ({ c, at, shown }) => {
    const f = films();
    await c.share({ root: f.root, sends: { [LI]: f.yatay, [IG]: f.dik }, title: 'x', text: 'y', at: START + HOUR });
    net.next(/rest\/posts/, 'lose');
    net.next(/graph/, { status: 400, body: { error: { code: 100, message: 'no' } } });
    await at(START + HOUR);
    const { id } = shown().posts[0];
    assert.deepEqual(states(shown().posts[0]), ['unclear', 'failed']);
    await c.share({ id, sends: { [IG]: f.dik }, title: 'x', text: 'y', at: START + DAY });
    c.settled({ id, account: LI, went: true });
    await at(START + 2 * HOUR);
    assert.deepEqual(shown().posts[0].sends.map((s) => [s.platform, s.state]).sort(), [['instagram', 'waiting'], ['linkedin', 'posted']]);
  }));
  test('the user leaves off changing it when the answer to taking it back is lost: it still comes out, once', async () => {
    for (const [how, texts] of [['lose', ['y', 'y']], ['cut', ['y']]]) {
      net.clear();
      clock = START;
      await calendar(async ({ c, at, shown }) => {
        const f = films();
        const when = START + 2 * DAY;
        await c.share({ root: f.root, sends: { [FB]: f.dik }, title: 'x', text: 'y', at: when });
        await at(START);
        net.next(/^DELETE /, how);
        await assert.rejects(c.share({ id: shown().posts[0].id, sends: { [FB]: f.dik }, title: 'x', text: 'yeni', at: when }));
        // Whoever tries again at once finds it as it was.
        await at(START + MIN);
        assert.deepEqual(states(shown().posts[0]), ['planned']);
        await at(START + HOUR);
        assert.deepEqual([net.posts.map((p) => p.text), net.posts.at(-1).due, states(shown().posts[0])], [texts, when, ['planned']]);
        await at(when + 10 * MIN);
        assert.deepEqual([net.posts.length, states(shown().posts[0])], [texts.length, ['posted']]);
      });
    }
  });
  test('YouTube does not say what became of it, and the user has seen it there: that word is enough', async () => {
    const f = films();
    const when = START + 2 * DAY;
    const withWord = (work) => calendar(async (it) => {
      net.clear();
      clock = START;
      await it.c.share({ root: f.root, sends: { [YT]: f.yatay }, title: 'x', text: 'y', at: when });
      net.next(/upload\/youtube/, 'lose', (r) => r.query.has('upload_id') && r.body.length > 0);
      for (let i = 0; i < 40; i++) net.next(/upload\/youtube/, { status: 410, body: '' }, (r) => r.query.has('upload_id') && !r.body.length);
      await it.at(START);
      const { id } = it.shown().posts[0];
      assert.deepEqual(states(it.shown().posts[0]), ['unclear']);
      it.c.settled({ id, account: YT, went: true });
      assert.deepEqual(states(it.shown().posts[0]), ['planned']);
      await work(it, id);
    });
    await withWord(async ({ c, shown }, id) => { await c.gone({ id, account: YT }); assert.equal(shown().posts.length, 0); });
    await withWord(async ({ at, shown }) => {
      await at(when + 10 * MIN);
      assert.deepEqual(states(shown().posts[0]), ['posted']);
      await at(when + 2 * DAY);
      assert.deepEqual(states(shown().posts[0]), ['posted']);
    });
  });
  test('the answer to taking it back is lost: the next try finds out that it is gone', () => calendar(async ({ c, at, shown }) => {
    const f = films();
    const when = START + 2 * DAY;
    await c.share({ root: f.root, sends: { [FB]: f.dik }, title: 'x', text: 'y', at: when });
    await at(START);
    const { id } = shown().posts[0];
    net.next(/^DELETE /, 'lose');
    const x = { id, sends: { [FB]: f.dik }, title: 'x', text: 'yeni', at: when + HOUR };
    await assert.rejects(c.share(x));
    assert.equal(net.things.get(net.posts[0].id).gone, true);
    await c.share(x);
    await at(START + HOUR);
    assert.deepEqual([net.posts.map((p) => p.text), states(shown().posts[0])], [['y', 'yeni'], ['planned']]);
    // Only after it may have heard of it: else it is another film that is meant, or a key that may not see it.
    net.next(/^DELETE /, { status: 400, body: { error: { code: 100, message: 'Unsupported delete request' } } });
    await assert.rejects(c.withdraw({ id }));
    assert.equal(states(shown().posts[0])[0], 'planned');
  }));
  test('YouTube keeps the film for itself: that is said', () => calendar(async ({ c, at, shown }) => {
    const f = films();
    net.shy = true;
    await c.share({ root: f.root, sends: { [YT]: f.yatay }, title: 'x', text: 'y', at: null });
    await at(START);
    const [s] = shown().posts[0].sends;
    assert.deepEqual([s.state, /YouTube Studio/.test(s.why)], ['draft', true]);
  }));
});

describe('when something is not there', () => {
  test('a folder that cannot be opened keeps no other film waiting', async () => {
    const f = films();
    await calendar(async ({ c, at, shown }) => {
      await c.rule({ root: join(folder, 'bozuk'), days: [6], time: '19:00', like: 'x', accounts: [IG] });
      await c.share({ root: f.root, sends: { [IG]: f.dik }, title: 'x', text: 'y', at: START + HOUR });
      await at(START + HOUR);
      assert.equal(net.posts.length, 1);
      assert.match(shown().posts.find((p) => p.slot).why, /okunamıyor/);
    }, { studio: () => { throw new Error('okunamıyor'); } });
  });
  test('a disk that is out for a while takes no yes away', () => calendar(async ({ c, at, shown }) => {
    const f = films();
    const [was, away] = [join(f.root, 'Bitenler'), join(f.root, 'başka yerde')];
    await c.share({ root: f.root, sends: { [IG]: f.dik }, title: 'x', text: 'y', at: START + HOUR });
    await c.share({ root: f.root, sends: { [LI]: f.yatay }, title: 'x', text: 'y', at: START + 9 * HOUR });
    renameSync(was, away);
    await at(START + 30 * MIN);
    await at(START + HOUR);
    assert.deepEqual([states(shown().posts[0]), /disk/.test(shown().posts[0].sends[0].why)], [['waiting'], true]);
    renameSync(away, was);
    await at(START + HOUR + 3 * MIN);
    assert.equal(net.posts.length, 1);
    renameSync(was, away);
    await at(START + 9 * HOUR);
    await at(START + 12 * HOUR);
    assert.deepEqual(states(shown().posts[1]), ['missed']);
  }));
  test('Windows does not open the accounts just now: a film that is due waits for them', () => calendar(async (it) => {
    const f = films();
    await it.c.share({ root: f.root, sends: { [IG]: f.dik }, title: 'x', text: 'y', at: START + HOUR });
    const { get, list } = it.vault;
    Object.defineProperty(it.vault, 'lost', { value: true, configurable: true });
    Object.assign(it.vault, { get: () => null, list: () => [] });
    await it.at(START + HOUR);
    const [s] = it.shown().posts[0].sends;
    assert.deepEqual([s.state, /açılamıyor/.test(s.why)], ['waiting', true]);
    Object.assign(it.vault, { get, list });
    await it.at(START + HOUR + 5 * MIN);
    assert.deepEqual(states(it.shown().posts[0]), ['posted']);
  }));
  test('a calendar that cannot be understood is put aside, not written over', () => calendar(async (it) => {
    await it.c.close();
    writeFileSync(join(it.home, 'calendar.json'), '{"posts": [');
    it.c = await it.open();
    assert.match(it.shown().aside, /^calendar\.json\./);
    assert.equal(readFileSync(join(it.home, it.shown().aside), 'utf8'), '{"posts": [');
  }));
  test('a rule that is set up again after that does not take the films of the old one', async () => {
    const { root } = films();
    const studio = aStudio(root);
    await calendar(async (it) => {
      const rule = { root, days: [2], time: '19:00', like: 'oyun gibi', self: true, accounts: [FB] };
      const day = new Date(2026, 11, 27, 19, 0).getTime();
      await it.c.rule(rule);
      await it.at(day);
      studio.done('f1');
      await it.at(day + MIN);
      assert.equal(net.posts.length, 1);
      await it.c.close();
      writeFileSync(join(it.home, 'calendar.json'), '{"posts": [');
      it.c = await it.open();
      await it.c.rule(rule);
      await it.at(day + HOUR);
      assert.deepEqual([studio.asked.length, net.posts.length], [2, 1]);
    }, { studio });
  });
  test('a calendar that cannot be written: the film does not go out twice when the user presses once more', () => calendar(async ({ c, at, shown, home }) => {
    const f = films();
    await c.share({ root: f.root, sends: { [LI]: f.yatay }, title: 'x', text: 'y', at: START + DAY });
    const x = { root: f.root, sends: { [IG]: f.dik }, title: 'x', text: 'y', at: null };
    chmodSync(join(home, 'calendar.json'), 0o444);
    await assert.rejects(c.share(x), /cannot write/);
    chmodSync(join(home, 'calendar.json'), 0o666);
    await c.share(x);
    await at(START + MIN);
    assert.deepEqual([shown().posts.length, net.posts.length], [2, 1]);
  }));
});
