// The command line: read the arguments, run one command, print a few short lines.
// Modules are loaded by the command that needs them, which keeps starting up quick.
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fail, UserError } from './errors.mjs';
import { aboutOperation, HELP } from './help.mjs';
import { inside } from './inside.mjs';
import { OPERATIONS } from './ops.mjs';

export { HELP };

// For who runs a command from within: its lines go into this list instead of the terminal, and files
// are read in from this folder only. progress is told how much is done, from 0 to 1.
let [kept, within, progress] = [null, null, null];
const put = (text, to) => { if (kept) kept.push(...text.split('\n')); else to.write(`${text}\n`); };
const say = (lines) => { const text = [lines].flat().join('\n'); if (text) put(text, process.stdout); };
const complain = (e) => put(`error: ${e.message.replace(/\s*\n\s*/g, ' ')}`, process.stderr);
const usage = (name) => HELP[name].split('\n')[0];

// ---- arguments

const text = (v) => v;
const whole = (lo, hi) => (v, name) => (/^\d+$/.test(v) && v >= lo && v <= hi ? Number(v) : fail(`${name} must be a whole number from ${lo} to ${hi}, got "${v}"`));
const share = (lo, hi) => (v, name) => { const n = Number(v.replace(/%$/, '') || NaN); return n >= lo && n <= hi ? n : fail(`${name} must be a number from ${lo} to ${hi}, in percent, got "${v}"`); };
const megabytes = (v, name) => { const n = Number(v.replace(/mb$/i, '')); return n > 0 && n <= 1e6 ? n : fail(`${name} is the most the file may weigh in MB, e.g. ${name} 16; got "${v}"`); };
const seconds = (v, name) => (/^(\d+(\.\d+)?|\.\d+)$/.test(v) && v > 0 && v <= 36_000 ? Number(v) : fail(`${name} must be a number of seconds, got "${v}"`));
const SWITCH = null;
const FILE_OUT = { '--out': text, '--force': SWITCH };
const SHEET = { '--w': whole(64, 4096), ...FILE_OUT };

export const COMMANDS = {
  ingest: { words: [1, Infinity], flags: { '--id': text, '--dur': seconds, '--force': SWITCH }, run: ingest },
  get: { words: [1, 1], flags: { '--as': text }, run: get },
  look: { words: [0, 3], flags: { '--as': text, '-n': whole(1, 48), '--dense': SWITCH, '--strip': SWITCH, '--sound': SWITCH, '--grid': SWITCH, '--hq': SWITCH, ...SHEET }, run: look },
  shots: { words: [0, Infinity], flags: SHEET, run: shots },
  best: { words: [1, Infinity], flags: { '--each': seconds, ...SHEET }, run: best },
  draft: { words: [1, Infinity], flags: { '--music': text, '--title': text, '--captions': SWITCH, '--canvas': text }, run: draft },
  measure: { words: [0, Infinity], run: measure },
  find: { words: [0, Infinity], flags: SHEET, run: find },
  repeats: { words: [0, Infinity], flags: SHEET, run: repeats },
  sync: { words: [0, Infinity], run: sync },
  fonts: { words: [0, 1], flags: { '--text': text, ...SHEET }, run: fonts },
  transitions: { words: [0, Infinity], flags: SHEET, run: transitions },
  compare: { words: [0, 2], flags: SHEET, run: compare },
  do: { words: [0, Infinity], flags: { '-f': text }, run: doOps },
  check: { words: [0, 1], flags: { '--for': text, ...FILE_OUT }, run: check },
  review: { words: [0, 0], flags: SHEET, run: review },
  render: { words: [0, 0], flags: { '--final': SWITCH, '--encoder': text, '--max': megabytes, '--as': text, ...FILE_OUT }, run: render },
  frame: { words: [1, 1], flags: FILE_OUT, run: frame },
  export: { words: [1, 2], flags: { '--w': whole(64, 1080), ...FILE_OUT }, run: exportOne },
  keep: { words: [0, 8], flags: { '--off': SWITCH, '--force': SWITCH }, run: keep },
  open: { words: [1, 8], run: openKept },
  photo: { words: [1, Infinity], flags: { '--longest': whole(16, 20000), '--size': text, '--fit': text, '--as': text, ...FILE_OUT }, run: photo },
  palette: { words: [1, 2], run: palette },
  // What stands in code may begin with a minus.
  draw: { words: [0, 40], plain: (words) => words[1] === 'swap', flags: { '-f': text, '--at': text, '--w': whole(64, 4096) }, run: draw },
  cube: { words: [2, 2], flags: { '--force': SWITCH }, run: cube },
  collage: { words: [1, Infinity], flags: { '--size': text, '--gap': share(0, 20), '--color': text, ...FILE_OUT }, run: collage },
  show: { words: [0, 1], flags: { '--json': SWITCH }, run: show },
  undo: { words: [0, 1], run: (words) => step('undo', words) },
  redo: { words: [0, 1], run: (words) => step('redo', words) },
  log: { words: [0, 1], run: log },
  words: { words: [0, 2], flags: { '--each': SWITCH, ...FILE_OUT }, run: words },
  sources: { words: [0, 0], run: sources },
  info: { words: [1, 1], flags: { '--scenes': SWITCH, '--silences': SWITCH, '--beats': SWITCH }, run: info },
  watch: { words: [0, 3], flags: { '--new': SWITCH, '--allow': SWITCH, '--forbid': SWITCH }, run: watch },
  listen: { words: [0, 50], flags: { '--language': text, '--new': SWITCH, '--fetch': SWITCH }, run: listen },
  audio: { words: [1, 2], flags: { '--voice': text, '--seconds': seconds }, run: audio },
  clip: { words: [0, 3], flags: { '--h': whole(120, 1080), ...FILE_OUT }, run: clip },
  new: { words: [0, 0], flags: { '--size': text, '--fps': text, '--name': text }, run: create },
  doctor: { words: [0, 0], run: doctor },
  app: { words: [0, 1], flags: { '--icon': SWITCH }, run: app },
  know: { words: [0, 60], run: know },
  idea: { words: [0, 3], flags: { '-f': text }, run: idea },
  film: { words: [1, 1], run: film },
  'install-skill': { words: [0, 0], flags: { '--claude': SWITCH, '--antigravity': SWITCH }, run: installSkill },
};

