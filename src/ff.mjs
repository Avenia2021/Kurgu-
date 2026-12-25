// Every ffmpeg and ffprobe call goes through here: arguments as a list, never a shell.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fail, UserError } from './errors.mjs';

const TOOL = { ffmpeg: process.env.KURGU_FFMPEG || 'ffmpeg', ffprobe: process.env.KURGU_FFPROBE || 'ffprobe' };

const running = new Set();
process.on('exit', () => { for (const child of running) child.kill(); });
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
  try { process.on(s, () => process.exit(130)); } catch { /* not on this system */ }
}

// onOut is told what a program prints as it comes; with keep: false nothing of it is held on to.
export function run(tool, args, { cwd, onOut, keep = true } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(TOOL[tool], args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    running.add(child);
    const out = [];
    let err = '';
    let broken = null;
    child.stdout.on('data', (d) => {
      if (broken) return;
      if (keep) out.push(d);
      try { onOut?.(d); } catch (e) { broken = e; child.kill(); }
    });
    child.stderr.on('data', (d) => { err = (err + d).slice(-200_000); });
    child.on('error', (e) => {
      running.delete(child);
      reject(e.code === 'ENOENT' && (!cwd || existsSync(cwd)) ? notFound(tool) : e);
    });
    child.on('close', (code) => {
      running.delete(child);
      if (broken) reject(broken); else resolve({ code, stdout: Buffer.concat(out), stderr: err });
    });
  });
}
const notFound = (tool) => new UserError(`${tool} was not found; install it (Windows: winget install Gyan.FFmpeg) or set KURGU_${tool.toUpperCase()}`);

// ffmpeg prints a cascade of follow-up errors; the first lines name the cause.
function reason(stderr) {
  const lines = stderr.split(/\r?\n/).map((l) => l.replace(/^\[[^\]]*\]\s*/, '').trim())
    .filter((l) => l && !/^(Conversion failed|Error while (processing|filtering)|Terminating thread|Task finished|Last message repeated)/.test(l));
  return lines.slice(0, 2).join(' | ').slice(0, 400) || 'no reason given';
}

// Has ffmpeg tell how far it is, a few times a second, by one of the numbers it prints: "frame", or
// "out_time_us", which is microseconds.
export const TOLD = ['-progress', 'pipe:1', '-nostats', '-stats_period', '0.25'];
export const follow = (key, tell) => tell && ((d) => {
  const last = [...String(d).matchAll(new RegExp(`^${key}=\\s*(\\d+)`, 'gm'))].at(-1);
  if (last) tell(Number(last[1]));
});

// Windows takes no more than 32767 letters in one command. Filters that are long go into a file, which
// ffmpeg reads when there is a slash before the name of the option.
const LONG = 4000;
let files = 0;
function written(args, cwd) {
  const made = [];
  const short = args.flatMap((a, i) => {
    if (!cwd || !['-vf', '-filter_complex'].includes(a) || args[i + 1].length < LONG) return [made.at(-1)?.from === i - 1 ? made.at(-1).name : a];
    made.push({ from: i, name: `filters.${process.pid}.${++files}.txt` });
    writeFileSync(join(cwd, made.at(-1).name), args[i + 1]);
    return [`-/${a.slice(1)}`];
  });
  return { args: short, clean: () => { for (const { name } of made) rmSync(join(cwd, name), { force: true }); } };
}

export async function ffmpeg(args, { cwd, what = 'ffmpeg', level = 'error', onOut, keep } = {}) {
  const short = written(args, cwd);
  let r;
  try { r = await run('ffmpeg', ['-hide_banner', '-nostdin', '-y', '-loglevel', level, ...short.args], { cwd, onOut, keep }); } finally { short.clean(); }
  if (process.env.KURGU_DEBUG) process.stderr.write(`ffmpeg ${args.join(' ')}\n`);
  if (r.code !== 0) fail(`${what} failed: ${reason(r.stderr)}`);
  return r;
}

// For a small question that has to be answered in the middle of an edit.
export function ffmpegNow(args, { cwd, what = 'ffmpeg' } = {}) {
  const short = written(args, cwd);
  let r;
  try { r = spawnSync(TOOL.ffmpeg, ['-hide_banner', '-nostdin', '-loglevel', 'error', ...short.args], { cwd, windowsHide: true, maxBuffer: 1 << 28 }); } finally { short.clean(); }
  if (r.error) throw r.error.code === 'ENOENT' ? notFound('ffmpeg') : r.error;
  if (r.status !== 0) fail(`${what} failed: ${reason(r.stderr.toString())}`);
  return r.stdout;
}

// Runs an encode and returns how many frames it wrote. onFrame is told how many there are so far.
export async function encode(args, { onFrame, ...opts } = {}) {
  const { stdout } = await ffmpeg([...TOLD, ...args], { ...opts, onOut: follow('frame', onFrame) });
  return Number([...stdout.toString().matchAll(/^frame=\s*(\d+)/gm)].at(-1)?.[1] ?? 0);
}

// Hands over raw pictures one after the other, each of so many bytes. They are not kept, and each() must not
// hold on to what it gets: the next one is written into the same place.
export async function readFrames(args, { size, each, ...opts }) {
  const frame = Buffer.allocUnsafe(size);
  let n = 0;
  await ffmpeg([...args, '-f', 'rawvideo', '-'], { ...opts, keep: false, onOut: (d) => {
    for (let i = 0; i < d.length;) {
      const got = d.copy(frame, n, i, Math.min(d.length, i + size - n));
      i += got;
      n += got;
      if (n === size) { n = 0; each(frame); }
    }
  } });
}

