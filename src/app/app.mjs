// Starting the app. One hidden process runs it, however often the icon is clicked; it ends by itself
// when the window is closed and nothing is being worked on.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, openSync, readFileSync, rmSync, statSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { fail } from '../errors.mjs';
import { places } from '../places.mjs';
import { tail } from './log.mjs';
import * as windows from './windows.mjs';

const START = fileURLToPath(new URL('./start.mjs', import.meta.url));

const pipeOf = ({ home }) => {
  const name = `kurgu-app-${createHash('sha256').update(home.toLowerCase()).digest('hex').slice(0, 16)}`;
  return process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : join(home, `${name}.sock`);
};

// Asks the running app for something; null if none runs.
function request(pipe, message, ms = 60_000) {
  return new Promise((done, refuse) => {
    const line = connect(pipe);
    let text = '';
    line.setTimeout(ms, () => { line.destroy(); refuse(new Error('the app does not answer')); });
    line.on('connect', () => line.write(`${JSON.stringify(message)}\n`));
    line.on('data', (d) => { text += d; });
    line.on('error', (e) => (['ENOENT', 'ECONNREFUSED', 'EPIPE', 'ECONNRESET'].includes(e.code) ? done(null) : refuse(e)));
    line.on('end', () => { try { done(JSON.parse(text)); } catch { done(null); } });
  });
}

// What the app is doing that runs now: { pid, version, windows, working, waiting }, or null.
export const running = (env = process.env) => request(pipeOf(places(env)), { hello: true });

// The version that lies on the disk now. It may be another one than this process began with.
const PACKAGE = process.env.KURGU_PACKAGE ?? fileURLToPath(new URL('../../package.json', import.meta.url));
const versionNow = () => { try { return JSON.parse(readFileSync(PACKAGE, 'utf8')).version; } catch { return null; } };

const logOf = ({ own }) => { const log = join(own, 'kurgu.log'); try { if (statSync(log).size > 1e6) rmSync(log); } catch { /* there is none yet */ } return log; };
// Starts the hidden process, which outlives this one.
function spawned(here, args) {
  const out = openSync(logOf(here), 'a');
  return spawn(process.execPath, [START, ...args], { cwd: here.own, detached: true, windowsHide: true, stdio: ['ignore', out, out] });
}

export async function begin(args) {
  const here = places();
  for (const d of [here.home, here.own]) mkdirSync(d, { recursive: true });
  const child = spawned(here, args);
  await new Promise((done, refuse) => { child.once('spawn', done); child.once('error', refuse); });
  child.unref();
  return child;
}
// Another version begins in place of this one. It may be on the disk only half when it is tried first.
async function renew(here) {
  for (const pause of [0, 5000, 30_000]) {
    await sleep(pause);
    const child = await begin(['--serve-quiet']);
    for (let i = 0; i < 300 && child.exitCode === null; i++) { if (await request(pipeOf(here), { hello: true }).catch(() => null)) return; await sleep(100); }
    // Whoever clicked on the icon meanwhile started one.
    if (await request(pipeOf(here), { hello: true }).catch(() => null)) return;
  }
  await windows.notify('Kurgu yenilendi ama arkada yeniden başlayamadı. Bekleyen paylaşımlar için Kurgu’yu bir kez aç.').catch((e) => console.error(e));
}

// Shows the app, with this folder if there is one: starts it, or brings what runs to the front.
// Without wait it does not stay to see how the start goes; the new process then tells the user itself.
export async function launch(dir, { wait = true } = {}) {
  const here = places();
  for (const d of [here.home, here.own]) mkdirSync(d, { recursive: true });
  const folder = dir ? folderOf(resolve(dir)) : null;
  const pipe = pipeOf(here);
  const say = async (more = {}) => { const r = await request(pipe, { dir: folder, ...more }); if (r?.error) fail(r.error); return r; };
  const there = await say();
  if (there) {
    if (there.pid && !await windows.toFront(there.pid).catch(() => false)) await say({ again: true });
    return 'front';
  }
  const child = spawned(here, [wait ? '--serve' : '--serve-alone', ...(folder ? [folder] : [])]);
  const log = join(here.own, 'kurgu.log');
  let ended = null;
  child.on('exit', (code) => { ended = code; });
  child.on('error', () => { ended = 1; });
  child.unref();
  if (!wait) { await new Promise((r) => { child.once('spawn', r); child.once('error', r); }); return 'opened'; }
  for (let i = 0; i < 300; i++) {
    if (await request(pipe, { hello: true }).catch(() => null)) return 'opened';
    if (ended !== null) fail(`the app did not start: ${tail(log)}`);
    await sleep(100);
  }
  return fail(`the app did not start: ${tail(log)}`);
}
const folderOf = (path) => { try { return statSync(path).isDirectory() ? path : dirname(path); } catch { return fail(`no such file: ${path}`); } };

