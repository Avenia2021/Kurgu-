// What a media file holds, reduced to the facts the editor needs.
import { basename, extname } from 'node:path';
import { ffmpeg, ffprobeJson } from './ff.mjs';
import { fail } from './errors.mjs';
import { profileIn, readProfile } from './icc.mjs';

const ratio = (text) => {
  const [a, b] = String(text ?? '').split(/[/:]/).map(Number);
  return a > 0 && b > 0 ? a / b : 0;
};
// Recordings that hold more light than a normal screen shows, by the curve they are written in.
const HDR = { 'arib-std-b67': 'hlg', smpte2084: 'pq' };
const known = (v) => v && v !== 'unknown' && v !== 'unspecified' && v !== 'reserved';

export function parseProbe({ streams = [], format = {}, frames = [] }, file) {
  const usable = streams.filter((s) => s.codec_name && s.codec_name !== 'unknown');
  const v = usable.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic && s.width > 0);
  const a = usable.find((s) => s.codec_type === 'audio' && s.channels !== 0);
  if (!v && !a) fail(`${basename(file)} has no picture or sound kurgu can read`);
  const length = Number(v?.duration) || Number(format.duration) || Number(a?.duration) || 0;
  const info = { kind: 'audio', dur: length, audio: a ? a.index : null, acodec: a?.codec_name ?? null };
  if (!v) return info;

  const photo = /^(avif|mif1|hei[cxms])$/.test(format.tags?.major_brand ?? '');
  // Its tiles look like separate small videos; the first one alone would pass for the photo.
  if (photo && format.nb_stream_groups > 0) fail(`${basename(file)} is a photo stored in tiles, as phones do; kurgu cannot read those yet, save it as JPG first`);
  const still = (photo || /(_pipe|^image2)$/.test(format.format_name ?? '')) && !(Number(v.nb_frames) > 1);
  // A video says on its stream how it was held, a photo on the picture itself.
  const turn = [v, ...frames].flatMap((x) => x.side_data_list ?? []).find((d) => d.rotation !== undefined)?.rotation ?? Number(v.tags?.rotate ?? 0);
  const sar = ratio(v.sample_aspect_ratio) || 1;
  let [w, h] = [Math.round(v.width * sar), v.height];
  if (Math.abs(turn) % 180 === 90) [w, h] = [h, w];
  const hdr = HDR[v.color_transfer] ?? null;
  const yuv = /^(yuv(?!a)|nv|p0|p2|p4|y2|gray)/.test(v.pix_fmt ?? 'yuv');
  return {
    ...info,
    kind: still ? 'image' : 'video',
    format: format.format_name ?? '',
    video: v.index,
    vcodec: v.codec_name,
    w,
    h,
    fps: still ? 0 : ratio(v.avg_frame_rate) || ratio(v.r_frame_rate) || 30,
    // Without a tag ffmpeg assumes bt601 even for HD, which shifts every colour.
    matrix: yuv && !known(v.color_space) ? (hdr ? 'bt2020' : v.codec_name === 'mjpeg' || v.height < 720 ? 'bt601' : 'bt709') : null,
    alpha: /^(rgba|bgra|argb|abgr|gbrap|yuva|ya\d|pal8)/.test(v.pix_fmt ?? ''),
    hdr,
    coded: v.width * v.height,
    square: Math.abs(sar - 1) < 0.001,
  };
}

// "photo%d.jpg" would otherwise be read as a numbered sequence.
const STILL = new Set(['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.tif', '.tiff']);
export const inputFlags = (file) => (STILL.has(extname(file).toLowerCase()) && /[%*?[{]/.test(basename(file)) ? ['-f', 'image2', '-pattern_type', 'none'] : []);

export async function probe(file) {
  const flags = inputFlags(file);
  const found = await ffprobeJson(file, ['-show_format', '-show_streams', ...flags]);
  const info = parseProbe(found, file);
  if (info.kind !== 'image') return info;
  const { frames } = await ffprobeJson(file, ['-select_streams', String(info.video), '-show_entries', 'frame_side_data=rotation,side_data_type', ...flags]);
  const has = frames.some((f) => f.side_data_list?.some((d) => d.side_data_type === 'ICC profile'));
  return { ...parseProbe({ ...found, frames }, file), icc: has ? await profileOf(file, info, flags) : null };
}

// Whatever kind of file it is, ffmpeg hands the profile over in a PNG.
async function profileOf(file, info, flags) {
  const { stdout } = await ffmpeg([...flags, '-i', file, '-map', `0:${info.video}`, '-vf', "crop='min(16,iw)':'min(16,ih)':0:0", '-frames:v', '1', '-c:v', 'png', '-f', 'image2pipe', '-'], { what: `reading the colours of ${basename(file)}` });
  const data = profileIn(stdout);
  return data && readProfile(data);
}
