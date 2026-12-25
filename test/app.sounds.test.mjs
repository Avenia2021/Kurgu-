// Sounds made in the window: by the user in the panel, and by a Claude, who has to ask for each of them. A server stands in for the service.
import test, { after, before, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { notes, open, readIn, startHouse } from './house.mjs';
import { tempDir } from './helpers.mjs';
import { pages, skip } from './page.mjs';
import { KEY, openService } from './stand-in-sounds.mjs';

let net;
before(async () => { net = await openService(); });
after(() => net.close());
beforeEach(() => { Object.assign(net, { wrong: null, slow: 0, left: 1000 }); net.heard.length = net.made.length = 0; });
const answers = (n) => (s) => !s.chat.busy && s.chat.items.length === n && s.chat.items.at(-1);
const run = (...args) => `RUN ${JSON.stringify(['audio', ...args])}`;
const results = (log) => notes(log).filter((n) => n.result).map((n) => n.result.content[0].text);
const has = { before: readIn('say.mp4') };

test('the user puts in the key and has a sound made, which is a source like any other', open(['say.mp4'], async ({ dir, home, post, until, state, w }) => {
  const make = (more) => post('service', { does: 'make', dir, kind: 'say', text: 'Merhaba dünya', voice: 'ada0001', ...more });
  assert.equal(state.service.key, false);
  assert.match((await make()).body.error, /^Önce ElevenLabs anahtarını gir/);
  assert.equal((await post('service', { does: 'setKey', key: 'sk_yanlis0123456789012345' })).status, 400);
  assert.equal((await post('service', { does: 'setKey', key: KEY })).status, 200);
  await until((s) => s.service.key && s.service.left.most === 1000);
  assert.equal((await post('service', { does: 'look' })).body.voices.length, 3);
  assert.deepEqual((await make()).body, { name: 'Söz Merhaba dünya.mp3', old: false });
  await until((s) => s.board.sources.some((x) => x.kind === 'audio' && x.name === 'Söz Merhaba dünya.mp3' && x.sig));
  assert.ok(existsSync(join(dir, 'Sesler', 'Söz Merhaba dünya.mp3')));
  await until((s) => s.service.left.used === 10);
  assert.equal((await make()).body.old, true);
  assert.equal(net.made.length, 1);
  assert.equal(state.board.sources.filter((x) => x.kind === 'audio').length, 1);
  // Meant for a project that is not open any more: nothing is bought.
  assert.match((await make({ dir: 'C:/baska', text: 'x' })).body.error, /başka bir proje/);
  assert.equal((await post('service', { does: 'make', dir, kind: 'effect', text: 'x', seconds: 99 })).status, 400);
  assert.equal((await post('service', { does: 'voices' })).status, 400);
  // It is told to nobody, and is no account to post with.
  assert.equal(JSON.stringify(w.history).includes(KEY), false);
  const kept = (at) => readdirSync(at, { withFileTypes: true, recursive: true }).filter((f) => f.isFile()).some((f) => readFileSync(join(f.parentPath, f.name)).includes(KEY));
  assert.deepEqual([kept(home), kept(dir), existsSync(join(home, 'accounts.json')), JSON.stringify(state.calendar ?? {}).includes('Eleven')], [false, false, false, false]);
  await post('service', { does: 'forget' });
  await until((s) => !s.service.key);
  assert.equal(existsSync(join(home, 'sounds.json')), false);
}, has));

describe('a Claude that wants a sound', () => {
  test('has to ask each time, and only the answer to the open question counts', open(['say.mp4'], async ({ log, post, until, state }) => {
    await post('say', { text: `${run('say', 'Bir', '--voice', 'Ada')}\nSAY Olmadı.` });
    await until(answers(2));
    assert.match(results(log).at(-1), /only the user can put it in/);
    await post('service', { does: 'setKey', key: KEY });
    // A yes nobody asked for does nothing.
    await post('sound', { yes: true });
    // No: not asked again in this answer.
    await post('say', { text: `${run('voices')}\n${run('say', 'Bir', '--voice', 'Ada')}\n${run('effect', 'kapı')}\nSAY Olmadı.` });
    const first = (await until((s) => s.sound.asking));
    assert.deepEqual({ ...first, id: 0 }, { id: 0, kind: 'say', text: 'Bir', voice: 'Ada - Sakin', seconds: null });
    await until((s) => s.live.doing === 'Senden cevap bekliyor');
    await post('sound', { id: 'baska', yes: true });
    await sleep(100);
    assert.equal(state.sound.asking?.id, first.id);
    await post('sound', { id: first.id, yes: false });
    await until(answers(4));
    assert.match(results(log).at(-3), /ada0001/);
    for (const r of results(log).slice(-2)) assert.match(r, /^error: the user does not want this sound/);
    assert.equal(net.made.length, 0);
    // Two at once are two questions. The old yes is not one for the new question.
    await post('say', { text: `BOTH [["audio","say","Bir","--voice","Ada"],["audio","effect","kapı","--seconds","2"]]\n${run('say', 'Bir', '--voice', 'Ada')}\nSAY Hazır.` });
    const one = await until((s) => s.sound.asking);
    await post('sound', { id: first.id, yes: true });
    await post('sound', { id: one.id, yes: true });
    const two = await until((s) => s.sound.asking && s.sound.asking.id !== one.id && s.sound.asking);
    await post('sound', { id: two.id, yes: true });
    const last = await until(answers(6));
    assert.equal(net.made.length, 2);
    assert.deepEqual(last.files.map((f) => f.name).sort(), ['Sesler\\Efekt kapı.mp3', 'Sesler\\Söz Bir.mp3'].map((n) => join(...n.split('\\'))));
    assert.match(results(log).at(-1), /^this sound is here already, nothing was paid/);
    assert.equal(state.board.sources.filter((x) => x.kind === 'audio').length, 2);
  }, has));

  test('that is stopped buys nothing before the yes, and after it the sound still comes', open(['say.mp4'], async ({ post, until, state }) => {
    await post('service', { does: 'setKey', key: KEY });
    await post('say', { text: `${run('music', 'gitar')}\nSAY Geç.` });
    const { id } = await until((s) => s.sound.asking);
    await post('stop');
    await until(answers(2));
    assert.equal(state.sound.asking, null);
    await post('sound', { id, yes: true });
    await sleep(100);
    assert.equal(net.made.length, 0);
    net.slow = 1500;
    await post('say', { text: `${run('music', 'gitar')}\nSAY Geç.` });
    await post('sound', { id: (await until((s) => s.sound.asking)).id, yes: true });
    await until((s) => s.service.making === 1);
    await post('stop');
    await until(answers(4));
    assert.equal(state.service.making, 1);
    await until((s) => s.board.sources.some((x) => x.name === 'Müzik gitar.mp3'));
    assert.equal(net.made.length, 1);
  }, has));
});

test('where nobody is there the answer is no, but what was made before is found', async () => {
  const [app, dir] = [await startHouse(), tempDir(['say.mp4'])];
  const { openDesk } = await import('../src/app/desk.mjs');
  const { openSounds } = await import('../src/app/sounds.mjs');
  const same = async (b) => b.map((x) => x ^ 90);
  const sounds = openSounds({ home: tempDir(), seal: async (b) => Buffer.from(await same(b)), unseal: async (b) => Buffer.from(await same(b)) });
  await sounds.setKey({ key: KEY });
  await readIn('say.mp4')(dir);
  await sounds.make(dir, await sounds.order({ kind: 'effect', text: 'kapı', seconds: 2 }));
  const desk = await openDesk(dir, { tell: () => {}, claude: {}, sounds, alone: true });
  try {
    const guest = desk.guest('maker');
    const no = await guest.run(['audio', 'say', 'Bir', '--voice', 'Ada']);
    assert.deepEqual([no.isError, desk.parts.sound.asking], [true, null]);
    assert.match(no.content[0].text, /nobody is here to give it/);
    const yes = await guest.run(['audio', 'effect', 'kapı', '--seconds', '2']);
    assert.match(yes.content[0].text, /^this sound is here already, nothing was paid: Efekt kapı\.mp3\nefekt_/);
    assert.equal(net.made.length, 1);
  } finally { await desk.close(); await app.house.close(); }
});

const { open: page } = pages('say.mp4');
describe('the panel', { skip }, () => {
  test('takes the key, says what goes out, and makes a sound', page('add say 0-2', async ({ page: it, dir }) => {
    const seen = (query, words) => it.until((q, w) => { const e = document.querySelector(q); return !!e?.getClientRects().length && e.innerText.includes(w); }, query, words);
    await it.click('#makesound');
    await seen('#soundsheet', 'hiçbir yapay zekâya');
    await it.click('#soundkey');
    await it.type('kısa');
    await it.key('Enter');
    await seen('#soundsheet .status', 'benzemiyor');
    it.troubles.length = 0; // the refusal that was asked for
    await it.evaluate(() => { document.querySelector('#soundkey').value = ''; });
    // The answer may be here before the news that there is a key now.
    await it.evaluate(() => {
      const { state } = window.kurgu;
      let [old, now] = [state.service, state.service];
      const { fetch } = window;
      window.fetch = (url, how) => { if (/"look"/.test(how?.body)) old = null; return fetch(url, how); };
      Object.defineProperty(state, 'service', { configurable: true, enumerable: true, get: () => old ?? now, set: (v) => { now = v; } });
    });
    await it.click('#soundkey');
    await it.type(KEY);
    await it.key('Enter');
    await it.until(() => document.querySelectorAll('#soundvoice option').length === 3);
    assert.equal(await it.evaluate((k) => document.documentElement.outerHTML.includes(k) || [...document.querySelectorAll('input')].some((i) => i.value.includes(k)), KEY), false);
    await seen('#soundsheet', 'yalnız bu metin');
    assert.equal(await it.evaluate(() => document.querySelector('#soundgo').disabled), true);
    await it.click('#soundtext');
    await it.type('Merhaba  dünya');
    await seen('#soundsheet .count', '13 harf');
    await seen('#soundsheet .count', '1.000');
    if (process.env.SOUND_SHOT) await it.shot(process.env.SOUND_SHOT);
    await it.click('#soundgo');
    await seen('#soundsheet .status', 'Söz Merhaba dünya.mp3');
    await it.until(() => window.kurgu.state.board.sources.some((s) => s.kind === 'audio'));
    await it.click('#soundgo');
    await seen('#soundsheet .status', 'yeniden ödenmedi');
    assert.equal(net.made.length, 1);
    await it.click('#soundsheet [data-kind="music"]');
    await seen('#soundsheet', 'ticari');
    assert.deepEqual(await it.evaluate(() => [document.querySelector('#soundvoice').closest('label').hidden, document.querySelector('#soundseconds').value]), [true, '30']);
    // Taking the key away wants a second press.
    await it.click('#soundforget');
    await it.click('#soundforget');
    await seen('#soundsheet', 'hiçbir yapay zekâya');
    await it.key('Escape');
    await it.until(() => !document.querySelector('#soundsheet').open);
    assert.ok(existsSync(join(dir, 'Sesler', 'sesler.json')));
  }));

  test('the question of a Claude shows the whole text, and its button makes the sound', page('add say 0-2', async ({ page: it, post }) => {
    await post('service', { does: 'setKey', key: KEY });
    await post('say', { text: `${run('say', 'Uzun bir metin', '--voice', 'Ada')}\nSAY Hazır.` });
    await it.until(() => document.querySelector('.asks .main'));
    const text = await it.evaluate(() => document.querySelector('.asks').innerText);
    assert.match(text, /“Ada - Sakin”[\s\S]*Uzun bir metin[\s\S]*14 harf[\s\S]*ElevenLabs/);
    if (process.env.SOUND_ASK_SHOT) await it.shot(process.env.SOUND_ASK_SHOT);
    await it.click('.asks .main');
    await it.until(() => !document.querySelector('.asks') && /Hazır\./.test(document.querySelector('#talk').textContent) && /Söz Uzun bir metin\.mp3/.test(document.querySelector('#talk .file')?.textContent));
    assert.equal(net.made.length, 1);
  }));
});
