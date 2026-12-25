// A look that was made for one clip, kept as a table beside the videos: for any other clip, another video or another
// program (.cube is what all of them read).
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { cubeText } from './cube.mjs';
import { fail } from './errors.mjs';
import { tableOf } from './grading.mjs';
import { recordOutput, safeOutput } from './project.mjs';
import { findAll } from './timeline.mjs';
import { EFFECTS, grade, toneOf } from './tone.mjs';

const SIZE = 33;

export function keepLook(p, id, name, { force = false } = {}) {
  if (!/^[\p{L}\d][\p{L}\d _-]{0,40}$/u.test(name)) fail(`the name of a look is made of letters, numbers, - and _; got "${name}"`);
  const isPiece = /^[co]\d+$/.test(id);
  if (!isPiece && !Object.hasOwn(p.sources, id)) fail(`"${id}" is neither a clip nor a photo here`);
  const of = isPiece ? findAll(p.state, [id], id[0])[0] : p.state.photos[id] ?? {};
  const all = toneOf(of) ?? {};
  const tone = Object.fromEntries(Object.entries(all).filter(([k]) => !EFFECTS.includes(k)));
  const left = Object.keys(all).filter((k) => EFFECTS.includes(k));
  if (!Object.keys(tone).length) fail(`${id} has no colours set${left.length ? `, only ${left.join(', ')}, which a table cannot hold` : ''}; first: ${isPiece ? 'color' : 'photo'} ${id} ...`);
  const file = safeOutput(p, join(p.dir, `${name}.cube`), { force });
  writeFileSync(file, `TITLE "${name.replace(/[^\x20-\x7e]/g, '?')}"\n${cubeText(grade(tone, (n) => tableOf(p, n)), SIZE)}`);
  recordOutput(p, file, 'look');
  return { file, lines: [file, `the colours of ${id}${left.length ? `, without ${left.join(', ')}` : ''}; for others: color c4 look=${/\s/.test(name) ? `'${name}.cube'` : `${name}.cube`}, or half of it: ${/\s/.test(name) ? `'${name}.cube:50'` : `${name}.cube:50`}. Copy the file into another folder to use it there`] };
}
