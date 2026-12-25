// What the window draws: the whole project in one object, every time in whole canvas frames, and the
// small pictures and waves that fill the clips.
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { basename } from 'node:path';
import { settle } from '../cache.mjs';
import { bared } from '../effects.mjs';
import { UserError } from '../errors.mjs';
import { ffmpeg } from '../ff.mjs';
import { developedSize, shapeOf } from '../geometry.mjs';
import { ensureSource, metas, proxyFile, readLevels, readMeta } from '../ingest.mjs';
import { moves } from '../motion.mjs';
import { speedOf } from '../pace.mjs';
import { hash } from '../plan.mjs';
import { panel } from '../over.mjs';
import { DRAWN, filmMark, isLost, markOf, originOf, signature, sourcePath, versions } from '../project.mjs';
import { captionSize, captionsOf } from '../speech.mjs';
import { styled, usualFont } from '../fonts.mjs';
import { inkOf } from '../moving.mjs';
import { nameSize, prepareText, titleSize } from '../text.mjs';
import { hexOf } from '../colors.mjs';
import { clipStarts, DEFAULT_CANVAS, duration, meant } from '../timeline.mjs';
import { toneOf } from '../tone.mjs';

// What is made of a file is called by its name.
const MADE = { back: 'geriye', course: 'hız geçişi', still: 'duran kare' };
const OWN = {
  card: 'renkli zemin', arrow: 'ok', line: 'çizgi', circle: 'daire', box: 'kutu',
  whoosh: 'vınlama', pop: 'pıt', click: 'tık', ding: 'çın', boom: 'güm', riser: 'yükselen ses', shutter: 'deklanşör', tick: 'saat tıkı',
};
// One picture holds the strip of a source: so many small ones, this high, in rows of 16.
const [MOST, HIGH, COLS] = [240, 72, 16];
const STRIP = 1; // raise when the strips are made in another way

function stripShape(meta) {
  if (!meta?.proxy) return null;
  const { frames, kind, proxy } = meta;
  const every = kind === 'image' ? frames : Math.max(1, Math.ceil(frames / MOST));
  return { n: Math.ceil(frames / every), cols: COLS, every, frames, w: 2 * Math.round((HIGH * proxy.w) / proxy.h / 2), h: HIGH };
}

// What is set for the picture of a piece or a photo: its light and colours, how it is turned and cut, and
// how many parts of it are treated in their own way. moves: the frame goes over the picture. steady: it is held still.
function look(x) {
  const [tone, shape] = [toneOf(x), shapeOf(x)];
  return { ...(tone ? { tone } : {}), ...(shape ? { shape } : {}), ...(x.areas?.length ? { areas: x.areas.length } : {}), ...(moves(x) ? { moves: true } : {}), ...(x.steady ? { steady: true } : {}) };
}
// A mark that stays the same while only light and colours change: a frame without them stays the same too.
function paleOf({ state }) {
  const { clips, overs, photos } = state;
  const bare = { ...state, clips: clips.map(bared), overs: overs.map(bared), photos: Object.fromEntries(Object.entries(photos).map(([id, x]) => [id, bared(x)]).filter(([, x]) => Object.keys(x).length)) };
  return filmMark({ state: bare });
}
// The files with looks that somebody put beside the videos.
const looksIn = (dir) => { try { return readdirSync(dir).filter((f) => /\.cube$/i.test(f)).sort((a, b) => a.localeCompare(b, 'tr')); } catch { return []; } };

