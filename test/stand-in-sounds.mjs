// Stands in the place of the service that makes sounds. Its keys, voices and what is left are made up, and the sound it sends is always the same.
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { media } from './helpers.mjs';

export const KEY = 'sk_0123456789abcdef0123456789abcdef';
const VOICES = [{ voice_id: 'ada0001', name: 'Ada - Sakin', labels: { gender: 'female' } }, { voice_id: 'can0001', name: 'Can', labels: {} }, { voice_id: 'can0002', name: 'Can' }];
// heard: every request that came. made: only those that would cost something. wrong: how the next of these is refused, a status or 'break'.
// slow: how long one takes. left: what is there to spend.
export async function openService() {
  const it = { heard: [], made: [], wrong: null, slow: 0, left: 1000 };
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const p of req) body += p;
    const x = { method: req.method, url: req.url, key: req.headers['xi-api-key'], json: body ? JSON.parse(body) : null };
    it.heard.push(x);
    const say = (status, value, headers) => res.writeHead(status, headers).end(Buffer.isBuffer(value) ? value : JSON.stringify(value));
    if (x.key !== KEY) { say(401, { detail: { message: `bad key ${x.key}` } }); return; }
    if (req.url.startsWith('/v1/user/subscription')) { say(200, { tier: 'free', character_count: 1000 - it.left, character_limit: 1000 }); return; }
    if (req.url.startsWith('/v2/voices')) { say(200, { voices: VOICES, has_more: false }); return; }
    it.made.push(x);
    const { wrong } = it;
    it.wrong = null;
    if (it.slow) await sleep(it.slow);
    if (wrong === 'break') { req.socket.destroy(); return; }
    if (wrong) { say(wrong, { detail: { message: `no, not with ${x.key}` } }); return; }
    it.left -= 10;
    say(200, readFileSync(media('muzik.mp3')), { 'character-cost': '10' });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  process.env.KURGU_POST = `http://127.0.0.1:${server.address().port}`;
  return Object.assign(it, { close() { delete process.env.KURGU_POST; server.closeAllConnections(); server.close(); } });
}
