// Photos as files of their own, edited and at full size: kurgu photo.
import { existsSync, rmSync, statSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { developInto, writing } from './develop.mjs';
import { fail, UserError } from './errors.mjs';
import { ffmpeg, pool } from './ff.mjs';
import { ensureSource } from './ingest.mjs';
import { parseSize } from './ops.mjs';
import { edited } from './photo.mjs';
import { filmed, isOwnOutput, moveInto, recordOutput, safeOutput } from './project.mjs';

export const KINDS = ['.jpg', '.jpeg', '.png', '.webp'];
const FITS = ['cover', 'contain', 'blur'];

// Exactly so large: what is too much at the sides is cut away, or all of it is seen with black, or itself out of focus, around it.
async function framed(p, id, meta, { w, h }, { W, H, fit, file }) {
  const k = (fit === 'cover' ? Math.max : Math.min)(W / w, H / h);
  const [sw, sh] = [[w, W], [h, H]].map(([v, all]) => (fit === 'cover' ? Math.max(all, Math.round(v * k)) : Math.min(all, Math.max(1, Math.round(v * k)))));
  const [whole, clear] = [`photo-${id}.${process.pid}.whole.png`, meta.probe.alpha];
  try {
    await developInto(p, id, meta, { w: sw, h: sh, file: whole });
    const { then, args } = writing(file, clear);
    const [bw, bh] = [W, H].map((v) => Math.max(2, Math.round(v / 8)));
    const lay = fit === 'cover' ? `[0]crop=${W}:${H}`
      : fit === 'contain' || clear ? `[0]format=${clear ? 'rgba' : 'rgb24'},pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black${clear ? '@0' : ''}`
        : `[0]format=gbrp,split[a][b];[a]scale=${bw}:${bh}:force_original_aspect_ratio=increase:flags=area,crop=${bw}:${bh},gblur=sigma=${Math.max(2, bw / 22).toFixed(1)},lutrgb=r=val*0.7:g=val*0.7:b=val*0.7,scale=${W}:${H}:flags=bicubic[c];[c][b]overlay=(W-w)/2:(H-h)/2:format=gbrp`;
    await ffmpeg(['-i', whole, '-filter_complex', `${lay},${then.join(',')}`, ...args, file], { cwd: p.cache, what: `writing ${id}` });
  } finally { rmSync(p.at(whole), { force: true }); }
}

export function named(p, names, { twice = false } = {}) {
  const all = filmed(p).filter((id) => p.sources[id].kind === 'image');
  if (!all.length) fail('there is no photo here; bring one in with: kurgu ingest <photo>');
  const ids = names.flatMap((id) => {
    if (id === 'all') return all;
    if (!Object.hasOwn(p.sources, id)) fail(`no photo "${id}" (photos: ${all.join(', ')})`);
    return all.includes(id) ? [id] : fail(`"${id}" is a ${p.sources[id].kind === 'audio' ? 'sound' : 'video'}, not a photo; a picture out of it: kurgu look ${id} <time> --hq --out <file>`);
  });
  return twice ? ids : [...new Set(ids)];
}

// Where each photo goes. One that has see-through parts needs a kind of file that knows them.
function places(p, ids, out, { size, as } = {}) {
  const name = (id) => basename(p.sources[id].path, extname(p.sources[id].path));
  const ending = (id, meta) => (as ? `.${as}` : meta.probe.alpha ? '.png' : '.jpg');
  const also = size ? ` ${size.w}x${size.h}` : '';
  const folder = out && (/[\\/]$/.test(out) || (existsSync(out) && statSync(out).isDirectory()));
  if (!out) return (id, meta) => join(p.dir, `${name(id)}-kurgu${also}${ending(id, meta)}`);
  if (folder || !extname(out)) return (id, meta) => join(resolve(out), `${name(id)}${also}${ending(id, meta)}`);
  if (!KINDS.includes(extname(out).toLowerCase())) fail('--out must end in .jpg, .png or .webp, or be the name of a folder');
  if (as && !new RegExp(`\\.${as === 'jpg' ? 'jpe?g' : as}$`, 'i').test(out)) fail(`--as ${as} and --out ${basename(out)} say two things`);
  if (ids.length > 1) fail(`one file cannot hold ${ids.length} photos; give the name of a folder with --out`);
  return () => out;
}

// The notes on a photo as it is edited. Even one without settings is written anew, in the size that is asked for.
export async function settled(p, id) {
  const ready = await ensureSource(p, id);
  return ready.photo ? ready : edited({ ...p, state: { ...p.state, photos: { [id]: {} } } }, id, ready);
}

// size is what it is to be exactly, such as 1080x1080 or 9:16, and fit how it comes to that; as is the kind of file.
// longest is how many pixels the longer side has at most. fresh takes a name that nothing has yet.
// Of several, those that cannot be saved are told in lost, and the others are saved all the same.
export async function savePhotos(p, names, { out, longest, size: wish, fit, as, force, fresh } = {}) {
  const ids = named(p, names);
  if (as !== undefined && !['jpg', 'png', 'webp'].includes(as)) fail(`--as must be jpg, png or webp, got "${as}"`);
  if (fit !== undefined && !FITS.includes(fit)) fail(`--fit must be ${FITS.join(', ')}, got "${fit}"`);
  if (fit && !wish) fail('--fit says how a photo comes to the size that --size asks for; give that, too');
  if (wish && longest) fail('--size and --longest say two things; give one of them');
  const size = wish && parseSize(wish);
  const placeOf = places(p, ids, out, { size, as });
  const lost = [];
  const each = async (id, work) => {
    try { return await work(); } catch (e) {
      if (ids.length === 1 || !(e instanceof UserError)) throw e;
      lost.push(`${id} was not saved: ${e.message}`);
      return null;
    }
  };
  // Two photos can have the same name but for the ending; each has a file of its own, and gets it again.
  const taken = new Map();
  const markOf = (id) => `photo:${id}${size ? `:${size.w}x${size.h}` : ''}${as ? `:${as}` : ''}`;
  const free = (file, mark) => (taken.get(file.toLowerCase()) ?? mark) === mark && !(existsSync(file) && (fresh || (!out && isOwnOutput(p, file) && !isOwnOutput(p, file, mark))));
  const place = (id, meta) => {
    const [first, mark] = [placeOf(id, meta), markOf(id)];
    let file = first;
    for (let n = 2; !free(file, mark); n++) file = first.replace(/(\.\w+)$/, `${fresh ? '-' : ' '}${n}$1`);
    taken.set(file.toLowerCase(), mark);
    return safeOutput(p, file, { force });
  };
  const wanted = [];
  for (const id of ids) {
    await each(id, async () => {
      const meta = await settled(p, id);
      const file = place(id, meta);
      if (meta.probe.alpha && !/\.(png|webp)$/i.test(file)) fail(`${id} has see-through parts, which a JPG cannot hold; give a name that ends in .png`);
      const { w, h } = meta.probe;
      if (size) { wanted.push({ id, meta, file, w: size.w, h: size.h, larger: (fit === 'contain' || fit === 'blur' ? Math.min : Math.max)(size.w / w, size.h / h) > 1.05 }); return; }
      const k = longest ? Math.min(1, longest / Math.max(w, h)) : 1;
      wanted.push({ id, meta, file, w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) });
    });
  }
  const made = await pool(2, wanted.map(({ id, meta, file, w, h, larger }) => () => each(id, async () => {
    const tmp = `photo-${id}.${process.pid}.tmp${extname(file)}`;
    try {
      if (size) await framed(p, id, meta, meta.probe, { W: w, H: h, fit: fit ?? 'cover', file: tmp }); else await developInto(p, id, meta, { w, h, file: tmp });
      // Something else may have got this name while the photo was made.
      const target = place(id, meta);
      moveInto(p.at(tmp), target);
      recordOutput(p, target, markOf(id));
      return { id, file: target, w, h, larger, plain: !Object.keys(meta.photo).length, bytes: statSync(target).size };
    } finally { rmSync(p.at(tmp), { force: true }); }
  })));
  const saved = made.filter(Boolean);
  return { saved, lost, lines: saved.flatMap((s) => [s.file, `${s.w}x${s.h} | ${(s.bytes / 1e6).toFixed(1)} MB${s.larger ? ' | the photo has fewer pixels than that, so it was enlarged' : ''}${s.plain ? ` | as taken; to edit it: kurgu do "photo ${s.id} auto"` : ''}`]) };
}
