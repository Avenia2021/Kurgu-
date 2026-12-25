// Gemini for the window: Google's own program "agy", which works with the plan of the user and is spoken to in the Agent Client
// Protocol, one JSON message per line. It stays open between messages, as Claude does, and speaks with kurgu in the same way (claude.mjs).
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { layGate } from '../neon.mjs';
import { endTree, unmarked } from './claude.mjs';
import { HERE, opensAt, troubleOf } from './codex.mjs';
import { isWait } from './tool.mjs';

const ALONE = 'Nobody is there to allow a step that is refused: go on without it, and never end an answer with a request for permission.';
// After a step that was refused it likes to end without a word.
const GO_ON = 'That step was refused: it is not allowed here. Go on with the rest without it, and answer the user.';
const OWN = { run_command: 'PowerShell', write_file: 'Write', edit_file: 'Write', replace_file_content: 'Write', multi_replace_file_content: 'Write' };
const values = (options, id) => (options.find((o) => o.id === id || o.category === id)?.options ?? []).flatMap((o) => o.options ?? o).map((o) => o.value);

// Where it works: without free code beside the guide, in a folder of its own that holds nothing else.
export const placeOf = ({ free, guide, cwd }) => (free ? cwd : join(dirname(guide), 'gemini'));
// So long it waits for a tool at most is 180 s; then it goes on as if nothing had come. kurgu answers before that, see inParts in tool.mjs.
const MOST = 150_000;