// film: how many frames the source has there at its own speed; null where that sets no limit. cut: which
// of them a clip was cut to, not always whole ones. raw: how large a photo is without its settings.
// What Claude drew or composed lies in a folder of its own.
const isDrawn = (path) => new RegExp(`(^|[\\\\/])${DRAWN}[\\\\/][^\\\\/]+$`).test(path);
export function boardOf(p) {
  const { state } = p;
  const { w, h, fps } = state.canvas ?? DEFAULT_CANVAS;
  const total = duration(state);
  const starts = clipStarts(state);
  const known = metas(p);
  const name = (id) => { const { made, path } = p.sources[id]; return !made ? basename(path) : made.of ? `${name(made.of)} (${MADE[made.how]})` : OWN[made.name ?? made.kind ?? made.how]; };
  const framesOf = (id) => { const { kind, dur } = p.sources[id]; return kind === 'audio' ? Math.floor(dur * fps) : Math.round(dur * fps); };
  const cutOf = (c) => { const { a, b } = meant(c, framesOf(c.src), fps); return [a, b]; };
  const ratioOf = (box) => box.w / box.h;
  const piece = (x) => ({ id: x.id, src: x.src, name: name(x.src), kind: p.sources[x.src].kind, vol: x.vol ?? 0, mute: !!x.mute, ...(x.voice ? { voice: x.voice } : {}), ...(x.level ? { level: x.level } : {}), ...(x.part ? { ratio: ratioOf(panel(x.part, { w, h })) } : {}) });

  return {
    dir: p.dir, name: p.name, version: p.version, mark: markOf(p), film: filmMark(p), pale: paleOf(p), last: Math.max(p.version, ...(existsSync(p.at('history')) ? versions(p) : [])),
    canvas: { w, h, fps }, total, looks: looksIn(p.dir), usual: usualFont()?.name,
    clips: state.clips.map((c, i) => ({
      ...piece(c), start: starts[i], in: c.in, out: c.out, speed: speedOf(c), cut: cutOf(c), film: framesOf(c.src), ...(c.fade ? { fade: c.fade } : {}), ...look(c),
    })),
    overs: state.overs.map((o) => ({
      ...piece(o), start: o.start, end: o.end === Infinity ? Math.max(total, o.start) : o.end, open: o.end === Infinity, in: o.in, small: !!o.pos,
      // A small photo can stand for any time.
      film: o.pos && p.sources[o.src].kind === 'image' ? null : framesOf(o.src), sound: p.sources[o.src].audio === true, ...(o.pos && known(o.src)?.probe.alpha ? { clear: true } : {}), ...look(o),
    })),
    texts: state.texts.map(({ id, text, start, end, pos, enter, leave, ...t }) => ({ id, text, start, end, pos, ...lettersOf(t, t.bar ? nameSize({ w, h }) : titleSize({ h })), ...areaOf(p, { text, pos, ...t }), ...(t.fade ? { fade: t.fade } : {}), ...(enter ? { enter } : {}), ...(leave ? { leave } : {}) })),
    captions: state.captions ? said(p) : null,
    notes: (state.notes ?? []).map(({ id, start, text }) => ({ id, at: start, text })),
    music: state.music.map((m) => ({ ...piece(m), at: m.at, in: m.in, out: m.out, end: Math.max(m.at + 1, Math.min(m.at + m.out - m.in, total || Infinity)), duck: m.duck ?? 0, film: framesOf(m.src) })),
    sources: Object.entries(p.sources).map(([id, s]) => {
      const file = sourcePath(p, id);
      const there = !isLost(p, id);
      const meta = known(id);
      const photo = state.photos[id] ?? {};
      const { w: across, h: down } = developedSize({ w: s.w ?? 0, h: s.h ?? 0 }, state.photos[id]);
      return {
        id, name: name(id), kind: s.kind, dur: s.dur, w: across, h: down, audio: s.audio === true, lost: !there, changed: there && !s.made && !!s.sig && signature(file) !== s.sig, ...(s.made ? { made: s.made.how, of: originOf(p, id) } : {}), ...(!s.made && isDrawn(s.path) ? { drawn: true } : {}),
        // Pictures and waves are drawn anew when this changes.
        sig: meta ? hash([STRIP, meta.sig, meta.fps, meta.frames]) : null, strip: stripShape(meta),
        ...(s.kind === 'image' ? { raw: [s.w, s.h], ...(meta?.probe.alpha ? { clear: true } : {}), ...look(photo), ...(photo.frame ? { frame: photo.frame } : {}) } : {}),
      };
    }),
  };
}

