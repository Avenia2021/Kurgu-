// Pictures the user pasted into the talk, mostly of the screen. They lie in .kurgu/app/pasted for as long as the talk
// speaks of them: as they came, and small enough for Claude and for the page.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fail } from '../errors.mjs';
import { hash } from '../plan.mjs';

export const AT_MOST = 5; // with one message
const [LARGEST, SMALL] = [20e6, 2e6];
const DAY = 24 * 3600_000;
const KINDS = [['png', (d) => d.readUInt32BE(0) === 0x89504e47], ['jpg', (d) => d.readUIntBE(0, 3) === 0xffd8ff], ['webp', (d) => d.toString('latin1', 0, 4) === 'RIFF' && d.toString('latin1', 8, 12) === 'WEBP']];
const kindOf = (data) => (data.length > 12 ? KINDS.find(([, is]) => is(data))?.[0] : undefined);
const small = (dir, name) => join(dir, `${name}.small.jpg`);
const isName = (name) => /^[\da-f]{6,64}$/.test(name);

export function pastedIn(dir) {
  const has = (name) => typeof name === 'string' && isName(name) && existsSync(small(dir, name));
  return {
    // data: the picture as it came, view: a JPEG of it that is not larger than Claude can use, both base64.
    keep({ data, view }) {
      const [all, seen] = [data, view].map((d) => Buffer.from(String(d ?? ''), 'base64'));
      const kind = kindOf(all);
      if (!kind || kindOf(seen) !== 'jpg') fail('this is not a picture');
      if (all.length > LARGEST || seen.length > SMALL) fail('this picture is too large');
      const name = hash(all);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${name}.${kind}`), all);
      writeFileSync(small(dir, name), seen);
      return name;
    },
    known(names) {
      const all = [...new Set([names ?? []].flat())];
      if (!all.every(has)) fail('a pasted picture is not there any more');
      return all.slice(0, AT_MOST);
    },
    file: (name) => (has(name) ? small(dir, name) : null),
    read: (names) => names.filter(has).map((name) => readFileSync(small(dir, name)).toString('base64')),
    // What nobody speaks of any more goes; what is younger than a day may still lie in the box of the page, if it is not
    // known what lies there.
    tidy(names, { young = false } = {}) {
      let files = [];
      try { files = readdirSync(dir); } catch { return; }
      for (const f of files) if (!names.includes(f.split('.')[0]) && !(young && Date.now() - statSync(join(dir, f)).mtimeMs < DAY)) rmSync(join(dir, f), { force: true });
    },
  };
}
