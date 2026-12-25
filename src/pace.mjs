// Clips that play faster or slower than they were filmed.
//
// Such a clip counts its in and out in frames as it plays them, so its length, fades and cuts are
// those of any other clip; its frame k shows what the source has k * speed frames from its start.
// Where sources are looked up, paced() gives each speed a source of its own, "cekim@2": the frames,
// scenes and silences of the source, counted at that speed.

export const SPEEDS = [0.1, 100];
export const speedOf = (clip) => clip.speed ?? 1;

// Products of a speed and a frame number that are whole must not end up just below.
export const NEAR = 1e-6;
// Which frame of the source a clip that is not slower shows as its frame k.
export const frameAt = (k, speed) => Math.floor(k * speed + NEAR);
// The same as an ffmpeg expression over frames counted from "first" on: 1 for those that are shown.
export const isShown = (speed, first) => `not(floor(ceil((n+${first}-1e-6)/${speed})*${speed}+1e-6)-n-${first})`;
// How many frames a source of n frames has at a speed.
export const lasts = (n, speed) => Math.ceil(n / speed - NEAR);

// The sound of a clip may come from another recording of the same moment. "telefon@-3.42" is its name and by how many seconds
// more or less it counts there.
export const readHear = (text) => { const m = /^(.+)@(-?\d+(?:\.\d+)?)$/.exec(text ?? ''); return m && { src: m[1], by: Number(m[2]) }; };
// Which second of the other recording is second t of this one, for what sync.mjs has found of the two.
export const secondIn = ({ by, drift }, t) => t + by + drift * t;
// The clip as it is heard: with the frames of that recording, and the clip itself if it has its own sound.
export function heardOf(clip, fps) {
  const other = readHear(clip.hear);
  if (!other) return clip;
  const { hear, of, ...c } = clip;
  const speed = speedOf(clip);
  const more = Math.round((other.by * fps) / speed);
  return { ...c, src: of ? `${other.src}@${speed}` : other.src, ...(of ? { of: other.src } : {}), in: c.in + more, out: c.out + more };
}

export function paced(p, state = p.state) {
  if (!state.clips.some((c) => c.speed && !c.of)) return state === p.state ? p : { ...p, state };
  const sources = { ...p.sources };
  const clips = state.clips.map((c) => {
    if (!c.speed || c.of) return c;
    const src = `${c.src}@${c.speed}`;
    for (const of of [c.src, readHear(c.hear)?.src]) if (of) sources[`${of}@${c.speed}`] ??= { ...p.sources[of], dur: p.sources[of].dur / c.speed, of, speed: c.speed };
    return { ...c, src, of: c.src };
  });
  return { ...p, sources, state: { ...state, clips } };
}

export function pacedMeta(meta, speed) {
  const spans = (list) => list.map((s) => s.map((t) => t / speed));
  // A new scene begins with the first frame that shows it.
  const scenes = meta.scenes.map((t) => lasts(Math.round(t * meta.fps), speed) / meta.fps);
  return { ...meta, frames: lasts(meta.frames, speed), dur: meta.dur / speed, scenes, dark: spans(meta.dark), silences: spans(meta.silences) };
}

// Readings of the loudness, as many a second as before. Where several fall together, their energy
// is what counts.
export function pacedLevels(levels, speed) {
  return Float32Array.from({ length: lasts(levels.length, speed) }, (_, k) => {
    const from = frameAt(k, speed);
    const to = Math.min(levels.length, Math.max(from + 1, frameAt(k + 1, speed)));
    let sum = 0;
    for (let i = from; i < to; i++) sum += 10 ** (levels[i] / 10);
    return to - from === 1 ? levels[from] : 10 * Math.log10(sum / (to - from));
  });
}
