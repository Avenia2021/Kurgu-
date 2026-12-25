// Claude for the window: the user's own Claude Code, running unseen, with nothing to use but the
// tool of the window and the search of Claude itself. It stays open between messages, so only the first one waits for its start.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';

export { guideText } from './guides.mjs';

// How to start Claude Code, or null if it is not on this computer.
export function findClaude(env = process.env) {
  const exe = process.platform === 'win32' ? 'claude.exe' : 'claude';
  const dirs = [...(env.PATH ?? env.Path ?? '').split(delimiter).map((d) => d.replace(/^"|"$/g, '')), join(homedir(), '.local', 'bin')];
  const found = dirs.filter(Boolean).map((d) => join(d, exe)).find((f) => existsSync(f));
  if (found) return [found];
  const script = join(env.APPDATA ?? '', 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'cli.js');
  return env.APPDATA && existsSync(script) ? [process.execPath, script] : null;
}

// The plan of the user is what pays. A key or another service in the environment would make it cost
// money, and the settings of a Claude that started us are not meant for this one.
const OURS = /^(CLAUDE_CONFIG_DIR|CLAUDE_CODE_GIT_BASH_PATH)$/i;
// To watch a long film or to finish a video takes longer than the five minutes after which a tool that says nothing is given up,
// and what goes on in the background would be told as if it were done.
const PATIENT = { CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT: '0', CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS: '0' };
// With free code: what a program of its own does in the background would be told after the answer, and kurgu is not to be used from
// its shell (cli.mjs).
const ALONE = (cwd) => ({ CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1', KURGU_WITHIN: cwd });
const FREE = 'Bash,PowerShell,Read,Write,Edit,Glob,Grep';
const cleaned = (env) => Object.fromEntries(Object.entries(env).filter(([k]) => OURS.test(k) || !/^(claude|anthropic)/i.test(k)));

const NONE = /no conversation found/i;
// Its search has Claude end with a list of pages, whatever it was asked for. The page shows no Markdown: what is left of
// the list is one line, with the sites that the answer does not name anyway.
export function inPlain(text) {
  const list = /\n[ \t]*\**(?:Sources|Kaynaklar|Kaynak)\**:\**[ \t]*(?:\n([\s\S]*))?$/i.exec(text);
  if (!list || !(list[1] ?? '').split('\n').every((l) => /^\s*($|[-*•]|\d+\.)/.test(l))) return text;
  const own = text.slice(0, list.index).trimEnd();
  const sites = [...new Set([...(list[1] ?? '').matchAll(/https?:\/\/(?:www\.)?([^/\s)\]>]+)/g)].map((m) => m[1]))].filter((s) => !own.includes(s));
  return sites.length ? `${own}\n\nKaynak: ${sites.join(', ')}` : own;
}

// The others write for a page that shows Markdown. Of a link to a file its name is left, of one to a site the address, too.
export const unmarked = (text) => text
  .replace(/\[([^\][\n]+)\]\(([^()\s]*(?:\([^()\s]*\)[^()\s]*)*|<[^<>\n]*>|[A-Za-z]:[^()\n]*)\)/g, (_, words, to) => (/^https?:/i.test(to) && !words.includes(to) ? `${words} (${to})` : words))
  .replace(/\*\*([^*\n]+)\*\*/g, '$1');

function troubleOf(error, text) {
  if (/authentication|oauth/i.test(error ?? '') || /authenticat|not logged in|please run \/login|oauth/i.test(text)) return 'login';
  if (/rate_limit|billing/i.test(error ?? '') || /\blimit\b.*\b(reached|resets?)\b|hit your .*limit|usage limit/i.test(text)) return 'limit';
  if (/server_error|overloaded/i.test(error ?? '') || /overloaded|API Error: 5\d\d/i.test(text)) return 'server';
  return 'other';
}

