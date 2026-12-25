import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { edit } from '../src/edit.mjs';
import { plain } from '../src/hdr.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { look } from '../src/look.mjs';
import { openProject } from '../src/project.mjs';
import { renderFinal, renderPreview } from '../src/render.mjs';
import { grade } from '../src/tone.mjs';
import { colours, ff, tempDir } from './helpers.mjs';

const near = (got, want, by, what) => got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) <= by, `${what}: got ${got.map((x) => x.toFixed(3))}, wanted ${want.map((x) => x.toFixed(3))}`));

// What a camera writes so that an HDR screen shows a colour as a normal screen does whose white is
// 203 nits (ITU-R BT.2100 and BT.2408). The colour is given as that normal screen gets it, 0 to 1.
const TO_2020 = [[0.6274, 0.3293, 0.0433], [0.0691, 0.9195, 0.0114], [0.0164, 0.0880, 0.8956]];
const nits = (rgb) => TO_2020.map((row) => row.reduce((sum, k, i) => sum + k * 203 * rgb[i] ** 2.4, 0));
const CAMERA = {
  hlg(rgb) {
    const light = nits(rgb).map((v) => v / 1000);
    const y = 0.2627 * light[0] + 0.678 * light[1] + 0.0593 * light[2];
    return light.map((v) => (y ? v * y ** (-0.2 / 1.2) : 0)).map((e) => (e <= 1 / 12 ? Math.sqrt(3 * e) : 0.17883277 * Math.log(12 * e - 0.28466892) + 0.55991073));
  },
  pq: (rgb) => nits(rgb).map((v) => { const y = (v / 10000) ** 0.1593017578125; return ((0.8359375 + 18.8515625 * y) / (1 + 18.6875 * y)) ** 78.84375; }),
};
const DAILY = { shadow: [0.2, 0.2, 0.2], grey: [0.42, 0.42, 0.42], wall: [0.7, 0.7, 0.7], skin: [0.75, 0.6, 0.5], sky: [0.35, 0.5, 0.7], grass: [0.3, 0.5, 0.25], brick: [0.6, 0.25, 0.2] };

describe('HDR on a normal screen', () => {
  for (const kind of ['hlg', 'pq']) {
    const to = plain(kind);
    const seen = (...rgb) => to(CAMERA[kind](rgb));

    test(`${kind}: greys stay grey and get lighter one after another, from black to white`, () => {
      near(to([0, 0, 0]), [0, 0, 0], 0.002, 'black');
      let last = -1;
      for (let v = 0; v <= 1.0001; v += 0.01) {
        const [r, g, b] = to([v, v, v]);
        assert.ok(Math.abs(r - g) < 0.002 && Math.abs(g - b) < 0.002, `${v} is ${[r, g, b]}`);
        assert.ok(g >= last && g <= 1, `${v} is ${g} after ${last}`);
        last = g;
      }
      assert.ok(last > 0.99, `the lightest is ${last}`);
    });

    test(`${kind}: everyday colours are what a normal camera would have filmed`, () => {
      for (const [name, rgb] of Object.entries(DAILY)) near(seen(...rgb), rgb, 0.01, name);
    });

    test(`${kind}: white paper is light, and lamps and clouds are lighter still`, () => {
      const [paper, cloud, lamp] = [seen(1, 1, 1)[1], seen(1.2, 1.2, 1.2)[1], seen(1.6, 1.6, 1.6)[1]];
      assert.ok(paper > 0.87 && paper < 0.94, `paper ${paper}`);
      assert.ok(cloud > paper + 0.02 && lamp > cloud + 0.01, `${[paper, cloud, lamp]}`);
    });

    test(`${kind}: a bright sunset stays orange, and no colour falls out of range`, () => {
      const [r, g, b] = seen(1.55, 1.08, 0.6);
      assert.ok(r > g + 0.08 && g > b + 0.15, `${[r, g, b]}`);
      for (const c of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [0, 1, 1], [1, 0, 1], [0.7, 0, 0], [0, 0.6, 0.6]]) to(c).forEach((v) => assert.ok(v >= 0 && v <= 1, `${c} is ${to(c)}`));
    });
  }
});

