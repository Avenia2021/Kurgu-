// Gemini Neon, a model that can watch a video and hear its sound. It is reached through Google's own
// program, "agy", which works with the plan of the user and is spoken to in the Agent Client Protocol:
// one JSON message per line. It gets one question with the media in it, and nothing else: no files, no
// commands, no tools, and an empty folder to stand in.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fail } from './errors.mjs';
import { checkLength } from './inside.mjs';
import { writeAtomic } from './project.mjs';

// How much one message can carry, in bytes. The program takes 20 MiB for each file.
export const CARRIES = 19 * 1024 * 1024;

// How to start it, or null if it is not on this computer. KURGU_AGY names another one.
export function findAgy(env = process.env) {
  if (env.KURGU_AGY !== undefined) return env.KURGU_AGY === '' ? null : /\.m?js$/i.test(env.KURGU_AGY) ? [process.execPath, env.KURGU_AGY] : [env.KURGU_AGY];
  const exe = process.platform === 'win32' ? 'agy.exe' : 'agy';
  const own = process.platform === 'win32' ? join(env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'agy', 'bin') : join(homedir(), '.local', 'bin');
  const dirs = [own, ...(env.PATH ?? env.Path ?? '').split(delimiter).map((d) => d.replace(/^"|"$/g, ''))];
  const found = dirs.filter(Boolean).map((d) => join(d, exe)).find((f) => existsSync(f));
  return found ? [found] : null;
}

// Lays the gate before every step (gate.mjs) into the folder the program is to stand in, and gives back what takes it away again. That
// happens only in a folder of the user, which way "free" is for: a step for which there is no gate would be done. Its holds() says
// whether it is still as it was laid: with free code the program has a shell, and with that it could change it.
const NAMED = process.platform === 'win32' ? '"%KURGU_GATE%"' : '"$KURGU_GATE"';
const laid = new Map(); // how many work behind the gate of a folder
export function layGate(dir, way) {
  const at = join(dir, '.agents');
  // In a longer one Windows starts no program, and so no gate.
  if (at.length > 245) checkLength(at);
  mkdirSync(at, { recursive: true });
  // One that takes too long counts as a yes as well, and a busy computer can take long.
  const ask = { matcher: '*', hooks: [{ type: 'command', command: `node ${NAMED} ${way}`, timeout: 600 }] };
  // A gate that does not come up counts as a yes. What writes and runs is refused by the shell alone, too.
  const no = { matcher: 'write_file|edit_file|replace_file_content|multi_replace_file_content|run_command', hooks: [{ type: 'command', command: 'echo {"decision":"deny","reason":"not allowed here: use the tool kurgu"}', timeout: 600 }] };
  const file = join(at, 'hooks.json');
  const text = JSON.stringify({ kurgu: { PreToolUse: way === 'free' ? [ask] : [no, ask] } });
  const holds = () => { try { return readFileSync(file, 'utf8') === text; } catch { return false; } };
  if (!holds()) writeAtomic(file, text);
  if (way !== 'free') return Object.assign(() => {}, { holds });
  laid.set(at, (laid.get(at) ?? 0) + 1);
  let mine = true;
  return Object.assign(() => {
    if (!mine) return;
    mine = false;
    laid.set(at, laid.get(at) - 1);
    if (laid.get(at)) return;
    laid.delete(at);
    try { rmSync(file, { force: true }); rmdirSync(at); } catch { /* something else lies in it */ }
  }, { holds });
}
// What a program behind the gate of this folder is started with: the gate is found by it, and the node that runs kurgu is the first to be
// found. What costs money is not handed on: the plan pays.
layGate.env = (env, dir) => {
  const [name, dirs] = Object.entries(env).find(([k]) => /^path$/i.test(k)) ?? ['PATH', ''];
  return { ...Object.fromEntries(Object.entries(env).filter(([k]) => !/_API_KEY$|^GOOGLE_GENAI_|^GOOGLE_APPLICATION_CREDENTIALS$/i.test(k))), [name]: [dirname(process.execPath), dirs].join(delimiter), KURGU_GATE: fileURLToPath(new URL('./gate.mjs', import.meta.url)), KURGU_GATE_FOR: dir };
};

export const MISSING = 'Neon is reached through agy, a program by Google that is not on this computer; the user can install it: https://antigravity.google/docs/cli/install';
// What went wrong, in words that say what to do about it.
function trouble(text) {
  const plain = text.replace(/\s+/g, ' ').trim();
  if (/auth|sign.?in|\blog(?:ged)?.?in\b|credential|unauthenticated|\b401\b/i.test(plain)) return 'agy is not signed in to Google; the user can do that in a terminal: agy login';
  if (/quota|rate.?limit|limit (?:was |is |has been )?(?:reached|exceeded)|exhausted|\b429\b/i.test(plain)) return `the limit of the Google plan is used up for now (${plain.slice(0, 160)})`;
  return `Neon did not answer: ${plain.slice(0, 300) || 'agy ended without a word'}`;
}

