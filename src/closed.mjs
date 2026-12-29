// The closed area: code that a Claude wrote draws pictures and makes sound here, and can reach nothing. It runs in a browser
// without a window, in a profile of its own that is thrown away. All that this browser asks for goes to a server that lives as long
// as this one job (that server is its proxy, too): it hands out the code and what the code may use, takes pictures and
// sound, and refuses everything else. So there is no net, no other program on this computer and no file. The code itself cannot speak
// to that server either, only kurgu's own page can (closed/page.js): it runs in a frame that belongs to nobody, and in workers.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { availableParallelism, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { ended as hasEnded } from './cache.mjs';
import { fail, UserError } from './errors.mjs';

export const LONGEST = 180;
export const SOUND_RATE = 48000;
const LARGEST = 3840 * 2160;
const FILES = Object.fromEntries(['craft.js', 'inner.js', 'kit.js', 'page.js', 'pieces.js', 'stuff.js', 'worker.js'].map((f) => [f, readFileSync(new URL(`./closed/${f}`, import.meta.url))]));
const NONE = "default-src 'none'; base-uri 'none'; form-action 'none'";
const RULES = `${NONE}; script-src 'self'; worker-src 'self'; connect-src 'self'; frame-src 'self'`;
// For what runs the code: nothing but the few files of this job. In a frame of nobody 'self' would be nobody, too.
const RULES_WITHIN = (here) => `${NONE}; script-src http://${here}; worker-src 'none'; frame-src 'none'; img-src blob: data:`;

const START = 90_000;

export function findBrowser() {
  const under = (...way) => [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean).map((d) => join(d, ...way));
  return [process.env.KURGU_BROWSER, ...under('Microsoft', 'Edge', 'Application', 'msedge.exe'), ...under('Google', 'Chrome', 'Application', 'chrome.exe'),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean).find((f) => existsSync(f)) ?? null;
}

