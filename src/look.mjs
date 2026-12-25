// Pictures an agent can read: single frames, contact sheets and strips with the sound drawn in.
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';
import { analysePcm, mixToWav, silenceThreshold, WAV_HEAD } from './audio.mjs';
import { prune } from './cache.mjs';
import { HOLD } from './draw.mjs';
import { fail } from './errors.mjs';
import { faultNotes } from './faults.mjs';
import { ffmpeg, pool } from './ff.mjs';
import { findFont } from './fonts.mjs';
import { ensureSource, proxyFile } from './ingest.mjs';
import { readOriginal } from './original.mjs';
import { NO_PROFILE, scaleTo, solid } from './picture.mjs';
import { filmed, isLost, missing, moveInto, recordOutput, safeOutput } from './project.mjs';
import { heightOf, HIGH, LOW, spectrum } from './spectrum.mjs';
import { fmt } from './timeparse.mjs';
import { openView, parseWhen } from './view.mjs';

const GAP = 4;
const GROUND = '0x202020';
const MAX_CELLS = 48;
const even = (n) => Math.max(2, 2 * Math.round(n / 2));
const evenDown = (n) => 2 * Math.floor(n / 2);

// What each agent can take in. Claude reads 28 px squares; others count differently, so no guess.
const PROFILES = {
  claude: { maxW: 1568, tokens: (w, h) => Math.ceil(w / 28) * Math.ceil(h / 28) },
  gemini: { maxW: 1536, tokens: null },
  generic: { maxW: 1280, tokens: null },
};
export function profile(name = process.env.KURGU_PROFILE || 'claude') {
  return PROFILES[name] ?? fail(`KURGU_PROFILE must be ${Object.keys(PROFILES).join(', ')}; got "${name}"`);
}
export const imageTokens = (w, h, name) => profile(name).tokens?.(w, h) ?? null;
export const sizeLine = (w, h) => { const t = imageTokens(w, h); return `${w}x${h}${t ? ` ~${t} tokens` : ''}`; };

// Names stand in a row above each picture, so nothing in the picture is hidden.
const labelSize = (cw) => Math.max(13, Math.min(18, Math.round(cw / 16)));
export const labelBar = (cw) => 2 * Math.ceil((labelSize(cw) + 7) / 2);
// So many letters have room in a label.
export const labelRoom = (cw) => Math.floor((cw - 16) / (labelSize(cw) * 0.56));
const TALLEST_BAR = labelBar(1e4);

export const gridSize = ({ cols, rows, cw, ch, bar }) => ({ W: cols * cw + GAP * (cols + 1), H: rows * (ch + bar) + GAP * (rows + 1) });

// The grid closest to a 16:9 page that wastes few cells and stays inside maxW × maxW. With storeys, so many
// cells that belong together stand one above the other.
export function sheetLayout(n, aspect, { maxW, maxCell = 960, storeys = 1 }) {
  let best = null;
  for (let cols = 1; cols <= n / storeys; cols++) {
    const rows = storeys * Math.ceil(n / storeys / cols);
    const wide = (maxW - GAP * (cols + 1)) / cols;
    const high = ((maxW - GAP * (rows + 1)) / rows - TALLEST_BAR) * aspect;
    const cw = evenDown(Math.min(wide, high, maxCell));
    const ch = even(cw / aspect);
    if (cw < 16 || ch < 16) continue;
    const grid = { cols, rows, cw, ch, bar: labelBar(cw) };
    const { W, H } = gridSize(grid);
    if (H > maxW) continue;
    const cost = Math.abs(Math.log(W / H / (16 / 9))) + 0.6 * (1 - n / (cols * rows));
    if (!best || cost < best.cost) best = { ...grid, W, H, cost };
  }
  if (!best) fail(`${n} picture${n === 1 ? ' does' : 's do'} not fit into ${maxW} points; ask for ${n === 1 ? 'a larger --w' : 'fewer, or a larger --w'}`);
  const { cost, ...layout } = best;
  return layout;
}

