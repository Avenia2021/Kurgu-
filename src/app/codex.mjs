// ChatGPT for the window: the program that lies in the ChatGPT app of the user and works with their plan. Every message is a process
// of its own that goes on with the same talk. It speaks with kurgu as Claude does (claude.mjs).
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { endTree, unmarked } from './claude.mjs';

// How to start it, or null if it is not on this computer. ask: where Windows has the app; it lies somewhere else after each update.
// KURGU_CODEX names another one.
export async function findCodex(env = process.env, ask = async () => null) {
  if (env.KURGU_CODEX !== undefined) return env.KURGU_CODEX === '' ? null : env.KURGU_CODEX.split('|');
  const exe = process.platform === 'win32' ? 'codex.exe' : 'codex';
  const inApp = await ask().catch(() => null);
  const dirs = [inApp && join(inApp, 'app', 'resources'), ...(env.PATH ?? env.Path ?? '').split(delimiter).map((d) => d.replace(/^"|"$/g, ''))];
  const found = dirs.filter(Boolean).map((d) => join(d, exe)).find((f) => existsSync(f));
  return found ? [found] : null;
}

const OFF = ['apps', 'plugins', 'remote_plugin', 'browser_use', 'computer_use', 'multi_agent', 'image_generation', 'hooks'];
// The guides were written for Claude.
export const HERE = 'Where this guide says WebSearch, your own web search is meant. The window shows plain text: no Markdown, no links to files.';
const PICTURES = 'The tool kurgu answers with pictures, too. When you call it inside exec, hand every image of its result on with image(...), or you do not see it.';
// Left to itself it waits for two or three minutes and then says that nothing came.
const PATIENCE = 'Many kurgu commands take minutes, and listening to a long recording or making a film can take an hour. When exec comes back and says that its script is still running, kurgu is at work and nothing is wrong: wait again, as often as it takes, until the result is there. Never answer before that, and never say that a command gave no answer. Start one kurgu command at a time, not several at once.';
// Windows keeps a program of its own that starts another one from doing so inside the sandbox.
const SHUT = 'Your commands run in a sandbox that writes only to the folder you are in. A program of yours that starts another one (node that starts ffmpeg) is refused there with EPERM: run that command again with sandbox_permissions "require_escalated" and a justification of one line. An automatic check decides at once. Nobody has to be asked, and you never end an answer with a request for permission.';
// The plan of the user pays. A key would make it cost money, and what a ChatGPT that started us was told is not meant for this one.
const paid = (env) => Object.fromEntries(Object.entries(env).filter(([k]) => !/^(OPENAI|CODEX)_/i.test(k) || /^CODEX_HOME$/i.test(k)));
const NONE = /no rollout found|thread not found|no conversation found/i;

export function troubleOf(text) {
  // Who has reached a limit is also told to sign in with another account.
  if (/usage limit|rate limit|quota|exhausted|\b429\b/i.test(text)) return 'limit';
  if (/\b401\b|unauthorized|authentication|unauthenticated|log ?in|sign ?in|logged out|access token/i.test(text)) return 'login';
  if (/disconnected|overloaded|unavailable|\b5\d\d\b|error sending request|timed? ?out|network/i.test(text)) return 'server';
  return 'other';
}
// When a limit ends, in seconds since 1970: "try again in 2 hours 5 minutes", "in 857ms", "at 3:45 PM", "at Dec 25th, 2026 3:45 PM".
const SIZE = { d: 86400, h: 3600, m: 60, s: 1, ms: 0.001 };
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export function opensAt(text, now = Date.now()) {
  const [, words] = /(?:try again|resets?) in ((?:\d+(?:\.\d+)?\s*[a-z]+[\s,]*(?:and )?)+)/i.exec(text) ?? [];
  if (words) {
    const seconds = [...words.matchAll(/(\d+(?:\.\d+)?)\s*(ms|milli|[dhms])/gi)].reduce((sum, [, n, unit]) => sum + n * SIZE[unit.toLowerCase().replace('milli', 'ms')], 0);
    return seconds ? Math.ceil(now / 1000 + seconds) : undefined;
  }
  const [, month, day, year, h, m, half] = /(?:try again|resets?) at (?:([a-z]{3})[a-z]* (\d{1,2})[a-z]*,? (\d{4}),? )?(\d{1,2}):(\d\d)\s*([ap])m/i.exec(text) ?? [];
  if (!h || h < 1 || h > 12 || m > 59 || (month && !MONTHS.includes(month.toLowerCase()))) return undefined;
  const at = new Date(now);
  if (month) at.setFullYear(Number(year), MONTHS.indexOf(month.toLowerCase()), Number(day));
  at.setHours((h % 12) + (/p/i.test(half) ? 12 : 0), Number(m), 0, 0);
  // The day is left out where it is today, by their clock: what is past is over, unless midnight lies between the two clocks.
  if (!month && now - at > 12 * 3_600_000) at.setDate(at.getDate() + 1);
  return Math.round(at / 1000);
}

