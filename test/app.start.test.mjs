import test, { after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { places } from '../src/places.mjs';
import { running } from '../src/app/app.mjs';
import { ask, makeIcon, openLogin } from '../src/app/windows.mjs';
import { tempDir } from './helpers.mjs';
import { attach, BROWSER } from './window.mjs';

const KURGU = fileURLToPath(new URL('../bin/kurgu.mjs', import.meta.url));
const START = fileURLToPath(new URL('../src/app/start.mjs', import.meta.url));
const skip = process.platform !== 'win32' ? 'Windows only' : !BROWSER && 'no Edge or Chrome';
const run = (program, args, env = {}) => new Promise((done) => { execFile(program, args, { env: { ...process.env, ...env }, windowsHide: true }, (e, out, wrong) => done({ code: e ? e.code : 0, out, wrong })); });
const powershell = (text, env) => run('powershell.exe', ['-NoProfile', '-Command', `[Console]::OutputEncoding = [Text.Encoding]::UTF8; ${text}`], env);
const until = async (check, what, ms = 90_000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { const r = await check(); if (r) return r; } throw new Error(`waited in vain for ${what}`); };
// A place of its own for one app. What a failed test leaves running there is ended, or this file would wait for it.
const homes = [];
const homeDir = () => { const d = tempDir(); homes.push(d); return d; };
const quoted = (path) => `'${path.replace(/'/g, "''")}'`;
// How many programs are still at work with one of these folders.
const working = async (program, dirs) => {
  const named = dirs.map((d) => `$_.CommandLine -like ${quoted(`*${d.split(/[\\/]/).at(-1)}*`)}`).join(' -or ');
  return Number((await powershell(`@(Get-CimInstance Win32_Process | Where-Object { ${program} -and (${named}) }).Count`)).out);
};
const left = (...dirs) => working("$_.Name -match '^(node|msedge|chrome)\\.exe$'", dirs);
// How many browsers, each counted once: their many parts have a --type.
const browsers = (...dirs) => working("$_.Name -match '^(msedge|chrome)\\.exe$' -and $_.CommandLine -notlike '*--type=*'", dirs);

describe('starting the app', { concurrency: 3, skip }, () => {
  after(async () => {
    for (const base of homes) {
      const pid = (await running({ KURGU_HOME: base }).catch(() => null))?.pid;
      if (pid && pid !== process.pid) process.kill(pid);
    }
    // The browser of a home has its folder on its line; nobody else's has.
    const names = homes.map((d) => `$_.CommandLine -like ${quoted(`*${d.split(/[\\/]/).at(-1)}*own*window*`)}`).join(' -or ');
    if (names) await powershell(`Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(msedge|chrome)\\.exe$' -and (${names}) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`);
  });

  test('from the icon to the window, once only, and it ends with the window', async () => {
    const [base, dir, desk] = [homeDir(), tempDir(['say.mp4']), tempDir()];
    const env = { KURGU_HOME: base, KURGU_BROWSER_ARGS: '--headless=new --remote-debugging-port=0 --mute-audio' };
    const { own } = places({ KURGU_HOME: base });
    const icon = await makeIcon(desk, desk);
    // A folder that is dropped on the icon comes as an argument.
    const started = await powershell(`Start-Process -FilePath ${quoted(icon)} -ArgumentList ('"' + ${quoted(dir)} + '"')`, env);
    assert.equal(started.code, 0, started.wrong);
    const page = await attach(join(own, 'window'));
    try {
      await page.until((d) => window.kurgu?.state.house?.open === d, dir);
      assert.deepEqual(await page.evaluate(() => [document.querySelector('#project span').textContent, window.kurgu.state.found]), [dir.split(/[\\/]/).at(-1), ['say.mp4']]);
      // Another start finds it running: no second one, and here it can only get a new window.
      const again = await run(process.execPath, [KURGU, 'app'], env);
      assert.deepEqual([again.code, again.out.trim()], [0, 'the app is open already'], again.wrong);
      // The browser it started hands this over to the first one and goes. If that were closed before, it would stay in its place.
      await until(async () => await browsers(base) === 1, 'the second browser to go');
      assert.deepEqual(JSON.parse(readFileSync(join(base, 'settings', 'app.json'), 'utf8')).recent, [dir]);
      const bad = await run(process.execPath, [KURGU, 'app', join(dir, 'yok')], env);
      assert.deepEqual([bad.code, /no such file/.test(bad.wrong)], [1, true]);
      assert.ok(await left(dir, base) >= 2); // the app and its browser
    } finally { page.quit(); }
    // Without a window it goes, and lets go of everything it held.
    await until(async () => await left(dir, base) === 0, 'the app and its window to end');
    assert.equal(readFileSync(join(own, 'kurgu.log'), 'utf8'), '');
    assert.deepEqual(readdirSync(dir), ['say.mp4']); // only looking at a folder leaves nothing behind
  });

  test('a click right after the window was closed shows it again', async () => {
    const [base, dir] = [homeDir(), tempDir(['say.mp4'])];
    const env = { KURGU_HOME: base, KURGU_BROWSER_ARGS: '--headless=new --remote-debugging-port=0 --mute-audio' };
    const { own } = places({ KURGU_HOME: base });
    const start = async (...args) => { const r = await run(process.execPath, [KURGU, 'app', ...args], env); assert.equal(r.code, 0, r.wrong); return r.out.trim(); };
    assert.equal(await start(dir), 'the app is open');
    let page = await attach(join(own, 'window'));
    await page.until((d) => window.kurgu?.state.house?.open === d, dir);
    const origin = await page.evaluate(() => location.origin);
    page.quit();
    await sleep(1000); // less than the app waits before it ends, too
    rmSync(join(own, 'window', 'DevToolsActivePort'));
    assert.equal(await start(), 'the app is open already');
    page = await attach(join(own, 'window'));
    try { await page.until((o, d) => location.origin === o && window.kurgu?.state.house?.open === d, origin, dir); } finally { page.quit(); }
    await until(async () => await left(dir, base) === 0, 'the app and its window to end');
  });

  test('unseen, for what waits for its time: it stays, shows itself to a click, and goes when nothing waits any more', async () => {
    const base = homeDir();
    const env = { KURGU_HOME: base, KURGU_BROWSER_ARGS: '--headless=new --remote-debugging-port=0 --mute-audio' };
    const { home, own } = places({ KURGU_HOME: base });
    const quiet = (how = '--serve-quiet') => { const child = spawn(process.execPath, [START, how], { env: { ...process.env, ...env }, stdio: 'ignore', windowsHide: true }); child.over = new Promise((r) => { child.on('exit', r); }); return child; };
    // Nothing waits: it looks and goes.
    assert.equal(await quiet().over, 0);
    mkdirSync(home, { recursive: true });
    const rule = { id: 'r1', root: join(base, 'yok'), days: [1], dates: [], time: '19:00', every: 1, like: 'x', accounts: ['h1'], self: false, ahead: 3, on: true, from: '2026-12-24' };
    writeFileSync(join(home, 'calendar.json'), JSON.stringify({ next: 2, posts: [], rules: [rule] }));
    // What Windows starts has a console window, so it only starts the other one, and is gone.
    const starter = quiet('--quiet');
    assert.equal(await starter.over, 0);
    const first = await until(() => running(env), 'the hidden one to answer');
    assert.notEqual(first.pid, starter.pid);
    process.kill(first.pid); // ours, started for this test alone
    await until(async () => await running(env) === null, 'it to end');
    const child = quiet();
    const state = await until(() => running(env), 'it to answer');
    assert.deepEqual([state.windows, state.working, state.waiting], [0, false, true]);
    await sleep(6000); // longer than it stays without a reason
    assert.equal(child.exitCode, null);
    assert.equal(await browsers(base), 0);
    // A click on the icon gets a window, and that one is of this process.
    const clicked = await run(process.execPath, [KURGU, 'app'], env);
    assert.deepEqual([clicked.code, clicked.out.trim()], [0, 'the app is open already'], clicked.wrong);
    const page = await attach(join(own, 'window'));
    try {
      await page.until(() => window.kurgu?.state.calendar?.rules.length === 1);
      assert.equal((await running(env)).windows, 1);
      await page.evaluate(() => fetch('/api/calendar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ does: 'dropRule', id: 'r1' }) }).then((r) => r.status));
    } finally { page.quit(); }
    assert.equal(await child.over, 0);
  });

  test('a click while it is only just starting unseen gets its window, with the folder that was dropped', async () => {
    const [base, dir] = [homeDir(), tempDir(['say.mp4'])];
    const env = { KURGU_HOME: base, KURGU_BROWSER_ARGS: '--headless=new --remote-debugging-port=0 --mute-audio' };
    const { home, own } = places({ KURGU_HOME: base });
    mkdirSync(home, { recursive: true });
    writeFileSync(join(home, 'calendar.json'), JSON.stringify({ next: 2, posts: [], rules: [{ id: 'r1', root: join(base, 'yok'), days: [1], dates: [], time: '19:00', every: 1, like: 'x', accounts: ['h1'], self: false, ahead: 3, on: true, from: '2026-12-24' }] }));
    const go = (...args) => spawn(process.execPath, [START, ...args], { env: { ...process.env, ...env }, stdio: 'ignore', windowsHide: true });
    const child = go('--serve-quiet');
    const over = new Promise((r) => { child.on('exit', r); });
    go(dir);
    const page = await attach(join(own, 'window'));
    try {
      await page.until((d) => window.kurgu?.state.house?.open === d && !!window.kurgu.state.calendar, dir);
      assert.equal(await browsers(base), 1);
      await page.evaluate(() => fetch('/api/calendar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ does: 'dropRule', id: 'r1' }) }).then((r) => r.status));
    } finally { page.quit(); }
    await over;
    await until(async () => await left(base) === 0, 'all of it to end');
  });

  test('unseen, it begins anew when kurgu itself has become another version', async () => {
    const base = homeDir();
    const { home } = places({ KURGU_HOME: base });
    mkdirSync(home, { recursive: true });
    const [file, was] = [join(base, 'package.json'), { version: '1.0.0' }];
    writeFileSync(file, JSON.stringify(was));
    writeFileSync(join(home, 'calendar.json'), JSON.stringify({ next: 2, posts: [], rules: [{ id: 'r1', root: join(base, 'yok'), days: [1], dates: [], time: '19:00', every: 1, like: 'x', accounts: ['h1'], self: false, ahead: 3, on: true, from: '2026-12-24' }] }));
    const env = { KURGU_HOME: base, KURGU_PACKAGE: file };
    const child = spawn(process.execPath, [START, '--serve-quiet'], { env: { ...process.env, ...env }, stdio: 'ignore', windowsHide: true });
    const over = new Promise((r) => { child.on('exit', r); });
    const first = await until(() => running(env), 'it to answer');
    assert.deepEqual([first.version, first.pid], ['1.0.0', child.pid]);
    writeFileSync(file, JSON.stringify({ version: '1.0.1' }));
    await over;
    const second = await until(async () => { const s = await running(env); return s?.version === '1.0.1' && s; }, 'the new one');
    assert.notEqual(second.pid, child.pid);
    writeFileSync(join(home, 'calendar.json'), '{}');
    process.kill(second.pid); // ours, started for this test alone
    await until(async () => await left(base) === 0, 'it to end');
  });

  test('the icon: a shortcut with its picture', async () => {
    const [desk, home] = [tempDir(), tempDir()];
    const icon = await makeIcon(desk, home);
    const { out } = await powershell(`$l = (New-Object -ComObject Shell.Application).NameSpace(${quoted(desk)}).ParseName('Kurgu.lnk').GetLink; $l.Path; $l.Arguments; $i = ''; [void]$l.GetIconLocation([ref]$i); $l.WorkingDirectory`);
    const [path, args, folder] = out.trim().split(/\r?\n/);
    assert.equal(path.toLowerCase(), process.execPath.toLowerCase());
    assert.match(args, /start\.mjs"$/);
    assert.equal(folder.toLowerCase(), home.toLowerCase());
    assert.ok(readFileSync(icon).includes(Buffer.from('icon.ico', 'utf16le')));
    assert.deepEqual(readdirSync(home), []);
  });

  test('signing in gets a console it can read from', async () => {
    const dir = tempDir();
    const script = join(dir, 'sahte claude.mjs');
    const note = join(dir, 'not.json');
    writeFileSync(script, `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(note)}, JSON.stringify([process.argv.slice(2), !!process.stdin.isTTY, !!process.stdout.isTTY]));`);
    await openLogin([process.execPath, script]);
    await until(() => existsSync(note) && readFileSync(note, 'utf8').endsWith(']'), 'the program to run');
    assert.deepEqual(JSON.parse(readFileSync(note, 'utf8')), [['auth', 'login'], true, true]);
    await sleep(500); // its console is gone by now and lets go of the folder
  });

  test('a mistake in the script for Windows is told', async () => {
    await assert.rejects(ask('yok'), /yok: .*unknown: yok/);
    assert.deepEqual(await ask('front', '4'), []);
  });
});