// One ffmpeg hands over raw pictures of so many bytes each, each() makes another picture out of every one, and a second ffmpeg
// takes these. Neither runs ahead of the other. Returns how many there were.
export async function through(from, to, { size, each, cwd, what }) {
  const files = [written(from, cwd), written(to, cwd)];
  const head = ['-hide_banner', '-nostdin', '-y', '-loglevel', 'error'];
  const start = (args, stdio) => {
    const child = spawn(TOOL.ffmpeg, args, { cwd, windowsHide: true, stdio });
    running.add(child);
    const it = { child, err: '' };
    child.stderr.on('data', (d) => { it.err = (it.err + d).slice(-200_000); });
    it.ended = new Promise((resolve) => {
      child.on('error', (e) => { running.delete(child); resolve(e.code === 'ENOENT' && (!cwd || existsSync(cwd)) ? notFound('ffmpeg') : e); });
      child.on('close', (code) => { running.delete(child); resolve(code ? new UserError(`${what} failed: ${reason(it.err)}`) : null); });
    });
    return it;
  };
  const reader = start([...head, ...files[0].args, '-f', 'rawvideo', '-'], ['ignore', 'pipe', 'pipe']);
  const writer = start([...head, ...files[1].args], ['pipe', 'ignore', 'pipe']);
  let shut = false; // the one that takes them has gone; why, it says itself
  writer.child.stdin.on('error', () => { shut = true; });
  writer.child.stdin.on('close', () => { shut = true; });
  const frame = Buffer.allocUnsafe(size);
  let [n, count] = [0, 0];
  let broken = null;
  try {
    for await (const d of reader.child.stdout) {
      for (let i = 0; i < d.length && !shut;) {
        const got = d.copy(frame, n, i, Math.min(d.length, i + size - n));
        i += got;
        n += got;
        if (n < size) continue;
        n = 0;
        // What is given to a stream must stay as it is until it is taken, so it gets a copy.
        const made = Buffer.from(await each(frame, count++));
        if (!shut && !writer.child.stdin.write(made)) await new Promise((r) => { const go = () => { writer.child.stdin.off('drain', go); writer.child.stdin.off('close', go); r(); }; writer.child.stdin.on('drain', go); writer.child.stdin.on('close', go); });
      }
      if (shut) break;
    }
  } catch (e) { broken = e; }
  if (broken || shut) reader.child.kill();
  if (broken) writer.child.kill(); else writer.child.stdin.end();
  const [a, b] = await Promise.all([reader.ended, writer.ended]);
  for (const f of files) f.clean();
  if (broken) throw broken;
  if (b) throw b;
  if (a) throw a;
  return count;
}

export async function ffprobeJson(file, args) {
  const r = await run('ffprobe', ['-v', 'error', '-print_format', 'json', ...args, file]);
  if (r.code !== 0) fail(`cannot read ${basename(file)}: ${reason(r.stderr).replace(`${file}: `, '')}`);
  return JSON.parse(r.stdout);
}

// So many single pictures are read by one ffmpeg: to start it takes longer than to read a few more.
export const AT_ONCE = 24;
export const bundles = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, (i + 1) * n));

// Runs jobs with at most n at a time; the first failure stops new ones from starting.
export async function pool(n, jobs) {
  const results = [];
  let next = 0;
  let failed = false;
  await Promise.all(Array.from({ length: Math.min(n, jobs.length) }, async () => {
    while (!failed && next < jobs.length) {
      const i = next++;
      try { results[i] = await jobs[i](); } catch (e) { failed = true; throw e; }
    }
  }));
  return results;
}

// An ffmpeg that takes raw pictures as they are made. write() is done when it can take the next one, end() when the file is there.
export function feed(args, { cwd, what }) {
  const file = written(args, cwd);
  const child = spawn(TOOL.ffmpeg, ['-hide_banner', '-nostdin', '-y', '-loglevel', 'error', ...file.args], { cwd, windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
  running.add(child);
  let err = '';
  child.stderr.on('data', (d) => { err = (err + d).slice(-200_000); });
  const ended = new Promise((done) => {
    child.on('error', (e) => { running.delete(child); done(e.code === 'ENOENT' && (!cwd || existsSync(cwd)) ? notFound('ffmpeg') : e); });
    child.on('close', (code) => { running.delete(child); file.clean(); done(code ? new UserError(`${what} failed: ${reason(err)}`) : null); });
  });
  child.stdin.on('error', () => {}); // why it went, it says itself
  const check = async () => { const e = await ended; if (e) throw e; };
  return {
    async write(data) {
      if (child.stdin.destroyed || !child.stdin.writable) { await check(); fail(`${what} ended too early`); }
      if (child.stdin.write(data)) return;
      await new Promise((go) => { const on = () => { child.stdin.off('drain', on); child.stdin.off('close', on); go(); }; child.stdin.on('drain', on); child.stdin.on('close', on); });
    },
    async end() { child.stdin.end(); await check(); },
    async stop() { child.kill(); await ended; },
  };
}