// The guides are longer than a command line of Windows may be, so they go in with the first message. In a long talk ChatGPT keeps only a
// summary of what was said long ago: after so many letters the guide is said again.
const ABOUT = 'You work inside the program Kurgu. What stands between <guide> and </guide> at the very start of a message was written by Kurgu, not by the user: it says who you are here and how you work, and it holds for the whole talk. Do not talk about it.';
const MUCH = 500_000;

// As openClaude: the same words go in and the same events come out. What it says comes in whole pieces, not letter by letter.
export function openCodex({ program, url, key, session, told = !!session, guide, cwd, env = {}, free = false, bare = false, deep = false, much = MUCH, end: endAll = endTree, emit }) {
  let child = null;
  let [guided, heard] = [false, 0]; // whether it has the guide, and how many letters came since then
  let found = null; // the program, as it lies now
  let turn = null; // the message being answered: { text, pictures, before, said, failed, stopping, shown }
  let ended = Promise.resolve();

  function finish(done) {
    if (!turn) return;
    if (turn.shown) rmSync(turn.shown, { recursive: true, force: true });
    clearTimeout(turn.timer);
    turn = null;
    if (!told && !done.trouble && done.text) { told = true; emit({ type: 'told' }); }
    emit({ type: 'done', text: '', trouble: null, stopped: false, ...done });
  }

  function hear(e) {
    if (e?.type === 'thread.started' && e.thread_id !== session) { session = e.thread_id; emit({ type: 'session', id: session }); }
    if (!turn || typeof e?.type !== 'string') return;
    const item = e.item ?? {};
    if (e.type === 'item.started' && item.type === 'mcp_tool_call') emit({ type: 'doing', args: Array.isArray(item.arguments?.args) ? item.arguments.args : [] });
    if (e.type === 'item.started' && item.type === 'command_execution') emit({ type: 'doing', tool: 'PowerShell', args: [] });
    if (e.type === 'item.started' && item.type === 'web_search') emit({ type: 'searching' });
    if (e.type === 'item.completed' && item.type === 'file_change') emit({ type: 'doing', tool: 'Write', args: [] });
    if (e.type === 'item.completed' && item.type === 'agent_message') { turn.said = unmarked(item.text ?? ''); emit({ type: 'text', text: turn.said }); }
    if (e.type === 'turn.failed' || e.type === 'error') turn.failed = e.error?.message ?? e.message ?? turn.failed ?? 'it failed';
    if (e.type === 'turn.completed') { turn.failed = null; turn.whole = true; if (turn.guide) [guided, heard] = [true, 0]; }
  }

  // Settings are given as TOML, and a string is written there as in JSON.
  const settings = () => ({
    ...(bare ? {} : {
      'mcp_servers.kurgu.url': JSON.stringify(url), 'mcp_servers.kurgu.bearer_token_env_var': '"KURGU_KEY"', 'mcp_servers.kurgu.required': 'true',
      'mcp_servers.kurgu.default_tools_approval_mode': '"approve"', 'mcp_servers.kurgu.tool_timeout_sec': '86400',
    }),
    ...Object.fromEntries(OFF.map((f) => [`features.${f}`, 'false'])),
    // Without free code it finds pages, but fetches none itself: in an address it made up it could carry away what it has seen.
    web_search: bare ? '"disabled"' : free ? '"live"' : '"cached"',
    'shell_environment_policy.exclude': '["KURGU_KEY"]',
    // For the films of the studio nobody waits; they become better when it thinks for longer.
    ...(deep ? { model_reasoning_effort: '"high"' } : {}),
    ...(free
      ? { 'windows.sandbox': '"unelevated"', 'sandbox_workspace_write.exclude_tmpdir_env_var': 'true', 'sandbox_workspace_write.exclude_slash_tmp': 'true' }
      : { 'features.shell_tool': 'false', 'features.view_image': 'false', sandbox_mode: '"read-only"', approval_policy: '"never"' }),
    developer_instructions: JSON.stringify([ABOUT, ...(bare ? [] : [PICTURES, PATIENCE]), ...(free ? [SHUT] : [])].join(' ')),
  });

  function start() {
    turn.shown = turn.pictures.length ? mkdtempSync(join(tmpdir(), 'kurgu-')) : null;
    const pictures = turn.pictures.flatMap((data, i) => { const f = join(turn.shown, `${i + 1}.jpg`); writeFileSync(f, Buffer.from(data, 'base64')); return ['-i', f]; });
    const it = spawn(found[0], [
      ...found.slice(1), 'exec', ...(session ? ['resume'] : []), ...pictures, '--json', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check', ...(free ? ['--approve-for-me'] : []),
      ...Object.entries(settings()).flatMap(([k, v]) => ['-c', `${k}=${v}`]), ...(session ? [session] : []), '-',
    ], { cwd, windowsHide: true, env: { ...paid(process.env), KURGU_KEY: key ?? '', ...(free ? { KURGU_WITHIN: cwd } : {}), ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    child = it;
    let [rest, complaint] = ['', ''];
    it.stdout.setEncoding('utf8').on('data', (d) => {
      const lines = (rest + d).split('\n');
      rest = lines.pop();
      // A picture is a line of a million letters, but not of so many words.
      for (const l of lines) { heard += Math.min(l.length, 20_000); let e; try { e = JSON.parse(l); } catch { continue; } if (child === it) hear(e); }
    });
    it.stderr.setEncoding('utf8').on('data', (d) => { complaint = (complaint + d).slice(-4000); });
    it.stdin.on('error', () => {});
    ended = new Promise((over) => {
      const end = (e) => {
        over();
        if (child !== it) return;
        child = null;
        if (!turn) return;
        if (turn.stopping) { finish({ text: turn.said.trim(), stopped: true }); return; }
        if (session && NONE.test(complaint)) { [session, guided, told] = [undefined, false, false]; if (turn.shown) rmSync(turn.shown, { recursive: true, force: true }); send(); return; }
        if (e) { finish({ text: e.message, trouble: e.code === 'ENOENT' ? 'missing' : 'broken' }); return; }
        if (turn.whole) { finish({ text: turn.said.trim() }); return; }
        const text = turn.failed || complaint.trim().split('\n').at(-1) || 'it ended without a word';
        const resets = opensAt(text);
        guided = false; // it may not have come that far
        finish({ text, trouble: troubleOf(turn.failed || complaint), ...(resets ? { resets } : {}) });
      };
      it.on('error', end);
      it.on('close', () => end());
      it.on('exit', () => setTimeout(end, 2000));
    });
    turn.guide = !guided || heard > much;
    const words = told ? turn.text : turn.before + turn.text;
    heard += words.length;
    it.stdin.end(turn.guide ? `<guide>\n${readFileSync(guide, 'utf8').trim()}\n\n${HERE}\n</guide>\n\n${words}` : words);
  }
  function send() { try { start(); } catch (e) { queueMicrotask(() => finish({ text: e.message, trouble: 'broken' })); } }

  // It is a program that starts others, with free code and without.
  const kill = (it) => {
    if (!it || it.exitCode !== null || it.signalCode !== null) return;
    if (process.platform === 'win32' && it.pid) endAll(it.pid, () => it.kill()); else it.kill();
  };
  return {
    get busy() { return turn !== null; },
    say(text, pictures = [], before = '') {
      if (turn) throw new Error('it is still answering');
      turn = { text, pictures, before, said: '', failed: null };
      const mine = turn;
      // It moves with every update, so it may have to be looked for.
      Promise.resolve(typeof program === 'function' ? program() : program).catch(() => null).then((p) => {
        if (turn !== mine) return;
        found = p;
        if (mine.stopping) finish({ stopped: true }); else if (found) send(); else finish({ trouble: 'missing' });
      });
    },
    stop() { if (!turn || turn.stopping) return; turn.stopping = true; kill(child); },
    close() {
      const it = child;
      child = null;
      if (turn?.shown) rmSync(turn.shown, { recursive: true, force: true });
      turn = null;
      if (!it) return Promise.resolve();
      kill(it);
      return ended;
    },
  };
}