function labelFont(p) {
  const file = p.at('fonts', 'label.ttf');
  if (!existsSync(file)) { mkdirSync(p.at('fonts'), { recursive: true }); copyFileSync(findFont(), file); }
  return 'fonts/label.ttf';
}

const word = (text) => text.replace(/[^\w .|+#-]/g, ' ');
const drawLabel = (font, text, { size, x, y, when = '' }) => `drawtext=fontfile=${font}:text='${word(text)}':expansion=none:fontsize=${size}:fontcolor=white:x=${x}:y=${y}${when}`;

// Reads single frames through one decoder: a list of one-frame stretches.
function frameList(cells, fps) {
  const sec = (f) => (f / fps).toFixed(6);
  return `ffconcat version 1.0\n${cells.map((c) => `file '${c.file}'\ninpoint ${sec(c.frame)}\noutpoint ${sec(c.frame + 0.5)}\nduration ${sec(1)}\n`).join('')}`;
}

// Pictures here follow the HD colour rules; every program shows a JPEG by the older ones.
export const forPage = (file) => (/\.jpe?g$/i.test(file) ? ['scale=out_color_matrix=bt601:out_range=pc', 'format=yuvj420p'] : []);

const unique = () => `${process.pid}-${Math.random().toString(36).slice(2, 8).padEnd(6, '0')}`; // tidy() knows them by this

// Scratch files in the cache folder itself, because ffmpeg reads paths in a list relative to it.
export async function withFiles(p, names, work) {
  const files = names.map((n) => n.replace(/(\.\w+)$/, `.${unique()}$1`));
  try { return await work(...files); } finally { for (const f of files) rmSync(p.at(f), { force: true }); }
}

// Lines every tenth of a picture, light ones with a dark one beside them to be seen on anything, and how many
// percent they are at, along all four edges.
function gridLines(font, w, h) {
  const at = (n, k) => Math.round((n * k) / 10);
  const box = (x, y, bw, bh, colour) => `drawbox=x=${x}:y=${y}:w=${bw}:h=${bh}:color=${colour}:t=fill`;
  const size = Math.max(11, Math.min(16, Math.round(w / 50)));
  const [lines, labels] = [[], []];
  for (let k = 1; k < 10; k++) {
    const [x, y, light] = [at(w, k), at(h, k), k === 5 ? 'yellow@0.9' : 'white@0.75'];
    lines.push(box(x, 0, 1, h, light), box(x + 1, 0, 1, h, 'black@0.6'), box(0, y, w, 1, light), box(0, y + 1, w, 1, 'black@0.6'));
    if (k % 2) continue;
    const [wide, high] = [Math.round(size * 1.35), size + 2];
    for (const [bx, by] of [[x - wide / 2, 0], [x - wide / 2, h - high], [0, y - high / 2], [w - wide, y - high / 2]].map((v) => v.map(Math.round))) {
      labels.push(box(bx, by, wide, high, 'black@0.8'), drawLabel(font, String(k * 10), { size, x: bx + 2, y: by + Math.round(size * 0.18) }));
    }
  }
  return [...lines, ...labels];
}

// cells: [{ file, frame, label, mark }] drawn left to right, top to bottom; mark is the colour of a
// line at the left edge.
// input: where the pictures come from, if not from files named in the cells.
export async function drawSheet(p, { cells, fps, layout, out, grid, input }) {
  const { cols, rows, cw, ch, bar } = layout;
  const font = labelFont(p);
  const size = labelSize(cw);
  const y = Math.round((bar - size * 0.72) / 2); // digits are 0.72 of the font size high
  await withFiles(p, ['sheet.ffconcat'], async (list) => {
    if (!input) writeFileSync(p.at(list), frameList(cells, fps));
    const at = (i) => `:enable='eq(n,${i})'`;
    const draw = cells.flatMap((c, i) => [
      ...(c.mark ? [`drawbox=x=0:y=0:w=6:h=ih:color=${c.mark}:t=fill${at(i)}`] : []),
      drawLabel(font, c.label, { size, x: c.mark ? 12 : 4, y, when: at(i) }),
    ]);
    const filter = [`scale=${cw}:${ch}:flags=area`, 'setsar=1', ...(grid ? ['format=yuv444p', ...gridLines(font, cw, ch)] : []), `pad=${cw}:${ch + bar}:0:${bar}:color=${GROUND}`, ...draw, ...(cells.length > 1 ? [`tile=${cols}x${rows}:padding=${GAP}:margin=${GAP}:color=${GROUND}`] : []), ...forPage(out)];
    await ffmpeg([...(input ?? ['-f', 'concat', '-safe', '0', '-i', list]), '-vf', filter.join(','), '-fps_mode', 'passthrough', '-frames:v', '1', '-update', '1', '-q:v', '2', out], { cwd: p.cache, what: 'drawing the picture' });
  });
}

// Pictures of any shape side by side, each whole and with its label: photos, and moments of videos, at a
// second (at) of a small copy. A cell without a file stays empty.
export async function drawCells(p, { cells, layout, out }) {
  const { cols, rows, cw, ch, bar } = layout;
  const font = labelFont(p);
  const size = labelSize(cw);
  const cell = ({ label }, i) => `[${i}:v]trim=end_frame=1,scale=${cw}:${ch}:force_original_aspect_ratio=decrease:flags=area,format=yuv444p,setsar=1,setpts=0,pad=${cw}:${ch + bar}:(ow-iw)/2:${bar}+(${ch}-ih)/2:color=${GROUND},${drawLabel(font, label, { size, x: 4, y: Math.round((bar - size * 0.72) / 2) })}[c${i}]`;
  const graph = [...cells.map(cell), `${cells.map((_, i) => `[c${i}]`).join('')}concat=n=${cells.length},${[`tile=${cols}x${rows}:padding=${GAP}:margin=${GAP}:color=${GROUND}`, ...forPage(out)].join(',')}[o]`];
  const none = ['-f', 'lavfi', '-i', `color=c=${GROUND}:s=${cw}x${ch}:d=0.04`];
  await ffmpeg([...cells.flatMap(({ file, at }) => (file ? [...(at === undefined ? [] : ['-noaccurate_seek', '-ss', at.toFixed(6)]), '-i', file] : none)), '-filter_complex', graph.join(';'), '-map', '[o]', '-frames:v', '1', '-update', '1', '-q:v', '2', out], { cwd: p.cache, what: 'drawing the pictures' });
}

// The layout for pictures of these shapes, w to h.
export function cellLayout(shapes, w) {
  const sorted = shapes.toSorted((a, b) => a - b);
  return sheetLayout(shapes.length, Math.max(0.6, Math.min(1.8, sorted[sorted.length >> 1])), { maxW: Math.min(w ?? profile().maxW, 2576) });
}

// Which photos: all of them, or from one number to another.
function photosOf(p, when) {
  const all = filmed(p).filter((id) => p.sources[id].kind === 'image');
  if (!all.length) fail('there is no photo here; bring one in with: kurgu ingest <photo>');
  const [, from, to] = when === undefined ? [null, 1, Math.min(all.length, MAX_CELLS)] : /^(\d+)(?:-(\d+|end))?$/.exec(when) ?? fail(`which photos? say from which number to which, e.g. kurgu look photos ${Math.min(all.length, MAX_CELLS + 1)}-end`);
  const last = to === 'end' ? all.length : Math.min(all.length, Number(to ?? from));
  if (from < 1 || from > last) fail(`there are ${all.length} photos`);
  return { all, first: Number(from), last: Math.min(last, Number(from) + MAX_CELLS - 1) };
}

async function lookAtPhotos(p, when, { w, io, kind }) {
  const { all, first, last } = photosOf(p, when);
  if (kind) fail(['--grid', '--hq'].includes(kind) ? `${kind} is for one of them, e.g. look ${all[0]} ${kind}` : `${kind} is for videos and sounds, not for photos`);
  const ids = all.slice(first - 1, last);
  const metas = await pool(4, ids.map((id) => () => ensureSource(p, id)));
  const layout = cellLayout(metas.map((m) => m.proxy.w / m.proxy.h), w);
  const cells = ids.map((id) => ({ label: id, file: proxyFile(p, id) }));
  const r = await deliver(p, 'look', `photos_${first}-${last}.jpg`, io, async (tmp) => { await drawCells(p, { cells, layout, out: tmp }); return { w: layout.W, h: layout.H, layout }; });
  const which = ids.length === all.length ? `${all.length} photo${all.length > 1 ? 's' : ''}` : `photos ${first} to ${last} of ${all.length}`;
  return { ...r, lines: [r.file, `${sizeLine(r.w, r.h)} | ${which}: ${ids.join(' ')}`, ...(last < all.length ? [`the next ones: kurgu look photos ${last + 1}-end`] : [])] };
}

// The row of pictures of a strip, as wide cells as fit. Where the picture jumps a new cell begins,
// so every clip and scene shows, and its first and last pixel are where it starts and ends.
function filmCells({ a, b, W, cw, breaks }) {
  const x = (f) => Math.round(((f - a) / (b - a)) * W);
  const inside = breaks.filter((f) => f > a && f < b);
  const edges = [a, ...(inside.length <= 60 ? inside : []), b];
  return edges.slice(1).flatMap((q, i) => {
    const [p, left, right] = [edges[i], x(edges[i]), x(q)];
    const n = Math.ceil((right - left) / cw - 0.02);
    return Array.from({ length: n }, (_, k) => {
      const [from, to] = [k, k + 1].map((j) => Math.round(left + ((right - left) * j) / n));
      return { w: to - from, frame: Math.min(q - 1, p + Math.floor(((k + 0.5) * (q - p)) / n)) };
    });
  });
}

const STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800];
const WAVE = 130;
const RULER = 26;
const TONES = 220;

// Frames over the sound or, with "tones", what the sound is made of over how loud it is.
async function drawStrip(p, view, { a, b, maxW, out, tones }) {
  const { fps } = view;
  const size = tones ? null : view.size;
  const count = !size ? 0 : Math.min(b - a, size.w >= size.h * 1.2 ? 8 : size.w >= size.h * 0.8 ? 12 : 16);
  const cw = size ? evenDown(maxW / count) : 0;
  const W = size ? Math.min(cw, even((size.w / size.h) * 400)) * count : maxW;
  const ch = size ? even((W / count) * (size.h / size.w)) : tones ? TONES : 0;
  const { own, music, sounds, pauses, name: heard } = await view.wave();
  if (tones && !own.length && !music.length) fail(`${view.id === 'tl' ? view.name : `"${view.id}"`} has no sound`);
  const font = labelFont(p);
  const x = (f) => Math.round(((f - a) / (b - a)) * W);
  const step = STEPS.find((s) => ((b - a) / fps) / s <= 14) ?? 3600;
  const first = Math.ceil(a / fps / step - 1e-9);
  const ticks = [];
  for (let k = first; k * step <= b / fps + 1e-9; k++) ticks.push(k * step);
  const seen = (list) => list.map(([p0, p1]) => [Math.max(a, p0), Math.min(b, p1)]).filter(([p0, p1]) => p1 > p0);
  const quiet = seen(pauses);
  const cuts = view.cuts.filter((c) => c.at > a && c.at < b);

  const lines = [];
  await withFiles(p, ['strip.ffconcat', 'own.wav', 'music.wav', 'all.wav', 'tones.rgb'], async (list, ...wavs) => {
    const inputs = [];
    const graph = [];
    let n = 0;
    if (count) {
      const cells = filmCells({ a, b, W, cw: W / count, breaks: [...cuts.map((c) => c.at), ...view.scenes] });
      writeFileSync(p.at(list), frameList(await view.locate(cells.map((c) => c.frame)), fps));
      inputs.push('-f', 'concat', '-safe', '0', '-i', list);
      const each = (k) => cells.map((_, i) => `[${k}${i}]`).join('');
      // A cell can be a hair wider than a picture would be: then all of them are drawn as wide as that.
      const wide = Math.max(W / count, ...cells.map((c) => c.w));
      graph.push(
        `[0:v]scale=${wide}:${ch}:flags=area,setsar=1,format=yuv444p,split=${cells.length}${each('s')}`,
        ...cells.map((c, i) => `[s${i}]select='eq(n,${i})',setpts=0,crop=${c.w}:${ch}[t${i}]`),
        `${each('t')}${cells.length > 1 ? `hstack=inputs=${cells.length}` : 'null'},format=rgb24[f]`,
      );
      n = 1;
    }
    if (tones) {
      const [, , all, picture] = wavs;
      const { over, most } = mixToWav({ fps, from: a, frames: b - a, items: [...own, ...music], out: p.at(all) });
      writeFileSync(p.at(picture), spectrum(p.at(all), { W, H: ch, skip: WAV_HEAD }));
      lines.push(levelNote(p.at(all)), ...await faultNotes(view.p, { sounds, a, b, fps, over, most }));
      inputs.push('-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${ch}`, '-i', picture);
      const at = [[100, '100 Hz'], [1000, '1 kHz'], [10000, '10 kHz']].map(([hz, text]) => [heightOf(hz, ch), text]);
      graph.push(`[0:v]setsar=1,${at.flatMap(([y, text]) => [`drawbox=x=0:y=${y}:w=${W}:h=1:color=white@0.35:t=fill`, `drawbox=x=0:y=${y + 1}:w=58:h=17:color=black@0.55:t=fill`, drawLabel(font, text, { size: 14, x: 4, y: y + 3 })]).join(',')},format=rgb24[f]`);
      n = 1;
    }
    // The music lies behind the sound of the clips: it shows where it is louder, or alone.
    const waves = [[music, '0xC46A1B'], [own, '0x4FC3F7']].filter(([items]) => items.length).map(([items, colour], i) => {
      mixToWav({ fps, from: a, frames: b - a, items, out: p.at(wavs[i]) });
      inputs.push('-i', wavs[i]);
      graph.push(`[${n}:a]aformat=channel_layouts=mono,showwavespic=s=${W}x${WAVE}:colors=${colour}:scale=sqrt,setpts=0,format=rgba,colorkey=black:0.2[w${i}]`);
      n++;
      return i;
    });
    const ground = [`color=black:s=${W}x${WAVE}:d=0.1,format=rgb24`, ...quiet.slice(0, 200).map(([p0, p1]) => `drawbox=x=${x(p0)}:y=0:w=${Math.max(1, x(p1) - x(p0))}:h=${WAVE}:color=0x00501F:t=fill`),
      ...(waves.length ? [] : [drawLabel(font, 'no sound', { size: 18, x: 10, y: 10 })])];
    graph.push(`${ground.join(',')}[g0]`, ...waves.map((i) => `[g${i}][w${i}]overlay=format=rgb[g${i + 1}]`));
    graph.push(`[g${waves.length}]format=rgb24,setsar=1,pad=${W}:${WAVE + RULER}:0:0:${GROUND}[w]`);
    const marks = [
      ...[[tones ? [] : view.scenes, 'yellow'], [cuts.map((c) => c.at), 'red']].flatMap(([list, colour]) => list.filter((f) => f > a && f < b).slice(0, 200)
        .map((f) => `drawbox=x=${Math.max(0, x(f) - 1)}:y=0:w=2:h=${ch + WAVE}:color=${colour}:t=fill`)),
      ...ticks.map((t) => `drawbox=x=${Math.min(W - 1, x(t * fps))}:y=${ch + WAVE}:w=1:h=7:color=white:t=fill`),
      ...ticks.filter((t) => x(t * fps) < W - 40).map((t) => drawLabel(font, step < 1 ? t.toFixed(1) : String(t), { size: 16, x: x(t * fps) + 3, y: ch + WAVE + 7 })),
    ];
    graph.push(`${count || tones ? '[f][w]vstack' : '[w]null'}${[...marks, ...forPage(out)].map((m) => `,${m}`).join('')}[o]`);
    await ffmpeg([...inputs, '-filter_complex', graph.join(';'), '-map', '[o]', '-frames:v', '1', '-update', '1', '-q:v', '2', out], { cwd: p.cache, what: 'drawing the strip' });
  });

  const few = (all, show) => (all.length ? `${all.slice(0, 14).map(show).join(' ')}${all.length > 14 ? ` (+${all.length - 14} more)` : ''}` : '');
  if (cuts.length) lines.push(`cuts: ${few(cuts, (c) => `${fmt(c.at, fps)} (${c.left.id}|${c.right.id})`)}`);
  const scenes = view.scenes.filter((f) => !tones && f > a && f < b);
  if (scenes.length) lines.push(`scene changes: ${few(scenes, (f) => fmt(f, fps))} (yellow)`);
  if (quiet.length) lines.push(`silence: ${few(quiet, ([p0, p1]) => `${fmt(p0, fps)}-${fmt(p1, fps)}`)} (green)`);
  return { w: W, h: ch + WAVE + RULER, lines, ...(tones ? { spectrum: { W, H: ch } } : {}),
    about: tones ? `from ${LOW} Hz at the bottom to ${HIGH / 1000} kHz, over its wave` : `${size ? 'frames over ' : ''}${own.length + music.length ? heard : 'no sound'}` };
}

function levelNote(file) {
  const { peak, levels } = analysePcm(file, { skip: WAV_HEAD });
  const { floor, speech } = silenceThreshold(levels);
  return `loud parts ${Math.round(speech)} dB, quiet parts ${Math.round(floor)} dB, peak ${Math.round(peak)} dB`;
}

// The original file at full size, for small print and fine detail.
async function drawOriginal(p, view, { at, w, out }) {
  const { meta } = view;
  if (!meta?.proxy) fail(view.id === 'tl' ? '--hq works on a source, not on the timeline' : `"${view.id}" has no picture`);
  if (isLost(p, view.id)) fail(missing(p, view.id));
  const info = meta.probe;
  const width = even(Math.min(w ?? 2576, info.w));
  const height = even((info.h * width) / info.w);
  await readOriginal(p, view.id, { meta, at, n: 1 }, ({ input, pick, notes, rest }) => ffmpeg([
    ...input, '-map', `0:${info.video}`, '-vf', [pick, solid(info) + scaleTo(width, height, info), HOLD, NO_PROFILE, ...forPage(out)].join(','),
    '-frames:v', '1', '-update', '1', '-q:v', '2', ...notes, out, ...rest,
  ], { cwd: p.cache, what: 'reading the original' }));
  return { w: width, h: height };
}

// Where a result goes: the cache, or the file the caller asked for.
export async function deliver(p, folder, name, { out, force, types }, work) {
  const target = out ? safeOutput(p, out, { force }) : p.at(folder, name);
  if (out && !types.includes(extname(out).toLowerCase())) fail(`--out must end in ${types.filter((t) => t !== '.jpeg').join(' or ')}`);
  mkdirSync(p.at(folder), { recursive: true });
  const tmp = `${folder}/${unique()}.tmp${extname(target)}`;
  try {
    const r = await work(tmp);
    moveInto(p.at(tmp), target);
    if (out) recordOutput(p, target);
    prune(p.at(folder), folder === 'look' ? 300e6 : 1e9, [target]);
    return { ...r, file: target };
  } finally { rmSync(p.at(tmp), { force: true }); }
}

export async function look(p, { target, when, n = 16, dense, strip, sound, grid, hq, w, out, force } = {}) {
  if (n < 1 || n > MAX_CELLS) fail(`-n must be between 1 and ${MAX_CELLS}`);
  const kinds = Object.entries({ sound, grid, strip, hq, dense }).filter(([, on]) => on).map(([name]) => `--${name}`);
  if (kinds.length > 1 && (sound || grid)) fail(`${kinds[0]} and ${kinds[1]} are two pictures; ask for one`);
  const { maxW } = profile();
  const io = { out, force, types: ['.jpg', '.jpeg', '.png'] };
  if (target === 'photos' && !Object.hasOwn(p.sources, target)) return lookAtPhotos(p, when, { w, io, kind: kinds[0] });
  const view = await openView(p, target);
  const { fps, frames, size } = view;
  const wanted = parseWhen(view, when);
  // A photo looks the same all the time.
  const still = view.meta?.kind === 'image';
  const t = still ? { at: wanted.at ?? wanted.a } : wanted;
  const secs = (f) => fmt(f, fps);
  const name = (tail) => `${view.file}_${tail}.jpg`;
  if (grid && !size) fail(`"${view.id}" has no picture`);
  const done = (r, about, extra = []) => ({ ...r, lines: [r.file, `${sizeLine(r.w, r.h)} | ${about}`, ...extra] });

  if (hq) {
    if (t.at === undefined) fail('--hq shows one moment, e.g. look cekim 12.4 --hq');
    const r = await deliver(p, 'look', name(`${secs(t.at)}_hq`), io, (tmp) => drawOriginal(p, view, { at: t.at, w, out: tmp }));
    return done(r, `${still ? view.about : `${view.name} at ${secs(t.at)}`}, original file`);
  }
  if (strip || sound || !size) {
    const [a, b] = t.at === undefined ? [t.a, t.b] : [Math.max(0, t.at - 3 * fps), Math.min(frames, t.at + 3 * fps)];
    const r = await deliver(p, 'look', name(`${secs(a)}-${secs(b)}_${sound ? 'sound' : 'strip'}`), io, (tmp) => drawStrip(p, view, { a, b, maxW: even(w ?? maxW), out: tmp, tones: sound }));
    return done(r, `${view.name} ${secs(a)}-${secs(b)}, ${r.about}`, r.lines);
  }

  if (grid && t.at === undefined) fail(`--grid shows one moment, e.g. look ${view.id} ${(frames / 2 / fps).toFixed(1)} --grid`);
  let at;
  let about;
  let tail;
  if (dense && !still) {
    const { step } = view;
    const count = Math.min(when && t.at === undefined ? Math.min(n, Math.ceil((t.b - t.a) / step)) : 12, Math.ceil(frames / step));
    const from = Math.max(0, Math.min(t.at === undefined ? t.a : t.at - (count * step) / 2, frames - 1 - (count - 1) * step));
    at = Array.from({ length: count }, (_, i) => Math.floor(from) + i * step);
    about = `${count} consecutive frames of ${view.name} from ${secs(at[0])}`;
    tail = `${secs(at[0])}_dense${count}`;
  } else if (t.at !== undefined) {
    at = [t.at];
    about = `${still ? view.about : `${view.name} at ${secs(t.at)}`}${grid ? ', with a line every 10%' : ''}`;
    tail = `${secs(t.at)}${grid ? '_grid' : ''}`;
  } else {
    const count = Math.min(n, t.b - t.a);
    at = Array.from({ length: count }, (_, i) => t.a + Math.floor(((i + 0.5) * (t.b - t.a)) / count));
    about = `${count} frames of ${view.name} ${secs(t.a)}-${secs(t.b)}, one every ${((t.b - t.a) / count / fps).toFixed(2)}s`;
    tail = `${secs(t.a)}-${secs(t.b)}_n${count}`;
  }
  const single = at.length === 1;
  let layout;
  if (single) {
    const cw = even(Math.min(w ?? 960, size.w));
    const [ch, bar] = [even((cw * size.h) / size.w), labelBar(cw)];
    layout = { cols: 1, rows: 1, cw, ch, bar, W: cw, H: ch + bar };
  } else layout = sheetLayout(at.length, size.w / size.h, { maxW: Math.min(w ?? maxW, 2576), maxCell: size.w });
  const cells = (await view.locate(at)).map((c, i) => ({ ...c, label: view.label(at[i]) }));
  const r = await deliver(p, 'look', name(tail), io, async (tmp) => {
    await drawSheet(p, { cells, fps, layout, out: tmp, grid });
    return { w: layout.W, h: layout.H, layout };
  });
  const { crop, frame } = (grid && still && p.state.photos[view.id]) || {};
  if (!crop) return done(r, about, frame ? ['note: crop= counts in the photo without its frame'] : []);
  const [x, y, across, down] = crop.split(',').map(parseFloat);
  return done(r, about, [`note: crop= counts in the whole photo; what is seen here ${frame ? 'inside its frame ' : ''}is ${x}-${Number((x + across).toFixed(2))}% across and ${y}-${Number((y + down).toFixed(2))}% down of it`]);
}