export function parseCommand(argv) {
  const args = [...argv];
  let folder = null;
  while (args[0] === '-C') {
    if (args.length < 2) fail('-C needs a folder');
    folder = resolve(folder ?? '.', args[1]);
    args.splice(0, 2);
  }
  const name = args.shift() ?? 'help';
  if (/^(help|--help|-h)$/.test(name)) return { folder, name: 'help', words: args, opts: {} };
  if (/^(--version|-v|version)$/.test(name)) return { folder, name: 'version', words: [], opts: {} };
  if (OPERATIONS.includes(name) && !Object.hasOwn(COMMANDS, name)) fail(`"${name}" is an operation, not a command: kurgu do "${[name, ...args].join(' ')}"`);
  if (!Object.hasOwn(COMMANDS, name)) fail(`unknown command "${name}" (commands: ${Object.keys(COMMANDS).join(', ')})`);
  const { flags = {}, words: [least, most], plain = () => false } = COMMANDS[name];
  const words = [];
  const opts = {};
  while (args.length) {
    const arg = args.shift();
    if (plain(words)) { words.push(arg); continue; }
    if (arg === '--help' || arg === '-h') return { folder, name: 'help', words: [name], opts: {} };
    if (!/^-./.test(arg) || /^-[\d.]/.test(arg)) { words.push(arg); continue; }
    const [flag, joined] = /^(--[^=]+)=(.*)$/s.exec(arg)?.slice(1) ?? [arg];
    if (!Object.hasOwn(flags, flag)) fail(`${name} has no option ${flag}${Object.keys(flags).length ? ` (options: ${Object.keys(flags).join(', ')})` : ''}`);
    const key = flag.replace(/^-+/, '');
    if (flags[flag] === SWITCH) { opts[key] = true; continue; }
    const value = joined ?? args.shift();
    if (value === undefined) fail(`${flag} needs a value; ${usage(name)}`);
    opts[key] = flags[flag](value, flag);
  }
  if (words.length < least || words.length > most) fail(`usage: ${usage(name)}`);
  return { folder, name, words, opts };
}

// "cekim 2-5", "cekim" or "2-5": a source name never starts with a digit.
function target(words, verb) {
  if (words.length > 2) fail(`give one time or range, e.g. kurgu ${verb} ${words[0]} ${words[1]}-${words[2]}`);
  const alone = words.length === 1 && /^[\d.]/.test(words[0]);
  return { target: alone ? undefined : words[0], when: alone ? words[0] : words[1] };
}

// ---- commands

async function projectHere() {
  const project = await import('./project.mjs');
  return { ...project, dir: project.findProjectDir('.') ?? resolve('.') };
}
async function open() {
  const { readProject, dir } = await projectHere();
  return readProject(dir);
}

