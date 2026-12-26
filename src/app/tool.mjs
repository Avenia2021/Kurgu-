// The only thing Claude can use in the window: the commands of kurgu, for the folder that is open.
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { parseCommand } from '../cli.mjs';
import { fail } from '../errors.mjs';
import { inside } from '../inside.mjs';
import { parseOps } from '../ops.mjs';
import { DONE } from '../project.mjs';
import { KINDS } from '../sounds.mjs';
import { postOf } from '../studio.mjs';

export const TOOL = {
  name: 'kurgu',
  description: 'Runs one kurgu command in the folder that is open in the window. args are the words that follow "kurgu" on the command line, each as its own string and without quotes around it: kurgu do "add cekim 0-5" is {"args": ["do", "add cekim 0-5"]}. Several commands go into one call with "&&" between them, which is much faster than one call each: {"args": ["look", "cekim", "&&", "words", "cekim"]}. Pictures come back in the answer.',
  inputSchema: { type: 'object', properties: { args: { type: 'array', items: { type: 'string' }, minItems: 1 } }, required: ['args'], additionalProperties: false },
};

// Which lane does which command.
const LANES = {
  do: 'edit', undo: 'edit', redo: 'edit', keep: 'edit', open: 'edit', draft: 'draft', frame: 'eyes', export: 'eyes', ingest: 'read', get: 'net', render: 'final',
  listen: 'ear', watch: 'neon', photo: 'eyes', collage: 'eyes', palette: 'eyes', cube: 'eyes', look: 'eyes', shots: 'eyes', best: 'eyes', measure: 'eyes', find: 'eyes', repeats: 'eyes', sync: 'eyes', fonts: 'eyes', transitions: 'eyes', compare: 'eyes', check: 'eyes', review: 'eyes', show: 'eyes', words: 'eyes', log: 'eyes', sources: 'eyes', info: 'eyes', help: 'eyes',
  know: 'eyes', idea: 'eyes', draw: 'draw',
  audio: 'service', // no process does it: the key stays with the window, see desk.mjs
};
// The Claudes of the studio do one thing each. What is not named here is open to nobody but the one the user talks with.
const LOOKS = ['look', 'shots', 'measure', 'words', 'show', 'sources', 'info', 'help', 'know', 'idea', 'listen', 'watch', 'review', 'check', 'repeats', 'find'];
const OPEN = {
  editor: Object.keys(LANES), maker: Object.keys(LANES), critic: LOOKS,
  drawer: [...LOOKS, 'fonts', 'palette', 'draw'], // draws one scene beside others: the timeline is not theirs
  ideas: [...LOOKS, 'best', 'ingest', 'fonts', 'log', 'transitions', 'palette'],
};

// The files that operations name. What cannot be understood is left to the command, which says why.
function filesIn(ops) {
  try { return parseOps(ops).map((o) => o.set?.font).filter((font) => /[\\/:]/.test(font ?? '')); } catch { return []; }
}

