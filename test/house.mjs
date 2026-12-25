// A running app without its window, for tests.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openHouse } from '../src/app/house.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { tempDir } from './helpers.mjs';

export const STAND_IN = [process.execPath, fileURLToPath(new URL('./stand-in-claude.mjs', import.meta.url))];

// A folder with a project in it, open in an app without a window.
export const open = (files, work, { options, before = async () => {} } = {}) => async () => {
  const dir = tempDir(files);
  await before(dir);
  const app = await startHouse(options);
  const w = app.watch();
  try {
    assert.equal((await app.post('open', { dir })).status, 200);
    await w.until((s) => s.house.open === dir);
    await work({ ...app, dir, w, state: w.state, until: w.until });
  } finally { w.stop(); await app.house.close(); }
};
export const readIn = (...names) => async (dir) => { for (const n of names) await ingestFile(dir, join(dir, n)); };
// What the stand-in noted down.
export const notes = (log) => readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l));

// env: for the stand-in.
export async function startHouse({ env = {}, home = tempDir(), ...options } = {}) {
  mkdirSync(join(home, 'log'), { recursive: true });
  const log = join(home, 'log', 'claude.jsonl');
  const asked = [];
  const windows = {
    pickFolder: async () => { asked.push(['pick']); return null; }, pickFiles: async () => [], openLogin: async () => { asked.push(['login']); },
    play: async (file) => { asked.push(['play', file]); }, reveal: async (file) => { asked.push(['reveal', file]); },
    recycle: async (files) => files.map((file) => { asked.push(['recycle', file]); rmSync(file); return 'yes'; }),
    // The lock of Windows, the desktop, and what it tells while no window is open.
    seal: async (b) => Buffer.from(b.map((x) => x ^ 90)), unseal: async (b) => Buffer.from(b.map((x) => x ^ 90)), desktop: async () => join(home, 'Masaüstü'),
    openPage: (url) => { asked.push(['openPage', url]); },
    notify: async (text) => { asked.push(['notify', text]); }, startsItself: async () => asked.findLast(([what]) => what === 'startWithWindows')?.[1] ?? false, startWithWindows: async (on) => { asked.push(['startWithWindows', on]); }, ...options.windows,
  };
  const house = await openHouse({ home, ...options, claude: { program: STAND_IN, ...options.claude, env: { STAND_IN_LOG: log, ...env } }, windows });
  let cookie;
  const enter = async () => {
    const res = await fetch(house.door(), { redirect: 'manual' });
    cookie = res.headers.get('set-cookie').split(';')[0];
    return res;
  };
  await enter();
  const get = (path, headers = {}) => fetch(house.origin + path, { headers: { cookie, ...headers } });
  const post = async (name, body = {}, headers = {}) => {
    const res = await fetch(`${house.origin}/api/${name}`, { method: 'POST', body: JSON.stringify(body), headers: { cookie, origin: house.origin, 'content-type': 'application/json', ...headers } });
    return { status: res.status, body: res.status === 405 || res.status === 403 ? null : await res.json() };
  };
  // The same for what answers with a picture.
  const ask = async (name, body) => {
    const res = await fetch(`${house.origin}/api/${name}`, { method: 'POST', body: JSON.stringify(body), headers: { cookie, origin: house.origin, 'content-type': 'application/json' } });
    const type = res.headers.get('content-type');
    if (type === 'application/json') return { status: res.status, type, body: await res.json() };
    return { status: res.status, type, head: JSON.parse(res.headers.get('x-picture')), data: Buffer.from(await res.arrayBuffer()) };
  };

  // What the window would know: every part as it was last told.
  function watchIt() {
    const state = {};
    const history = [];
    const stop = new AbortController();
    const waits = new Set();
    (async () => {
      const res = await fetch(`${house.origin}/api/events`, { headers: { cookie }, signal: stop.signal });
      let rest = '';
      for await (const part of res.body.pipeThrough(new TextDecoderStream())) {
        const messages = (rest + part).split('\n\n');
        rest = messages.pop();
        for (const m of messages.filter((x) => x.startsWith('data: '))) {
          const { part: name, value } = JSON.parse(m.slice(6));
          history.push({ part: name, value });
          if (name === 'all') { for (const k of Object.keys(state)) delete state[k]; Object.assign(state, value); } else state[name] = value ?? true;
          for (const w of [...waits]) w();
        }
      }
      state.ended = true;
      for (const w of [...waits]) w();
    })().catch(() => { state.ended = true; });
    // Long enough for a computer that somebody works at meanwhile.
    const until = (check, ms = 90_000) => new Promise((done, refuse) => {
      const look = () => { let r; try { r = check(state); } catch { r = false; } if (r) { waits.delete(look); clearTimeout(timer); done(r); } };
      const timer = setTimeout(() => { waits.delete(look); refuse(new Error(`waited in vain for ${check}; ${JSON.stringify({ ...state, board: state.board && { ...state.board, sources: undefined } }).slice(0, 900)}`)); }, ms);
      waits.add(look);
      look();
    });
    return { state, history, until, stop: () => stop.abort() };
  }
  return { house, home, log, asked, enter, get, post, ask, watch: watchIt, cookie: () => cookie };
}