async function ingest(words, { id, dur, force }) {
  const [{ expandInputs, ingestFile }, { formatIngest }, { ingestWords }, { TRANSCRIPT }, { aboutWords }, { findProjectDir, isOwnOutput, openProject, readProject, dir }] = await Promise.all([import('./ingest.mjs'), import('./format.mjs'), import('./speech.mjs'), import('./transcript.mjs'), import('./tell.mjs'), projectHere()]);
  const here = findProjectDir('.') && await readProject(dir);
  const made = [];
  const files = expandInputs(words, (f) => here && isOwnOutput(here, f) && made.push(f));
  // Words can only be given to a source that is there.
  files.sort((a, b) => TRANSCRIPT.test(a) - TRANSCRIPT.test(b));
  if (within) for (const f of files) if (!inside(within, f)) fail(`${f} is not in the folder`);
  if (dir !== resolve('.')) say(`note: this joins the project in ${dir}; for a separate one here, run kurgu new first`);
  for (const f of made) say(`skipped ${basename(f)}: kurgu made it`);
  if (id && files.length > 1) fail('--id names one source; read the files in one by one');
  let failed = 0;
  let last;
  let origin;
  for (const file of files) {
    try {
      if (TRANSCRIPT.test(file)) {
        last = await ingestWords(dir, file, { id });
        say(`${last.id}  ${aboutWords(last.p, last.id)}`);
        continue;
      }
      last = await ingestFile(dir, file, { id, force, dur, started: ({ dur: d }) => { if (d > 300) say(`reading ${basename(file)}, ${Math.round(d / 60)} minutes long; this takes a while`); } });
      const words = last.source.audio && aboutWords(openProject(dir), last.id);
      say([...formatIngest(last, last.source), ...(words ? [`  ${words}`] : [])]);
      if (last.gaveCanvas) origin = last.id;
    } catch (e) {
      if (!(e instanceof UserError) || files.length === 1) throw e;
      complain(e);
      failed++;
    }
  }
  const { canvas } = last ? openProject(dir).state : {};
  if (canvas) say(`canvas ${canvas.w}x${canvas.h}@${canvas.fps} ${canvas.fit}${origin ? `, taken from ${origin}; to change it: kurgu do "canvas 9:16 fps=30"` : ''}`);
  return failed ? 1 : 0;
}

// Something from the internet: a page tells what can be taken from it, a file is saved and read in.
async function get([address], { as }) {
  const [{ showOn, take }, { formatPage }, { ingestFile }, { formatIngest }, { dir, openProject }] = await Promise.all([import('./web.mjs'), import('./format.mjs'), import('./ingest.mjs'), import('./format.mjs'), projectHere()]);
  const got = await take(dir, address, { as });
  if (got.page) { say(formatPage(got.page)); return; }
  say(got.old ? `the same file is here already: ${basename(got.file)}` : `saved: ${basename(got.file)}`);
  const last = await ingestFile(dir, got.file);
  say(formatIngest(last, last.source));
  say(got.file);
  if (last.source.kind === 'image') say(await showOn(got.file, openProject(dir).at('look', `get-${last.id}.jpg`)));
  else say(`look at it before you use it: kurgu look ${last.id}`);
}

async function look(words, { as, ...opts }) {
  const [{ look: draw }, p] = await Promise.all([import('./look.mjs'), open()]);
  const what = target(words, 'look');
  if (!as) return say((await draw(p, { ...opts, ...what })).lines);
  const { inShape, shapesIn } = await import('./shapes.mjs');
  const shapes = shapesIn(as);
  if (shapes.length > 1 && opts.out) fail('every shape gets a picture of its own; leave out --out');
  if ((what.target ?? 'tl') !== 'tl' || !p.state.clips.length) fail('--as shows how the video looks in another shape, so it goes with the timeline: kurgu look tl --as 9:16');
  for (const shape of shapes) say((await draw(await inShape(p, shape), { ...opts, ...what, target: 'tl' })).lines);
  return undefined;
}

// Names, a range and, for who asks for one, a length, in whatever order: no name starts with a digit.
async function sortOut(words, verb, { length } = {}) {
  const { checkRange, isTime, parseTime } = await import('./timeparse.mjs');
  const names = words.filter((w) => !/^[\d.]/.test(w));
  const lengths = words.filter((w) => /^[\d.]/.test(w) && isTime(w));
  const ranges = words.filter((w) => /^[\d.]/.test(w) && !isTime(w)).map(checkRange);
  const like = (...more) => `kurgu ${verb} ${[...names, ...more].join(' ')}`;
  if (ranges.length > 1) fail(`give one range, "${ranges[0]}" or "${ranges[1]}"`);
  if (!length && lengths.length) fail(`"${lengths[0]}" is a moment; ${verb} takes a range, e.g. ${like(`${lengths[0]}-end`)}`);
  if (length && !lengths.length) fail(`say how many seconds you want, e.g. ${like(...ranges, '20')}`);
  if (lengths.length > 1) fail(`give one length, "${lengths[0]}" or "${lengths[1]}"`);
  if (/f$/i.test(lengths[0])) fail(`give the length in seconds, not "${lengths[0]}"`);
  const long = length && parseTime(lengths[0], 100) / 100;
  if (length && !long) fail(`say how many seconds you want, e.g. ${like(...ranges, '20')}`);
  return { names, when: ranges[0], ...(length ? { seconds: long } : {}) };
}

