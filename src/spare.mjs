// What a source holds beyond the edge of a clip, for transitions that need more than the clip shows.
// Counted in canvas frames from "frame" on: forwards with way 1, backwards with way -1, at most n.
import { isSteady } from './audio.mjs';

// The picture, up to where its scene or the file ends.
export function footage(meta, frame, way, n, fps) {
  const scenes = meta.scenes.map((t) => Math.round(t * fps));
  const room = way > 0 ? Math.min(meta.frames, ...scenes.filter((s) => s >= frame)) - frame : frame - Math.max(0, ...scenes.filter((s) => s <= frame));
  return Math.max(0, Math.min(n, room));
}

// The sound, up to the nearest word. Wind and music may fade anywhere.
export function quiet(meta, frame, way, n, fps) {
  if (!meta.audio || isSteady(meta.audio)) return n;
  for (const [a, b] of meta.silences) {
    const [from, to] = [a * fps, b * fps];
    if (way > 0 ? from <= frame && frame < to : from < frame && frame <= to) return Math.min(n, Math.floor(way > 0 ? to - frame : frame - from));
  }
  return 0;
}
