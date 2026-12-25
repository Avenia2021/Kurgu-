// Posting a film to the five places, with a stand-in for all of them.
import test, { after, before, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tempDir } from './helpers.mjs';
import { openPlaces } from './stand-in-places.mjs';

const HOUR = 3_600_000;
const SECRET = 'EAAB-cok-gizli-bir-anahtar.0123456789';
const folder = tempDir();
let net, PLACES, call, film;
before(async () => {
  net = await openPlaces();
  process.env.KURGU_POST = net.url;
  ({ call } = await import('../src/post/line.mjs'));
  ({ PLACES } = await import('../src/post/places.mjs'));
  const file = join(folder, 'film ş.mp4');
  writeFileSync(file, randomBytes(123_456));
  film = { file, size: statSync(file).size, seconds: 30, w: 1080, h: 1920 };
});
beforeEach(() => { net.clear(); net.slow = 0; net.version = '202611'; });
after(() => net.close());

const account = (platform, more = {}) => ({ id: 'h1', platform, name: 'x', remote: '777', creds: { accessToken: SECRET, apiHost: 'graph.facebook.com', ...more } });
const TEXT = 'Tarla bekçisi iş başında! #drone #tarım';
const wait = async () => {};
// Sends it as the calendar does: [what came of it, what was written down before the step that counts].
async function send(platform, { of = film, at = null, more, title = 'Tarla Bekçisi', text = TEXT } = {}) {
  const kept = [];
  const did = await PLACES[platform].send({ account: account(platform, more), film: of, text, title, at, wait, commit: async (remote) => { kept.push({ remote, posts: net.posts.length }); } });
  return [did, kept];
}

describe('a film on its way', () => {
  const wide = () => ({ ...film, w: 1920, h: 1080 });
  // TikTok has it in one piece, and that is the step that counts there.
  for (const [name, platform, of] of [['Instagram', 'instagram'], ['a Reel', 'facebook'], ['Facebook', 'facebook', wide], ['LinkedIn', 'linkedin'], ['YouTube', 'youtube']]) {
    test(`${name}: whether it is still to go there is asked before every piece, and it stops there and then`, async () => {
      const job = { account: account(platform), film: of?.() ?? film, text: TEXT, title: 'x', at: null, wait };
      let asked = 0;
      await PLACES[platform].send({ ...job, commit: async () => {}, still: () => { asked++; } });
      assert.ok(asked > 1, `${asked}`);
      net.clear();
      let [n, sure] = [0, platform === 'youtube']; // there the last byte is what counts, so it is written down before the first
      const no = new Error('not any more');
      await assert.rejects(PLACES[platform].send({ ...job, commit: async () => { sure = platform === 'youtube' ? sure : 'too late'; }, still: () => { if (++n === 2) throw no; } }), (e) => e === no);
      assert.deepEqual([net.posts.length, sure === 'too late'], [0, false]);
    });
  }
});

describe('the line', () => {
  test('goes only to the places it knows, and never out of a test by mistake', async () => {
    await assert.rejects(call({ to: 'https://ornek.test/x' }), /is not a place kurgu posts to/);
    await assert.rejects(call({ to: 'http://graph.facebook.com/x' }), /is not a place kurgu posts to/);
    await assert.rejects(call({ to: 'https://graph.facebook.com.ornek.test/x' }), /is not a place/);
    const code = `import('./src/post/line.mjs').then(({ call }) => call({ to: 'https://graph.facebook.com/me' })).then(() => console.log('SENT'), (e) => console.log(e.message))`;
    const r = spawnSync(process.execPath, ['-e', code], { encoding: 'utf8', env: { ...process.env, KURGU_POST: '', NODE_TEST_CONTEXT: 'child' } });
    assert.match(r.stdout, /a test does not go to the real places/);
  });

  test('says what went wrong, whether it had arrived, and never a token', async () => {
    net.end('EAAB-olmus-bir-anahtar.0123456789');
    const bad = await call({ to: 'https://graph.facebook.com/v27.0/1', headers: { authorization: 'OAuth EAAB-olmus-bir-anahtar.0123456789' }, what: 'Facebook' }).catch((e) => e);
    assert.deepEqual([bad.kind, bad.status, bad.arrived], ['login', 400, true]);
    assert.doesNotMatch(`${bad.message}${bad.stack}`, /olmus/);
    net.next(/./, 'cut');
    const cut = await call({ to: 'https://api.linkedin.com/rest/posts', what: 'LinkedIn' }).catch((e) => e);
    assert.deepEqual([cut.kind, cut.arrived], ['net', true]);
    net.next(/./, { status: 503, body: { message: 'try later' } });
    const busy = await call({ to: 'https://api.linkedin.com/rest/posts', what: 'LinkedIn' }).catch((e) => e);
    assert.deepEqual([busy.kind, busy.status], ['busy', 503]);
    const was = process.env.KURGU_POST;
    process.env.KURGU_POST = 'http://127.0.0.1:9';
    const none = await call({ to: 'https://api.linkedin.com/rest/posts', what: 'LinkedIn' }).catch((e) => e);
    process.env.KURGU_POST = was;
    assert.deepEqual([none.kind, none.arrived], ['net', false]);
    await assert.rejects(call({ to: 'https://api.linkedin.com/rest/posts', method: 'POST', body: [{ file: join(folder, 'yok.mp4'), from: 0, to: 9 }], what: 'LinkedIn' }), /no such file: .*yok\.mp4/);
  });
});