async function shots(list, opts) {
  const [{ shots: draw }, what, p] = await Promise.all([import('./shots.mjs'), sortOut(list, 'shots'), open()]);
  say((await draw(p, { ...opts, ...what })).lines);
}

async function best(list, opts) {
  const [{ best: pick }, what, p] = await Promise.all([import('./best.mjs'), sortOut(list, 'best', { length: true }), open()]);
  say((await pick(p, { ...opts, ...what })).lines);
}

async function draft(list, { canvas, ...opts }) {
  const [{ draft: make }, { shapesIn }, { formatShow }, { seconds: long, names, when }, { dir }] = await Promise.all([import('./draft.mjs'), import('./shapes.mjs'), import('./format.mjs'), sortOut(list, 'draft', { length: true }), projectHere()]);
  if (when) fail(`draft chooses the moments itself; leave out ${when}, or cut by hand: kurgu best`);
  const shapes = canvas === undefined ? [] : shapesIn(canvas, '--canvas');
  if (shapes.length > 1) fail('--canvas takes one shape; the others when it is finished: kurgu render --final --as 9:16,1:1');
  const r = await make(dir, { ...opts, seconds: long, names, canvas: shapes[0] });
  say([...r.lines, ...formatShow(r.p), ...await notes(r.p)]);
}

async function measure(names) {
  const [{ exposure }, p] = await Promise.all([import('./exposure.mjs'), open()]);
  say((await exposure(p, { names })).lines);
}

async function find(list, opts) {
  const at = list.indexOf('in', 1);
  const [head, names] = at < 0 ? [list, []] : [list.slice(0, at), list.slice(at + 1)];
  if (at > 0 && !names.length) fail('say where to look after "in", e.g. kurgu find foto in cekim');
  if (head.length > 2 || (head.length === 2 && !/^[\d.]/.test(head[1]))) fail(`where to look comes after "in": kurgu find ${head[0]} in ${head.slice(1).join(' ')}`);
  const [{ find: search }, p] = await Promise.all([import('./find.mjs'), open()]);
  const t = target(head, 'find');
  say((await search(p, { ...opts, what: t.target ?? (t.when && 'tl'), at: t.when, names })).lines);
}

async function repeats(names, opts) {
  const [{ repeats: tell }, p] = await Promise.all([import('./repeats.mjs'), open()]);
  say((await tell(p, { ...opts, names })).lines);
}

async function sync(names) {
  const [{ sync: tell }, p] = await Promise.all([import('./sync.mjs'), open()]);
  say((await tell(p, names)).lines);
}

async function fonts([kind], opts) {
  const [{ fonts: tell }, p] = await Promise.all([import('./fontsheet.mjs'), open()]);
  say((await tell(p, { ...opts, kind })).lines);
}

async function transitions(names, opts) {
  const [{ transitions: tell }, p] = await Promise.all([import('./transitions.mjs'), open()]);
  say((await tell(p, { ...opts, names })).lines);
}

async function compare([from, to], opts) {
  const [{ compare: tell }, p] = await Promise.all([import('./compare.mjs'), open()]);
  say((await tell(p, { ...opts, from, to })).lines);
}

async function review(words, opts) {
  const [{ review: tell }, p] = await Promise.all([import('./review.mjs'), open()]);
  say((await tell(p, opts)).lines);
}

async function words(list, opts) {
  const [{ tell }, p] = await Promise.all([import('./tell.mjs'), open()]);
  say((await tell(p, { ...opts, ...target(list, 'words') })).lines);
}

async function clip(words, opts) {
  const [{ clip: make }, p] = await Promise.all([import('./clip.mjs'), open()]);
  const t = target(words, 'clip');
  if (!t.when) fail(`clip needs a range, e.g. kurgu clip ${t.target ?? 'tl'} 0-20, or 0-end for all of it`);
  say((await make(p, { ...opts, ...t })).lines);
}

async function watch(words, { new: fresh, allow: yes, forbid: no }) {
  const [{ watch: ask }, { allow, askedFor, isAllowed }, p] = await Promise.all([import('./watch.mjs'), import('./consent.mjs'), open()]);
  const at = (f) => p.at(f);
  if (yes || no) {
    if (words.length || fresh || (yes && no)) fail(`${yes ? '--allow' : '--forbid'} stands alone: kurgu watch ${yes ? '--allow' : '--forbid'}`);
    allow(at, !!yes);
    return say(yes ? 'Neon may watch what is in this folder: small copies go to Google, and only when kurgu watch is called; to take it back: kurgu watch --forbid' : 'nothing goes to Neon any more; what it has written down stays');
  }
  const { questions, rest } = askedFor(words);
  if (questions.length > 1) fail('ask one question at a time, in quotes');
  const [question] = questions;
  if (question?.length > 2000) fail('the question is too long; 2000 letters are enough');
  if (question === undefined && !rest.length && !isAllowed(at)) return say((await ask(p)).lines);
  return say((await ask(p, { ...target(rest, 'watch'), question: question?.trim(), fresh })).lines);
}

