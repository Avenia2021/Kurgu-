// The window is a page; this serves it, on this computer only and to our own window only.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UserError } from '../errors.mjs';
import { answer, inParts } from './tool.mjs';
import { inTurkish } from './turkish.mjs';

// What the page works out by itself while a slider is pulled, it does with the very code kurgu uses.
const SHARED = /^kurgu\/((?:tone|palette|shade|geometry|effects|dates|names|tasks)\.mjs)$/;
const CODE = fileURLToPath(new URL('../', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const GUARD = {
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cross-origin-resource-policy': 'same-origin', 'cross-origin-opener-policy': 'same-origin',
};
const secret = () => randomBytes(24).toString('base64url');
const same = (a, b) => typeof a === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

async function bodyOf(req, limit) {
  const parts = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > limit) throw Object.assign(new Error('too large'), { status: 413 });
    parts.push(part);
  }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'); } catch { throw Object.assign(new Error('not JSON'), { status: 400 }); }
}

// Sends a file, or the part of it that was asked for; "head" stands before it as if it were in it.
function sendFile(req, res, { file, type, head = Buffer.alloc(0), keep = false }) {
  const size = statSync(file).size + head.length;
  const base = { ...GUARD, 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': keep ? 'private, max-age=31536000, immutable' : 'no-store' };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  let [a, b] = [0, size - 1];
  if (range && (range[1] || range[2])) {
    [a, b] = range[1] ? [Number(range[1]), range[2] ? Math.min(Number(range[2]), size - 1) : size - 1] : [Math.max(0, size - Number(range[2])), size - 1];
    if (a > b) { res.writeHead(416, { ...base, 'content-range': `bytes */${size}` }).end(); return; }
    res.writeHead(206, { ...base, 'content-range': `bytes ${a}-${b}/${size}`, 'content-length': b - a + 1 });
  } else res.writeHead(200, { ...base, 'content-length': size });
  if (req.method === 'HEAD' || size === 0) { res.end(); return; }
  if (a < head.length) res.write(head.subarray(a, Math.min(head.length, b + 1)));
  if (b < head.length) { res.end(); return; }
  const stream = createReadStream(file, { start: Math.max(0, a - head.length), end: b - head.length });
  // A window that stops listening is no error; without this the file would stay open.
  res.on('close', () => stream.destroy());
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

// page: folder of the page. post(name, body): what the window wants done. media(path, v): what to send
// for /media/<path>?v=<v>, { gone } if it is not there any more, or null. enter(send): a window has come; returns what to do when it goes.
export async function startServer({ page, post, media, enter }) {
  const pass = secret();
  const keys = new Set();
  const tools = new Map(); // by the key that opens it, what runs a command for a Claude
  const lines = new Set();
  let origin;

  async function handle(req, res) {
    // Another page in some browser could reach this port under a name of its own.
    if (req.headers.host !== origin.slice('http://'.length)) { res.writeHead(403).end(); return; }
    const url = new URL(req.url, origin);
    const { pathname } = url;
    if (req.headers.origin !== undefined && req.headers.origin !== origin) { res.writeHead(403).end(); return; }

    if (pathname === '/tool') {
      const [, tool] = [...tools].find(([key]) => same(req.headers.authorization, `Bearer ${key}`)) ?? [];
      if (req.headers.origin !== undefined || !tool) { res.writeHead(401).end(); return; }
      if (req.method !== 'POST') { res.writeHead(405).end(); return; }
      const message = await bodyOf(req, 4e6);
      if (message.method !== 'tools/call') {
        const reply = await answer(message, tool);
        if (reply) res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(reply));
        else res.writeHead(202).end();
        return;
      }
      // Work can take minutes; an open stream that gives signs of life keeps Claude waiting.
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      res.write(': working\n\n');
      const beat = setInterval(() => res.write(': working\n\n'), 10_000);
      try { res.end(`event: message\ndata: ${JSON.stringify(await answer(message, (args) => tool(args, Number(req.headers['kurgu-most']) || 0)))}\n\n`); } finally { clearInterval(beat); }
      return;
    }

    const cookie = `kurgu${new URL(origin).port}`;
    if (pathname === '/' && url.searchParams.has('key')) {
      // A key opens one window, once; from then on its cookie does.
      if (!keys.delete(url.searchParams.get('key'))) { res.writeHead(403).end(); return; }
      res.writeHead(302, { 'set-cookie': `${cookie}=${pass}; HttpOnly; SameSite=Strict; Path=/`, location: '/', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }).end();
      return;
    }
    const given = (req.headers.cookie ?? '').split(/; */).find((c) => c.startsWith(`${cookie}=`))?.slice(cookie.length + 1);
    if (!same(given, pass)) { res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' }).end('Bu sayfa yalnız Kurgu penceresinde açılır. Masaüstündeki Kurgu simgesine çift tıkla.'); return; }

    if (pathname === '/api/events') {
      res.writeHead(200, { ...GUARD, 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      // Once its line was ended, a window that does not listen can take long to go.
      const put = (text) => { if (!res.writableEnded) res.write(text); };
      lines.add(res);
      const beat = setInterval(() => put(': \n\n'), 15_000);
      const leave = enter((message) => put(`data: ${JSON.stringify(message)}\n\n`), () => res.end());
      res.on('close', () => { clearInterval(beat); lines.delete(res); leave(); });
      return;
    }
    if (pathname.startsWith('/api/')) {
      if (req.method !== 'POST' || req.headers.origin !== origin) { res.writeHead(405).end(); return; }
      const reply = (status, value) => res.writeHead(status, { ...GUARD, 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(value ?? null));
      const body = await bodyOf(req, pathname === '/api/paste' ? 30e6 : 1e6); // a picture of the screen can be large
      try {
        const value = await post(pathname.slice(5), body);
        if (value?.data instanceof Uint8Array) {
          const { data, ...head } = value;
          res.writeHead(200, { ...GUARD, 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'x-picture': JSON.stringify(head) }).end(data);
        } else reply(200, value);
      } catch (e) {
        const user = e instanceof UserError;
        if (!user && e.code !== 'STOPPED') console.error(e);
        reply(e.code === 'MOVED' || e.code === 'STOPPED' ? 409 : user ? 400 : 500, { error: e.code === 'STOPPED' ? 'Durduruldu.' : inTurkish(e), code: e.code });
      }
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
    if (pathname.startsWith('/media/')) {
      const found = await media(decodeURIComponent(pathname.slice(7)), url.searchParams.get('v'));
      if (!found || found.gone) { res.writeHead(found ? 204 : 404).end(); return; }
      if (found.data) { res.writeHead(200, { ...GUARD, 'content-type': found.type, 'cache-control': 'private, max-age=31536000, immutable' }).end(found.data); return; }
      sendFile(req, res, found);
      return;
    }
    const name = pathname === '/' ? 'index.html' : pathname.slice(1);
    const [, shared] = SHARED.exec(name) ?? [];
    if (!shared && !/^[\w-]+\.(html|css|js|svg|png|ico)$/.test(name)) { res.writeHead(404).end(); return; }
    let data;
    try { data = readFileSync(shared ? join(CODE, shared) : join(page, name)); } catch { res.writeHead(404).end(); return; }
    res.writeHead(200, { ...GUARD, 'content-type': TYPES[shared ? '.js' : extname(name)], 'cache-control': 'no-store' }).end(data);
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((e) => {
      const status = e.status ?? (e.code === 'STOPPED' ? 204 : 500); // stopped: the project is being closed
      if (status === 500) console.error(e);
      if (res.headersSent) res.destroy();
      else res.writeHead(status).end();
    });
  });
  // Node closes a line that was idle for 5 seconds; on a busy computer the page asks on it in that very moment, and is told nothing.
  server.keepAliveTimeout = 120_000;
  await new Promise((done, refuse) => { server.once('error', refuse); server.listen(0, '127.0.0.1', done); });
  origin = `http://127.0.0.1:${server.address().port}`;
  return {
    origin,
    // Lets one Claude have commands run by run(args), for as long as nobody closes it.
    tool(run) { const key = secret(); tools.set(key, inParts(run)); return { url: `${origin}/tool`, key, close: () => tools.delete(key) }; },
    // The address for a new window.
    door() { const key = secret(); keys.add(key); return `${origin}/?key=${key}`; },
    close: () => new Promise((r) => { for (const l of lines) l.end(); server.close(r); server.closeAllConnections(); }),
  };
}
