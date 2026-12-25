// HDR recordings on a normal screen. Phones write HLG, some cameras and games PQ; both hold far more
// light than BT.709 has room for, in wider colours. What an HDR screen would show of them is brought
// into that room: everything up to a light skin stays as it is, only what is brighter moves together.
// Here are also the tables by which that is done, and photos with a colour profile use them as well.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { settle } from './cache.mjs';
import { cubeText } from './cube.mjs';
import { STEPS, toScreen } from './icc.mjs';

// Raise when the same recording is to come out in other colours, and with it those of the caches.
const VERSION = 1;
// So bright is white paper on such a screen, in nits (ITU-R BT.2408). A normal one calls that white.
const PAPER = 203;
// Up to this share of it nothing changes.
const KNEE = 0.55;
// Brighter colours are pressed together in two ways at once. If each channel gives way by itself, an
// orange sunset turns yellow; if all give way alike, the sun and lamps get hard edges. This is the
// share of the second.
const ALIKE = 0.75;

const mul = (m, c) => m.map((row) => row[0] * c[0] + row[1] * c[1] + row[2] * c[2]);
const TO_709 = [[1.6605, -0.5876, -0.0728], [-0.1246, 1.1329, -0.0083], [-0.0182, -0.1006, 1.1187]];
const luma = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

// From the signal to the light of the screen, in nits; max is the brightest that is told apart. PQ
// spends half its signal on more light than that, so its table has to be finer.
const KINDS = {
  hlg: {
    max: 1000,
    size: 33,
    light(signal) {
      const scene = signal.map((v) => (v <= 0.5 ? (v * v) / 3 : (Math.exp((v - 0.55991073) / 0.17883277) + 0.28466892) / 12));
      const y = 0.2627 * scene[0] + 0.678 * scene[1] + 0.0593 * scene[2];
      return scene.map((e) => 1000 * y ** 0.2 * e);
    },
  },
  pq: {
    max: 4000,
    size: 49,
    light: (signal) => signal.map((v) => {
      const s = v ** (1 / 78.84375);
      return 10000 * (Math.max(0, s - 0.8359375) / (18.8515625 - 18.6875 * s)) ** (1 / 0.1593017578125);
    }),
  },
};

// A colour that a normal screen cannot show loses as much of its colour as it takes.
function inside(c) {
  const y = Math.max(0, Math.min(1, luma(c)));
  const keep = Math.min(1, ...c.map((v) => (v < 0 ? y / (y - v) : v > 1 ? (1 - y) / (v - y) : 1)));
  return c.map((v) => Math.max(0, Math.min(1, y + (v - y) * keep)));
}

// The colour a normal screen shows for a signal of red, green and blue, all from 0 to 1.
export function plain(kind) {
  const { max, light } = KINDS[kind];
  const top = (max / PAPER - KNEE) / (1 - KNEE);
  const roll = (x) => {
    if (x <= KNEE) return x;
    const t = Math.min(top, (x - KNEE) / (1 - KNEE));
    return KNEE + ((1 - KNEE) * t * (1 + t / top ** 2)) / (1 + t);
  };
  return (signal) => {
    const c = mul(TO_709, light(signal)).map((v) => v / PAPER);
    const most = Math.max(...c, 1e-9);
    const same = roll(most) / most;
    return inside(c.map((v) => ALIKE * v * same + (1 - ALIKE) * roll(v))).map((v) => v ** (1 / 2.4));
  };
}

const tableOf = ({ hdr, icc }) => `lut/${hdr ? `${hdr}_${VERSION}` : `icc_${icc.key}`}.cube`;

// Whether the numbers in a file stand for other colours than those of a normal screen.
export const isOther = (info) => !!(info?.hdr || info?.icc);
// The filter that turns them into those, in a picture of red, green and blue.
export const lighten = (info) => `lut3d=file=${tableOf(info)}:interp=tetrahedral`;

// It reads its colours from a table that has to be there first.
export function writeTable(p, info) {
  if (!isOther(info) || existsSync(p.at(tableOf(info)))) return;
  const { hdr, icc } = info;
  mkdirSync(p.at('lut'), { recursive: true });
  const tmp = p.at(`${tableOf(info)}.${process.pid}.tmp`);
  writeFileSync(tmp, hdr ? cubeText(plain(hdr), KINDS[hdr].size) : cubeText(toScreen(icc), STEPS));
  settle(tmp, p.at(tableOf(info)));
}
