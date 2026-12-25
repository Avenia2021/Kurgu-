// One way to look at either a source or the timeline: where each frame lives, and its sound.
import { existsSync } from 'node:fs';
import { fail } from './errors.mjs';
import { pauseSpans, soundsOf } from './hearing.mjs';
import { ensureSource, metas, pcmFile, proxyFile } from './ingest.mjs';
import { paced } from './pace.mjs';
import { previewSize } from './picture.mjs';
import { pieces, planTimeline } from './pieces.mjs';
import { filmed } from './project.mjs';
import { requireClips, timelineSound } from './render.mjs';
import { clipAt, clipStarts, DEFAULT_CANVAS, isContinuous } from './timeline.mjs';
import { fitRange, fmt, isRange, isTime, parseRange, parseTime } from './timeparse.mjs';

// Seconds of picture that are drawn about as fast as a few single frames.
const WHOLE = 20;

export async function openView(p, target) {
  const ids = filmed(p);
  const name = target ?? (p.state.clips.length ? 'tl' : ids.length === 1 ? ids[0] : null);
  if (!name) fail(ids.length ? `say what to look at: ${ids.join(', ')}` : 'nothing here yet; start with: kurgu ingest <video>');
  if (name === 'tl') return timelineView(paced(p));
  if (!Object.hasOwn(p.sources, name)) fail(`no source "${name}" (known: ${['tl', ...ids].join(', ')})`);
  return sourceView(p, name);
}

async function sourceView(p, id) {
  const meta = await ensureSource(p, id);
  const fps = (p.state.canvas ?? DEFAULT_CANVAS).fps;
  const frames = meta.kind === 'audio' ? Math.floor(meta.dur * fps) : meta.frames;
  const file = proxyFile(p, id);
  const sound = async () => (meta.audio && existsSync(pcmFile(p, id))
    ? [{ pcm: pcmFile(p, id), in: 0, out: frames, at: 0, gain: 0, fadeIn: 0, fadeOut: 0 }] : []);
  const { w, h } = meta.probe;
  return {
    p, name: id, file: id, id, meta, fps, frames, about: `${id}, ${w}x${h}${meta.photo ? ' as edited' : ''}`,
    size: meta.proxy && { w: meta.proxy.w, h: meta.proxy.h },
    locate: async (list) => list.map((frame) => ({ file, frame })),
    spans: async (a, b) => [{ file, start: a, n: b - a }],
    sound,
    wave: async () => ({ own: await sound(), music: [], sounds: [{ c: { src: id }, in: 0, out: frames, at: 0 }], pauses: meta.silences.map(([a, b]) => [a * fps, b * fps]), name: 'the sound' }),
    label: meta.kind === 'image' ? () => `${id} ${w}x${h}` : (f) => fmt(f, fps),
    cuts: [],
    scenes: meta.scenes.map((t) => Math.round(t * fps)),
    // A file with half the frames of the canvas shows each of them twice.
    step: meta.kind === 'video' ? Math.max(1, Math.floor(fps / meta.probe.fps + 0.1)) : 1,
  };
}

// Every join on the timeline where the picture jumps, with the clips on both sides.
export function realCuts(state) {
  const starts = clipStarts(state);
  return state.clips.slice(1).map((clip, i) => ({ at: starts[i + 1], left: state.clips[i], right: clip }))
    .filter((c) => !isContinuous(c.left, c.right));
}

async function timelineView(p) {
  const frames = requireClips(p);
  const { fps } = p.state.canvas;
  const segments = await planTimeline(p);
  const end = (s) => s.at + s.out - s.in;
  const within = (a, b) => (s) => s.at < b && end(s) > a;
  return {
    p, name: 'the timeline', file: `tl-v${p.version}${p.shape ? `_${p.shape}` : ''}`, id: 'tl', fps, frames, size: previewSize(p.state.canvas),
    locate: async (list) => {
      const { list: got } = await pieces(p, segments.flatMap((s) => {
        const wanted = [...new Set(list)].filter((f) => f >= s.at && f < end(s));
        // Short stretches are made whole, because the preview needs them anyway.
        return wanted.length && end(s) - s.at <= WHOLE * fps ? [s] : wanted.map((f) => ({ ...s, in: s.in + f - s.at, out: s.in + f - s.at + 1, at: f }));
      }));
      return list.map((f) => {
        const x = got.find(({ seg }) => f >= seg.at && f < end(seg));
        return { file: x.file, frame: x.start + f - x.seg.at };
      });
    },
    spans: async (a, b) => (await pieces(p, segments.filter(within(a, b)))).list.filter(({ seg }) => within(a, b)(seg)).map(({ file, start, seg }) => {
      const from = Math.max(a, seg.at);
      return { file, start: start + from - seg.at, n: Math.min(b, end(seg)) - from };
    }),
    sound: () => timelineSound(p),
    // Mixed together, music would cover the words and pauses a strip is looked at for.
    wave: async () => {
      const all = await timelineSound(p);
      const [own, music] = [all.filter((s) => !s.music), all.filter((s) => s.music)];
      const name = own.length && music.length ? 'the sound: blue is the own sound of the clips, orange the music' : music.length ? 'the music' : 'the sound';
      return { own, music, sounds: soundsOf(p.state), pauses: own.length ? pauseSpans(p.state, metas(p)) : [], name };
    },
    // What is seen may be another picture that hides the clip.
    label: (f) => `${[clipAt(p.state, f).clip, p.state.overs.findLast((o) => !o.pos && f >= o.start && f < o.end)].filter(Boolean).map((x) => x.id).join('+')} ${fmt(f, fps)}`,
    cuts: realCuts(p.state),
    scenes: [],
    step: 1,
  };
}

// "12.4" → a moment, "2-5" → a range, nothing → everything.
export function parseWhen(view, when) {
  const { fps, frames, name } = view;
  if (!when) return { a: 0, b: frames };
  if (isRange(when)) return fitRange(parseRange(when, { fps, end: frames }), frames, name, fps);
  if (!isTime(when)) return parseRange(when, { fps, end: frames });
  const at = parseTime(when, fps);
  if (at - frames > fps / 2) fail(`${name} is ${fmt(frames, fps)}s long; ${fmt(at, fps)} is past its end`);
  return { at: Math.min(at, frames - 1) };
}
