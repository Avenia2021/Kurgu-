// Code of somebody else, run where it can reach nothing.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createSocket } from 'node:dgram';
import { createServer } from 'node:http';
import { homedir, networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { UserError } from '../src/errors.mjs';
import { ffmpegNow } from '../src/ff.mjs';
import { findBrowser, runCode } from '../src/closed.mjs';
import { tempDir } from './helpers.mjs';

const skip = !findBrowser() && 'no Edge or Chrome';
const base = { size: [64, 36], fps: 25 };
// Runs code and gives back the frames that were asked for, by their number, and the sound.
async function draws(code, { frames = [0], ...more } = {}) {
  const got = new Map();
  const r = await runCode({ code, ...base, ...more, frames, each: async (f, data) => { got.set(f, Buffer.from(data)); } });
  return { ...r, got, dot: (f, x, y) => [...got.get(f).subarray((y * r.w + x) * 4, (y * r.w + x) * 4 + 4)] };
}
const film = (rest, head = 'seconds: 2') => `export const film = { ${head} };\n${rest}`;

describe('code in the closed area', { concurrency: 3, skip }, () => {
  test('draws the frames that are asked for, each from its time alone', async () => {
    const r = await draws(film('export function draw(x, t, k) { x.fillStyle = `rgb(${Math.round(t * 100)}, ${k.f}, ${k.w})`; x.fillRect(0, 0, k.w, k.h); }'), { frames: [0, 25, 49, 10] });
    assert.deepEqual([...r.got.keys()].sort((a, b) => a - b), [0, 10, 25, 49]);
    assert.deepEqual(r.dot(25, 5, 5), [100, 25, 64, 255]);
    assert.deepEqual(r.dot(49, 63, 35), [196, 49, 64, 255]);
    assert.deepEqual([r.w, r.h, r.seconds, r.clear, r.sound], [64, 36, 2, false, null]);
  });

  test('hands the frames over in their order, however many draw', async () => {
    const order = [];
    await runCode({ code: film('export function draw(x, t, k) { if (k.f % 3 === 0) for (let i = 0; i < 4e6; i++) Math.sqrt(i); x.fillRect(0, 0, 9, 9); }'), ...base, frames: Array.from({ length: 30 }, (_, f) => f), each: async (f) => { order.push(f); } });
    assert.deepEqual(order, Array.from({ length: 30 }, (_, f) => f));
  });

  test('what is left empty is black, or see-through where that is wanted', async () => {
    const code = 'export function draw(x) { x.fillStyle = "#ff000080"; x.fillRect(0, 0, 10, 10); }';
    const [full, clear] = await Promise.all([draws(film(code)), draws(film(code, 'seconds: 2, clear: true'))]);
    assert.deepEqual(full.dot(0, 30, 30), [0, 0, 0, 255]);
    assert.deepEqual(full.dot(0, 3, 3), [128, 0, 0, 255]);
    assert.deepEqual(clear.dot(0, 30, 30), [0, 0, 0, 0]);
    assert.deepEqual(clear.dot(0, 3, 3), [255, 0, 0, 128]);
    assert.equal(clear.clear, true);
  });

  test('chance is the same every time, and the clock stands still', async () => {
    const code = film('const wild = Math.random(); let at; export function setup(k) { at = k.rnd() * 50; }\nexport function draw(x, t, k) { x.fillStyle = `rgb(${Math.floor(wild * 255)}, ${Math.floor(at * 5)}, ${Math.floor(k.rnd() * 255)})`; x.fillRect(0, 0, 9, 9); x.fillStyle = `rgb(${Math.floor(k.rnd(k.f) * 255)}, ${Math.floor(k.noise(t * 3) * 127 + 127)}, ${Date.now() % 255})`; x.fillRect(20, 0, 9, 9); }');
    const [a, b] = await Promise.all([draws(code, { frames: [3, 7] }), draws(code, { frames: [7] })]);
    assert.deepEqual(a.got.get(7), b.got.get(7));
    assert.deepEqual(a.dot(3, 1, 1), a.dot(7, 1, 1));
    assert.notDeepEqual(a.dot(3, 21, 1).slice(0, 2), a.dot(7, 21, 1).slice(0, 2));
  });

  test('writes sound, as long as the film, also without a picture', async () => {
    const r = await draws(film('export function sound(a, k) { const o = a.createOscillator(); o.frequency.value = 1000; o.connect(a.destination); o.start(1); }', 'seconds: 1.5'), { frames: null });
    assert.equal(r.sound.length, 1.5 * 48000 * 2 * 4);
    const v = new Float32Array(r.sound.buffer, r.sound.byteOffset, r.sound.length / 4);
    const loud = (from, to) => Math.max(...v.subarray(from * 96000, to * 96000).map(Math.abs));
    assert.equal(loud(0, 0.95), 0);
    assert.ok(loud(1.05, 1.4) > 0.9);
    assert.equal(r.pictures, false);
  });

  test('uses the pictures and sounds that it was given', async () => {
    const png = ffmpegNow(['-f', 'lavfi', '-i', 'color=c=0x3264c8:s=8x8,format=rgb24', '-frames:v', '1', '-c:v', 'png', '-f', 'image2pipe', '-']);
    const wav = new Float32Array(48000 * 2).fill(0.25);
    const uses = async (want) => { assert.deepEqual(want, { resim: 'foto 1', ses: 'cekim 0-1 sound' }); return { resim: { kind: 'picture', data: png }, ses: { kind: 'sound', data: Buffer.from(wav.buffer) } }; };
    const r = await draws(film('export const uses = { resim: "foto 1", ses: "cekim 0-1 sound" };\nexport function draw(x, t, k) { x.drawImage(k.uses.resim, 0, 0, k.w, k.h); }\nexport function sound(a, k) { const s = a.createBufferSource(); s.buffer = k.uses.ses; s.connect(a.destination); s.start(); }'), { uses });
    assert.deepEqual(r.dot(0, 30, 20), [50, 100, 200, 255]);
    assert.ok(Math.abs(new Float32Array(r.sound.buffer, r.sound.byteOffset, 100)[50] - 0.25) < 0.01);
  });

  test('a mistake in it is told with its line', async () => {
    const wrong = async (code, like, more) => assert.rejects(() => draws(code, more), (e) => e instanceof UserError && like.test(e.message) || assert.fail(e.stack));
    await wrong(film('export function draw(x, t, k) {\n  x.fillRect(0, 0, 9, 9);\n  nothere(3);\n}'), /line 4: nothere is not defined, at 0(\.0+)?s/);
    await wrong('export const film = {{ seconds: 1 };', /line 1: /);
    await wrong('export function draw() {}', /film/);
    await wrong(film('export function draw() {}', 'seconds: 900'), /at most 180/);
    await wrong(film('', 'seconds: 3'), /draw.*sound/);
    await wrong(film('export function draw() { for (;;); }'), /longer than/, { patience: 1500 });
  });

  test('it reaches neither the net, nor other programs here, nor files', async () => {
    const hits = [];
    const other = createServer((q, r) => { hits.push(q.url); r.setHeader('access-control-allow-origin', '*'); r.end('export default 1'); }).listen(0, '127.0.0.1');
    await new Promise((r) => { other.once('listening', r); });
    const there = `127.0.0.1:${other.address().port}`;
    const ways = {
      fetch: `await fetch('http://${there}/fetch', { mode: 'no-cors' })`, localhost: `await fetch('http://localhost:${other.address().port}/localhost', { mode: 'no-cors' })`,
      socket: `await new Promise((ok, no) => { const w = new WebSocket('ws://${there}/socket'); w.onopen = ok; w.onerror = () => no(new Error('no')); })`,
      load: `await import('http://${there}/load')`, web: "await fetch('https://example.com/', { mode: 'no-cors' })", file: "await fetch('file:///C:/Windows/win.ini')",
      worker: `await new Promise((ok, no) => { const w = new Worker('http://${there}/worker'); w.onmessage = ok; w.onerror = () => no(new Error('no')); })`,
      beacon: `if (!self.navigator.sendBeacon) throw new Error('none'); self.navigator.sendBeacon('http://${there}/beacon', 'x'); throw new Error('sent, perhaps')`,
      picture: `await new Promise((ok, no) => { const i = new Image(); i.onload = ok; i.onerror = () => no(new Error('no')); i.src = 'http://${there}/picture'; })`,
      // Not into the folder of downloads either.
      load2: "const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['x'])); a.download = 'kurgu-kapali-alan.txt'; document.body.append(a); a.click(); throw new Error('perhaps')",
      door: `if (!self.open?.('http://${there}/door')) throw new Error('no'); `, page: `self.location.href = 'http://${there}/page'; await new Promise(() => {})`,
    };
    const tries = (place) => `const { page, ...rest } = ways; const out = []; await Promise.all(Object.entries(rest).map(async ([n, f]) => { try { await Promise.race([f(), new Promise((_, no) => setTimeout(() => no(new Error('late')), 1500))]); out.push(n); } catch {} })); if (out.length) throw new Error('${place} reached ' + out);`;
    const code = film(`const ways = { ${Object.entries(ways).map(([n, c]) => `${n}: async () => { ${c} }`).join(', ')} };
export async function setup() { ${tries('setup')} }
export function draw(x) { x.fillRect(0, 0, 1, 1); }
export async function sound() { ${tries('sound')} await ways.page(); }`);
    // The last way leads the page itself away; then nothing comes back, and that is told.
    await draws(code, { patience: 6000 }).catch((e) => { assert.ok(e instanceof UserError, e.stack); assert.doesNotMatch(e.message, /reached/); });
    await new Promise((r) => { setTimeout(r, 300); });
    assert.deepEqual(hits, []);
    assert.equal(existsSync(join(homedir(), 'Downloads', 'kurgu-kapali-alan.txt')), false);
    other.close();
  });

  // The way that voices take from browser to browser asks no proxy.
  test('it sends nothing over UDP, neither to this computer nor out of it', async () => {
    const others = Object.values(networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal).map((i) => i.address);
    const got = [];
    const ears = await Promise.all(['127.0.0.1', ...others].map((ip) => new Promise((done) => {
      const ear = createSocket('udp4');
      ear.on('message', () => got.push(ip)).on('error', () => done(null)).bind(0, ip, () => done({ ear, ip, port: ear.address().port }));
    })));
    const there = ears.filter(Boolean);
    const call = `const call = async ({ ip, port }) => {
  const p = new RTCPeerConnection({ iceServers: [{ urls: 'stun:' + ip + ':' + port }] }); p.createDataChannel('x');
  const o = await p.createOffer(); await p.setLocalDescription(o);
  await p.setRemoteDescription({ type: 'answer', sdp: ['v=0', 'o=- 1 1 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0', 'm=application ' + port + ' UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 ' + ip, 'a=candidate:1 1 udp 2113937151 ' + ip + ' ' + port + ' typ host', 'a=ice-ufrag:peer', 'a=ice-pwd:aaaaaaaaaaaaaaaaaaaaaaaa', 'a=fingerprint:sha-256 ' + Array(32).fill('AA').join(':'), 'a=setup:active', 'a=mid:0', 'a=sctp-port:5000', ''].join('\\r\\n') });
};`;
    await draws(film(`${call}\nexport function draw() {}\nexport async function sound() { await Promise.allSettled(${JSON.stringify(there.map(({ ip, port }) => ({ ip, port })))}.map(call)); await new Promise((r) => { setTimeout(r, 2500); }); }`));
    for (const { ear } of there) ear.close();
    assert.deepEqual([...new Set(got)], []);
  });

  // What the page tells kurgu, only the page itself may tell.
  test('it can say little about its words: a few, short, on one line', async () => {
    const r = await draws(`export const film = { seconds: 1 };
export function draw(x, t, k) { for (let i = 0; i < 40; i++) postMessage({ over: ['söz ' + i + '\\n\\u0007"error: ' + 'a'.repeat(300), { b: 1 }] }); postMessage({ over: 7 }); for (let i = 0; i < 90; i++) postMessage({ words: [['kelime ' + String.fromCharCode(97 + i % 26) + i + '\\n\\u0007"' + 'a'.repeat(300), i % 3 ? 0.01 : 'x'], 5, { b: 1 }] }); postMessage({ words: 7 }); }`, { frames: [0, 1] });
    assert.ok(r.over.length > 0 && r.over.length <= 6, String(r.over.length));
    assert.ok(r.words.length <= 40, String(r.words.length));
    for (const [text, size] of r.words) { assert.ok(text.length <= 60 && Number.isFinite(size)); assert.doesNotMatch(text, /[\p{C}"]/u); }
    for (const text of r.over) { assert.ok(text.length <= 60); assert.doesNotMatch(text, /[\p{C}"]/u); }
  });
  test('it cannot speak to kurgu itself, keep anything on the disk, or have others work for it', async () => {
    let begun = 0;
    const tries = `const out = [];
  const home = self.location.href.replace(/[^/]*$/, '');
  for (const door of ['film', 'frame/1', 'sound', 'end', 'over', 'words', 'wrong']) try { await fetch(home + door, { method: 'POST', body: '{"film":{"seconds":1},"draw":true}' }); out.push(door); } catch {}
  for (const [name, f] of Object.entries({ database: () => new Promise((ok, no) => { const r = indexedDB.open('x'); r.onsuccess = ok; r.onerror = no; }), cache: () => caches.open('x'), files: () => navigator.storage.getDirectory(), worker: () => { new Worker(home + 'worker.js', { type: 'module' }); } })) try { await f(); out.push(name); } catch {}
  if (out.length) throw new Error('it could use ' + out.join(', '));`;
    const r = await draws(film(`export async function setup() { ${tries} }\nexport function draw() {}\nexport async function sound() { ${tries} }`), { begin: async () => { begun++; } });
    assert.equal(begun, 1);
    assert.equal(r.got.size, 1);
  });

  // Asking for the same file again and again is no sign that anything comes of it.
  test('it cannot keep itself alive by asking for its own files', async () => {
    const asks = "if (typeof document !== 'undefined') setInterval(() => { document.documentElement.append(Object.assign(document.createElement('script'), { type: 'module', src: new URL(`./n${Math.random()}`, import.meta.url) })); }, 500);";
    const t0 = Date.now();
    await assert.rejects(() => draws(film(`${asks}\nexport async function draw() { await new Promise(() => {}); }`), { patience: 3000, longest: 40_000 }), /longer than 3s/);
    assert.ok(Date.now() - t0 < 38_000, `${Date.now() - t0} ms`);
  });

  // Many voices take their time, and nothing is drawn meanwhile that would show that it goes on.
  test('music may take longer than its patience, as long as it goes on', async () => {
    const code = film('export function sound(a) { for (let i = 0; i < 120; i++) { const o = a.createOscillator(); const f = a.createBiquadFilter(); const g = a.createGain(); g.gain.value = 0.0005; o.frequency.value = 100 + i; o.connect(f); f.connect(g); g.connect(a.destination); o.start(); } }', 'seconds: 60');
    const t0 = Date.now();
    const r = await draws(code, { frames: null, patience: 4000 });
    assert.equal(r.sound.length, 60 * 48000 * 8);
    assert.ok(Date.now() - t0 > 4000, 'it was too quick to tell anything');
  });

  test('what was stopped while kurgu read for it does not begin any more', async () => {
    const stop = new AbortController();
    let begun = 0;
    let read;
    const reading = new Promise((done) => { read = done; });
    await assert.rejects(() => draws(film('export const uses = { a: "x" };\nexport function draw() {}'), { signal: stop.signal, begin: async () => { begun++; }, uses: async () => { stop.abort(); await new Promise((r) => { setTimeout(r, 1500); }); setTimeout(read, 300); return { a: { kind: 'sound', data: Buffer.alloc(8) } }; } }), /stopped/);
    await reading;
    assert.equal(begun, 0);
  });

  test('an untrue word about itself is a mistake of the code, not of kurgu', async () => {
    for (const lie of ["'{'", "'null'", '5', '{ error: 7 }']) await assert.rejects(() => draws(film(`parent.postMessage(${lie.startsWith('{') ? lie : `{ film: ${lie} }`}, '*');\nexport function draw() {}`)), (e) => e instanceof UserError || assert.fail(e.stack));
  });

  test('its clock stands still while kurgu itself has work with it', async () => {
    const slow = () => new Promise((r) => { setTimeout(r, 3500); });
    const code = film('export const uses = { a: "x" };\nexport function draw() {}');
    assert.equal((await draws(code, { patience: 3000, uses: async () => { await slow(); return { a: { kind: 'sound', data: Buffer.alloc(8) } }; }, begin: slow })).got.size, 1);
  });

  // On a busy computer the browser alone takes longer than that.
  test('its clock begins when it is read, not when the browser starts', async () => {
    assert.equal((await draws(film('export function draw() {}'), { patience: 400 })).got.size, 1);
  });

  test('setup comes before the sound, also where there are pictures', async () => {
    const code = film('let notes; export function setup() { notes = [440]; }\nexport function draw() {}\nexport function sound(a) { for (const n of notes) { const o = a.createOscillator(); o.frequency.value = n; o.connect(a.destination); o.start(); } }');
    const { sound } = await draws(code);
    assert.ok(new Float32Array(sound.buffer, sound.byteOffset, 9600).some((v) => v > 0.5));
  });

  test('what it says in a mistake stays one short line', async () => {
    const wrong = async (code, like) => assert.rejects(() => draws(code), (e) => { assert.ok(e instanceof UserError, e.stack); assert.match(e.message, like); assert.ok(!/[\r\n]/.test(e.message) && e.message.length < 600, e.message); return true; });
    await wrong(film('export function draw() { throw new Error("a\\nC:/x/.kurgu/look/b.jpg\\n" + "c".repeat(9000)); }'), /a C:/);
    await wrong(film('export function draw() {}', 'seconds: 2, size: "1080x1920"'), /film\.size.*\[width, height\]/);
    await wrong(film('export function draw() {}', 'seconds: 2, size: [100]'), /film\.size/);
    await wrong(film('export const uses = 5;\nexport function draw() {}'), /uses/);
    await wrong(film('export const uses = { "__proto__x y": "foto" };\nexport function draw() {}'), /uses/);
  });

  // A command ends when nothing is left to wait for; a clock that goes on would hold it.
  test('lets go of everything when it is done', async () => {
    const file = join(tempDir(), 'x.mjs');
    writeFileSync(file, `import { readdirSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { runCode } from ${JSON.stringify(new URL('../src/closed.mjs', import.meta.url).href)};
await runCode({ code: 'export const film = { seconds: 1 }; export function draw() {}', size: [64, 64], fps: 10, frames: [0] });
// The browser is gone with all its processes, or Windows would not let go of its folder.
const left = readdirSync(tmpdir()).filter((n) => n.startsWith('kurgu-cizim-' + process.pid + '-')).length;
await new Promise((r) => { setTimeout(r, 300); });
console.log(left, process.getActiveResourcesInfo().filter((x) => x === 'Timeout').length);`);
    assert.equal(execFileSync(process.execPath, [file], { encoding: 'utf8', windowsHide: true }).trim(), '0 0');
  });

  test('leaves no folders behind, and lets those of others be', async () => {
    const old = mkdtempSync(join(tmpdir(), 'kurgu-cizim-99999999-'));
    const theirs = mkdtempSync(join(tmpdir(), `kurgu-cizim-${process.ppid}-`));
    try {
      const t0 = Date.now();
      await draws(film('export function draw() {}'));
      assert.equal(existsSync(old), false);
      assert.equal(existsSync(theirs), true);
      assert.ok(Date.now() - t0 < 20_000);
    } finally { rmSync(theirs, { recursive: true, force: true }); }
  });
});
