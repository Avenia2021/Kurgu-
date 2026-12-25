// Photos whose numbers do not stand for the colours of a normal screen, as phones and cameras write them.
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { edit } from '../src/edit.mjs';
import { formatIngest } from '../src/format.mjs';
import { readProfile, toScreen } from '../src/icc.mjs';
import { ensureSource, ingestFile } from '../src/ingest.mjs';
import { look } from '../src/look.mjs';
import { probe } from '../src/probe.mjs';
import { openProject } from '../src/project.mjs';
import { renderFinal, renderPreview } from '../src/render.mjs';
import { savePhotos } from '../src/save.mjs';
import { grade } from '../src/tone.mjs';
import { colours, ff, probeJson, tempDir } from './helpers.mjs';

// ---- profiles as they stand in files

const text = (s) => Buffer.from(s, 'latin1');
const whole = (v, bytes) => { const b = Buffer.alloc(bytes); b.writeUIntBE(v, 0, bytes); return b; };
const fixed = (v) => { const b = Buffer.alloc(4); b.writeInt32BE(Math.round(v * 65536)); return b; };
const para = (kind, ...numbers) => Buffer.concat([text('para\0\0\0\0'), whole(kind, 2), whole(0, 2), ...numbers.map(fixed)]);
const curv = (...values) => Buffer.concat([text('curv\0\0\0\0'), whole(values.length, 4), ...values.map((v) => whole(v, 2))]);
// The light of full red, green and blue, as Apple and Adobe have it in theirs.
const P3 = [[0.51512, 0.2412, -0.00105], [0.29198, 0.69225, 0.04189], [0.1571, 0.06657, 0.78407]];
const ADOBE = [[0.60974, 0.31111, 0.01947], [0.20528, 0.62567, 0.06087], [0.14919, 0.06322, 0.74457]];
const NORMAL = [[0.43607, 0.22249, 0.01392], [0.38515, 0.71687, 0.09708], [0.14307, 0.06061, 0.7141]];
const LIKE_SRGB = para(3, 2.4, 1 / 1.055, 0.055 / 1.055, 1 / 12.92, 0.04045);

function profile({ light = P3, curve = LIKE_SRGB, space = 'RGB ', name = 'Display P3' } = {}) {
  const words = Buffer.concat([...name].map((c) => whole(c.charCodeAt(0), 2)));
  const curves = Array.isArray(curve) ? curve : [curve, curve, curve];
  const tags = [
    ['desc', Buffer.concat([text('mluc\0\0\0\0'), whole(1, 4), whole(12, 4), text('enUS'), whole(words.length, 4), whole(28, 4), words])],
    ...['r', 'g', 'b'].map((c, i) => [`${c}XYZ`, Buffer.concat([text('XYZ \0\0\0\0'), ...light[i].map(fixed)])]),
    ...['r', 'g', 'b'].map((c, i) => [`${c}TRC`, curves[i]]),
  ];
  let at = 132 + tags.length * 12;
  const table = tags.map(([tag, data]) => { const row = Buffer.concat([text(tag), whole(at, 4), whole(data.length, 4)]); at += data.length; return row; });
  const head = Buffer.alloc(128);
  head.writeUInt32BE(at, 0);
  for (const [where, what] of [[12, 'mntr'], [16, space], [20, 'XYZ '], [36, 'acsp']]) head.write(what, where, 'latin1');
  return Buffer.concat([head, whole(tags.length, 4), ...table, ...tags.map(([, data]) => data)]);
}
function intoPng(file, icc) {
  const png = readFileSync(file);
  const chunk = Buffer.concat([text('iCCPicc\0\0'), deflateSync(icc)]);
  writeFileSync(file, Buffer.concat([png.subarray(0, 33), whole(chunk.length - 4, 4), chunk, whole(crc32(chunk), 4), png.subarray(33)]));
}
// Long ones are cut into pieces.
function intoJpg(file, icc) {
  const jpg = readFileSync(file);
  const half = icc.length >> 1;
  const pieces = [icc.subarray(0, half), icc.subarray(half)].map((part, i) => Buffer.concat([whole(0xffe2, 2), whole(part.length + 16, 2), text('ICC_PROFILE\0'), whole(i + 1, 1), whole(2, 1), part]));
  writeFileSync(file, Buffer.concat([jpg.subarray(0, 2), ...pieces, jpg.subarray(2)]));
}

