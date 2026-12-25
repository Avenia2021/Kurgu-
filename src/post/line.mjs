// The line to the places where films are posted, and to the service that makes sounds (eleven.mjs): one request at a time, with what stands in a file sent out of the file. Where
// something goes wrong it says whether the place can have heard of it: what has arrived must not be sent a second time.
import { once } from 'node:events';
import { createReadStream } from 'node:fs';
import { request as plainly } from 'node:http';
import { request } from 'node:https';
import { UserError } from '../errors.mjs';

const PLACES = /^(?:(?:[a-z\d-]+\.)*(?:facebook|googleapis|linkedin|tiktokapis)\.com|api\.elevenlabs\.io)$/;
const SILENT = 120_000; // so long nothing moves before it is given up
const MOST = 5e6;
const MOST_RAW = 100e6;

// kind: 'login' (the key is not good any more), 'busy' (later it may work), 'net' (no answer) or 'no' (it does not want this).
// arrived: whether the place can have heard of it.
export class Refused extends UserError {
  constructor(message, more) { super(message); Object.assign(this, { status: 0, kind: 'no', arrived: true, ...more }); }
}

// Some of them repeat the key they were given in what they say about it.
const safe = (text) => String(text).replace(/[\w.|~%+/=-]{24,}/g, '…').replace(/\s+/g, ' ').trim().slice(0, 300);
function saidIn(data) {
  if (typeof data === 'string') return /^\s*</.test(data) ? '' : data;
  const e = data?.error ?? data;
  if (typeof e === 'string') return data.error_description ?? e;
  const d = data?.detail;
  if (d) return typeof d === 'string' ? d : d.message ?? d[0]?.msg ?? '';
  return e?.error_user_msg ?? e?.message ?? e?.debug_info?.message ?? data?.debug_info?.message ?? '';
}
const ENDED = [102, 190, 463, 467]; // of Meta
const LATER = [1, 2, 4, 17, 32, 341, 613];
function kindOf(status, data) {
  const code = data?.error?.code ?? data?.error;
  if (status === 401 || ENDED.includes(code) || /^(access_token_invalid|scope_not_authorized|invalid_grant)$/.test(code)) return 'login';
  if (status === 429 || status >= 500 || LATER.includes(code) || data?.error?.is_transient === true) return 'busy';
  return 'no';
}

async function* pieces(body) {
  for (const part of body) {
    if (Buffer.isBuffer(part)) yield part;
    else if (part.to >= part.from) yield* createReadStream(part.file, { start: part.from, end: part.to });
  }
}
async function write(req, body, still) {
  let over = false;
  const gone = new Promise((done) => { req.once('close', () => { over = true; done(); }); });
  for await (const piece of pieces(body)) {
    if (over) return;
    still();
    if (!req.write(piece)) await Promise.race([once(req, 'drain'), gone]);
  }
  req.end();
}
const lengthOf = (body) => body.reduce((n, p) => n + (Buffer.isBuffer(p) ? p.length : Math.max(0, p.to - p.from + 1)), 0);

// body: Buffers and { file, from, to } one after the other. what: the name of the place, for what is said when it fails.
// good: answers besides 2xx that are none of failure. still: throws when the rest is not to go there any more; asked before every piece.
// silent: how long nothing may come before it is given up.
// raw: what comes is a file and stays Buffers. Returns { status, headers, data }.
export async function call({ to, method = 'GET', headers = {}, json, form, body = [], what = 'the place', good = [], raw = false, silent = SILENT, signal, still = () => {} }) {
  const url = new URL(to);
  if (url.protocol !== 'https:' || url.port || url.username || !PLACES.test(url.hostname)) throw new Refused(`${url.hostname} is not a place kurgu posts to`, { arrived: false });
  const standIn = process.env.KURGU_POST;
  if (!standIn && process.env.NODE_TEST_CONTEXT) throw new Refused('a test does not go to the real places', { arrived: false });
  let sent = body;
  const more = {};
  if (json !== undefined) { sent = [Buffer.from(JSON.stringify(json))]; more['content-type'] = 'application/json; charset=UTF-8'; }
  if (form) { sent = [Buffer.from(new URLSearchParams(Object.entries(form).filter(([, v]) => v !== undefined && v !== null)).toString())]; more['content-type'] = 'application/x-www-form-urlencoded'; }
  const options = { method, agent: false, signal, headers: { ...more, ...headers, ...(method === 'GET' ? {} : { 'content-length': lengthOf(sent) }) } };

  let arrived = false;
  let halted = null;
  let res;
  const failed = (e) => {
    if (halted) return halted;
    if (signal?.aborted) return signal.reason ?? e;
    if (e.syscall === 'open' || e.syscall === 'read' && e.path) return new Refused(`no such file: ${e.path}`, { arrived: false });
    return new Refused(`${what} cannot be reached (${e.code ?? safe(e.message)})`, { kind: 'net', arrived });
  };
  try {
    const req = standIn ? plainly(new URL(url.pathname + url.search, standIn), { ...options, headers: { ...options.headers, 'x-meant-for': url.host } }) : request(url, options);
    req.setTimeout(silent, () => req.destroy(Object.assign(new Error('no answer'), { code: 'SILENT' })));
    req.on('socket', (s) => s.once(standIn ? 'connect' : 'secureConnect', () => { arrived = true; }));
    const answered = new Promise((done, no) => { req.on('response', done); req.on('error', no); });
    // It may answer before it has heard all of it; the answer is what counts then.
    write(req, sent, () => { try { still(); } catch (e) { halted = e; throw e; } }).catch((e) => { if (!res) req.destroy(e); });
    res = await answered;
    const parts = [];
    let size = 0;
    for await (const p of res) { size += p.length; if (size > (raw ? MOST_RAW : MOST)) throw Object.assign(new Error('too long'), { code: 'LONG' }); parts.push(p); }
    if (raw && res.statusCode >= 200 && res.statusCode < 300) return { status: res.statusCode, headers: res.headers, data: Buffer.concat(parts) };
    const text = Buffer.concat(parts).toString('utf8');
    let data = text;
    if (/^\s*[[{]/.test(text)) try { data = JSON.parse(text); } catch { /* it stays text */ }
    const { statusCode: status } = res;
    const wrong = data?.error?.code && data.error.code !== 'ok' && data.error.code !== 0;
    if ((status >= 200 && status < 300 && !wrong) || good.includes(status)) return { status, headers: res.headers, data };
    throw new Refused(`${what} refused this (${status}): ${safe(saidIn(data)) || 'no reason given'}`, { status, kind: kindOf(status, data), code: data?.error?.code ?? data?.code });
  } catch (e) { throw e instanceof Refused ? e : failed(e); }
}

// Asks again and again until there is something to say about it. Is null when it takes too long.
export async function until(look, { wait, every = 4000, most = 15 * 60_000 }) {
  for (let gone = 0; gone < most; gone += every) {
    const said = await look();
    if (said) return said;
    await wait(every);
  }
  return null;
}
