// A page in a real browser without a window (Edge, else Chrome), driven over its debugging port.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export const BROWSER = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync);
const KEYS = { Enter: 13, Escape: 27, Delete: 46, Backspace: 8, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Home: 36, End: 35, ' ': 32, Tab: 9 };

export async function openPage(url, { width = 1280, height = 800 } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'kurgu-pencere-'));
  const child = spawn(BROWSER, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${home}`, `--window-size=${width},${height}`, '--no-first-run', '--no-default-browser-check',
    '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--hide-scrollbars', '--disable-extensions', '--disable-sync', '--disable-background-networking', 'about:blank'], { stdio: 'ignore', windowsHide: true });
  const gone = new Promise((r) => { child.once('exit', r); });
  const page = await attach(home, { width, height, url });
  return {
    ...page,
    async close() {
      page.quit();
      await Promise.race([gone, sleep(4000).then(() => child.kill())]);
      await gone;
      for (let i = 0; i < 20; i++) { try { rmSync(home, { recursive: true, force: true }); return; } catch { await sleep(150); } }
    },
  };
}

// The page of a browser that runs already with its profile in this folder.
export async function attach(home, { width = 1280, height = 800, url } = {}) {
  const file = join(home, 'DevToolsActivePort');
  for (let i = 0; !existsSync(file) || !readFileSync(file, 'utf8').includes('\n'); i++) { if (i > 1500) throw new Error('the browser does not start'); await sleep(50); }
  const port = readFileSync(file, 'utf8').split('\n')[0].trim();
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const socket = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((done, refuse) => { socket.onopen = done; socket.onerror = refuse; });
  const calls = new Map();
  const troubles = []; // what the page complains about
  let count = 0;
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) { const c = calls.get(m.id); calls.delete(m.id); if (m.error) c.refuse(new Error(m.error.message)); else c.done(m.result); return; }
    if (m.method === 'Runtime.exceptionThrown') troubles.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') troubles.push(`${m.params.entry.text} ${m.params.entry.url ?? ''}`);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') troubles.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
  };
  const call = (method, params = {}) => new Promise((done, refuse) => { calls.set(++count, { done, refuse }); socket.send(JSON.stringify({ id: count, method, params })); });
  await Promise.all([call('Page.enable'), call('Runtime.enable'), call('Log.enable')]);
  await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  if (url) await call('Page.navigate', { url });

  const evaluate = async (fn, ...args) => {
    const text = typeof fn === 'string' ? fn : `(${fn})(${args.map((a) => JSON.stringify(a)).join(',')})`;
    const r = await call('Runtime.evaluate', { expression: text, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (fn, ...args) => {
    let last;
    // A whole film may be made while this waits, on a computer that has other things to do.
    for (const end = Date.now() + 75_000; Date.now() < end;) {
      try { last = await evaluate(fn, ...args); if (last) return last; } catch (e) { last = e.message; }
      await sleep(40);
    }
    throw new Error(`waited in vain for ${fn}(${JSON.stringify(args)}); it is ${JSON.stringify(last)}; page: ${troubles.join(' / ')}`);
  };
  const mouse = (type, x, y, more = {}) => call('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' && !more.buttons ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1, modifiers: 0, ...more });
  const click = async (x, y, clickCount = 1) => { await mouse('mouseMoved', x, y); for (let i = 1; i <= clickCount; i++) { await mouse('mousePressed', x, y, { clickCount: i, buttons: 1 }); await mouse('mouseReleased', x, y, { clickCount: i }); } };
  // Middle of an element, or a place in it: at() of [0, 1] in both directions.
  const at = (query, fx = 0.5, fy = 0.5) => until((q, a, b) => { const e = document.querySelector(q); if (!e) return null; e.scrollIntoView({ block: 'nearest', inline: 'nearest' }); const r = e.getBoundingClientRect(); return r.width ? [r.left + r.width * a, r.top + r.height * b] : null; }, query, fx, fy);
  const press = (key, { ctrl = false, shift = false } = {}) => {
    const modifiers = (ctrl ? 2 : 0) + (shift ? 8 : 0);
    const code = KEYS[key] ?? key.toUpperCase().charCodeAt(0);
    const text = !ctrl && key.length === 1 ? key : key === 'Enter' ? '\r' : undefined;
    return Promise.all([{ type: 'keyDown', text }, { type: 'keyUp' }].map((e) => call('Input.dispatchKeyEvent', { ...e, key, windowsVirtualKeyCode: code, modifiers })));
  };

  return {
    evaluate, until, troubles, at, call,
    click: async (query, times) => click(...await at(query), times),
    clickAt: click,
    async ctrlClick(query, modifiers = 2) {
      const [x, y] = await at(query);
      for (const [type, buttons] of [['mouseMoved', 0], ['mousePressed', 1], ['mouseReleased', 0]]) await mouse(type, x, y, { buttons, modifiers });
    },
    shiftClick(query) { return this.ctrlClick(query, 8); },
    async rightClick(query) {
      const [x, y] = await at(query);
      await mouse('mouseMoved', x, y);
      await mouse('mousePressed', x, y, { button: 'right', buttons: 2 });
      await mouse('mouseReleased', x, y, { button: 'right' });
    },
    // Presses, moves in steps, and lets go; before letting go it calls look(move).
    async drag([x1, y1], [x2, y2], { look, modifiers = 0, steps = 8 } = {}) {
      await mouse('mouseMoved', x1, y1);
      await mouse('mousePressed', x1, y1, { buttons: 1, modifiers });
      for (let i = 1; i <= steps; i++) await mouse('mouseMoved', x1 + ((x2 - x1) * i) / steps, y1 + ((y2 - y1) * i) / steps, { buttons: 1, modifiers });
      const seen = await look?.((x, y) => mouse('mouseMoved', x, y, { buttons: 1, modifiers }));
      await mouse('mouseReleased', x2, y2, { modifiers });
      return seen;
    },
    hover: (x, y) => mouse('mouseMoved', x, y),
    key: press,
    // One right after the other, as quick fingers do: none waits until the page has seen the one before, or a busy
    // computer would make long pauses between them.
    keys: (...list) => Promise.all(list.map((k) => press(...[k].flat()))),
    type: (text) => call('Input.insertText', { text }),
    async shot(file) { writeFileSync(file, Buffer.from((await call('Page.captureScreenshot', { format: 'png' })).data, 'base64')); return file; },
    resize: (w, h) => call('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }),
    quit() { call('Browser.close').catch(() => {}); },
  };
}
