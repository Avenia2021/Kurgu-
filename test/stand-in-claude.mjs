// Speaks like "claude -p --input-format stream-json" but follows orders in the message:
//   BOTH [[...],[...]]    uses it twice at once
//   RUN ["do","rm c1"]   uses the tool        SAY text         answers, letter by letter; \n is a new line
//   WAIT 500             thinks for so long   FAIL login       fails as the real one does
//   DIE                  breaks down         UNTIL <file>     thinks until this file is there
//   SEARCH <address>     looks something up and finds this address
//   LOOKUP <words>       looks these words up and finds nothing
// The file STAND_IN_PLAN names holds a list of [pattern, orders]: a message in which the pattern is found is answered as if it were
// these orders; each serves once, unless a third entry says for ever.
// What it was started with and sent is noted in the file STAND_IN_LOG names. With STAND_IN_LINGER it takes
// so many milliseconds to end.
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmdirSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const argv = process.argv.slice(2);
const option = (name) => { const i = argv.indexOf(name); return i < 0 ? undefined : argv[i + 1]; };
const note = (x) => { if (process.env.STAND_IN_LOG) appendFileSync(process.env.STAND_IN_LOG, `${JSON.stringify(x)}\n`); };
const put = (x) => process.stdout.write(`${JSON.stringify(x)}\n`);
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const FAILS = {
  login: ['authentication_failed', 'Failed to authenticate: OAuth session expired and could not be refreshed'],
  limit: ['rate_limit', "You've hit your limit · resets 3pm (Europe/Istanbul)"],
  server: ['server_error', 'API Error: 500 Internal server error'],
};

note({ argv, pid: process.pid, cwd: process.cwd(), env: Object.keys(process.env).filter((k) => /^(claude|anthropic)/i.test(k)) });
const resumed = option('--resume');
if (resumed === 'gone') { process.stderr.write('No conversation found with session ID: gone\n'); process.exit(1); }
const session = resumed ?? randomUUID();
const tool = Object.values(JSON.parse(option('--mcp-config')).mcpServers)[0];
let calls = 0;
let stopped = false;

async function use(args) {
  const call = ++calls;
  const id = `toolu_${call}`;
  put({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id, name: 'mcp__kurgu__kurgu', input: { args } }] } });
  const res = await fetch(tool.url, {
    method: 'POST', headers: { ...tool.headers, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: call, method: 'tools/call', params: { name: 'kurgu', arguments: { args }, _meta: { progressToken: call } } }),
  });
  const text = await res.text();
  const messages = /event-stream/.test(res.headers.get('content-type')) ? [...text.matchAll(/^data: (.*)$/gm)].map((m) => JSON.parse(m[1])) : [JSON.parse(text)];
  const { result, error } = messages.find((m) => m.id === call);
  note({ result: result && { ...result, content: result.content.map((c) => (c.type === 'image' ? { type: 'image', mimeType: c.mimeType, bytes: c.data.length } : c)) }, error });
  put({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: result?.content ?? [] }] } });
}

function planned(text) {
  const file = process.env.STAND_IN_PLAN;
  if (!file || !existsSync(file)) return text;
  // Several of them work at the same time: one that read what another had half written broke down.
  const mine = `${file}.lock`;
  for (let n = 0; ; n++) {
    try { mkdirSync(mine); break; } catch (e) { if (n > 1000) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10); }
  }
  try {
    const plan = JSON.parse(readFileSync(file, 'utf8'));
    const i = plan.findIndex(([pattern]) => new RegExp(pattern).test(text));
    if (i < 0) return text;
    const [, orders, always] = plan[i];
    if (!always) writeFileSync(file, JSON.stringify(plan.filter((_, k) => k !== i)));
    return orders;
  } finally { rmdirSync(mine); }
}

async function answer(message) {
  // What was said before somebody else took over is told, not ordered.
  const text = planned(message).replace(/^\[The talk so far[\s\S]*?\n\]\n/, '');
  put({ type: 'system', subtype: 'init', session_id: session, tools: ['mcp__kurgu__kurgu'], model: option('--model') });
  let said = '';
  for (const [, order, rest] of text.matchAll(/^(RUN|BOTH|SAY|WAIT|UNTIL|FAIL|DIE|SEARCH|LOOKUP)\b ?(.*)$/gm)) {
    if (stopped) break;
    if (order === 'RUN') await use(JSON.parse(rest));
    if (order === 'BOTH') await Promise.all(JSON.parse(rest).map(use));
    if (order === 'WAIT') for (let left = Number(rest); left > 0 && !stopped; left -= 20) await sleep(20);
    if (order === 'UNTIL') while (!stopped && !existsSync(rest)) await sleep(20);
    if (order === 'SEARCH' || order === 'LOOKUP') {
      const query = order === 'SEARCH' ? 'logo' : JSON.parse(`"${rest}"`);
      const links = order === 'SEARCH' ? `Links: ${JSON.stringify([{ title: 'Logo', url: JSON.parse(`"${rest}"`) }])}` : 'No links found.';
      put({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_ara', name: 'WebSearch', input: { query } }] } });
      put({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_ara', content: `Web search results for query: "${query}"\n\n${links}\n\nAbout ${query}.\n` }] } });
    }
    if (order === 'DIE') { process.stderr.write('out of memory\n'); process.exit(3); }
    if (order === 'FAIL') {
      const [error, words] = FAILS[rest];
      put({ type: 'assistant', error, message: { role: 'assistant', content: [{ type: 'text', text: words }] } });
      put({ type: 'result', subtype: 'success', is_error: true, result: words, terminal_reason: 'api_error', session_id: session });
      return;
    }
    if (order === 'SAY') {
      said = '';
      put({ type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } });
      for (const part of rest.replaceAll('\\n', '\n').match(/\S+\s*/g)) { said += part; put({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: part } } }); await sleep(5); }
      put({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: said }] } });
      put({ type: 'stream_event', event: { type: 'content_block_stop', index: 0 } });
    }
  }
  if (stopped) put({ type: 'result', subtype: 'error_during_execution', is_error: true, terminal_reason: 'aborted_streaming', session_id: session, errors: ['stopped'] });
  else put({ type: 'result', subtype: 'success', is_error: false, result: said, terminal_reason: 'completed', session_id: session });
}

let last = Promise.resolve();
createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line);
  if (m.type === 'control_request') { stopped = true; put({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id } }); return; }
  const text = m.message.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  const pictures = m.message.content.filter((c) => c.type === 'image').map((c) => c.source);
  note({ text, ...(pictures.length ? { pictures } : {}) });
  last = last.then(() => { stopped = false; return answer(text); });
}).on('close', () => last.then(() => setTimeout(() => process.exit(0), Number(process.env.STAND_IN_LINGER ?? 0))));
