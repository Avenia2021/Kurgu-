// The app and Windows: its window, the file dialogs, the shortcut on the desktop, other programs.
import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fail } from '../errors.mjs';
import { MEDIA } from '../ingest.mjs';

const SCRIPT = fileURLToPath(new URL('./windows.ps1', import.meta.url));
const ICON = fileURLToPath(new URL('../../app/icon.ico', import.meta.url));
const START = fileURLToPath(new URL('./start.mjs', import.meta.url));
const root = process.env.SystemRoot ?? 'C:\\Windows';
const system = (...way) => join(root, 'System32', ...way);

// Runs a part of windows.ps1 and returns the lines it answers.
export const ask = (...args) => tellAndAsk('', ...args);
// The same with something it has to read that nobody else may see: a line of arguments can be seen by every program.
function tellAndAsk(text, ...args) {
  return new Promise((done, refuse) => {
    const child = spawn(system('WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, ...args], { windowsHide: true, stdio: [text ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
    if (text) { child.stdin.on('error', () => {}); child.stdin.end(text); }
    let [out, wrong] = ['', ''];
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { wrong += d; });
    child.on('error', refuse);
    child.on('close', (code) => {
      if (code) refuse(new Error(`${args[0]}: ${wrong.replace(/\s+/g, ' ').trim().slice(0, 300) || `ended with ${code}`}`));
      else done(out.split(/\r?\n/).filter(Boolean).map((l) => Buffer.from(l, 'base64').toString('utf8')));
    });
  });
}

// Locks a few bytes so that only this user of Windows can open them again, on this computer.
const bytes = async (what, data) => Buffer.from((await tellAndAsk(data.toString('base64'), what))[0] ?? '', 'base64');
export const seal = (data) => bytes('seal', data);
export const unseal = (data) => bytes('unseal', data);

// Keeps the computer from falling asleep while it is on; the screen may go dark. It ends with us, whatever happens.
// who: for whom; it stays on until the last of them lets go. Returns the number of the process that sees to it.
let watch = null;
const wanted = new Set();
export function awake(on, who) {
  if (on) wanted.add(who); else wanted.delete(who);
  if (!wanted.size) { watch?.stdin.end(); watch = null; return null; }
  if (watch || process.platform !== 'win32') return watch?.pid ?? null;
  const child = spawn(system('WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, 'awake'], { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
  child.stdin.on('error', () => {});
  child.on('error', () => { if (watch === child) watch = null; });
  child.on('exit', () => { if (watch === child) watch = null; });
  watch = child;
  return child.pid ?? null;
}

// Starts a program that lives on without us. Its line of arguments is taken as it is.
const start = (program, line, more = {}) => new Promise((done, refuse) => {
  const child = spawn(program, [line].flat(), { stdio: 'ignore', detached: true, windowsVerbatimArguments: !Array.isArray(line), ...more });
  child.on('error', refuse);
  child.on('spawn', () => { child.unref(); done(child); });
});

const programs = (...way) => [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean).map((d) => join(d, ...way));
export const browsers = () => [...programs('Microsoft', 'Edge', 'Application', 'msedge.exe'), ...programs('Google', 'Chrome', 'Application', 'chrome.exe')].filter(existsSync);

// Opens the app's window: a browser without anything around the page, with a profile of its own.
// Returns its process, or null where only the usual browser could be asked to show the page.
export async function openWindow(url, { home }) {
  const profile = join(home, 'window');
  const size = existsSync(profile) ? [] : ['--window-size=1400,880']; // later it opens as it was left
  const extra = (process.env.KURGU_BROWSER_ARGS ?? '').split(' ').filter(Boolean);
  for (const program of browsers()) {
    try { return await start(program, [`--app=${url}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-background-mode', '--autoplay-policy=no-user-gesture-required', ...size, ...extra]); } catch { /* the next one */ }
  }
  await start(system('rundll32.exe'), `url.dll,FileProtocolHandler ${url}`);
  return null;
}
export const toFront = async (pid) => (await ask('front', String(pid))).length > 0;
export const tell = (text) => ask('tell', text, 'Kurgu');

export const pickFolder = async (start = '', { title = 'Videoların olduğu klasörü seç', button = 'Bu klasörü aç' } = {}) => (await ask('folder', title, button, start))[0] ?? null;
export const pickFiles = (dir) => ask('files', 'Eklenecek dosyaları seç', 'Ekle', dir, 'Video, fotoğraf, ses ve altyazı', [...MEDIA, '.srt', '.vtt'].map((e) => `*${e}`).join(';'));

// Into the recycle bin, from where they can be fetched back, and nowhere else. Says of each file 'yes', 'no' when it cannot be moved
// now, or 'never' where there is no recycle bin for it: on a memory card, in the network, at too long a path.
export async function recycle(files) {
  const said = [];
  // A line of arguments has an end.
  for (let i = 0; i < files.length; i += 20) {
    const some = files.slice(i, i + 20);
    const answers = await ask('recycle', Buffer.from(some.join('\n')).toString('base64')).catch(() => []);
    said.push(...some.map((_, k) => answers[k] ?? 'no'));
  }
  return said;
}
export const play = (file) => start(join(root, 'explorer.exe'), `"${file}"`);
// In the browser of the user, where they are signed in. Not by explorer.exe: that cuts an address off after 260 letters, and the ones to
// sign in at are longer.
export const openPage = (url) => start(system('rundll32.exe'), `url.dll,FileProtocolHandler ${new URL(url).href}`);
export const reveal = (file) => start(join(root, 'explorer.exe'), `/select,"${file}"`);

// Signing in takes place between the user and Claude Code, in a window of its own that stays open
// when something goes wrong.
export async function openLogin(program) {
  if (!program) fail('Claude Code was not found');
  const line = program.map((x) => `"${x}"`).join(' ');
  // "start" gives it a console of its own, to read from and to write to.
  await start(process.env.ComSpec ?? system('cmd.exe'), `/d /s /c "start "Claude" cmd.exe /d /s /c "${line} auth login || pause""`, { windowsHide: true });
}

// Puts the icon into a folder, the desktop, and returns its file. Its program is a console program,
// which shows for a moment as a small window in the taskbar. The ways to hide even that are not to
// be relied on: "conhost --headless" ended before the app was up in ten of ten tries.
export async function makeIcon(folder, home) {
  const file = join(folder, 'Kurgu.lnk');
  await ask('link', file, process.execPath, `"${START}"`, home, ICON, 'Videolarını yazarak ve fareyle düzenle');
  return file;
}
// Whether kurgu starts with Windows, unseen, to post what waits for its time: a shortcut in the folder that Windows has for that. Only
// the user asks for it, and taking the shortcut away is all it takes to end it.
const startup = async () => join((await ask('startup'))[0] || fail('the folder for what starts with Windows was not found'), 'Kurgu takvim.lnk');
export const startsItself = async () => existsSync(await startup());
export async function startWithWindows(on, home) {
  const file = await startup();
  if (on) await ask('link', file, process.execPath, `"${START}" --quiet`, home, ICON, 'Kurgu: saati gelen videoları paylaşır'); else rmSync(file, { force: true });
}
// A note at the edge of the screen that goes away by itself.
export const notify = (text) => ask('notify', text, 'Kurgu', ICON);
// Where Windows keeps the ChatGPT app, or null.
export const codex = async () => (await ask('codex'))[0] || null;
export const desktop = async () => (await ask('desktop'))[0] || fail('the desktop folder was not found');
