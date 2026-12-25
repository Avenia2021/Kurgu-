// Sounds that a service makes: where they are kept, that none is paid twice, and what becomes of the key. A server stands in for the service.
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openSounds } from '../src/app/sounds.mjs';
import { permit } from '../src/app/tool.mjs';
import { inTurkish } from '../src/app/turkish.mjs';
import { runHere } from '../src/cli.mjs';
import { tempDir } from './helpers.mjs';
import { KEY, openService } from './stand-in-sounds.mjs';

const seal = async (b) => Buffer.from(b.map((x) => x ^ 90));
let net;
before(async () => { net = await openService(); });
after(() => net.close());
beforeEach(() => { Object.assign(net, { wrong: null, slow: 0, left: 1000 }); net.heard.length = net.made.length = 0; });
const opened = async (home = tempDir()) => { const s = openSounds({ home, seal, unseal: seal, wait: async () => {} }); if (!s.parts.key) await s.setKey({ key: KEY }); return s; };
const refused = async (work) => { try { await work(); } catch (e) { return e.message; } return assert.fail('it went well'); };

test('the key is checked, kept locked, never told, and can be taken away', async () => {
  const home = tempDir();
  const told = [];
  const s = openSounds({ home, seal, unseal: seal, tell: (x) => told.push(structuredClone(x)) });
  assert.equal(s.parts.key, false);
  assert.match(await refused(() => s.setKey({ key: 'kısa' })), /^this is no key/);
  assert.equal(net.heard.length, 0);
  const other = 'sk_yanlis0123456789012345';
  const no = await refused(() => s.setKey({ key: other }));
  assert.match(no, /^ElevenLabs does not take this key/);
  assert.equal(no.includes(other), false);
  assert.deepEqual(readdirSync(home), []);
  await s.setKey({ key: ` ${KEY}\n` });
  assert.deepEqual(s.parts, { name: 'ElevenLabs', key: true, left: { plan: 'free', used: 0, most: 1000 }, making: 0, limits: { letters: 10_000, words: 1000, effect: [0.5, 30], music: [3, 300] } });
  assert.equal(JSON.stringify([told, readFileSync(join(home, 'sounds.json'), 'utf8')]).includes(KEY), false);
  // It is still there the next time.
  const again = openSounds({ home, seal, unseal: seal });
  assert.equal(again.parts.key, true);
  assert.deepEqual((await again.look()).voices.map((v) => v.name), ['Ada - Sakin', 'Can', 'Can']);
  await again.forget();
  assert.deepEqual([again.parts.key, again.parts.left, readdirSync(home)], [false, null, []]);
  assert.match(await refused(() => again.voices()), /^there is no key of ElevenLabs/);
});

test('a key that Windows does not open stays, and is not told as a wrong one', async () => {
  const home = tempDir();
  await opened(home);
  let n = 0;
  const s = openSounds({ home, seal, unseal: async (b) => { if (n++ < 3) throw new Error('no answer'); return seal(b); }, wait: async () => {} });
  assert.match(await refused(() => s.voices()), /^Windows does not open the key/);
  assert.equal((await s.voices()).length, 3);
});

test('what is made lies in the folder with its text, and is not paid a second time', async () => {
  const [s, root] = [await opened(), tempDir()];
  const order = await s.order({ kind: 'say', text: ' Merhaba\n dünya: nasılsın? ', voice: 'ada' });
  assert.deepEqual(order, { kind: 'say', text: 'Merhaba dünya: nasılsın?', voice: { id: 'ada0001', name: 'Ada - Sakin' }, seconds: null });
  // Two clicks at once are one sound, too.
  const [a, b] = await Promise.all([s.make(root, order), s.make(root, order)]);
  assert.equal(a.file, b.file);
  assert.equal(a.file, join(root, 'Sesler', 'Söz Merhaba dünya nasılsın.mp3'));
  assert.deepEqual((await s.make(root, order)).old, true);
  assert.equal(net.made.length, 1);
  const [entry] = JSON.parse(readFileSync(join(root, 'Sesler', 'sesler.json'), 'utf8'));
  assert.deepEqual({ ...entry, at: null }, { file: 'Söz Merhaba dünya nasılsın.mp3', ...order, by: 'ElevenLabs', cost: 10, at: null });
  // Another voice or length is another sound, beside the first one.
  assert.match((await s.make(root, await s.order({ kind: 'say', text: order.text, voice: 'can0002' }))).file, /-2\.mp3$/);
  for (const seconds of [2, 3, 2]) await s.make(root, await s.order({ kind: 'effect', text: 'kapı', seconds }));
  assert.equal(net.made.length, 4);
  // Found by the name of the voice, and also when no key is there any more.
  await s.forget();
  assert.equal(s.known(root, { kind: 'say', text: 'Merhaba dünya: nasılsın?', voice: 'Ada - Sakin' }).voice.id, 'ada0001');
  assert.equal((await s.make(root, order)).old, true);
  // A file that is gone is made anew; nothing half done lies about.
  rmSync(a.file);
  assert.equal(s.known(root, order), null);
  assert.deepEqual(readdirSync(join(root, 'Sesler')).filter((f) => f.endsWith('.tmp')), []);
});

