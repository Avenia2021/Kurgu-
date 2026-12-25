// The settings of tone.mjs on whole pictures, as ffmpeg filters.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { prune, settle } from './cache.mjs';
import { cube, cubeText } from './cube.mjs';
import { fail, UserError } from './errors.mjs';
import { hash } from './plan.mjs';
import { grade, LOOKS, lookOf, needsTable, PLAIN, recipe } from './tone.mjs';

const num = (v) => String(Number(v.toFixed(7)));

// One curve for each of red, green and blue.
function curves({ gains, lift, dark, bright, white, black, power, slope }) {
  const spread = power ? `pow(ld(1),${num(power)})/(pow(ld(1),${num(power)})+pow(1-ld(1),${num(power)}))` : `0.5+(ld(1)-0.5)*${num(slope)}`;
  const parts = dark === undefined ? '' : `st(1,ld(1)+(${num(dark)})*ld(1)*pow(1-ld(1),3)+(${num(bright)})*pow(ld(1),3)*(1-ld(1)));`;
  const ends = white === undefined ? '' : `st(1,clip(ld(1)+(${num(white)})*pow(ld(1),4)+(${num(black)})*pow(1-ld(1),4),0,1));`;
  const curve = (gain) => `'st(0,min(1,val/maxval*${num(gain)}));st(1,min(1,${num(lift)}*ld(0)/(1+(${num(lift - 1)})*ld(0))));${parts}${ends}maxval*(${spread})'`;
  return `lutrgb=${gains.map((gain, i) => `${'rgb'[i]}=${curve(gain)}`).join(':')}`;
}
const curved = (tone) => CURVED.some((k) => tone[k]);
const CURVED = PLAIN.filter((k) => k !== 'saturation' && k !== 'vibrance');
// The filter has two ways to look at how strong a colour is; this is the one in which pale colours
// change most, whether up or down.
const paler = ({ pale }) => (pale ? [`vibrance=intensity=${num(pale)}:alternate=${pale > 0 ? 1 : 0}:rlum=0.2126:glum=0.7152:blum=0.0722`] : []);

// For a picture as scaleTo leaves it. In 8 bits a soft sky would come out in steps.
export function tinted(tone) {
  if (!tone || !(tone.table || PLAIN.some((k) => tone[k]))) return '';
  if (tone.table) return `format=yuv420p10le,scale=flags=bilinear:in_color_matrix=bt709:in_range=tv:out_range=pc,format=gbrpf32le,${through(tone.table)},scale=flags=bilinear:out_color_matrix=bt709:out_range=tv:out_chroma_loc=left,format=yuv420p`;
  const numbers = recipe(tone);
  const pull = `(val-512)*${num(numbers.colour)}+512`;
  return [
    'format=yuv420p10le',
    ...(curved(tone) || tone.vibrance ? ['scale=flags=bilinear:in_color_matrix=bt709:in_range=tv:out_range=pc', 'format=gbrp10le', ...(curved(tone) ? [curves(numbers)] : []), ...paler(numbers),
      'scale=flags=bilinear:out_color_matrix=bt709:out_range=tv:out_chroma_loc=left', 'format=yuv420p10le'] : []),
    ...(tone.saturation ? [`lutyuv=u='${pull}':v='${pull}'`] : []), 'format=yuv420p',
  ].join(',');
}

// For one that has red, green and blue; clear if it may be see-through. exact says that it has 16 bits
// for each already, which is enough for a table and takes half the room: a photo can be very large.
export function recolour(tone, { clear = true, exact = false } = {}) {
  if (!tone || !(tone.table || PLAIN.some((k) => tone[k]))) return '';
  const deep = clear ? 'gbrap16le' : 'gbrp16le';
  if (tone.table) return exact ? `format=${deep},${through(tone.table)}` : `format=gbrapf32le,${through(tone.table)},format=${deep}`;
  const numbers = recipe(tone);
  const { colour } = numbers;
  const mix = ['r', 'g', 'b'].flatMap((to) => [['r', 0.2126], ['g', 0.7152], ['b', 0.0722]].map(([of, share]) => `${to}${of}=${num(share * (1 - colour) + (to === of ? colour : 0))}`));
  return [`format=${deep}`, ...(curved(tone) ? [curves(numbers)] : []), ...paler(numbers), ...(tone.saturation ? [`colorchannelmixer=${mix.join(':')}`] : [])].join(',');
}

// ---- tables

// Raise when the same settings are to come out in other colours.
const VERSION = 2;
// So many steps from black to white. In numbers with a point ffmpeg is as quick with a table as with
// curves; in whole ones it takes four times as long.
const SIZE = 33;
const ROOM = 200e6;
const through = (table) => `lut3d=file=${table}:interp=tetrahedral`;

// Tables that came from somewhere else lie next to the videos.
export function tableOf(p, name) {
  const file = join(p.dir, name);
  if (!existsSync(file)) {
    const there = readdirSync(p.dir).filter((f) => /\.cube$/i.test(f));
    fail(`no file "${name}" in the folder of the project${there.length ? `; there is ${there.join(', ')}` : ''}`);
  }
  try { return cube(readFileSync(file, 'latin1')); } catch (e) { throw e instanceof UserError ? new UserError(`${name}: ${e.message}`) : e; }
}
export const checkLook = (p, name) => { if (!LOOKS[name]) tableOf(p, name); };

// Writes down what the settings of a clip do, where that needs a table, and names it in them.
export function writeTables(p, tones) {
  const made = new Map();
  for (const tone of tones) {
    if (!tone || !needsTable(tone)) continue;
    const key = JSON.stringify(tone);
    if (!made.has(key)) {
      const { name } = lookOf(tone.look ?? '');
      const own = name && !LOOKS[name] && existsSync(join(p.dir, name)) ? readFileSync(join(p.dir, name)) : '';
      const file = `tone/${hash([VERSION, SIZE, tone, LOOKS[name], hash(own)], 16)}.cube`;
      if (!existsSync(p.at(file))) {
        const text = cubeText(grade(tone, (n) => tableOf(p, n)), SIZE);
        mkdirSync(p.at('tone'), { recursive: true });
        const tmp = p.at(`${file}.${process.pid}.tmp`);
        writeFileSync(tmp, text);
        settle(tmp, p.at(file));
      }
      made.set(key, file);
    }
    tone.table = made.get(key);
  }
  if (made.size) prune(p.at('tone'), ROOM, [...made.values()], '.cube');
}
