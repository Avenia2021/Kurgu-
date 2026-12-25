// The service that makes sounds, with a server in its place: nothing here goes to the real one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { account, effect, isKey, music, say, voices } from '../src/post/eleven.mjs';

const KEY = 'sk_0123456789abcdef0123456789abcdef';
async function served(answer, work) {
  const heard = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const p of req) body += p;
    const x = { method: req.method, url: req.url, key: req.headers['xi-api-key'], meant: req.headers['x-meant-for'], json: body ? JSON.parse(body) : null };
    heard.push(x);
    const { status = 200, headers = {}, send } = answer(x, heard.length);
    res.writeHead(status, headers).end(Buffer.isBuffer(send) ? send : JSON.stringify(send));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  process.env.KURGU_POST = `http://127.0.0.1:${server.address().port}`;
  try { await work(heard); } finally { delete process.env.KURGU_POST; server.close(); }
}
const mp3 = Buffer.from([0xff, 0xfb, 0x90, 0, 0x80, 0xc3, 0x28]); // no text: it has to come as it was sent

test('words are spoken with the voice that was chosen, and the file comes as it is', () => served(() => ({ send: mp3, headers: { 'character-cost': '17' } }), async (heard) => {
  assert.deepEqual(await say(KEY, { text: ' Merhaba\n  dünya ', voice: 'abc123XYZ' }), { data: mp3, cost: 17 });
  assert.deepEqual(heard, [{ method: 'POST', url: '/v1/text-to-speech/abc123XYZ', key: KEY, meant: 'api.elevenlabs.io', json: { text: 'Merhaba dünya', model_id: 'eleven_v4' } }]);
}));
test('sounds and music have a length, and a wrong one costs nothing', () => served(() => ({ send: mp3 }), async (heard) => {
  assert.equal((await effect(KEY, { text: 'kapı gıcırtısı', seconds: 2 })).cost, null);
  await music(KEY, { text: 'sakin gitar', seconds: 12.5 });
  assert.deepEqual(heard.map((h) => h.json), [{ text: 'kapı gıcırtısı', model_id: 'eleven_text_to_sound_v3', duration_seconds: 2 }, { prompt: 'sakin gitar', model_id: 'music_v2_5', music_length_ms: 12500, force_instrumental: true }]);
  for (const wrong of [() => effect(KEY, { text: 'x', seconds: 40 }), () => music(KEY, { text: 'x', seconds: 1 }), () => music(KEY, { text: ' ' }), () => say(KEY, { text: 'x', voice: '../user' }), () => say(KEY, { text: 'x'.repeat(10_001), voice: 'abc123' })]) assert.throws(wrong);
  assert.equal(heard.length, 2);
}));
test('all voices are listed, page after page', () => served((_, n) => ({ send: n === 1 ? { voices: [{ voice_id: 'a', name: 'Ada', labels: { gender: 'female', accent: 'turkish' } }], has_more: true, next_page_token: 'x y' } : { voices: [{ voice_id: 'b', name: 'Can' }], has_more: false } }), async (heard) => {
  assert.deepEqual(await voices(KEY), [{ id: 'a', name: 'Ada', about: 'female, turkish', sample: null }, { id: 'b', name: 'Can', about: '', sample: null }]);
  assert.match(heard[1].url, /next_page_token=x%20y$/);
}));
test('says what is left, and why it is refused, without the key', async () => {
  await served(() => ({ send: { tier: 'starter', character_count: 5, character_limit: 100 } }), async () => assert.deepEqual(await account(KEY), { plan: 'starter', used: 5, most: 100 }));
  await served(() => ({ status: 401, send: { detail: { message: `bad key ${KEY}` } } }), () => assert.rejects(account(KEY), (e) => e.kind === 'login' && /bad key …/.test(e.message) && !e.message.includes(KEY)));
  await served(() => ({ status: 429, send: {} }), () => assert.rejects(say(KEY, { text: 'x', voice: 'abc123' }), (e) => e.kind === 'busy'));
});
test('a key is a key, and no test goes to the real service', async () => {
  assert.deepEqual([KEY, 'kısa', `${KEY}\r\nx: y`, undefined].map(isKey), [true, false, false, false]);
  await assert.rejects(account(KEY), /a test does not go to the real places/);
});
