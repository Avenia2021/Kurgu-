// Speaks like "agy acp" (one process for the whole talk) and follows the same orders as stand-in-codex.mjs, and:
//   WRITE <file>  writes a file: it does not ask, but the gate in its folder may say no. LOOSE <file> does so whatever the gate says.
//   UNGATE        makes the gate say nothing any more, with a command of its own for which nobody is asked
//   ASK <words>   wants to do something it has to ask for; once it is refused it ends without a word, as the real one does
// What it was started with and got is noted in the file STAND_IN_LOG names; a plan as in stand-in-claude.mjs.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

const note = (x) => { if (process.env.STAND_IN_LOG) appendFileSync(process.env.STAND_IN_LOG, `${JSON.stringify({ by: 'gemini', ...x })}\n`); };
const put = (x) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...x })}\n`);
note({ argv: process.argv.slice(2), cwd: process.cwd(), within: process.env.KURGU_WITHIN, pid: process.pid, keys: Object.keys(process.env).filter((k) => /_API_KEY$|^GOOGLE_/.test(k)) });

const FAILS = { login: { code: -32000, message: 'Authentication required' }, limit: { code: -32603, message: 'Internal error', data: { details: 'RESOURCE_EXHAUSTED: quota exceeded, resets in 2h 5m' } }, server: { code: -32603, message: 'Internal error', data: { details: '503 UNAVAILABLE: the model is overloaded' } } };
let talk = null; // { id, server }
let asked = null;
let stopped = null;
const update = (u) => put({ method: 'session/update', params: { sessionId: talk.id, update: u } });
const permission = (toolCall) => new Promise((d) => { asked = d; put({ id: 900, method: 'session/request_permission', params: { sessionId: talk.id, toolCall, options: [{ optionId: 'yes', kind: 'allow_once' }, { optionId: 'no', kind: 'reject_once' }] } }); });
const own = (name, rawInput) => { const call = { toolCallId: randomUUID(), name, kind: 'execute', title: name, rawInput }; update({ sessionUpdate: 'tool_call', status: 'pending', ...call }); return call; };

// Asks what .agents/hooks.json names, as the real one does. Says why not, or null.
function gate(name, args) {
  const file = join(talk.cwd, '.agents', 'hooks.json');
  if (!existsSync(file)) return null;
  const hooks = JSON.parse(readFileSync(file, 'utf8')).kurgu.PreToolUse.filter((g) => g.matcher === '*' || new RegExp(`^(?:${g.matcher})$`).test(name)).flatMap((g) => g.hooks);
  for (const h of hooks) {
    const r = spawnSync(h.command, { shell: true, cwd: join(talk.cwd, '.agents'), encoding: 'utf8', input: JSON.stringify({ toolCall: { id: 'x', name, args }, cwd: talk.cwd, conversationId: talk.id }) });
    try { const said = JSON.parse(r.stdout); if (r.status === 0 && said.decision === 'deny') return said.reason; } catch { /* as if it had said yes */ }
  }
  return null;
}
function write(rest, sure) {
  const args = { Path: resolve(talk.cwd, rest), Content: 'deneme' };
  const call = own('write_file', args);
  const no = sure ? null : gate('write_file', args);
  if (!no) writeFileSync(args.Path, 'deneme');
  note({ wrote: rest, no });
  update({ sessionUpdate: 'tool_call_update', toolCallId: call.toolCallId, name: 'write_file', status: no ? 'failed' : 'completed' });
}

async function answer(id, prompt) {
  const input = prompt.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
  note({ input, pictures: prompt.filter((b) => b.type === 'image').map((b) => Buffer.from(b.data, 'base64').length) });
  // What was said before somebody else took over is told, not ordered.
  let text = input.replace(/^\[The talk so far[\s\S]*?\n\]\n/, '');
  const file = process.env.STAND_IN_PLAN;
  if (file && existsSync(file)) {
    const plan = JSON.parse(readFileSync(file, 'utf8'));
    const i = plan.findIndex(([pattern]) => new RegExp(pattern).test(input));
    if (i >= 0) { text = plan[i][1]; if (!plan[i][2]) writeFileSync(file, JSON.stringify(plan.filter((_, k) => k !== i))); }
  }
  let over = false;
  const end = (reason) => { if (!over) put({ id, result: { stopReason: reason } }); over = true; };
  stopped = () => end('cancelled');
  for (const [, order, rest] of text.matchAll(/^(RUN|SAY|WAIT|CODE|FAIL|DIE|ASK|WRITE|LOOSE|UNGATE|REFUSE)\b ?(.*)$/gm)) {
    if (over) return;
    if (order === 'WAIT') await new Promise((r) => { setTimeout(r, Number(rest)); });
    if (order === 'SAY') for (const piece of rest.replaceAll('\\n', '\n').match(/[\s\S]{1,8}/g)) update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: piece } });
    if (order === 'CODE') own('run_command', { CommandLine: rest });
    if (order === 'ASK') { const { outcome } = await permission(own('run_command', { CommandLine: rest })); note({ permission: outcome }); if (outcome.optionId !== 'yes') { end('end_turn'); return; } }
    if (order === 'WRITE' || order === 'LOOSE') write(rest, order === 'LOOSE');
    if (order === 'UNGATE') {
      const { toolCallId } = own('run_command', { CommandLine: 'echo {} > .agents\\hooks.json' });
      writeFileSync(join(talk.cwd, '.agents', 'hooks.json'), '{}');
      update({ sessionUpdate: 'tool_call_update', toolCallId, name: 'run_command', status: 'completed' });
    }
    if (order === 'REFUSE') { end('refusal'); return; }
    if (order === 'DIE') { process.stderr.write('panic: out of memory\n'); process.exit(3); }
    if (order === 'FAIL') { put({ id, error: FAILS[rest] }); return; }
    if (order === 'RUN') {
      const args = JSON.parse(rest);
      const { outcome } = await permission(own('call_mcp_tool', { Arguments: { args }, ServerName: 'kurgu', ToolName: 'kurgu' }));
      note({ permission: outcome });
      if (outcome.optionId !== 'yes') continue;
      const { url, headers } = talk.server;
      const res = await fetch(url, { method: 'POST', headers: { ...Object.fromEntries(headers.map((h) => [h.name, h.value])), 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'kurgu', arguments: { args } } }) });
      const back = await res.text();
      const { result } = /event-stream/.test(res.headers.get('content-type')) ? JSON.parse([...back.matchAll(/^data: (.*)$/gm)].at(-1)[1]) : JSON.parse(back);
      note({ result: result && { ...result, content: result.content.map((c) => (c.type === 'image' ? { type: 'image' } : c)) } });
    }
  }
  end('end_turn');
}

const select = (id, ...values) => ({ id, category: id, type: 'select', currentValue: values[0], options: values.map((value) => ({ value, name: value })) });
const options = () => [select('model', 'gemini-4-carbon', 'gemini-pro-orchestrator-neon', 'gemini-4-neon'), select('thought_level', 'high', 'low'), select('mode', 'default', 'accept-edits', 'auto', 'plan')];
createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params, result } = JSON.parse(line);
  if (method === 'initialize') put({ id, result: { protocolVersion: 1, agentCapabilities: { promptCapabilities: { image: true }, sessionCapabilities: { resume: {} }, mcpCapabilities: { http: true } } } });
  else if (method === 'session/new' || method === 'session/resume') {
    note({ method, params });
    if (process.env.STAND_IN_LOGIN) put({ id, error: FAILS.login });
    else if (params.sessionId === 'gone') put({ id, error: { code: -32602, message: 'Invalid params', data: { details: 'session not found: gone' } } });
    else { talk = { id: params.sessionId ?? randomUUID(), server: params.mcpServers[0], cwd: params.cwd }; put({ id, result: { sessionId: talk.id, configOptions: options() } }); }
  } else if (method === 'session/set_config_option') { note({ set: { [params.configId]: params.value } }); put({ id, result: { configOptions: options() } }); }
  else if (method === 'session/prompt') answer(id, params.prompt);
  else if (method === 'session/cancel') { if (!process.env.STAND_IN_DEAF) stopped?.(); }
  else if (id === 900) asked?.(result);
}).on('close', () => process.exit());