// Says how a command is to be run, or why it is not. ops: the operations of a "do". knows tells whether an address of the
// internet came from the user, the search or a page. role: which Claude asks (guides.mjs); alone: nobody sits before it; draws: whether
// scenes may be written as code, which run in the closed area (closed.mjs).
export function permit(args, dir, { knows = () => false, role = 'editor', alone = false, draws = true } = {}) {
  if (!Array.isArray(args) || !args.length || args.some((a) => typeof a !== 'string')) fail('args has to be a list of strings, the words of one command, e.g. ["do", "rm c2"]');
  const bare = args[0] === 'kurgu' ? args.slice(1) : args;
  // Operations, code and JSON never begin with a quote: those around them are the ones of a shell.
  const line = ['do', 'draft', 'draw', 'idea', 'audio'].includes(bare[0]) ? bare.map((a) => a.trim().replace(/^(['"])([\s\S]+)\1$/, '$2')) : bare;
  const { folder, name, words, opts } = parseCommand(line);
  if (folder) fail('-C is not open here; commands run in the folder of the window');
  if (!OPEN[role].includes(name)) fail(`${name} is not open here (commands: ${OPEN[role].join(', ')})`);
  const writes = (name === 'know' && words.length > 0) || (name === 'idea' && ['add', 'set'].includes(words[0]));
  // A wish of the user may take another number of pictures; whoever draws a post brings its concept along, and only that one.
  const isOwn = role === 'maker' && name === 'idea' && words[0] === 'set' && words[1] !== undefined && postOf(dir)?.id === words[1];
  if (writes && !isOwn && !['editor', 'ideas'].includes(role)) fail(`to write with ${name} is not open here, only to read: ${name === 'know' ? '["know"]' : '["idea", "f1"]'}`);
  if (name === 'draw' && !draws) fail('the user wants no drawn scenes in the films of the studio; find another picture for the same thought');
  if (name === 'draw' && opts.f !== undefined) fail('-f is not open here; give the code itself: ["draw", "masal", "export const film = ..."]');
  if (name === 'idea' && opts.f !== undefined) fail('-f is not open here; give the idea itself as JSON');
  if (name === 'render' && alone) fail('the studio makes the finished files by itself when you are done, in every shape of the concept');
  if (name === 'render') {
    if (!opts.final) fail('the window makes the preview by itself after every change; use render --final when the user wants the finished file');
    if (opts.force) fail('--force is not open here; without it the file gets a free name');
    if (opts.out !== undefined && !/^[^\\/:*?"<>|]+\.mp4$/i.test(opts.out)) fail('--out has to be a plain file name that ends in .mp4; the file goes into the folder of the window');
  } else if (name === 'photo' || name === 'collage') {
    if (opts.force) fail('--force is not open here; give the file another name with --out');
    if (opts.out !== undefined && (!/^[^.\\/:*?"<>|][^\\/:*?"<>|]*$/.test(opts.out) || !inside(dir, opts.out))) fail('--out has to be a plain name, of a file that ends in .jpg, .png or .webp or of a folder; it is made in the folder of the window');
  } else if (name === 'frame' || name === 'export') {
    if (opts.force) fail('--force is not open here; without it the file gets a free name');
    if (opts.out !== undefined && !/^[^.\\/:*?"<>|][^\\/:*?"<>|]*$/.test(opts.out)) fail('--out has to be a plain file name; the file goes into the folder of finished films');
    if (opts.out !== undefined && existsSync(join(dir, DONE, opts.out))) fail(`there is a ${opts.out} already; give another name, or leave --out away and the file gets a free one`);
  } else if (name === 'keep') {
    // The cut of another shape is the film's own, and has to follow it.
    const isShape = role === 'maker' && /^\d+x\d+$/.test(words.join(' '));
    if (opts.off || (opts.force && !isShape)) fail('--force and --off are not open here; a cut that was kept stays, give this one another name');
  } else if (name === 'cube' && opts.force) fail('--force is not open here; give the look another name');
  else if (opts.out !== undefined) fail('--out is not open here; the picture comes back in the answer');
  if (name === 'get' && !knows(words[0])) fail(`nobody has given the address ${words[0]}; go to one that the user wrote, that the search found or that a page told of, or to the front page of such a site`);
  if (name === 'audio' && (words[0] === 'voices' ? words.length > 1 || Object.keys(opts).length > 0 : words.length !== 2 || !Object.hasOwn(KINDS, words[0]))) fail('audio is written like ["audio", "say", "Merhaba", "--voice", "Ada"], ["audio", "effect", "...", "--seconds", "2"], ["audio", "music", "...", "--seconds", "30"] or ["audio", "voices"]');
  if (name === 'listen' && opts.fetch) fail('only the user can say that; the window asks them by itself when you use listen');
  if (name === 'watch' && (opts.allow || opts.forbid)) fail('only the user can say that; the window asks them by itself when you use watch');
  if (name === 'do' && opts.f !== undefined) fail('do -f is not open here; give the operations themselves');
  if (name === 'do' && words[0] === '-') fail('give the operations themselves: ["do", "rm c2; undo"]');
  if (name === 'do') for (const f of filesIn(words[0])) if (!inside(dir, f)) fail(`${f} is not in the folder of the window; use the name of a font, or a font file in the folder`);
  if (name === 'ingest') for (const w of words) {
    // Braces and brackets can spell a way out of the folder that is only seen once they are looked up.
    if (/[*?]/.test(w) && /[{}[\]()]/.test(w) && !existsSync(resolve(dir, w))) fail(`${w}: patterns know only * and ? here; or give the names of the files`);
    if (!inside(dir, w)) fail(`${w} is not in the folder of the window; the user can add it with the button "Dosya ekle"`);
  }
  // Finished films lie together, whatever they are called.
  const run = ['render', 'frame', 'export'].includes(name) && opts.out !== undefined ? line.map((a) => (a === opts.out ? `${DONE}/${a}` : a === `--out=${opts.out}` ? `--out=${DONE}/${opts.out}` : a)) : line;
  return { args: run, name, words, opts, lane: LANES[name], ...(name === 'do' ? { ops: words[0] } : {}) };
}

const PICTURE = /\.(jpe?g|png)$/i;

// What a command printed, for Claude: the pictures it drew as pictures, the rest as text. A line can hold
// anything, also words out of a file, so only what lies where kurgu draws its pictures is opened.
export function toContent({ code, lines }, dir) {
  const drawn = join(dir, '.kurgu', 'look');
  const pictures = [];
  const rest = lines.filter((line) => {
    if (code || !PICTURE.test(line) || !isAbsolute(line) || !inside(drawn, line)) return true;
    try { pictures.push({ type: 'image', data: readFileSync(line).toString('base64'), mimeType: /png$/i.test(line) ? 'image/png' : 'image/jpeg' }); return false; } catch { return true; }
  });
  return { content: [...pictures, { type: 'text', text: rest.join('\n') || 'done' }], isError: code !== 0 };
}

// Several commands in one call, with "&&" between them: every call costs whoever asks a whole round of thinking. Each is run as if it had
// come alone, and is asked for its permission there. As in a shell, what comes after one that failed is not done.
const MOST = 12;
// Changes of one drawing that stand side by side, as one: for each the picture was drawn anew, three to five seconds, and nobody looks at
// any but the last. { args, of: the commands it stands for }.
function joined(commands) {
  const isSwap = (c) => c[0] === 'draw' && c[2] === 'swap' && c.length === 5;
  const all = [];
  for (const c of commands) {
    const last = all.at(-1);
    if (last && !last.at && isSwap(c) && isSwap(last.of[0]) && last.of[0][1] === c[1]) { last.of.push(c); last.args = [...last.args, ...c.slice(3)]; }
    // And the moments that are looked at next are seen with the change, not after it.
    else if (last && !last.at && isSwap(last.of[0]) && c[0] === 'draw' && c[1] === last.of[0][1] && c[2] === 'look' && c.length > 3 && c.slice(3).every((t) => /^[\d.:]+[fs]?$/.test(t))) {
      last.at = c.slice(3);
      last.of.push(c);
      last.args = ['draw', '--at', last.at.join(','), ...last.args.slice(1)];
    } else all.push({ args: c, of: [c] });
  }
  return all;
}
export function inTurn(run) {
  const say = (text) => ({ type: 'text', text });
  return async (args) => {
    if (!Array.isArray(args) || !args.includes('&&')) return run(args);
    const commands = [[]];
    for (const a of args) if (a === '&&') commands.push([]); else commands.at(-1).push(a);
    const refuse = (why) => ({ content: [say(`error: ${why}; nothing was done`)], isError: true });
    if (commands.some((c) => !c.length)) return refuse('"&&" has to stand between two commands');
    if (commands.length > MOST) return refuse(`at most ${MOST} commands in one call`);
    const content = [];
    const queue = joined(commands);
    let i = -1; // of the commands as they were given
    while (queue.length) {
      const { args: c, of, at } = queue.shift();
      if (of.length > 1) {
        const said = await run(c);
        // One by one it is seen which of them it was, and those before it stay.
        if (said.isError) { queue.unshift(...of.map((one) => ({ args: one, of: [one] }))); continue; }
        const n = of.length - (at ? 1 : 0);
        content.push(say(`== draw ${of[0][1]} swap: ${n > 1 ? `${n} changes at once` : 'changed'}, ${at ? `then look ${at.join(' ')}` : 'seen after the last'}`), ...said.content);
        i += of.length;
        continue;
      }
      i++;
      const said = await run(c);
      content.push(say(`== ${c.join(' ').slice(0, 80)}`), ...said.content);
      if (!said.isError) continue;
      const left = commands.slice(i + 1).map((l) => l.join(' ').slice(0, 80));
      if (left.length) content.push(say(`not done, because "${c.join(' ').slice(0, 80)}" failed: ${left.join('; ')}`));
      return { content, isError: true };
    }
    return { content, isError: false };
  };
}

// Some programs hang up on a tool after a while and go on as if nothing had come. run(args, most) of what is given back answers within
// most ms: what takes longer goes on, and is asked for with ["wait"]. Without most it waits for the end.
export const isWait = (args) => Array.isArray(args) && args.length === 1 && args[0] === 'wait';
export function inParts(run) {
  const owed = new Set(); // the commands whose answer nobody has got yet: { name, answer }
  const say = (text) => ({ content: [{ type: 'text', text }], isError: false });
  return async (args, most) => {
    if (!most) return run(args);
    const waits = isWait(args);
    if (!waits) {
      const job = { name: [args].flat().join(' ').slice(0, 80) };
      job.answer = Promise.resolve(run(args)).then((result) => ({ job, result }), (error) => ({ job, error }));
      owed.add(job);
      args = [job];
    } else args = [...owed];
    if (!args.length) return say('nothing is at work here; every command has given its answer');
    let timer;
    const got = await Promise.race([...args.map((j) => j.answer), new Promise((r) => { timer = setTimeout(r, most); })]);
    clearTimeout(timer);
    if (!got) return say(`kurgu is still at work on: ${args.map((j) => j.name).join('; ')}. Nothing is wrong, some commands take many minutes. Call this tool with args ["wait"] and do that again, as often as it takes, until the answer is there. Do not begin the command anew, and do not answer the user before.`);
    owed.delete(got.job);
    if (got.error) throw got.error;
    return waits ? { ...got.result, content: [{ type: 'text', text: `the answer to: ${got.job.name}` }, ...got.result.content] } : got.result;
  };
}

// One message of the Model Context Protocol. run(args) does what the tool was called with.
export async function answer({ id, method, params = {} }, run) {
  if (id === undefined) return null;
  const reply = (body) => ({ jsonrpc: '2.0', id, ...body });
  if (method === 'initialize') return reply({ result: { protocolVersion: params.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'kurgu', version: '1' } } });
  if (method === 'ping') return reply({ result: {} });
  if (method === 'tools/list') return reply({ result: { tools: [TOOL] } });
  if (method !== 'tools/call') return reply({ error: { code: -32601, message: `no method ${method}` } });
  if (params.name !== TOOL.name) return reply({ error: { code: -32602, message: `no tool ${params.name}` } });
  return reply({ result: await run(params.arguments?.args) });
}