async function listen(words, { language = '', new: fresh, fetch: wanted }) {
  const [{ fetchModel, hasModel, listen: write, missing, MODEL }, { filmed }] = await Promise.all([import('./listen.mjs'), import('./project.mjs')]);
  if (language && !/^[a-z]{2,3}$/.test(language)) fail('--language takes a code of two or three letters, such as tr or en');
  if (wanted) {
    if (words.length || fresh || language) fail('--fetch stands alone: kurgu listen --fetch');
    if (hasModel()) return say('the model is here already');
    let last = -1;
    const mb = (share) => Math.round((share * MODEL.size) / 1e6);
    return say(`the model is here: ${await fetchModel({ tell: (share) => { progress?.(share); if (process.stderr.isTTY && mb(share) !== last) process.stderr.write(`\r${last = mb(share)} of ${mb(1)} MB `); } })}`);
  }
  const p = await open();
  const all = filmed(p).filter((id) => p.sources[id].audio);
  const ids = !words.length || words.includes('all') ? all : words;
  if (!ids.length) fail('nothing here has a sound');
  if (!hasModel()) fail(missing());
  return say((await write(p, ids, { language, fresh, tell: progress })).lines);
}

// The key for it lies with the window, and so does the yes of the user.
function audio() { fail('sounds are made in the window of kurgu, where the key for them lies and the user says yes to what they cost: kurgu app, then "Ses üret". What was made lies in the folder "Sesler"; read it in with: kurgu ingest Sesler'); }

async function doOps(words, { f }) {
  const { decodeText, dir } = await projectHere();
  let ops = words[0];
  if (f) {
    if (words.length) fail('give the operations or -f <file>, not both');
    if (!existsSync(f)) fail(`no such file: ${f}`);
    ops = decodeText(readFileSync(f), basename(f));
  } else if (!words.length) fail(`usage: ${usage('do')}`);
  else if (words.length > 1) fail(`quote the operations as one, double quotes outside and single quotes inside, e.g. kurgu do "text 'Merhaba' 0-3"`);
  else if (ops === '-') {
    const parts = [];
    for await (const part of process.stdin) parts.push(part);
    ops = decodeText(Buffer.concat(parts), 'the text');
  }
  const [{ edit }, { formatShow }] = await Promise.all([import('./edit.mjs'), import('./format.mjs')]);
  const { p, lines, touched } = await edit(dir, ops);
  say([...lines, ...formatShow(p, { touched }), ...await notes(p)]);
}

// Trouble with source files is worth a line under every look at the timeline.
async function notes(p) {
  const { overruns, sourceProblems } = await import('./project.mjs');
  return [...sourceProblems(p), ...overruns(p)].map((s) => `note: ${s}`);
}

async function show([range], { json }) {
  const [p, { formatShow, showJson }, { fitRange, parseRange }, { duration }] = await Promise.all([open(), import('./format.mjs'), import('./timeparse.mjs'), import('./timeline.mjs')]);
  if (json) return say(showJson(p));
  let part = {};
  if (range) {
    const end = duration(p.state);
    if (!end) fail('the timeline is empty');
    const { fps } = p.state.canvas;
    const { a, b } = fitRange(parseRange(range, { fps, end }), end, 'the timeline', fps);
    part = { from: a, to: b };
  }
  return say([...formatShow(p, { ...part, sources: true }), ...await notes(p)]);
}

async function step(which, [count]) {
  const n = count === undefined ? 1 : whole(1, 9999)(count, which);
  const [{ dir, openProject, withLock, undo, redo }, { formatShow, changed }] = await Promise.all([projectHere(), import('./format.mjs')]);
  await withLock(dir, 'project', () => {
    const p = openProject(dir, { locked: true });
    const before = p.state;
    const { from, to } = (which === 'undo' ? undo : redo)(p, n);
    say([`v${from} -> v${to}`, ...formatShow(p, { touched: changed(before, p.state) })]);
  });
}

async function log([count]) {
  const [p, { readLog }, { formatLog }] = await Promise.all([open(), import('./project.mjs'), import('./format.mjs')]);
  say(formatLog(readLog(p), p.version, count === undefined ? 20 : whole(1, 9999)(count, 'log')));
}

async function sources() {
  const [p, { formatSources }] = await Promise.all([open(), import('./format.mjs')]);
  say([...formatSources(p), ...await notes(p)]);
}