describe('a film goes', () => {
  test('to Instagram, out of the file, once it is ready', async () => {
    net.slow = 2;
    const [did, kept] = await send('instagram');
    assert.deepEqual([did.state, did.url], ['posted', `https://www.instagram.com/reel/post-${kept[0].remote.container}/`]);
    assert.deepEqual([kept.length, kept[0].posts], [1, 0]);
    const [post] = net.posts;
    assert.deepEqual([post.text, post.size, post.account], [TEXT, film.size, '777']);
    assert.equal(net.names().filter((x) => /GET .*\/ig\d+$/.test(x)).length, 3);
    assert.ok(net.asked.every((a) => !a.address.includes(SECRET)));
    assert.equal(net.asked[0].form.media_type, 'REELS');
  });
  test('to Facebook as a Reel, now or at its time', async () => {
    const [now] = await send('facebook');
    assert.equal(now.state, 'posted');
    const at = Math.round((Date.now() + 30 * HOUR) / 1000) * 1000;
    const [later, kept] = await send('facebook', { at });
    assert.deepEqual([later.state, later.url], ['planned', `https://www.facebook.com/reel/${kept[0].remote.video}`]);
    assert.deepEqual(net.posts.map((p) => [p.due ?? 0, p.text, p.size]), [[0, TEXT, film.size], [at, TEXT, film.size]]);
  });
  test('to Facebook in parts when it is too long or too wide for a Reel', async () => {
    const at = Math.round((Date.now() + 30 * HOUR) / 1000) * 1000;
    const [did, kept] = await send('facebook', { of: { ...film, w: 1920, h: 1080 }, at });
    assert.equal(did.state, 'planned');
    assert.deepEqual([net.posts[0].due, net.posts[0].size, net.posts[0].title, kept[0].posts], [at, film.size, 'Tarla Bekçisi', 0]);
    assert.equal(net.asked.filter((a) => a.form.upload_phase === 'transfer').length, 4);
    await send('facebook', { of: { ...film, seconds: 91 } });
    assert.equal(net.asked.some((a) => /video_reels/.test(a.name)), false);
  });
  test('to YouTube, and goes on where the line broke', async () => {
    const at = Date.now() + 30 * HOUR;
    net.next(/PUT www\.googleapis/, 'cut');
    const [did] = await send('youtube', { at });
    assert.equal(did.state, 'planned');
    assert.match(did.url, /^https:\/\/youtu\.be\/yt\d+$/);
    assert.deepEqual([net.posts.length, net.posts[0].size, net.posts[0].title, net.posts[0].due], [1, film.size, 'Tarla Bekçisi', at]);
    const [first] = net.asked;
    assert.deepEqual([first.json.status.privacyStatus, first.json.status.publishAt], ['private', new Date(at).toISOString()]);
    const [now] = await send('youtube', { title: 'x'.repeat(130) });
    assert.equal(now.state, 'posted');
    assert.equal(net.posts[1].title.length, 100);
  });
  test('to YouTube no further than it still may: half a film is none', async () => {
    const file = join(folder, 'uzun.mp4');
    writeFileSync(file, randomBytes(3_000_000));
    const long = { ...film, file, size: 3_000_000 };
    let [on, n] = [false, 0];
    const still = () => { if (on && ++n > 5) throw Object.assign(new Error('not any more'), { how: 'gone' }); };
    const at = Date.now() + 30 * HOUR;
    await assert.rejects(PLACES.youtube.send({ account: account('youtube'), film: long, text: TEXT, title: 'x', at, wait, still, commit: async () => { on = true; } }), /^Error: not any more$/);
    assert.deepEqual([net.posts.length, n], [0, 6]);
  });
  test('to LinkedIn, part by part, with the letters it wants', async () => {
    net.slow = 1;
    const [did] = await send('linkedin', { more: { authorUrn: 'urn:li:organization:5' }, text: 'Yeni (T2) *hazır* a_b #tarım' });
    assert.deepEqual([did.state, did.url], ['posted', `https://www.linkedin.com/feed/update/urn:li:share:${net.posts[0].id}`]);
    assert.equal(net.posts[0].size, film.size);
    assert.equal(net.posts[0].account, 'urn:li:organization:5');
    assert.match(net.posts[0].text, /^Yeni \\\(T2\\\) \\\*hazır\\\* a\\_b /);
    await send('linkedin');
    assert.equal(net.posts[1].account, 'urn:li:person:777');
  });
  test('to LinkedIn also when the version kurgu knows is over', async () => {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - 1);
    net.version = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`;
    // In the month after the one kurgu was made in, both are the same.
    const [did] = await send('linkedin', { more: { authorUrn: 'urn:li:person:9' } });
    assert.equal(did.state, 'posted');
  });
  test('to TikTok as a draft on the telephone', async () => {
    net.slow = 1;
    const [did, kept] = await send('tiktok');
    assert.deepEqual([did.state, did.url ?? null, kept[0].posts], ['draft', null, 0]);
    assert.deepEqual([net.posts[0].draft, net.posts[0].size], [true, film.size]);
  });
});

describe('when it is not known what came of it', () => {
  // The place did it, but its answer was lost.
  const lost = async (platform, match, more = {}) => {
    net.next(match, 'lose', more.when);
    const kept = [];
    const e = await PLACES[platform].send({ account: account(platform), film, text: TEXT, title: 'x', at: more.at ?? null, wait, commit: async (r) => { kept.push(r); } }).then(() => null, (x) => x);
    assert.equal(e?.arrived, true, `${platform} ${e?.message}`);
    return PLACES[platform].settle({ account: account(platform), remote: kept[0] });
  };
  test('the place is asked', async () => {
    assert.equal((await lost('instagram', /media_publish/)).state, 'posted');
    assert.equal((await lost('facebook', /video_reels/, { when: (r) => r.form.upload_phase === 'finish' })).state, 'posted');
    assert.equal((await lost('facebook', /video_reels/, { when: (r) => r.form.upload_phase === 'finish', at: Date.now() + 30 * HOUR })).state, 'planned');
    assert.equal(await lost('linkedin', /rest\/posts/), null);
    assert.equal(net.posts.length, 4);
  });
  test('and says when nothing went out', async () => {
    const kept = [];
    net.next(/media_publish/, 'cut');
    await PLACES.instagram.send({ account: account('instagram'), film, text: TEXT, wait, commit: async (r) => { kept.push(r); } }).catch(() => {});
    assert.equal((await PLACES.instagram.settle({ account: account('instagram'), remote: kept[0] })).state, 'none');
    const session = `https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=yok`;
    // An address nobody knows of may be one that is done with: that is no answer.
    assert.equal(await PLACES.youtube.settle({ account: account('youtube'), remote: { session, size: 5 } }), null);
    net.next(/v27\.0\/fb1$/, { status: 403, body: { error: { message: 'Requires permission', code: 10 } } });
    assert.equal(await PLACES.facebook.settle({ account: account('facebook'), remote: { video: 'fb1', reel: true } }), null);
  });
  test('what waits there for its time is out once the time has come', async () => {
    const at = Date.now() + 30 * HOUR;
    const [yt] = await send('youtube', { at });
    assert.equal((await PLACES.youtube.settle({ account: account('youtube'), remote: yt.remote })).state, 'planned');
    net.posts[0].due = Date.now() - 1;
    net.things.get(net.posts[0].id).posted.due = Date.now() - 1;
    assert.equal((await PLACES.youtube.settle({ account: account('youtube'), remote: yt.remote })).state, 'posted');
  });
});

test('taking it back: Facebook does, YouTube cannot with what kurgu may do', async () => {
  const at = Date.now() + 30 * HOUR;
  const [fb] = await send('facebook', { at });
  assert.equal(await PLACES.facebook.withdraw({ account: account('facebook'), remote: fb.remote }), true);
  assert.equal(net.things.get(fb.remote.video).gone, true);
  const [yt] = await send('youtube', { at });
  assert.equal(await PLACES.youtube.withdraw({ account: account('youtube'), remote: yt.remote }), false);
});

test('what a place does not take is said before anything is sent', () => {
  const fits = (p, f = {}, w = {}) => PLACES[p].fits({ ...film, ...f }, { text: TEXT, title: 'x', ...w }).join('; ');
  for (const p of Object.keys(PLACES)) assert.equal(fits(p), '', p);
  assert.match(fits('instagram', { seconds: 901 }), /Instagram takes films from 3 seconds to 15 minutes/);
  assert.match(fits('instagram', { size: 301e6 }), /Instagram takes 300 MB at most/);
  assert.match(fits('instagram', {}, { text: 'a'.repeat(2201) }), /Instagram takes 2200 letters at most, this has 2201/);
  assert.match(fits('instagram', {}, { text: Array.from({ length: 31 }, (_, i) => `#a${i}`).join(' ') }), /30 hashtags at most/);
  assert.match(fits('linkedin', { size: 501e6 }), /500 MB/);
  assert.match(fits('youtube', {}, { title: '' }), /YouTube needs a title/);
  assert.match(fits('youtube', {}, { title: 'a <b>' }), /< or >/);
  assert.equal(fits('facebook', { seconds: 600 }), '');
  const old = PLACES.instagram.fits(film, { text: '', title: '' }, { creds: { apiHost: 'graph.instagram.com' } });
  assert.match(old.join(), /connected through Facebook/);
});

describe('keys', () => {
  const app = { id: 'uygulama', secret: 'gizli' };
  test('are renewed shortly before they end, where that is possible', async () => {
    const now = Date.now();
    const creds = { accessToken: 'eski', refreshToken: 'yenile' };
    assert.equal(await PLACES.youtube.fresh({ creds, app, expires: now + HOUR, now }), null);
    const yt = await PLACES.youtube.fresh({ creds, app, expires: now + 60_000, now });
    assert.match(yt.creds.accessToken, /^fresh-/);
    assert.equal(yt.creds.refreshToken, 'yenile');
    assert.ok(yt.expires > now + 3_000_000);
    const tt = await PLACES.tiktok.fresh({ creds, app, expires: null, now });
    assert.match(tt.creds.refreshToken, /^again-/);
    assert.equal(await PLACES.instagram.fresh({ creds, app, expires: null, now }), null);
    net.end('bitmis');
    await assert.rejects(PLACES.youtube.fresh({ creds: { refreshToken: 'bitmis' }, app, expires: 1, now }), (e) => e.kind === 'login');
    await assert.rejects(PLACES.linkedin.fresh({ creds: { accessToken: 'eski' }, app, expires: now - 1, now }), (e) => e.kind === 'login');
  });
  test('tell whose they are', async () => {
    assert.equal((await PLACES.instagram.who({ account: account('instagram') })).name, '@ornek');
    assert.equal((await PLACES.facebook.who({ account: account('facebook') })).name, 'Örnek Sayfa');
    assert.equal((await PLACES.youtube.who({ account: account('youtube') })).name, 'Örnek Kanal');
    assert.equal((await PLACES.tiktok.who({ account: account('tiktok') })).name, 'Örnek');
    assert.equal((await PLACES.linkedin.who({ account: account('linkedin') })).name, 'Örnek Kişi');
  });
});