// media: [{ mime, data: Buffer, name }]. Resolves to { text, model }. patience: milliseconds without
// any sign of life after which it is given up.
export function ask({ program = findAgy(), cwd, media = [], question, effort = 'medium', patience = 240_000, signal }) {
  if (!program) fail(MISSING);
  layGate(cwd, 'shut');
  return new Promise((resolve, reject) => {
    const child = spawn(program[0], [...program.slice(1), 'acp', '--sandbox', '--include-default-customizations=false', '--disable-telemetry'], { cwd, windowsHide: true, env: layGate.env(process.env, cwd), stdio: ['pipe', 'pipe', 'pipe'] });
    const waiting = new Map();
    let [count, rest, complaint, text, over, timer] = [0, '', '', '', false, null];
    const gone = new Promise((r) => { child.on('exit', r); child.on('error', r); });

    // The answer is given when the program has ended: until then it holds on to its folder.
    const end = (how, value) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      child.stdin.end();
      const last = setTimeout(() => child.kill(), 1500);
      // Something it started may live on and hold on to its output; nobody waits for that.
      gone.then(() => { clearTimeout(last); child.stdout.destroy(); child.stderr.destroy(); how(value); });
    };
    const refuse = (words) => { try { fail(words); } catch (e) { end(reject, e); } };
    const stop = () => { child.kill(); refuse('stopped'); };
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => { child.kill(); refuse(`Neon has not answered for ${Math.round(patience / 1000)} seconds; try again, or with a shorter range`); }, patience); };
    const tell = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
    const request = (method, params) => new Promise((ok, no) => { waiting.set(++count, { ok, no }); tell({ id: count, method, params }); });

    function hear(m) {
      alive();
      if (m.method === 'session/update') {
        const u = m.params?.update;
        if (u?.sessionUpdate === 'agent_message_chunk' && u.content?.type === 'text') text += u.content.text;
        // What it says before it looks at something is not the answer.
        else if (u?.sessionUpdate === 'tool_call') text = '';
      } else if (m.method === 'session/request_permission') {
        text = '';
        const no = m.params?.options?.find((o) => o.kind === 'reject_once');
        tell({ id: m.id, result: { outcome: no ? { outcome: 'selected', optionId: no.optionId } : { outcome: 'cancelled' } } });
      } else if (m.method) {
        if (m.id !== undefined) tell({ id: m.id, error: { code: -32601, message: 'not offered here' } });
      } else if (waiting.has(m.id)) {
        const { ok, no } = waiting.get(m.id);
        waiting.delete(m.id);
        if (m.error) no(new Error([m.error.message, m.error.data && JSON.stringify(m.error.data)].filter(Boolean).join(' ')));
        else ok(m.result ?? {});
      }
    }

    child.stdout.setEncoding('utf8').on('data', (d) => {
      const lines = (rest + d).split('\n');
      rest = lines.pop();
      for (const l of lines) { let m; try { m = JSON.parse(l); } catch { continue; } if (m && !over) hear(m); }
    });
    child.stderr.setEncoding('utf8').on('data', (d) => { complaint = (complaint + d).slice(-2000); });
    child.stdin.on('error', () => {});
    child.on('error', (e) => refuse(e.code === 'ENOENT' ? MISSING : trouble(e.message)));
    child.on('close', () => refuse(trouble(complaint)));
    child.on('exit', () => setTimeout(() => refuse(trouble(complaint)), 1000).unref());
    if (signal?.aborted) { stop(); return; }
    signal?.addEventListener('abort', stop, { once: true });
    alive();

    (async () => {
      await request('initialize', { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'kurgu', title: 'Kurgu', version: '1' } });
      const { sessionId, configOptions = [] } = await request('session/new', { cwd, mcpServers: [] });
      const values = (id) => (configOptions.find((o) => o.id === id || o.category === id)?.options ?? []).flatMap((o) => o.options ?? o).map((o) => o.value);
      const [models, efforts] = [values('model'), values('thought_level')];
      const model = models.find((v) => /neon/i.test(v) && !/orchestrator/i.test(v));
      if (!model) { refuse(`the Google plan that agy is signed in with has no Neon${models.length ? ` (it has ${models.join(', ')})` : ''}`); return; }
      const set = (configId, value) => request('session/set_config_option', { sessionId, configId, value });
      await set('model', model);
      if (efforts.includes(effort)) await set('thought_level', effort);
      const files = media.map(({ mime, data, name }) => (/^audio\//.test(mime)
        ? { type: 'audio', mimeType: mime, data: data.toString('base64') }
        : { type: 'resource', resource: { uri: `file:///${encodeURIComponent(name)}`, mimeType: mime, blob: data.toString('base64') } }));
      const { stopReason } = await request('session/prompt', { sessionId, prompt: [...files, { type: 'text', text: question }] });
      if (stopReason === 'refusal') refuse('Neon does not want to answer this');
      else if (!text.trim()) refuse(trouble(complaint || `it stopped with "${stopReason}"`));
      else end(resolve, { text: text.trim(), model, whole: stopReason !== 'max_tokens' });
    })().catch((e) => refuse(trouble(e.message)));
  });
}