async function info([id], opts) {
  const [p, { ensureSource }, { sourcePath }, { formatInfo }, { aboutWords }] = await Promise.all([open(), import('./ingest.mjs'), import('./project.mjs'), import('./format.mjs'), import('./tell.mjs')]);
  // Of a video the beat is told only when asked for: looking for it takes a moment.
  const beat = async (src, m) => {
    if (!p.sources[src].audio || !(opts.beats || m || p.sources[src].kind === 'audio')) return [];
    const [{ beatsOf }, { formatBeats }] = await Promise.all([import('./hearing.mjs'), import('./format.mjs')]);
    return formatBeats(p, beatsOf(p, src), { m, all: opts.beats });
  };
  const m = p.state.music.find((x) => x.id === id);
  if (m) { await ensureSource(p, m.src); return say(await beat(m.src, m)); }
  if (!Object.hasOwn(p.sources, id)) fail(`no source "${id}" (sources: ${Object.keys(p.sources).join(', ') || 'none'})`);
  const lines = formatInfo(p, id, await ensureSource(p, id), sourcePath(p, id), opts);
  const words = p.sources[id].audio && aboutWords(p, id);
  say([...lines.slice(0, -1), ...(words ? [words] : []), ...await beat(id), lines.at(-1), ...await notes(p)]);
}

async function check([when], { for: where, ...opts }) {
  if (where !== undefined) {
    if (when || opts.out) fail(`--for looks at the whole video: kurgu check --for ${where}`);
    const [{ suits }, p] = await Promise.all([import('./platform.mjs'), open()]);
    return say((await suits(p, where)).lines);
  }
  const [{ check: run }, { sourceProblems }, p] = await Promise.all([import('./check.mjs'), import('./project.mjs'), open()]);
  return say([...(await run(p, { ...opts, when })).lines, ...sourceProblems(p).map((s) => `note: ${s}`)]);
}

async function render(words, { final, out, encoder, max, as, force }) {
  if (!final && as) fail('--as needs --final; how it will look: kurgu look tl --as 9:16');
  if (!final && (out || encoder || max)) fail(`${out ? '--out' : max ? '--max' : '--encoder'} needs --final; the preview always goes to .kurgu/preview.mp4`);
  const p = await open();
  const { rootOf } = await import('./studio.mjs');
  // A film of the studio is made in all shapes of its idea, into the folder with the others.
  if (final && !as && !out && !max && !encoder && rootOf(p.dir) !== p.dir) {
    const { renderFilm } = await import('./film.mjs');
    return say((await renderFilm(p.dir, { progress })).flatMap((x) => [resolve(rootOf(p.dir), x.name), x.n ? `picture ${x.n}, ${x.shape}` : `${x.shape}, ${x.seconds}s`]));
  }
  if (as) {
    const { renderShapes, shapesIn } = await import('./shapes.mjs');
    for (const r of await renderShapes(p, shapesIn(as), { out, encoder, max, force, progress })) await tellRender(p, r, { final, max, canvas: { ...p.state.canvas, w: r.w, h: r.h } });
    return say((await import('./speech.mjs')).untold(p));
  }
  const { renderFinal, renderPreview } = await import('./render.mjs');
  await tellRender(p, final ? await renderFinal(p, { out, encoder, max, force }) : await renderPreview(p, { force }), { final, max, canvas: p.state.canvas });
  return say(final ? (await import('./speech.mjs')).untold(p) : await notes(p));
}
async function tellRender(p, r, { final, max, canvas: { w, h, fps } }) {
  const { previewSize } = await import('./picture.mjs');
  const length = `${(r.frames / fps).toFixed(2)}s`;
  const took = `${(r.ms / 1000).toFixed(1)}s`;
  const made = `${r.pieces} piece${r.pieces === 1 ? '' : 's'}, ${r.encoded ? `${r.encoded} made now` : 'all ready'}`;
  const lines = [r.file];
  if (final) {
    const sound = r.loudness === null ? 'silent' : `sound ${r.loudness} -> ${r.level} LUFS`;
    const s = r.small ?? { w, h };
    if (r.small) lines.push(`made smaller to stay under ${max} MB: ${s.w}x${s.h}, picture ${s.video} and sound ${s.audio} kbit/s`);
    lines.push(`${length} ${s.w}x${s.h}@${fps} | ${(statSync(r.file).size / 1e6).toFixed(1)} MB | ${r.small ? 'x264' : r.encoder} | ${made} | ${sound} | ${took}`);
  } else {
    const size = previewSize({ w, h });
    lines.push(`${length} ${size.w}x${size.h} | ${r.fresh ? 'already up to date' : `${made} | ${took}`}`);
    if (basename(r.file) !== 'preview.mp4') lines.push('note: preview.mp4 is open in another program, so this is a new file');
  }
  if (r.clipped) lines.push(`note: the sound is too loud in places (${r.clipped} samples cut off); lower a level with vol`);
  say(lines);
}

async function frame([when], opts) {
  const [{ coverMoments, saveFrame }, p] = await Promise.all([import('./frame.mjs'), open()]);
  if (when !== 'best') return say((await saveFrame(p, when, opts)).lines);
  if (opts.out) fail('best only shows which moments there are; then keep one: kurgu frame <time>');
  return say((await coverMoments(p)).lines);
}