// How the letters of a title are, or of the captions.
// font: only if one was chosen. bold and italic tell how the letters are, whoever wanted it. edge: how thick, in percent of the letters.
const inkIn = (t) => { const { box, edge, shadow } = inkOf(t); return { edge: Math.round(edge.thick * 1000) / 10, edgeRgb: `#${edge.rgb}`.toLowerCase(), shadow: Math.round(shadow * 100), boxRgb: `#${box?.rgb ?? '000000'}`.toLowerCase(), boxSeen: Math.round((box?.seen ?? 0.6) * 100) }; };
const lettersOf = ({ font, size, color = 'white', box, bold, italic, ...ink }, usual) => ({ ...(font ? { font } : {}), size: size ?? usual, rgb: `#${hexOf(color)}`.toLowerCase(), box: !!box, ...inkIn({ box, ...ink }), ...(ink.bar ? { bar: `#${hexOf(ink.bar)}`.toLowerCase() } : {}), ...ifThere(() => { const s = styled(font, { bold, italic }); return { bold: s.bold, italic: s.italic }; }) });
// Where it is in the picture. A font that is not there any more is told elsewhere.
const areaOf = (p, { text, pos, font, size, bold, italic, count, bar, side }) => ifThere(() => ({ area: prepareText(p, { text, pos, font, size, bold, italic, count, bar, side, start: 0, end: 1 }).area.map((v) => Math.round(v * 1e4) / 1e4) }));
function ifThere(find) { try { return find(); } catch (e) { if (!(e instanceof UserError)) throw e; return {}; } }

function said(p) {
  const look = lettersOf(p.state.captions, captionSize(p.state.canvas ?? DEFAULT_CANVAS));
  const { pos = 'bottom', in: enter } = p.state.captions;
  Object.assign(look, { pos, ...(enter ? { enter } : {}) });
  try { return { look, items: captionsOf(p).map((c) => ({ text: c.text, start: c.start, end: c.end, ...areaOf(p, c) })), trouble: null }; } catch (e) {
    if (!(e instanceof UserError)) throw e;
    return { look, items: [], trouble: e.message };
  }
}

export async function stripOf(p, id) {
  const meta = await ensureSource(p, id);
  const shape = stripShape(meta);
  if (!shape) return null;
  const { n, cols, every, w, h } = shape;
  const name = `strip-${id}-${hash([STRIP, meta.sig, meta.fps, meta.frames])}.jpg`;
  const file = p.at('app', name);
  if (!existsSync(file)) {
    mkdirSync(p.at('app'), { recursive: true });
    const tmp = `app/${name}.${process.pid}.tmp.jpg`;
    try {
      // Every frame of the small copy stands alone, so those not wanted are dropped unseen.
      await ffmpeg([
        '-bsf:v', `noise=drop='mod(n,${every})'`, '-i', proxyFile(p, id), '-vf', `scale=${w}:${h}:flags=area:out_color_matrix=bt601:out_range=pc,format=yuvj420p,setsar=1,tile=${cols}x${Math.ceil(n / cols)}`,
        '-fps_mode', 'passthrough', '-frames:v', '1', '-update', '1', '-q:v', '4', tmp,
      ], { cwd: p.cache, what: `drawing the strip of ${id}` });
      settle(p.at(tmp), file);
    } finally { rmSync(p.at(tmp), { force: true }); }
    for (const old of readdirSync(p.at('app'))) if (old !== name && old.startsWith(`strip-${id}-`) && /^[^-]+\.jpg$/.test(old.slice(`strip-${id}-`.length))) rmSync(p.at('app', old), { force: true });
  }
  return { file, n, cols, every, w, h };
}

// 50 readings a second, from 0, which is as good as silent, to 255.
export function waveOf(p, id) {
  if (!readMeta(p, id)?.audio) return new Uint8Array(0);
  return Uint8Array.from(readLevels(p, id), (db) => Math.round(255 * Math.min(1, Math.max(0, 1 + db / 60))));
}