// What a normal screen has to be sent for the same colour, worked out in another way: straight from the
// numbers of the one to those of the other.
const P3_TO_NORMAL = [[1.2249401, -0.2249404, 0], [-0.0420569, 1.0420571, 0], [-0.0196376, -0.0786361, 1.0982735]];
const clamp = (v) => Math.min(1, Math.max(0, v));
const shines = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const number = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const normal = (rgb) => P3_TO_NORMAL.map((row) => number(clamp(row.reduce((sum, k, i) => sum + k * shines(rgb[i]), 0))));
const near = (got, want, by, what) => got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) <= by, `${what}: got ${got.map((x) => x.toFixed(3))}, wanted ${want.map((x) => x.toFixed(3))}`));

describe('profiles', () => {
  const COLOURS = [[1, 1, 1], [0.5, 0.5, 0.5], [0, 0, 0], [0.78, 0.24, 0.2], [0.24, 0.63, 0.27], [0.2, 0.31, 0.78], [0.9, 0.7, 0.63], [0.1, 0.4, 0.05], [1, 0, 0]];

  test('the numbers of a phone become those of a normal screen, and greys stay as they are', () => {
    const read = readProfile(profile());
    assert.equal(read.name, 'Display P3');
    for (const c of COLOURS) near(toScreen(read)(c), normal(c), 0.004, `${c}`);
    for (const v of [0.1, 0.33, 0.8]) { const [r, g, b] = toScreen(read)([v, v, v]); assert.ok(Math.max(r, g, b) - Math.min(r, g, b) < 1e-4, `${[r, g, b]}`); }
  });

  test('every way to write the curve is understood', () => {
    // The same curve, 2.2, written in five ways; and one that is straight.
    const steps = Array.from({ length: 1024 }, (_, i) => Math.round(65535 * (i / 1023) ** 2.2));
    const same = [curv(Math.round(2.2 * 256)), curv(...steps), para(0, 2.2), para(1, 2.2, 1, 0), para(2, 2.2, 1, 0, 0), para(3, 2.2, 1, 0, 0, 0), para(4, 2.2, 1, 0, 0, 0, 0, 0)];
    const all = same.map((curve) => toScreen(readProfile(profile({ light: ADOBE, curve }))));
    for (const c of COLOURS) for (const [i, to] of all.entries()) near(to(c), all[2](c), 0.002, `${c}, written in way ${i}`);
    const [grey] = toScreen(readProfile(profile({ light: NORMAL, curve: curv() })))([0.5, 0.5, 0.5]);
    assert.ok(Math.abs(grey - number(0.5)) < 0.001, `half the light is ${grey}`);
    const three = toScreen(readProfile(profile({ light: NORMAL, curve: [curv(), LIKE_SRGB, para(0, 1)] })))([0.5, 0.5, 0.5]);
    near(three, [number(0.5), 0.5, number(0.5)], 0.002, 'each colour with a curve of its own');
  });

  test('one that says what is so anyway is left out, and what cannot be read as well', () => {
    assert.equal(readProfile(profile({ light: NORMAL })), null);
    for (const [what, data] of [['for printing', profile({ space: 'CMYK' })], ['grey', profile({ space: 'GRAY' })], ['nothing', Buffer.alloc(0)], ['cut off', profile().subarray(0, 300)], ['noise', Buffer.alloc(600, 7)]]) assert.equal(readProfile(data), null, what);
  });
});