async function exportOne([kind, when], opts) {
  const [{ exportAs }, p] = await Promise.all([import('./export.mjs'), open()]);
  say((await exportAs(p, kind.toLowerCase(), { ...opts, when })).lines);
}

async function keep(words, opts) {
  const [{ keepCut, keptCuts }, { dir }] = await Promise.all([import('./kept.mjs'), projectHere()]);
  if (words.length) return say((await keepCut(dir, words.join(' '), opts)).lines);
  if (opts.off || opts.force) fail(`usage: ${usage('keep')}`);
  return say(keptCuts(await open()).lines);
}

async function studioHere() {
  const { dir, openProject } = await projectHere();
  const studio = await import('./studio.mjs');
  return { ...studio, openProject, dir, root: studio.rootOf(dir) };
}
async function know(words) {
  const { root, openProject, know: note, formatNotes } = await studioHere();
  if (!words.length) return say(formatNotes(openProject(root)));
  if (words.length < 2) fail(`usage: ${usage('know')}`);
  return say((await note(root, words[0], words.slice(1).join(' '))).lines);
}
async function idea([first, second, third], { f }) {
  const { dir, root, addIdeas, setIdea, formatIdeas, formatIdea } = await studioHere();
  const isSet = first === 'set';
  if (first !== 'add' && !isSet) {
    if (second !== undefined || f !== undefined) fail(`usage: ${usage('idea')}`);
    return say(first === undefined ? formatIdeas(root) : formatIdea(root, first));
  }
  const given = isSet ? third : second;
  if ((given === undefined) === (f === undefined) || (isSet && second === undefined) || (!isSet && third !== undefined)) fail(`usage: ${usage('idea')}`);
  const json = f === undefined ? given : (await import('./project.mjs')).decodeText(readFileSync(existsSync(f) ? f : fail(`no such file: ${f}`)), f);
  return say((await (isSet ? setIdea(root, second, json, { from: dir }) : addIdeas(root, json))).lines);
}
async function film([id]) {
  const { root } = await studioHere();
  const { openFilm } = await import('./film.mjs');
  const { dir, made } = await openFilm(root, id);
  return say([dir, `${made ? 'made' : 'brought up to date'}; work on it with: kurgu -C "${dir}" show`]);
}
async function openKept(words) {
  const [{ openCut }, { formatShow }, { dir }] = await Promise.all([import('./kept.mjs'), import('./format.mjs'), projectHere()]);
  const { p, lines } = await openCut(dir, words.join(' '));
  say([...lines, ...formatShow(p), ...await notes(p)]);
}

async function photo(names, opts) {
  const [{ savePhotos }, p] = await Promise.all([import('./save.mjs'), open()]);
  const { lines, lost } = await savePhotos(p, names, opts);
  say(lines);
  if (lost.length) fail(lost.join('; '));
}

async function palette([name, when]) {
  const [{ tellColours }, p] = await Promise.all([import('./swatches.mjs'), open()]);
  say(await tellColours(p, name, when));
}

// A scene or music written as code. After every change it is shown, so that nobody makes a film of what they have not seen.
async function draw([name, what, ...more], { f, w, at }) {
  const [drawing, { dir, openProject }] = await Promise.all([import('./drawing.mjs'), projectHere()]);
  if (f !== undefined && (name === undefined || what !== undefined)) fail(`usage: ${usage('draw')}`);
  if (name === undefined) return say(drawing.formatDrawings(openProject(dir)));
  const moments = at?.split(/[\s,]+/).filter(Boolean);
  if (moments && (what !== 'swap' || !moments.length)) fail('--at says which moments are to be seen after swap: kurgu draw --at 0,1.5 <name> swap \'<old>\' \'<new>\'; without a change: kurgu draw <name> look 0 1.5');
  const show = async (times) => say((await drawing.look(dir, name, { times: times ?? moments, tested: !!moments, w })).lines);
  if (f !== undefined) { await drawing.write(dir, name, (await import('./project.mjs')).decodeText(readFileSync(existsSync(f) ? f : fail(`no such file: ${f}`)), f)); return show(); }
  if (what === 'swap') { if (!more.length || more.length % 2) fail(`usage: kurgu draw ${name} swap '<what stands there>' '<what is to stand there>'`); return drawing.swapSeen(dir, name, more, show); }
  if (what === 'like') { if (!more.length || more.length > 2) fail(`usage: kurgu draw ${name} like <the drawing> <size>, e.g. kurgu draw masal_dik like masal 1080x1920`); await drawing.like(dir, name, ...more); return show(); }
  if (what === 'make') { if (more.length) fail(`usage: kurgu draw ${name} make`); return say((await drawing.make(dir, name, { progress: (part) => progress?.(part) })).lines); }
  if (what === 'set') {
    const { parseSet } = await import('./knobs.mjs');
    return drawing.setKnobs(dir, name, parseSet(more), async (knobs) => say((await drawing.look(dir, name, { knobs, w })).lines));
  }
  if (what === 'code') return say(drawing.codeOf(openProject(dir), name));
  if (what === 'look' || what === undefined) return show(more.length ? more : undefined);
  // A word that is neither is no code, but a slip of the pen.
  if (more.length || !/\bexport\b/.test(what)) fail(`usage: ${usage('draw')}`);
  await drawing.write(dir, name, what);
  return show();
}
async function cube([id, name], { force }) {
  const [{ keepLook }, p] = await Promise.all([import('./keep.mjs'), open()]);
  say(keepLook(p, id, name, { force }).lines);
}