test('a list that leads out of the folder or cannot be read is not believed', async () => {
  const [s, root] = [await opened(), tempDir()];
  const order = await s.order({ kind: 'music', text: 'sakin gitar' });
  assert.equal(order.seconds, 30);
  await s.make(root, order);
  const list = join(root, 'Sesler', 'sesler.json');
  writeFileSync(join(root, 'gizli.mp3'), 'x');
  writeFileSync(list, JSON.stringify([{ ...order, file: '../gizli.mp3' }, null]));
  assert.equal(s.known(root, order), null);
  writeFileSync(list, 'bozuk');
  await s.make(root, order);
  assert.ok(existsSync(list) && readdirSync(join(root, 'Sesler')).some((f) => /sesler\.json\..*old$/.test(f)));
});

test('what cannot be made is said before anything is sent', async () => {
  const s = await opened();
  net.heard.length = 0;
  for (const [what, why] of [
    [{ kind: 'say', text: ' ', voice: 'ada' }, /Önce metni yaz/], [{ kind: 'say', text: 'x' }, /Önce bir ses seç/], [{ kind: 'say', text: 'x'.repeat(10_001), voice: 'ada' }, /10\.?001 harf/],
    [{ kind: 'effect', text: 'x', seconds: 40 }, /0,5 ile 30 saniye/], [{ kind: 'music', text: 'x', seconds: 1 }, /3 ile 300 saniye/],
  ]) await assert.rejects(s.order(what), (e) => why.test(inTurkish(e)) || assert.fail(inTurkish(e)));
  await assert.rejects(s.order({ kind: 'film', text: 'x' }), /not "film"/);
  await assert.rejects(s.order({ kind: 'say', text: 'x', voice: 'Yok' }), /no voice "Yok"/);
  await assert.rejects(s.order({ kind: 'say', text: 'x', voice: 'Can' }), /can0001.*can0002/);
  assert.equal(net.made.length, 0);
});

test('why there is no sound is told in Turkish, without the key, and it is not sent again by itself', async () => {
  const [s, root] = [await opened(), tempDir()];
  const order = await s.order({ kind: 'effect', text: 'rüzgâr sesi', seconds: 2 });
  let n = 0;
  for (const [wrong, left, why] of [
    [401, 5, /kredin yetmiyor/], [401, 900, /izin vermiyor/], [402, 900, /izin vermiyor|yetmiyor/], [429, 900, /çok istek/], [500, 900, /kredi harcanmış olabilir/], ['break', 900, /yarıda koptu.*harcanmış olabilir/], [422, 900, /kabul etmedi/],
  ]) {
    Object.assign(net, { wrong, left });
    const e = await s.make(root, order).then(() => assert.fail('it went well'), (x) => x);
    assert.equal(`${e.message}${e.stack}`.includes(KEY), false);
    assert.match(inTurkish(e), why);
    assert.equal(net.made.length, ++n);
  }
  assert.deepEqual([readdirSync(join(root, 'Sesler')), s.parts.making], [[], 0]);
});

test('the tool lets sounds be asked for, but by nobody of the studio who only looks', () => {
  const ask = (args, more) => permit(args, 'C:/x', more);
  assert.equal(ask(['audio', 'say', '"Merhaba"', '--voice', 'Ada']).words[1], 'Merhaba');
  assert.equal(ask(['audio', 'voices']).name, 'audio');
  for (const role of ['critic', 'ideas']) assert.throws(() => ask(['audio', 'voices'], { role }), /not open here/);
  for (const bad of [['audio', 'say'], ['audio', 'voices', 'x'], ['audio', 'film', 'x']]) assert.throws(() => ask(bad), /audio/);
});

test('from a terminal it says that sounds are made in the window', async () => {
  const { code, lines } = await runHere(['audio', 'say', 'Merhaba', '--voice', 'Ada']);
  assert.deepEqual([code, /^error: sounds are made in the window of kurgu.*"Ses üret"/.test(lines[0])], [1, true]);
});
