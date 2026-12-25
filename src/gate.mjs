// Google's program writes files without asking, whatever mode it is in. But before every step it asks the program that a file in its
// folder names (.agents/hooks.json, see layGate in neon.mjs), and that is this one: it reads the step from its input and says no, or
// nothing. It is started where it lies, out of reach of the program it says no to; KURGU_GATE_FOR names the folder that one works in.
// shut: the tool of kurgu, a search, and what the program itself has laid down for this talk. free: all, but it writes only in its folder.
import { readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inside } from './inside.mjs';

const NO = 'not allowed here: use the tool kurgu';
const WRITES = ['write_file', 'edit_file', 'replace_file_content', 'multi_replace_file_content'];
// All that is named as a place, also in lists.
const pathsOf = (value, name = '') => {
  if (typeof value === 'string') return /path|file|dir|uri|url/i.test(name) ? [/^file:/i.test(value) ? fileURLToPath(value) : value] : [];
  return value && typeof value === 'object' ? Object.entries(value).flatMap(([k, v]) => pathsOf(v, Array.isArray(value) ? name : k)) : [];
};
// Names that Windows reads in a way of its own: of devices, of what lies hidden beside a file, and those that end in a dot or a blank,
// which it leaves out.
const isOdd = (path) => process.platform === 'win32' && (/^[\\/]{2}[?.]/.test(path) || path.replace(/^[a-z]:/i, '').includes(':') || path.split(/[\\/]/).some((x) => /[. ]$/.test(x) && x !== '.' && x !== '..'));

// Why a step is not to be done, or null. step: { toolCall: { name, args }, conversationId }; work: the folder it works in.
export function judge(step, way, { work, home = homedir() }) {
  const { name, args = {} } = step.toolCall;
  const paths = pathsOf(args);
  const own = join(home, '.gemini', 'antigravity-cli');
  const brain = /^\w[\w-]*$/.test(step.conversationId ?? '') ? [join(own, 'brain', step.conversationId)] : [];
  // Every path of the step has to lie in one of these folders.
  const only = (dirs) => paths.length > 0 && paths.every((p) => p && !isOdd(p) && dirs.some((dir) => inside(dir, resolve(work, p))));
  if (way === 'free') {
    if (!WRITES.includes(name)) return null;
    return only([work, ...brain]) && !paths.some((p) => inside(join(work, '.agents'), resolve(work, p))) ? null : 'not allowed here: write only in the folder you are in';
  }
  if (name === 'search_web') return null;
  if (name === 'call_mcp_tool') return args.ServerName === 'kurgu' && args.ToolName === 'kurgu' ? null : NO;
  // How the tool is to be called, and the long answers it gave, lie in files of the program, which it reads.
  return name === 'read_file' && only([join(own, 'mcp', 'kurgu'), ...brain]) ? null : NO;
}

const isStarted = () => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (isStarted()) {
  let no;
  try { no = judge(JSON.parse(readFileSync(0, 'utf8')), process.argv[2], { work: process.env.KURGU_GATE_FOR }); } catch { no = NO; }
  process.stdout.write(JSON.stringify(no ? { decision: 'deny', reason: no } : {}));
}