describe('in pictures', () => {
  const STRIPES = [[200, 60, 50], [60, 160, 70], [50, 80, 200], [210, 190, 110], [128, 128, 128], [230, 180, 160], [40, 40, 90], [255, 255, 255]];
  const want = (tone = {}) => STRIPES.map((rgb) => grade(tone)(normal(rgb.map((v) => v / 255))).map((v) => v * 255));
  function card(file, args = [], more = '') {
    const [w, h] = [80 * STRIPES.length, 480];
    const line = Buffer.from(Array.from({ length: w }, (_, x) => STRIPES[Math.floor(x / 80)]).flat());
    ff(['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${w}x${h}`, '-i', '-', ...(more ? ['-vf', more] : []), '-frames:v', '1', ...args, file], { input: Buffer.concat(Array(h).fill(line)) });
  }
  const check = (file, t, wanted, part = '') => {
    const seen = colours(file, 64, 1, `trim=start=${t},setpts=PTS-STARTPTS,${part}crop=iw:ih/2:0:ih/4`);
    wanted.forEach((rgb, i) => near(seen[i * 8 + 4], rgb, 5, `stripe ${i} at ${t} of ${file}`));
  };
  const hasProfile = (file) => probeJson(file, '-show_frames', '-show_entries', 'frame_side_data=side_data_type').frames.some((f) => f.side_data_list?.some((d) => /ICC/.test(d.side_data_type)));

  test('small copy, preview, final, over other pictures, a closer look and saved: the colours are right everywhere', async () => {
    const dir = tempDir();
    const at = (name) => join(dir, name);
    card(at('kart.png'));
    intoPng(at('kart.png'), profile());
    card(at('foto.jpg'), ['-q:v', '1', '-pix_fmt', 'yuvj444p']);
    intoJpg(at('foto.jpg'), profile());
    card(at('logo.png'), ['-pix_fmt', 'rgba'], "format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lt(Y,60),0,255)'");
    intoPng(at('logo.png'), profile());
    ff(['-f', 'lavfi', '-i', 'color=0x406080:s=640x360:r=30:d=4', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', at('duz.mp4')]);
    assert.ok(['kart.png', 'foto.jpg', 'logo.png'].every((f) => hasProfile(at(f))), 'the files are as they should be');
    for (const f of ['kart.png', 'foto.jpg', 'logo.png', 'duz.mp4']) {
      const read = await ingestFile(dir, at(f));
      if (read.id === 'duz') continue;
      assert.equal(read.meta.probe.icc.name, 'Display P3');
      assert.match(formatIngest(read, read.source).join('\n'), /colours of Display P3, shown and saved in those of a normal screen/);
      check(at(`.kurgu/src/${read.id}/proxy.mp4`), 0, want());
    }
    const { p } = await edit(dir, 'canvas 1280x720 fps=30; photo foto light=20 warmth=10; add kart 0-0.5 fit=contain; add foto 0-0.5 fit=contain; add duz 0-1.5; over kart 0-0.5 at=1 pos=center size=50; over foto 0-0.5 at=1.5 pos=center size=50; over logo 0-0.5 at=2 pos=center size=50; add kart 0-0.5 turn=180 straighten=0.4 fit=contain; color c4 light=-20');
    const small = 'crop=iw/2:iw*3/8:iw/4:(ih-iw*3/8)/2,';
    const all = 'crop=ih*4/3:ih,';
    for (const file of [(await renderPreview(p)).file, (await renderFinal(p, { encoder: 'x264' })).file]) {
      check(file, 0.2, want(), all);
      check(file, 0.7, want({ light: 20, warmth: 10 }), all);
      check(file, 1.2, want(), small);
      check(file, 1.7, want({ light: 20, warmth: 10 }), small);
      check(file, 2.2, want(), small);
      check(file, 2.7, want({ light: -20 }).reverse(), all);
    }
    await look(openProject(dir), { target: 'kart', when: '0', hq: true, out: at('x.png') });
    check(at('x.png'), 0, want());
    const { saved } = await savePhotos(p, ['foto', 'kart', 'logo'], { out: at('hazir/') });
    check(saved[0].file, 0, want({ light: 20, warmth: 10 }));
    check(saved[1].file, 0, want());
    check(saved[2].file, 0, want());
    // Their numbers are those of a normal screen now; the old profile would turn them once more.
    for (const { file } of [...saved, { file: at('x.png') }]) assert.ok(!hasProfile(file), file);
    assert.equal((await probe(saved[2].file)).alpha, true);
  });

  test('one that cannot be read is not passed on with a file whose numbers mean something else', async () => {
    const dir = tempDir();
    card(join(dir, 'baski.png'));
    intoPng(join(dir, 'baski.png'), profile({ space: 'CMYK' }));
    assert.equal((await ingestFile(dir, join(dir, 'baski.png'))).meta.probe.icc, null);
    const p = openProject(dir);
    for (const ending of ['jpg', 'png', 'webp']) {
      const { saved: [{ file }] } = await savePhotos(p, ['baski'], { out: join(dir, `x.${ending}`) });
      assert.ok(!hasProfile(file), file);
    }
    await look(p, { target: 'baski', when: '0', hq: true, out: join(dir, 'y.png') });
    assert.ok(!hasProfile(join(dir, 'y.png')), 'a closer look');
  });

  test('what an older version read in is read once more, as long as its file is there', async () => {
    const dir = tempDir();
    card(join(dir, 'kart.png'));
    intoPng(join(dir, 'kart.png'), profile());
    await ingestFile(dir, join(dir, 'kart.png'));
    const file = join(dir, '.kurgu', 'src', 'kart', 'meta.json');
    const older = () => { const meta = JSON.parse(readFileSync(file, 'utf8')); delete meta.probe.icc; writeFileSync(file, JSON.stringify(meta)); };
    older();
    assert.equal((await ensureSource(openProject(dir), 'kart')).probe.icc.name, 'Display P3');
    older();
    rmSync(join(dir, 'kart.png'));
    assert.equal((await ensureSource(openProject(dir), 'kart')).probe.icc, undefined);
  });
});
