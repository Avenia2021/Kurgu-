// Reading the untouched original so that it shows the very frames its small copy shows.
import { readFileSync, rmSync, statSync } from 'node:fs';
import { basename } from 'node:path';
import { develop } from './develop.mjs';
import { fail, UserError } from './errors.mjs';
import { writeTable } from './hdr.mjs';
import { timesFile } from './ingest.mjs';
import { frameAt, isShown, NEAR } from './pace.mjs';
import { evenly, withDecoder } from './picture.mjs';
import { inputFlags } from './probe.mjs';
import { wholeFile } from './made.mjs';

const known = new Map();
function times(file) {
  const { mtimeMs } = statSync(file);
  if (known.get(file)?.mtimeMs !== mtimeMs) known.set(file, { mtimeMs, list: readFileSync(file, 'utf8').trim().split(/\s+/) });
  return known.get(file).list;
}

// The filters that begin with frame "at" of a source, at its speed.
function pickFrom(fps, at, speed) {
  if (speed === 1) return `fps=${fps}:start_time=0,trim=start_frame=${at},setpts=PTS-STARTPTS`;
  const again = `${evenly(fps)},fps=${fps}:start_time=0`;
  // In slow motion all the pictures the camera took are of use, not only those that fit the canvas.
  if (speed < 1) return `fps=${fps}/${speed}:start_time=0,trim=start_frame=${at},${again}`;
  const first = frameAt(at, speed);
  return `fps=${fps}:start_time=0,trim=start_frame=${first},select='${isShown(speed, first)}',${again}`;
}

// Tells whether a picture from time t is the one to show as frame k. list has the times of the small
// copy; in slow motion, where that has too few pictures, t must lie between those next to it.
function timeKeeper(list, speed) {
  if (speed >= 1) return (k, t) => t === list[frameAt(k, speed)];
  return (k, t) => {
    const near = (k + 0.5) * speed - 0.5;
    const [from, to] = [Math.floor(near - NEAR), Math.ceil(near + NEAR)];
    return Number(t) >= (from < 0 ? -Infinity : Number(list[from])) && Number(t) <= (to < list.length ? Number(list[to]) : Infinity);
  };
}

let runs = 0;

// Calls work with what a command needs to read n frames from frame `at` on: input goes before the
// other arguments, pick begins the filters, notes stand before the output file and rest after it.
//
// Frames are counted from the beginning of the file, as they were for the small copy, so rounding
// cannot go another way. Where a seek lands is up to the format; in a stream without an index, or
// one with long pauses, it is sometimes too late. So ffmpeg notes when in the source each frame
// was, and if that is not what the copy shows, reading starts again further back, at last from the
// beginning. If the picture waits on its first frame, wait tells for how many.
export async function readOriginal(p, id, { meta, at, n, wait = 0 }, work) {
  const { probe: info, fps } = meta;
  const { speed = 1 } = p.sources[id];
  const file = meta.photo ? p.at(await develop(p, id, meta)) : await wholeFile(p, id);
  const open = [...inputFlags(file), '-i', file];
  writeTable(p, info);
  if (info.kind === 'image') return withDecoder(info, (hw) => work({ input: [...hw, ...open], pick: `fps=${fps}:start_time=0`, notes: [], rest: [] }));

  const isRight = timeKeeper(times(timesFile(p, id)), speed);
  const count = Math.min(n, meta.frames - at);
  const indexed = /^(mov|matroska)/.test(info.format);
  // Such formats count from the first sound or picture that is in use, so the sound has to be.
  const rest = indexed || info.audio === null ? [] : ['-map', `0:${info.audio}`, '-frames:a', '1', '-f', 'null', '-'];
  const log = `times.${process.pid}.${++runs}.txt`;
  try {
    for (const back of [...[indexed ? 1 : 4, 15].filter((s) => at * speed > s * fps), null]) {
      const seek = back === null ? [] : ['-copyts', '-start_at_zero', '-noaccurate_seek', '-ss', ((at * speed) / fps - back).toFixed(6)];
      try {
        const r = await withDecoder(info, (hw) => work({
          input: [...hw, ...seek, ...open],
          pick: pickFrom(fps, at, speed),
          notes: ['-stats_enc_pre:v', log, '-stats_enc_pre_fmt:v', '{ptsi}'],
          rest,
        }));
        const got = readFileSync(p.at(log), 'utf8').trim().split(/\s+/);
        if (Array.from({ length: count }, (_, i) => isRight(at + i, got[wait + i])).every(Boolean)) return r;
      } catch (e) { if (back === null || !(e instanceof UserError)) throw e; }
    }
  } finally { rmSync(p.at(log), { force: true }); }
  return fail(`${basename(file)} does not give the frames it gave when it was read in; read it in again: kurgu ingest "${file}" --force`);
}
