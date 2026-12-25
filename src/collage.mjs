// Several photos in one picture: kurgu collage. Each comes with the settings it was given, and fills its place.
import { mkdirSync, rmSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { arrange } from './arrange.mjs';
import { hexOf } from './colors.mjs';
import { developInto, writing } from './develop.mjs';
import { fail } from './errors.mjs';
import { ffmpeg, pool } from './ff.mjs';
import { parseSize, TEXT } from './ops.mjs';
import { moveInto, recordOutput, safeOutput } from './project.mjs';
import { KINDS, named, settled } from './save.mjs';

const MOST = 16;
const SHOWN = 1000; // the longer side of the copy that is there to look at

function sizeOf(text) {
  try { return parseSize(text); } catch (e) { return fail(`--size: ${e.message}`); }
}

export async function saveCollage(p, names, { size = '4:5', gap = 1, color = 'white', out, force } = {}) {
  const ids = named(p, names, { twice: true });
  if (ids.length < 2) fail('a collage needs at least two photos; one alone: kurgu photo <photo>');
  if (ids.length > MOST) fail(`a collage holds ${MOST} photos at most, these are ${ids.length}; name the best ones`);
  const { w, h } = sizeOf(size);
  const ground = hexOf(TEXT.color(color));
  if (out && !KINDS.includes(extname(out).toLowerCase())) fail('--out must end in .jpg, .png or .webp');
  const target = safeOutput(p, out ?? join(p.dir, 'kolaj.jpg'), { force });

  const metas = new Map();
  for (const id of new Set(ids)) metas.set(id, await settled(p, id));
  const sizes = ids.map((id) => metas.get(id).probe);
  const cells = arrange(sizes.map((s) => s.w / s.h), { w, h, gap: Math.round((Math.min(w, h) * gap) / 100) }) ?? fail(`${ids.length} photos and gaps of ${gap}% do not fit into ${w}x${h}; make --size larger or --gap smaller`);

  const [mine, tmp] = [ids.map((_, i) => `collage-${i}.${process.pid}.tmp.png`), `collage.${process.pid}.tmp${extname(target)}`];
  const seen = `look/collage.${process.pid}.jpg`;
  try {
    const soft = [];
    await pool(2, ids.map((id, i) => async () => {
      const [s, c] = [sizes[i], cells[i]];
      const k = Math.max(c.w / s.w, c.h / s.h);
      if (k > 1.3) soft.push(id);
      await developInto(p, id, metas.get(id), { w: Math.max(c.w, Math.round(s.w * k)), h: Math.max(c.h, Math.round(s.h * k)), file: mine[i] });
    }));
    const { then, args } = writing(target);
    const graph = [
      `color=c=0x${ground}:s=${w}x${h},format=gbrp[g0]`,
      ...cells.map((c, i) => `[${i}:v]crop=${c.w}:${c.h}[c${i}];[g${i}][c${i}]overlay=${c.x}:${c.y}:format=gbrp[g${i + 1}]`),
      `[g${cells.length}]${then.join(',')}[o]`,
    ];
    await ffmpeg([...mine.flatMap((f) => ['-i', f]), '-filter_complex', graph.join(';'), '-map', '[o]', ...args, tmp], { cwd: p.cache, what: 'putting the photos together' });
    mkdirSync(p.at('look'), { recursive: true });
    const k = Math.min(1, SHOWN / Math.max(w, h));
    await ffmpeg(['-i', tmp, '-vf', `scale=${Math.round(w * k)}:${Math.round(h * k)}`, '-frames:v', '1', '-update', '1', '-q:v', '3', seen], { cwd: p.cache, what: 'making a small copy' });
    moveInto(p.at(tmp), target);
    recordOutput(p, target, 'collage');
    const cut = cells.map((c, i) => { const r = c.w / c.h / (sizes[i].w / sizes[i].h); return Math.round((1 - Math.min(r, 1 / r)) * 100); });
    return { file: target, w, h, cells, seen: p.at(seen), lines: [
      target, p.at(seen), `${w}x${h} | ${ids.length} photos | ${(statSync(target).size / 1e6).toFixed(1)} MB | cut off: ${ids.map((id, i) => `${id} ${cut[i]}%`).join(', ')}`,
      ...(soft.length ? [`note: ${[...new Set(soft)].join(' ')} ${new Set(soft).size > 1 ? 'have' : 'has'} fewer pixels than this place needs and will look soft`] : []),
    ] };
  } finally { for (const f of [...mine, tmp]) rmSync(p.at(f), { force: true }); }
}