// Ends a program and all that it started. failed: when that cannot be done this way.
export const endTree = (pid, failed) => { spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', failed); };

// emit is told { type: 'session', id }, { type: 'text', text } as the answer grows, { type: 'doing',
// args } when it uses the tool of the window (with free code also { tool } for one of its own), { type: 'searching' } and { type: 'found', query, text } when it looks something up, and once for every message { type: 'done', text, trouble, stopped }.
// free: it may write programs in its folder and run them. Claude Code looks at each step before it is done, keeps its file tools in
// that folder, and takes no settings that could loosen this.
// bare: it has nothing to use at all, it only reads and answers.
// brisk: it thinks shorter before each step. Left alone it worked a whole film out in its head for eleven minutes before the first picture.
// trouble is null, 'login', 'limit', 'server', 'missing', 'broken' (it does not start) or 'other'; then
// text says what was said.
// told: whether an answer ever came in the conversation that is gone on with; once one did, emit is told { type: 'told' }.
export function openClaude({ program, url, key, model, session, told = !!session, guide, cwd, env = {}, free = false, bare = false, brisk = false, end: endAll = endTree, emit }) {
  let child = null;
  let turn = null; // the message being answered: { text, pictures, before, said, error, resets, stopping }
  let ended = Promise.resolve();

  function finish(done) {
    if (!turn) return;
    clearTimeout(turn.timer);
    turn = null;
    if (!told && !done.trouble && done.text) { told = true; emit({ type: 'told' }); }
    emit({ type: 'done', text: '', trouble: null, stopped: false, ...done });
  }

  function hear(e) {
    if (typeof e?.type !== 'string') return;
    if (e.type === 'system' && e.subtype === 'init' && e.session_id !== session) { session = e.session_id; emit({ type: 'session', id: session }); }
    if (!turn) return;
    if (e.type === 'stream_event') {
      const { type, content_block: block, delta } = e.event;
      if (type === 'content_block_start' && block.type === 'text') turn.said = '';
      if (type === 'content_block_delta' && delta.type === 'text_delta') { turn.said += delta.text; emit({ type: 'text', text: inPlain(turn.said) }); }
    } else if (e.type === 'rate_limit_event') {
      if (e.rate_limit_info?.status === 'rejected') turn.resets = e.rate_limit_info.resetsAt;
    } else if (e.type === 'assistant') {
      if (e.error) turn.error = e.error;
      for (const c of e.message.content) {
        if (c.type === 'tool_use' && c.name === 'WebSearch') { turn.searches.set(c.id, String(c.input?.query ?? '')); emit({ type: 'searching' }); } else if (c.type === 'tool_use') emit({ type: 'doing', ...(/^mcp__/.test(c.name) ? {} : { tool: c.name }), args: Array.isArray(c.input?.args) ? c.input.args : [] });
      }
    } else if (e.type === 'user' && Array.isArray(e.message?.content)) {
      for (const c of e.message.content) if (c.type === 'tool_result' && turn.searches.has(c.tool_use_id)) emit({ type: 'found', query: turn.searches.get(c.tool_use_id), text: [c.content].flat().map((x) => x?.text ?? x).filter((x) => typeof x === 'string').join('\n') });
    } else if (e.type === 'result') {
      const text = e.result ?? turn.said;
      // The conversation it should go on with is not there any more: once more, without it.
      if (e.is_error && session && NONE.test([text, ...(e.errors ?? [])].join(' '))) { turn.lost = true; child.kill(); return; }
      if (turn.stopping) finish({ text: inPlain(turn.said).trim(), stopped: true });
      else if (e.is_error) finish({ text: text || (e.errors ?? []).join(' '), trouble: troubleOf(turn.error, text), ...(turn.resets ? { resets: turn.resets } : {}) });
      else finish({ text: inPlain(text) });
    }
  }

  function start() {
    const mcp = bare ? { mcpServers: {} } : { mcpServers: { kurgu: { type: 'http', url, headers: { Authorization: `Bearer ${key}` } } } };
    const it = spawn(program[0], [
      ...program.slice(1), '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
      '--tools', bare ? '' : free ? `${FREE},WebSearch` : 'WebSearch', '--strict-mcp-config', '--mcp-config', JSON.stringify(mcp), ...(bare ? [] : ['--allowedTools', 'mcp__kurgu,WebSearch']), '--permission-mode', free ? 'auto' : 'dontAsk',
      '--restricted', '--disable-slash-commands', '--model', model, ...(brisk ? ['--effort', 'medium'] : []), '--system-prompt-file', guide, ...(session ? ['--resume', session] : []),
    ], { cwd, windowsHide: true, env: { ...cleaned(process.env), ...PATIENT, ...(free ? ALONE(cwd) : {}), ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    child = it;
    let [rest, complaint] = ['', ''];
    it.stdout.setEncoding('utf8').on('data', (d) => {
      const lines = (rest + d).split('\n');
      rest = lines.pop();
      for (const l of lines) { let e; try { e = JSON.parse(l); } catch { continue; } if (child === it) hear(e); }
    });
    it.stderr.setEncoding('utf8').on('data', (d) => { complaint = (complaint + d).slice(-2000); });
    it.stdin.on('error', () => {});
    ended = new Promise((over) => {
      const end = (e) => {
        over();
        if (child !== it) return;
        child = null;
        if (!turn) return;
        if (turn.stopping) { finish({ text: turn.said.trim(), stopped: true }); return; }
        if (turn.lost || (session && NONE.test(complaint))) { session = undefined; told = false; turn = { text: turn.text, pictures: turn.pictures, before: turn.before, said: '', searches: new Map() }; send(); return; }
        if (e) { finish({ text: e.message, trouble: e.code === 'ENOENT' ? 'missing' : 'broken' }); return; }
        finish({ text: complaint.trim().split('\n').at(-1) || 'Claude Code ended', trouble: troubleOf(null, complaint) });
      };
      it.on('error', end);
      it.on('close', () => end());
      // What it started may hold on to its end of the line; nobody waits for that.
      it.on('exit', () => setTimeout(end, 2000));
    });
  }

  function send() {
    // A program that Windows cannot run at all is told at once and not later.
    if (!child) try { start(); } catch (e) { queueMicrotask(() => finish({ text: e.message, trouble: 'broken' })); return; }
    child.stdin.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content: [...turn.pictures.map((data) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } })), { type: 'text', text: told ? turn.text : turn.before + turn.text }] } })}\n`);
  }

  // What it had started with free code has to end with it; Windows does not see to that.
  const kill = (it) => {
    // Once it has ended, its number may be that of another program.
    if (!it || it.exitCode !== null || it.signalCode !== null) return;
    if (free && process.platform === 'win32' && it.pid) endAll(it.pid, () => it.kill()); else it.kill();
  };
  return {
    get busy() { return turn !== null; },
    // pictures: JPEGs as base64, which Claude sees before the words.
    // before: what was said before this conversation began; it hears that until an answer has come.
    say(text, pictures = [], before = '') {
      if (turn) throw new Error('Claude is still answering');
      turn = { text, pictures, before, said: '', searches: new Map() };
      if (program) send();
      else queueMicrotask(() => finish({ trouble: 'missing' }));
    },
    stop() {
      if (!turn || turn.stopping) return;
      turn.stopping = true;
      const it = child;
      it?.stdin.write(`${JSON.stringify({ type: 'control_request', request_id: `stop-${Date.now()}`, request: { subtype: 'interrupt' } })}\n`);
      turn.timer = setTimeout(() => kill(it), 3000);
    },
    close() {
      const it = child;
      child = null;
      clearTimeout(turn?.timer);
      turn = null;
      if (!it) return Promise.resolve();
      // What it began with free code would live on if it ended by itself, so it is not told to: it is ended with all of that.
      if (free) kill(it); else it.stdin.end();
      const timer = setTimeout(() => kill(it), 1500);
      return ended.finally(() => clearTimeout(timer));
    },
  };
}
