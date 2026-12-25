// Speaks like "agy acp". What it says is told by the environment:
//   AGY_ANSWER   the file with the answer       AGY_FAIL   login, limit, none (no Neon in the plan),
//   AGY_LOG      where to note what it got                 refusal, silent, dies, asks (for a tool first),
//   AGY_FAIL_AT  which one in the log fails, if not all           bare (the same without a word about it), clings (leaves a
//   AGY_WAIT     milliseconds before it answers            program behind that holds on to its output)
// A file of answers that is a list has one for every question, told apart by the name of the media.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const { AGY_ANSWER, AGY_FAIL_AT, AGY_LOG, AGY_WAIT } = process.env;
let { AGY_FAIL } = process.env;
const note = (x) => { if (AGY_LOG) appendFileSync(AGY_LOG, `${JSON.stringify(x)}\n`); };
const put = (x) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...x })}\n`);
const update = (u) => put({ method: 'session/update', params: { sessionId: 's1', update: u } });
note({ argv: process.argv.slice(2), cwd: process.cwd(), gated: existsSync('.agents/hooks.json') });

const picked = {};
let asked = null;
async function answer(id, prompt) {
  const text = prompt.find((b) => b.type === 'text').text;
  const media = prompt.filter((b) => b.type !== 'text').map((b) => ({ type: b.type, mime: b.mimeType ?? b.resource.mimeType, bytes: Buffer.from(b.data ?? b.resource.blob, 'base64').length, uri: b.resource?.uri }));
  note({ picked, media, text, pid: process.pid });
  if (AGY_FAIL_AT && readFileSync(AGY_LOG, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((x) => x.media)[AGY_FAIL_AT - 1]?.pid !== process.pid) AGY_FAIL = undefined;
  if (AGY_WAIT && !AGY_FAIL) await new Promise((r) => { setTimeout(r, Number(AGY_WAIT)); });
  if (AGY_FAIL === 'clings') spawn(process.execPath, ['-e', 'setTimeout(() => {}, 12000)'], { stdio: 'inherit' });
  if (AGY_FAIL === 'silent') return;
  if (AGY_FAIL === 'dies') { process.stderr.write('panic: out of memory\n'); process.exit(2); }
  if (AGY_FAIL === 'limit') { put({ id, error: { code: -32603, message: 'Internal error', data: { details: 'RESOURCE_EXHAUSTED: quota exceeded, resets in 3h' } } }); return; }
  if (AGY_FAIL === 'refusal') { put({ id, result: { stopReason: 'refusal' } }); return; }
  update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'thinking' } });
  const all = AGY_ANSWER ? readFileSync(AGY_ANSWER, 'utf8') : 'ready';
  let said = all;
  try { const list = JSON.parse(all); if (Array.isArray(list)) said = JSON.stringify(list[Number(/part-(\d+)/.exec(media[0]?.uri ?? '')?.[1] ?? 1) - 1]); } catch { /* plain words */ }
  for (let i = 0; i < said.length; i += 50) update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: said.slice(i, i + 50) } });
  put({ id, result: { stopReason: 'end_turn' } });
}

const select = (id, category, ...values) => ({ id, name: id, category, type: 'select', currentValue: values[0], options: values.map((value) => ({ value, name: value })) });
createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params, result } = JSON.parse(line);
  if (method === 'initialize') process.stdout.write('null\n');
  if (method === 'initialize') put({ id, result: { protocolVersion: 1, agentCapabilities: { promptCapabilities: { image: true, audio: true, embeddedContext: true } } } });
  else if (method === 'session/new') {
    if (AGY_FAIL === 'login') put({ id, error: { code: -32000, message: 'Authentication required' } });
    else put({ id, result: { sessionId: 's1', configOptions: [select('model', 'model', 'gemini-4-carbon', ...(AGY_FAIL === 'none' ? [] : ['gemini-pro-orchestrator-neon', 'gemini-4-neon'])), select('thought_level', 'thought_level', 'low', 'medium', 'high')] } });
  } else if (method === 'session/set_config_option') { picked[params.configId] = params.value; put({ id, result: { configOptions: [] } }); }
  else if (method === 'session/prompt') {
    if (!['asks', 'bare'].includes(AGY_FAIL)) { answer(id, params.prompt); return; }
    asked = { id, prompt: params.prompt };
    update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Let me look around first. ' } });
    if (AGY_FAIL === 'asks') update({ sessionUpdate: 'tool_call', toolCallId: 't1', title: 'dir' });
    put({ id: 900, method: 'session/request_permission', params: { sessionId: 's1', toolCall: { toolCallId: 't1' }, options: [{ optionId: 'yes', kind: 'allow_once' }, { optionId: 'no', kind: 'reject_once' }] } });
  } else if (id === 900) { note({ permission: result }); answer(asked.id, asked.prompt); }
}).on('close', () => process.exit());
