// Speaks like "codex exec --json" (one process for every message) and follows orders in what it reads:
//   RUN ["do","rm c1"]  uses the tool       SAY text   says it       WAIT 500  thinks for so long
//   CODE <command>      runs one of its own FAIL login, limit, at, over, server     DIE  breaks down
// What it was started with and got is noted in the file STAND_IN_LOG names; a plan as in stand-in-claude.mjs.
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

const argv = process.argv.slice(2);
const note = (x) => { if (process.env.STAND_IN_LOG) appendFileSync(process.env.STAND_IN_LOG, `${JSON.stringify(x)}\n`); };
const put = (x) => process.stdout.write(`${JSON.stringify(x)}\n`);
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const set = Object.fromEntries(argv.flatMap((a, i) => (argv[i - 1] === '-c' ? [[a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]] : [])));
const pictures = argv.flatMap((a, i) => (argv[i - 1] === '-i' ? [readFileSync(a).length] : []));
const resumed = argv.includes('resume') ? argv.at(-2) : undefined;
let input = '';
for await (const d of process.stdin.setEncoding('utf8')) input += d;
// What kurgu itself says at the start of a message is no order.
let guide;
input = input.replace(/^<guide>\n([\s\S]*?)\n<\/guide>\n\n/, (_, text) => { guide = text; return ''; });
note({ by: 'codex', argv, cwd: process.cwd(), set, pictures, input, guide, key: process.env.KURGU_KEY, within: process.env.KURGU_WITHIN, keys: Object.keys(process.env).filter((k) => /^(OPENAI|CODEX)_/.test(k)) });
if (resumed === 'gone') { process.stderr.write('Error: thread/resume: thread/resume failed: no rollout found for thread id gone (code -32600)\n'); process.exit(1); }
put({ type: 'thread.started', thread_id: resumed ?? randomUUID() });
put({ type: 'turn.started' });
// Lines that say nothing to anybody.
process.stdout.write('null\n7\n{"type":"item.completed"}\n');

// What was said before somebody else took over is told, not ordered.
let text = input.replace(/^\[The talk so far[\s\S]*?\n\]\n/, '');
const file = process.env.STAND_IN_PLAN;
if (file && existsSync(file)) {
  const plan = JSON.parse(readFileSync(file, 'utf8'));
  const i = plan.findIndex(([pattern]) => new RegExp(pattern).test(input));
  if (i >= 0) { text = plan[i][1]; if (!plan[i][2]) writeFileSync(file, JSON.stringify(plan.filter((_, k) => k !== i))); }
}
const FAILS = { over: "You've hit your usage limit. Try again at Jan 1st, 2026 12:00 AM.", at: "You've hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro) or try again at 3:45 AM.", login: 'unexpected status 401 Unauthorized: Your access token could not be refreshed. Please log out and sign in again.', limit: "You've hit your usage limit. Upgrade to Pro or try again in 2 hours 5 minutes.", server: 'stream disconnected before completion: error sending request' };
let n = 0;
for (const [, order, rest] of text.matchAll(/^(RUN|SAY|WAIT|CODE|FAIL|DIE)\b ?(.*)$/gm)) {
  const id = `item_${n++}`;
  if (order === 'WAIT') await sleep(Number(rest));
  if (order === 'SAY') put({ type: 'item.completed', item: { id, type: 'agent_message', text: rest.replaceAll('\\n', '\n') } });
  if (order === 'CODE') { put({ type: 'item.started', item: { id, type: 'command_execution', command: rest, status: 'in_progress' } }); put({ type: 'item.completed', item: { id, type: 'command_execution', command: rest, aggregated_output: '', exit_code: 0, status: 'completed' } }); }
  if (order === 'DIE') { process.stderr.write('thread main panicked\n'); process.exit(3); }
  if (order === 'FAIL') { process.stderr.write('ERROR 401 Unauthorized: a request timed out\n'); put({ type: 'error', message: FAILS[rest] }); put({ type: 'turn.failed', error: { message: FAILS[rest] } }); process.exit(1); }
  if (order === 'RUN') {
    const args = JSON.parse(rest);
    const item = { id, type: 'mcp_tool_call', server: 'kurgu', tool: 'kurgu', arguments: { args } };
    put({ type: 'item.started', item: { ...item, status: 'in_progress' } });
    const res = await fetch(JSON.parse(set['mcp_servers.kurgu.url']), { method: 'POST', headers: { authorization: `Bearer ${process.env[JSON.parse(set['mcp_servers.kurgu.bearer_token_env_var'])]}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'kurgu', arguments: { args } } }) });
    const back = await res.text();
    const { result } = /event-stream/.test(res.headers.get('content-type')) ? JSON.parse([...back.matchAll(/^data: (.*)$/gm)].at(-1)[1]) : JSON.parse(back);
    note({ by: 'codex', result: result && { ...result, content: result.content.map((c) => (c.type === 'image' ? { type: 'image' } : c)) } });
    put({ type: 'item.completed', item: { ...item, result, status: 'completed' } });
  }
}
put({ type: 'turn.completed', usage: {} });