// As openClaude: the same words go in and the same events come out.
// It does not ask before it writes a file, so a gate stands before every step (gate.mjs).
export function openGemini({ program, url, key, session, told = !!session, guide, cwd: given, env = {}, free = false, bare = false, most = MOST, end: endAll = endTree, emit }) {
  const cwd = placeOf({ free, guide, cwd: given });
  let line = null; // the program that is open: { child, request, tell, ready, holds }
  let turn = null; // the message being answered: { text, pictures, before, said, last, refused, stopping, timer }
  let ended = Promise.resolve();

  const words = () => unmarked(turn.said.trim() ? turn.said : turn.last).trim();
  function finish(done) {
    if (!turn) return;
    clearTimeout(turn.timer);
    turn = null;
    if (!told && !done.trouble && done.text) { told = true; emit({ type: 'told' }); }
    emit({ type: 'done', text: '', trouble: null, stopped: false, ...done });
  }
  const failed = (text) => {
    const resets = opensAt(text);
    finish({ text, trouble: troubleOf(text), ...(resets ? { resets } : {}) });
  };

  function hear(u) {
    if (u.sessionUpdate === 'agent_message_chunk' && u.content?.type === 'text') { turn.said += u.content.text; emit({ type: 'text', text: unmarked(turn.said) }); }
    // The gate has not held, or is gone.
    if (/^tool_call/.test(u.sessionUpdate) && (!line.holds() || (!free && u.status === 'completed' && OWN[u.name]))) {
      const { child } = line;
      line = null;
      kill(child);
      finish({ text: 'it did something that is not allowed here', trouble: 'loose' });
      return;
    }
    if (u.sessionUpdate !== 'tool_call') return;
    if (turn.said.trim()) turn.last = turn.said;
    turn.said = '';
    if (u.name === 'search_web') emit({ type: 'searching' });
    else if (isOurs(u)) {
      const args = Array.isArray(u.rawInput.Arguments?.args) ? u.rawInput.Arguments.args : [];
      if (!isWait(args)) emit({ type: 'doing', args });
    }
    else if (OWN[u.name]) emit({ type: 'doing', tool: OWN[u.name], args: [] });
  }
  const isOurs = (call) => !bare && call?.name === 'call_mcp_tool' && call.rawInput?.ServerName === 'kurgu' && call.rawInput.ToolName === 'kurgu';

  const begun = (start) => spawn(start[0], [...start.slice(1), 'acp', '--sandbox', '--include-default-customizations=false', '--disable-telemetry'], {
    cwd, windowsHide: true, env: { ...layGate.env(process.env, cwd), ...(free ? { KURGU_WITHIN: cwd } : {}), ...env }, stdio: ['pipe', 'pipe', 'pipe'],
  });
  function open(start) {
    const lift = layGate(cwd, free ? 'free' : 'shut');
    let child;
    try { child = begun(start); } catch (e) { lift(); throw e; }
    const waiting = new Map();
    let [count, rest, complaint] = [0, '', ''];
    const tell = (m) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
    const it = { child, tell, holds: lift.holds, request: (method, params) => new Promise((ok, no) => { waiting.set(++count, { ok, no }); tell({ id: count, method, params }); }) };
    line = it;
    const got = (m) => {
      if (m.method === 'session/update') { if (turn && m.params?.update) hear(m.params.update); return; }
      if (m.method === 'session/request_permission') {
        const ours = isOurs(m.params?.toolCall);
        if (turn && !ours) turn.refused = true;
        const o = m.params?.options?.find((x) => x.kind === (ours ? 'allow_once' : 'reject_once'));
        tell({ id: m.id, result: { outcome: o ? { outcome: 'selected', optionId: o.optionId } : { outcome: 'cancelled' } } });
        return;
      }
      if (m.method) { if (m.id !== undefined) tell({ id: m.id, error: { code: -32601, message: 'not offered here' } }); return; }
      const w = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.error) w?.no(new Error([m.error.message, m.error.data && JSON.stringify(m.error.data)].filter(Boolean).join(' '))); else w?.ok(m.result ?? {});
    };
    child.stdout.setEncoding('utf8').on('data', (d) => {
      const lines = (rest + d).split('\n');
      rest = lines.pop();
      for (const l of lines) { let m; try { m = JSON.parse(l); } catch { continue; } if (m && line === it) got(m); }
    });
    child.stderr.setEncoding('utf8').on('data', (d) => { complaint = (complaint + d).slice(-2000); });
    child.stdin.on('error', () => {});
    ended = new Promise((over) => {
      const end = (e) => {
        lift();
        over();
        if (line !== it) return;
        line = null;
        if (!turn) return;
        if (turn.stopping) finish({ text: words(), stopped: true });
        else if (e) finish({ text: e.message, trouble: e.code === 'ENOENT' ? 'missing' : 'broken' });
        else failed(complaint.trim().split('\n').at(-1) || 'it ended without a word');
      };
      child.on('error', end);
      child.on('close', () => end());
      // What it started may hold on to its end of the line; nobody waits for that.
      child.on('exit', () => setTimeout(end, 2000));
    });
    it.ready = begin(it);
    return it;
  }

  async function begin({ request }) {
    await request('initialize', { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'kurgu', title: 'Kurgu', version: '1' } });
    const place = {
      cwd, mcpServers: bare ? [] : [{ type: 'http', name: 'kurgu', url, headers: [{ name: 'Authorization', value: `Bearer ${key}` }, { name: 'Kurgu-Most', value: String(most) }] }],
      _meta: { antigravity: { systemPrompt: { append: `${readFileSync(guide, 'utf8').trim()}\n\n${HERE}\n\n${ALONE}` } } },
    };
    let now = null;
    // The talk it should go on with is not there any more: a new one.
    if (session) now = await request('session/resume', { sessionId: session, ...place }).catch((e) => { if (['login', 'limit', 'server'].includes(troubleOf(e.message))) throw e; return null; });
    if (!now) { now = await request('session/new', place); session = now.sessionId; told = false; emit({ type: 'session', id: session }); }
    const set = (configId, value) => request('session/set_config_option', { sessionId: session, configId, value });
    const model = values(now.configOptions ?? [], 'model').find((v) => /neon/i.test(v) && !/orchestrator/i.test(v));
    if (model) await set('model', model);
    await set('mode', free ? 'auto' : 'default');
  }

  async function answer() {
    const mine = turn;
    const it = line;
    const ask = (prompt) => it.request('session/prompt', { sessionId: session, prompt });
    try {
      await it.ready;
      if (turn !== mine || mine.stopping) { finish({ stopped: true }); return; }
      let { stopReason } = await ask([...mine.pictures.map((data) => ({ type: 'image', mimeType: 'image/jpeg', data })), { type: 'text', text: told ? mine.text : mine.before + mine.text }]);
      if (turn === mine && mine.refused && !mine.said.trim() && !mine.stopping) ({ stopReason } = await ask([{ type: 'text', text: GO_ON }]));
      if (turn !== mine) return;
      if (mine.stopping || stopReason === 'cancelled') finish({ text: words(), stopped: true });
      else if (stopReason === 'refusal' && !words()) finish({ text: 'Gemini does not want to answer this', trouble: 'refused' });
      else finish({ text: words() });
    } catch (e) {
      // One that could not even begin is not kept.
      if (line === it && turn === mine && !mine.said) { line = null; kill(it.child); }
      if (turn === mine) failed(e.message);
    }
  }

  const kill = (it) => {
    if (!it || it.exitCode !== null || it.signalCode !== null) return;
    if (process.platform === 'win32' && it.pid) endAll(it.pid, () => it.kill()); else it.kill();
  };
  return {
    get busy() { return turn !== null; },
    say(text, pictures = [], before = '') {
      if (turn) throw new Error('it is still answering');
      turn = { text, pictures, before, said: '', last: '' };
      const start = typeof program === 'function' ? program() : program;
      if (!start) { queueMicrotask(() => finish({ trouble: 'missing' })); return; }
      // A program that Windows cannot run at all is told at once and not later.
      try { if (!line) open(start); } catch (e) { queueMicrotask(() => finish({ text: e.message, trouble: 'broken' })); return; }
      answer();
    },
    stop() {
      if (!turn || turn.stopping) return;
      turn.stopping = true;
      const it = line;
      if (session) it?.tell({ method: 'session/cancel', params: { sessionId: session } });
      turn.timer = setTimeout(() => kill(it?.child), 3000);
    },
    close() {
      const it = line;
      line = null;
      clearTimeout(turn?.timer);
      turn = null;
      if (!it) return Promise.resolve();
      // What it began with free code would live on if it ended by itself, so it is not told to: it is ended with all of that.
      if (free) kill(it.child); else it.child.stdin.end();
      const timer = setTimeout(() => kill(it.child), 1500);
      return ended.finally(() => clearTimeout(timer));
    },
  };
}