// Runs the app until it is no longer needed. Ends at once if another one was quicker. quiet: without a window, as long as something
// waits for its time.
export async function serve(dir, { linger = 4000, quiet = false, onUp = () => {} } = {}) {
  const here = places();
  for (const d of [here.home, here.own]) mkdirSync(d, { recursive: true });
  const version = versionNow();
  const { openHouse } = await import('./house.mjs');
  let browser = null; // the process of the window; alive as long as the window is
  let [asked, left, came] = [0, Date.now(), false]; // came: the window that was asked for last has been there
  // A window that sleeps in the background loses its line to us, but its process lives on.
  const alive = () => browser && browser.exitCode === null && browser.signalCode === null;
  let house = null;
  let ready;
  const up = new Promise((r) => { ready = r; });
  const show = async () => { asked = Date.now(); came = false; browser = await windows.openWindow(house.door(), { home: here.own }) ?? browser; };

  // over: it is closing. Who comes now is answered once nothing is being done here any more, and then starts another one.
  let over = false;
  const late = [];
  const line = createServer({ allowHalfOpen: true }, (socket) => {
    let text = '';
    socket.on('error', () => {});
    socket.on('data', async (d) => {
      text += d;
      if (!text.includes('\n')) return;
      if (over) { late.push(socket); return; }
      let reply = {};
      try {
        const { dir: folder, hello, again } = JSON.parse(text);
        await up;
        if (folder) await house.want(folder);
        if (over) { late.push(socket); return; }
        // A second click while the window is still coming up is not another wish.
        if (!hello && (again || (!house.windows && (came || Date.now() - asked > 8000)))) await show();
        else if (hello) reply = { pid: process.pid, version, windows: house.windows, working: house.working, waiting: house.waiting };
        else if (house.windows) reply = { pid: browser?.pid ?? null };
      } catch (e) { reply = { error: e.message }; }
      socket.end(JSON.stringify(reply));
    });
  });
  if (process.platform !== 'win32') rmSync(pipeOf(here), { force: true });
  const listen = () => new Promise((done, refuse) => {
    const no = (e) => { line.off('listening', yes); refuse(e); };
    const yes = () => { line.off('error', no); done(); };
    line.once('error', no);
    line.once('listening', yes);
    line.listen(pipeOf(here));
  });
  // Another one that answers was quicker; it shows what was wanted here. One that says nothing is about to go, and its place is free then.
  for (let i = 0; ; i++) try { await listen(); break; } catch (e) {
    if (e.code !== 'EADDRINUSE') throw e;
    const there = await request(pipeOf(here), quiet ? { hello: true } : { dir: dir ?? null });
    if (there?.error) fail(there.error);
    if (there) return;
    if (i >= 100) fail('the app is closing and does not come to an end');
    await sleep(100);
  }

  house = await openHouse({ home: here.home, private: here.own, windows, onEnter: () => { [left, came] = [null, true]; }, onLeave: () => { left = Date.now(); }, isSeen: () => !!alive() });
  if (dir) await house.begin(dir);
  if (!quiet) await show();
  ready();
  onUp();

  let [anew, other] = [false, 0]; // other: since when another version lies there; it is written in more than one step
  for (;;) {
    await sleep(500);
    if (left === null || house.windows || house.working) continue;
    const gone = Date.now() - left;
    if (gone <= (alive() ? 12 * 3_600_000 : linger) || Date.now() - asked <= Math.max(linger, 5000)) continue;
    if (!house.waiting) break;
    // It may stay for weeks, and kurgu has become another one by then: that one goes on.
    const now = versionNow();
    if (!now || now === version) { other = 0; continue; }
    other ||= Date.now();
    if (Date.now() - other > 3000) { anew = true; break; }
  }
  // Only when nothing is on its way to anywhere any more may another one take over.
  over = true;
  await house.close();
  await new Promise((done) => { line.close(done); for (const s of late) s.end(); });
  if (anew) await renew(here);
}