describe('HDR recordings', () => {
  const STRIPES = [...Object.values(DAILY), [1, 1, 1]];
  // A second of plain stripes with exactly these colours, the way a phone stores them.
  function film(file, kind) {
    const [w, h] = [80 * STRIPES.length, 360];
    const line = Buffer.alloc(w * 6);
    STRIPES.map(CAMERA[kind]).forEach((s, i) => { for (let x = 0; x < 80; x++) s.forEach((v, k) => line.writeUInt16LE(Math.round(v * 65535), ((i * 80 + x) * 3 + k) * 2)); });
    ff(['-f', 'rawvideo', '-pix_fmt', 'rgb48le', '-s', `${w}x${h}`, '-r', '30', '-i', '-', '-vf', `loop=loop=29:size=1,scale=out_color_matrix=bt2020:out_range=tv,format=yuv420p10le,setparams=color_primaries=bt2020:color_trc=${kind === 'hlg' ? 'arib-std-b67' : 'smpte2084'}:colorspace=bt2020nc:range=tv`,
      '-c:v', 'libx265', '-preset', 'ultrafast', '-crf', '6', '-x265-params', 'log-level=error', '-tag:v', 'hvc1', file], { input: Buffer.concat(Array(h).fill(line)) });
  }
  const want = (kind, tone = {}) => STRIPES.map((rgb) => grade(tone)(plain(kind)(CAMERA[kind](rgb))).map((v) => v * 255));
  // The middle of every stripe of a picture; part is where the picture lies.
  const check = (file, t, wanted, part = '') => {
    const seen = colours(file, 64, 1, `trim=start=${t},setpts=PTS-STARTPTS,${part}crop=iw:ih/2:0:ih/4`);
    wanted.forEach((rgb, i) => near(seen[i * 8 + 4], rgb, 5, `stripe ${i} at ${t} of ${file}`));
  };

  for (const kind of ['hlg', 'pq']) test(`${kind}: small copy, preview, slow motion, overlay and final all show normal colours`, async () => {
    const dir = tempDir();
    film(join(dir, 'cekim.mp4'), kind);
    ff(['-f', 'lavfi', '-i', 'color=0x406080:s=640x360:r=30:d=4', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', join(dir, 'duz.mp4')]);
    const { meta } = await ingestFile(dir, join(dir, 'cekim.mp4'));
    assert.equal(meta.probe.hdr, kind);
    check(join(dir, '.kurgu', 'src', 'cekim', 'proxy.mp4'), 0.5, want(kind));
    await ingestFile(dir, join(dir, 'duz.mp4'));
    const { p } = await edit(dir, 'canvas 1280x720 fps=30; add cekim 0-1; add cekim 0-1 speed=0.5; add duz 0-1; over cekim 0-1 at=3 pos=center size=50; add cekim 0-1; color c4 light=30 warmth=20; add cekim 0-0.5 turn=180 straighten=0.4; add cekim 0-0.5; color c6 look=bleach:70');
    for (const file of [(await renderPreview(p)).file, (await renderFinal(p, { encoder: 'x264' })).file]) {
      check(file, 0.5, want(kind));
      check(file, 2, want(kind));
      check(file, 3.5, want(kind), 'crop=iw/2:ih/2,');
      check(file, 4.5, want(kind, { light: 30, warmth: 20 }));
      check(file, 5.2, want(kind).reverse());
      check(file, 5.7, want(kind, { look: 'bleach:70' }));
    }
    const picture = join(dir, 'x.png');
    await look(openProject(dir), { target: 'cekim', when: '0.5', hq: true, out: picture });
    check(picture, 0, want(kind));
  });
});