const running = new Set();
const WIN = process.platform === 'win32';
const TREE = (child) => ['taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }];
process.on('exit', () => { for (const child of running) if (WIN) spawnSync(...TREE(child)); else child.kill(); });
// Ends the browser with everything that it started; only then does it let go of its folder.
async function endAll(child) {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
  const gone = new Promise((done) => { child.once('exit', done); });
  if (WIN) await new Promise((done) => { spawn(...TREE(child)).once('error', done).once('exit', done); });
  child.kill();
  let timer;
  await Promise.race([gone, new Promise((done) => { timer = setTimeout(done, 5000); })]);
  clearTimeout(timer);
}

// What could not be taken away at once, the next one takes away. The name of the folder says whose it was.
const HOME = 'kurgu-cizim-';
const inUse = new Set();
function takeAway() {
  for (const name of readdirSync(tmpdir()).filter((n) => n.startsWith(HOME))) {
    const pid = Number(name.slice(HOME.length).split('-')[0]);
    if (inUse.has(name) || (pid && pid !== process.pid && !hasEnded(pid))) continue;
    try { rmSync(join(tmpdir(), name), { recursive: true, force: true }); } catch { /* it is still held */ }
  }
}

// Reads the code without running it: a mistake in the writing has no line when it comes from the browser.
async function checkWriting(home, code, whose = '') {
  const file = join(home, 'film.mjs');
  writeFileSync(file, code);
  const child = spawn(process.execPath, ['--check', file], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  let text = '';
  child.stderr.on('data', (d) => { text += d; });
  const ended = await new Promise((done) => { child.on('error', () => done(0)); child.on('close', done); });
  if (!ended) return;
  const [, line] = /film\.mjs:(\d+)/.exec(text) ?? [];
  const lines = text.split(/\r?\n/);
  const what = lines.find((l) => /^\w*Error: /.test(l))?.replace(/^\w*Error: /, '') ?? 'it cannot be read';
  fail(`the code${whose} is not right${line ? ` in line ${line}: ` : ': '}${what}${lines[1]?.trim() ? `, near ${lines[1].trim().slice(0, 80)}` : ''}`);
}

// Words that come out of the code are shown on a line of their own, and never fill the page.
const short = (v) => { const t = String(v).replace(/[\s\p{C}]+/gu, ' ').trim(); return t.length > 300 ? `${t.slice(0, 300)}...` : t; };
// pieces: the drawings that were used in it, by their number.
function tellWrong({ message, stack, at }, fps, pieces) {
  const [, of, line] = /(?:film|piece(\d+))\.js(?:\/\d+)?:(\d{1,6})/.exec(stack) ?? [];
  const whose = pieces[of] ? ` of "${pieces[of].name}"` : '';
  const where = new Map([['load', 'while it was read in'], ['setup', 'in setup'], ['sound', 'in sound']]).get(at) ?? (Number.isFinite(Number(at)) ? `at ${(Number(at) / fps).toFixed(2)}s` : 'while it ran');
  return new UserError(`the code${whose} went wrong${line ? ` in line ${line}` : ''}: ${short(message)}, ${where}`);
}

const lineOf = (text) => String(text).replace(/[\p{C}\s"]+/gu, ' ').trim().slice(0, 60);

// code: a module with film = { seconds, size, clear }, and draw(x, t, k), sound(a, k) or both; uses: what it wants of the project.
// size: when the code does not say, or with fixed whatever it says. frames: the numbers of the frames wanted, or with share which part of the way, 0 to 1; null for none, 'all'
// for the film.
// uses(want) hands over { name: { kind: 'picture' | 'sound', data } }: a PNG or JPEG, or 32 bit floats, both sides, 48000 a second; or
// { kind: 'piece', piece: { name, code, size, fixed, knobs, wants, uses } }: another drawing, which the code may draw in its pictures. wants is
// what that one names under uses, as JSON of [name, text], uses what stands for it, like here. knobs: { name: value }, as they are set.
// begin({ w, h, ownSize, seconds, clear, count, pictures, sound }) is told before anything is drawn; each(f, data) gets the frames in their order, as red, green, blue
// and alpha, and the next one waits for it. patience: so long nothing may be heard from it, in ms; what kurgu itself needs for uses,
// begin and each does not count. longest: all of it, and a second more for every frame. begin is not called for a job that is over.
export async function runCode({ code, size, fixed = false, fps, frames = 'all', share = false, also = [], wantSound = true, knobs = {}, uses = async () => ({}), begin = async () => {}, each = async () => {}, signal, patience = 30_000, longest = 30 * 60_000 }) {
  const browser = findBrowser() ?? fail('drawing needs Microsoft Edge or Google Chrome on this computer');
  takeAway();
  const folder = mkdtempSync(join(tmpdir(), `${HOME}${process.pid}-`));
  inUse.add(basename(folder));
  const token = randomBytes(24).toString('hex');
  const result = { w: size[0], h: size[1], seconds: null, clear: false, pictures: false, sound: null, over: [], words: [] };
  let [child, server, over, home] = [null, null, null, null];
  try {
    await checkWriting(folder, code);
    // Pictures and sounds that it uses, and other drawings; also those that these use.
    const [given, pieces] = [[], []];
    const listed = (names, uses) => names.map((name) => {
      const { kind, piece } = uses[name] ?? {};
      const [list, one] = kind === 'piece' ? [pieces, piece] : [given, uses[name]];
      if (!list.includes(one)) list.push(one);
      return { name, kind, i: list.indexOf(one) };
    });
    // Frames are taken in the order in which they were asked for.
    let [order, taken, waiting, hands, here, asks] = [null, 0, new Map(), 0, 0, false];
    const turn = (n) => (n === taken ? Promise.resolve() : new Promise((go) => { waiting.set(n, go); }));
    const passed = () => { taken++; waiting.get(taken)?.(); waiting.delete(taken); };

    let [life, more, begun, gone] = [() => {}, () => {}, () => {}, false];
    const handed = new Set();
    // Until the code is read in, all the time is the browser's own; on a busy computer it takes long to start.
    let busy = 1;
    const work = async (fn) => { busy++; life(); try { return await fn(); } finally { busy--; life(); } };
    const ended = new Promise((done, refuse) => {
      let timer;
      life = () => { clearTimeout(timer); if (!busy) timer = setTimeout(() => refuse(new UserError(`the code was stopped: nothing came of it for longer than ${Math.round(patience / 100) / 10}s. Does it go round forever, or draw too much in one frame?`)), patience); };
      let all;
      more = (ms) => { clearTimeout(all); all = setTimeout(() => refuse(new UserError(`the code was stopped: it took longer than ${Math.round(ms / 60_000)} minutes`)), ms); };
      more(longest);
      const start = setTimeout(() => refuse(new UserError('the browser that draws did not start')), START);
      begun = () => { clearTimeout(start); busy--; };
      const stop = () => refuse(Object.assign(new UserError('stopped'), { code: 'STOPPED' }));
      signal?.addEventListener('abort', stop, { once: true });
      if (signal?.aborted) stop();
      over = { done, refuse, clean() { [life, more, gone] = [() => {}, () => {}, true]; clearTimeout(timer); clearTimeout(all); clearTimeout(start); signal?.removeEventListener('abort', stop); } };
    });
    ended.catch(() => {});

    const read = async (req, most) => {
      const parts = [];
      let n = 0;
      for await (const d of req) { n += d.length; if (n > most) throw new UserError('the code sent more than was asked for'); parts.push(d); }
      return Buffer.concat(parts, n);
    };
    let [notes, lists] = [0, 0];
    const doors = {
      async film(req) {
        if (asks) throw new UserError('the code told twice what it is');
        asks = true;
        let told = null;
        const words = String(await read(req, 1e6));
        try { told = JSON.parse(words); } catch { /* the code spoke for itself, and not well */ }
        const { film, uses: want, draw, sound, knobs: named } = told ?? {};
        if (!film || typeof film !== 'object') fail('no film found in the code; it has to export how long it is, in seconds, whatever length you need: export const film = { seconds: 6 }');
        const seconds = Number(film.seconds);
        if (!(seconds > 0) || seconds > LONGEST) fail(`film.seconds has to be more than 0 and at most ${LONGEST}, not ${short(film.seconds)}`);
        if (!draw && !sound) fail('there is neither a draw(x, t, k) nor a sound(a, k) in the code');
        const own = !fixed && film.size ? film.size : null;
        const [w, h] = own && !(Array.isArray(own) && own.length === 2) ? [] : (own ?? size).map((v) => 2 * Math.round(Number(v) / 2));
        if (!(w >= 16 && h >= 16 && w * h <= LARGEST)) fail(`film.size has to be [width, height], at most 3840x2160, not ${short(JSON.stringify(film.size))}`);
        const names = want && typeof want === 'object' && !Array.isArray(want) ? Object.keys(want) : [''];
        if (names.some((n) => !/^[a-z_$][\w$]{0,39}$/i.test(n) || n === '__proto__' || typeof want[n] !== 'string')) fail('uses has to be names with what they stand for, e.g. export const uses = { drone: "foto", ses: "cekim 3-5 sound" }');
        if (!Array.isArray(named) || named.join() !== Object.keys(knobs).join()) fail('knobs has to be written out in the code itself, in plain values: export const knobs = { skin: "#e8a04c", tall: 0.45 }');
        const count = Math.max(1, Math.round(seconds * fps));
        Object.assign(result, { w, h, seconds, clear: film.clear === true, pictures: !!draw, ownSize: !!own });
        const list = !draw || frames === null ? [] : frames === 'all' ? Array.from({ length: count }, (_, f) => f) : [...new Set([...frames.map((f) => (share ? Math.round(f * (count - 1)) : f)), ...also.map((f) => Math.round(f * (count - 1)))].map((f) => Math.max(0, Math.min(count - 1, f))))];
        order = new Map(list.map((f, n) => [f, n]));
        more(longest + list.length * 1000);
        const got = names.length ? await work(() => uses(want)) : {};
        if (gone) return null;
        const its = listed(names, got);
        const within = [];
        // The list grows while it is gone through.
        for (const { code: text, ...piece } of pieces) {
          await work(() => checkWriting(folder, text, ` of "${piece.name}"`));
          within.push({ ...piece, uses: listed(Object.keys(piece.uses), piece.uses) });
        }
        if (gone) return null;
        await work(() => begin({ w, h, ownSize: !!own, seconds, clear: result.clear, count, pictures: !!draw, sound: !!sound }));
        hands = Math.min(list.length, Math.max(1, Math.min(4, availableParallelism() >> 1)));
        asks = sound && wantSound ? 'sound' : 'nothing';
        return { w, h, fps, seconds, clear: result.clear, sound: asks === 'sound', knobs, uses: its, pieces: within, kinds: given.map((x) => x.kind), frames: Array.from({ length: hands }, (_, i) => list.filter((__, n) => n % hands === i)) };
      },
      async frame(req, f) {
        const n = order?.get(Number(f));
        if (n === undefined || n < taken || waiting.has(n) || here >= hands) throw new UserError('the code sent a frame that nobody asked for');
        here++;
        const { w, h } = result;
        const data = await read(req, w * h * 4);
        if (data.length !== w * h * 4) throw new UserError('the code sent a frame of another size');
        await turn(n);
        await work(() => each(Number(f), data));
        here--;
        passed();
      },
      async sound(req) {
        if (asks !== 'sound') throw new UserError('the code sent a sound that nobody asked for');
        const { length } = result.sound = await read(req, Math.round(result.seconds * SOUND_RATE) * 8);
        if (length !== Math.round(result.seconds * SOUND_RATE) * 8) throw new UserError('the code sent a sound of another length');
        asks = 'nothing';
      },
      // What the words say comes from the code: a few of them, short and on one line.
      async over(req) {
        if (++notes > 20) throw new UserError('the code sent more than was asked for');
        const said = JSON.parse(await read(req, 1e4));
        for (const text of Array.isArray(said) ? said : []) {
          const line = lineOf(text);
          if (line && result.over.length < 6 && !result.over.includes(line)) result.over.push(line);
        }
      },
      // How large its texts came out: from every one who draws once.
      async words(req) {
        if (++lists > 8) throw new UserError('the code sent more than was asked for');
        const said = JSON.parse(await read(req, 2e4));
        for (const [text, size] of Array.isArray(said) ? said.filter(Array.isArray) : []) {
          const line = lineOf(text);
          if (!line || !Number.isFinite(size)) continue;
          const there = result.words.find(([known]) => known.replace(/\d+/g, '0') === line.replace(/\d+/g, '0'));
          if (there) there[1] = Math.max(there[1], size); else if (result.words.length < 40) result.words.push([line, size]);
        }
      },
      // Music is computed in one go; as long as it gets on, kurgu's page says so (page.js).
      async going(req) { await read(req, 100); },
      async wrong(req) { over.refuse(tellWrong(JSON.parse(await read(req, 1e6)), fps, pieces)); },
    };
    server = createServer(async (req, res) => {
      const [, key, name, rest] = req.url.split('/');
      const within = ['inner', 'worker.js'].includes(name);
      res.setHeader('content-security-policy', within ? RULES_WITHIN(home) : RULES);
      res.setHeader('cache-control', 'no-store');
      res.setHeader('x-dns-prefetch-control', 'off');
      if (/^\w+\.js$/.test(name ?? '')) res.setHeader('access-control-allow-origin', '*'); // the frame of nobody reads them, too
      const answer = (status, type, body) => { res.writeHead(status, { 'content-type': type }); res.end(body); };
      if (!req.url.startsWith('/') || key !== token) { answer(403, 'text/plain', 'no'); return; }
      try {
        if (req.method === 'POST') {
          if (req.headers.origin !== `http://${home}` || !Object.hasOwn(doors, name)) { answer(404, 'text/plain', 'no'); return; }
          life();
          answer(200, 'application/json', JSON.stringify(await doors[name](req, rest) ?? null));
          life();
          if (order && taken === order.size && asks === 'nothing') over.done();
          return;
        }
        const asked = name === 'use' ? given[Number(rest)] : null;
        const piece = pieces[/^piece(\d+)\.js$/.exec(name)?.[1]];
        const known = name === '' || name === 'inner' || name === 'film.js' || Object.hasOwn(FILES, name) || !!asked || !!piece;
        // Each file is a sign of life once, not more: the code could ask for them for ever.
        const what = asked ? `use ${Number(rest)}` : name;
        if (known && !handed.has(what)) { handed.add(what); if (name === 'film.js') begun(); life(); }
        if (!known) answer(404, 'text/plain', 'no');
        else if (name === '' || name === 'inner') answer(200, 'text/html; charset=utf-8', `<!doctype html><meta charset="utf-8"><script type="module" src="${name || 'page'}.js"></script>`);
        else if (Object.hasOwn(FILES, name)) answer(200, 'text/javascript; charset=utf-8', FILES[name]);
        else if (name === 'film.js' || piece) answer(200, 'text/javascript; charset=utf-8', piece?.code ?? code);
        else answer(200, 'application/octet-stream', asked.data);
      } catch (e) { over.refuse(e); answer(500, 'text/plain', 'no'); }
    });
    // Whoever wants to go elsewhere is let go of.
    server.on('connect', (_, socket) => socket.destroy());
    server.on('upgrade', (_, socket) => socket.destroy());
    await new Promise((done, refuse) => { server.once('error', refuse); server.listen(0, '127.0.0.1', done); });
    home = `127.0.0.1:${server.address().port}`;
    child = spawn(browser, ['--headless=new', `--user-data-dir=${join(folder, 'profile')}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--disable-background-networking', '--disable-component-update', '--mute-audio', '--disable-gpu',
      // The voices of browsers (WebRTC) ask no proxy unless they are told to; the switch has two names, and Edge knows only the first.
      `--proxy-server=http://${home}`, `--proxy-bypass-list=<-loopback>;${home}`, '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--disable-quic', '--webrtc-ip-handling-policy=disable_non_proxied_udp', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--deny-permission-prompts', `http://${home}/${token}/`], { stdio: 'ignore', windowsHide: true });
    running.add(child);
    child.once('error', () => over.refuse(new UserError('the browser that draws did not start')));
    child.once('exit', () => over.refuse(new UserError('the browser that draws ended by itself')));
    life();
    await ended;
    return result;
  } finally {
    over?.clean();
    server?.close();
    server?.closeAllConnections();
    if (child) { await endAll(child); running.delete(child); }
    inUse.delete(basename(folder));
    for (let i = 0; i < 20 && existsSync(folder); i++) { takeAway(); if (existsSync(folder)) await new Promise((r) => { setTimeout(r, 50); }); }
  }
}