async function collage(names, opts) {
  const [{ saveCollage }, p] = await Promise.all([import('./collage.mjs'), open()]);
  say((await saveCollage(p, names, opts)).lines);
}

async function create(words, { size, fps, name }) {
  const [{ openProject, saveProject, withLock }, { parseOps }, { DEFAULT_CANVAS }, { formatShow }] = await Promise.all([import('./project.mjs'), import('./ops.mjs'), import('./timeline.mjs'), import('./format.mjs')]);
  const dir = resolve('.');
  await withLock(dir, 'project', () => {
    if (existsSync(resolve(dir, 'kurgu.json'))) fail(`${dir} is already a project`);
    const p = openProject(dir, { create: true });
    if (name) p.name = name;
    if (size || fps) {
      const [{ op, raw, ...canvas }] = parseOps(`canvas ${size ?? ''} ${fps ? `fps=${fps}` : ''}`);
      p.state.canvas = { ...DEFAULT_CANVAS, ...canvas };
    }
    saveProject(p);
    say(formatShow(p));
  });
}

async function doctor() {
  const { examine } = await import('./doctor.mjs');
  const { findProjectDir } = await projectHere();
  const { lines, healthy } = await examine(findProjectDir('.'));
  say(lines);
  return healthy ? 0 : 1;
}

async function app([folder], { icon }) {
  const [{ launch, places }, { desktop, makeIcon }] = await Promise.all([import('./app/app.mjs'), import('./app/windows.mjs')]);
  if (process.platform !== 'win32') fail('the app runs on Windows only');
  if (icon) {
    if (folder) fail('--icon puts the icon on the desktop and takes no folder');
    const { own } = places();
    mkdirSync(own, { recursive: true });
    say(await makeIcon(await desktop(), own));
    return;
  }
  say(await launch(folder) === 'front' ? 'the app is open already' : 'the app is open');
}

async function installSkill(words, { claude, antigravity }) {
  const { install, places } = await import('./skill.mjs');
  if (!claude && !antigravity) fail(`say for whom: --claude (${places().claude}) and/or --antigravity (${places().antigravity})`);
  say(install([claude && 'claude', antigravity && 'antigravity'].filter(Boolean)));
}

function help([topic]) {
  const [command, operation] = [Object.hasOwn(HELP, topic ?? 'overview') && HELP[topic ?? 'overview'], topic && aboutOperation(topic)];
  if (!command && !operation) fail(`no help for "${topic}" (topics: ${Object.keys(COMMANDS).join(', ')}, and every operation that kurgu help do lists)`);
  say([...(command ? [command] : []), ...(operation ? [`${command ? '\n' : ''}kurgu do "...":\n${operation}`] : [])]);
}
const version = () => say(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);

export async function main(argv) {
  // A reader such as "head" may close early; that is not an error.
  process.stdout.on('error', (e) => { if (e.code === 'EPIPE') process.exit(0); throw e; });
  // A film whose Claude writes programs of its own (claude.mjs): what the tool of the window refuses would be open here.
  if (process.env.KURGU_WITHIN && !/^(--version|-v|version)$/.test(argv[0] ?? '')) { complain(new Error('here kurgu is used with the tool "kurgu", not from the shell')); return 1; }
  return execute(argv);
}

// Runs a command in the current folder and returns what it would print. Only one at a time.
export async function runHere(argv, more = {}) {
  [kept, within, progress] = [[], more.within ?? null, more.progress ?? null];
  try { const code = await execute(argv); return { code, lines: kept }; } finally { [kept, within, progress] = [null, null, null]; }
}

async function execute(argv) {
  try {
    const { folder, name, words, opts } = parseCommand(argv);
    if (folder) {
      if (!existsSync(folder) || !statSync(folder).isDirectory()) fail(`no such folder: ${folder}`);
      process.chdir(folder);
    }
    const run = { help, version }[name] ?? COMMANDS[name].run;
    return (await run(words, opts)) ?? 0;
  } catch (e) {
    if (e instanceof UserError) complain(e);
    else if (process.env.KURGU_DEBUG) throw e;
    else complain(new Error(`unexpected: ${e.message} (set KURGU_DEBUG=1 to see where)`));
    return 1;
  }
}
