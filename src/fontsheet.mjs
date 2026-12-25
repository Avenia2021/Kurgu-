// Fonts to choose from, each shown with the same words.
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { fail } from './errors.mjs';
import { ffmpeg } from './ff.mjs';
import { allFonts, findFont, fontChoice, KINDS, loadFont } from './fonts.mjs';
import { deliver, forPage, profile, sizeLine, withFiles } from './look.mjs';
import { hash } from './plan.mjs';
import { fontPathOf } from './text.mjs';

const [COLS, ROW, PAD, SIZE] = [3, 96, 14, 40];
const WORDS = 'Çok güzel, ışıl ışıl';

export async function fonts(p, { kind, text = WORDS, w = Math.min(1500, profile().maxW), out, force } = {}) {
  if (kind === 'all') return { lines: ['every font here that has all letters of Turkish:', allFonts().join(', ')] };
  if (kind !== undefined && !Object.hasOwn(KINDS, kind)) fail(`kinds of fonts are ${Object.keys(KINDS).join(', ')}, and all; got "${kind}"`);
  const shown = fontChoice().filter((g) => !kind || g.kind === kind).flatMap((g) => g.names.map((name) => ({ name, kind: g.kind })));
  if (!shown.length) fail('none of these fonts is on this computer; all that are: kurgu fonts all');
  const words = text.replace(/\s+/g, ' ').trim() || fail('--text needs some words');
  const wide = Math.floor(w / COLS / 2) * 2;
  const [W, H] = [wide * COLS, Math.ceil(shown.length / COLS) * ROW];
  mkdirSync(p.at('fonts'), { recursive: true });
  const keep = (file) => { const path = fontPathOf(file); if (!existsSync(p.at(path))) copyFileSync(file, p.at(path)); return path; };
  const label = keep(findFont());
  const r = await deliver(p, 'look', `fonts_${hash([shown, words, w])}.jpg`, { out, force, types: ['.jpg', '.jpeg', '.png'] }, (tmp) => withFiles(p, ['fonts.txt', 'fonts.graph'], async (say, graph) => {
    writeFileSync(p.at(say), words);
    const steps = shown.map(({ name }, i) => {
      const file = findFont(name);
      const font = loadFont(file);
      const long = [...words].reduce((n, c) => n + font.advance(c), 0);
      const size = Math.max(8, Math.min(SIZE, Math.floor((wide - 2 * PAD) / long)));
      const [x, y] = [(i % COLS) * wide + PAD, Math.floor(i / COLS) * ROW];
      return `drawtext=fontfile=${label}:text='${name}':expansion=none:fontsize=15:fontcolor=0xb8c6d4:x=${x}:y=${y + 9},`
        + `drawtext=fontfile=${keep(file)}:textfile=${say}:expansion=none:fontsize=${size}:fontcolor=white:x=${x}:y=${y + 32}:y_align=font`;
    });
    writeFileSync(p.at(graph), [...steps, ...forPage(tmp)].join(','));
    await ffmpeg(['-y', '-f', 'lavfi', '-i', `color=0x38506a:s=${W}x${H}`, '-/vf', graph, '-frames:v', '1', '-q:v', '3', tmp], { cwd: p.at(), what: 'drawing the fonts' });
    return { w: W, h: H };
  }));
  const groups = [...Map.groupBy(shown, (s) => s.kind)].map(([k, list]) => `${k.padEnd(8)} ${KINDS[k].about}: ${list.map((s) => s.name).join(', ')}`);
  return { ...r, lines: [...groups, r.file, `${sizeLine(r.w, r.h)} | for one title: settext t1 font='${shown[0].name}'; for the captions: captions font='${shown[0].name}'`] };
}
