// Light and colour of clips: the mathematics, the operation, and what comes out in pictures.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { formatShow } from '../src/format.mjs';
import { recolour, tinted } from '../src/grading.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { look } from '../src/look.mjs';
import { parseOps } from '../src/ops.mjs';
import { openProject } from '../src/project.mjs';
import { renderFinal, renderPreview } from '../src/render.mjs';
import { applyOps, emptyState, fromJson, toJson } from '../src/timeline.mjs';
import { balance, grade, match, PLAIN, toneOf } from '../src/tone.mjs';
import { colours, ff, tempDir } from './helpers.mjs';

const near = (got, want, by, why = '') => assert.ok(got.length === want.length && got.every((v, i) => Math.abs(v - want[i]) <= by), `${why} got ${got.map((x) => x.toFixed(3))}, wanted ${want.map((x) => x.toFixed(3))}`);
const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const GREYS = [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1].map((v) => [v, v, v]);
const SKY = [0.35, 0.55, 0.85];
const SKIN = [0.8, 0.6, 0.5];

describe('tone', () => {
  test('nothing set is no tone at all, and changes nothing', () => {
    for (const c of [{}, { light: 0, warmth: 0 }, { zoom: 2 }]) assert.equal(toneOf(c), null);
    assert.deepEqual(toneOf({ id: 'c1', light: 20, contrast: 0, saturation: -100 }), { light: 20, saturation: -100 });
    for (const c of [...GREYS, SKY, SKIN]) near(grade({})(c), c, 1e-9);
  });

  test('light moves what lies between black and white, and the opposite takes it back', () => {
    const [up, down] = [grade({ light: 50 }), grade({ light: -50 })];
    near(up([0, 0, 0]), [0, 0, 0], 1e-9);
    near(up([1, 1, 1]), [1, 1, 1], 1e-9);
    near(up([0.5, 0.5, 0.5]), [2 / 3, 2 / 3, 2 / 3], 1e-9);
    for (const c of [...GREYS, SKY, SKIN]) near(down(up(c)), c, 1e-9);
  });

  test('contrast spreads greys around the middle or brings them together', () => {
    const [more, less] = [grade({ contrast: 50 }), grade({ contrast: -50 })];
    near(more([0.5, 0.5, 0.5]), [0.5, 0.5, 0.5], 1e-9);
    near(less([0.5, 0.5, 0.5]), [0.5, 0.5, 0.5], 1e-9);
    assert.ok(more([0.25, 0.25, 0.25])[0] < 0.2 && more([0.75, 0.75, 0.75])[0] > 0.8);
    near(less([0, 0, 0]), [0.125, 0.125, 0.125], 1e-9);
  });

  test('saturation -100 is black and white and keeps how light a colour is', () => {
    for (const c of [SKY, SKIN]) near(grade({ saturation: -100 })(c), Array(3).fill(luma(c)), 1e-9);
    const vivid = grade({ saturation: 40 })(SKIN);
    assert.ok(Math.max(...vivid) - Math.min(...vivid) > 0.4);
    near([luma(vivid)], [luma(SKIN)], 1e-9);
  });

  test('warmth turns a grey towards orange or blue without making it lighter', () => {
    const [warm, cold] = [grade({ warmth: 40 }), grade({ warmth: -40 })].map((f) => f([0.5, 0.5, 0.5]));
    assert.ok(warm[0] > warm[1] && warm[1] > warm[2] && cold[0] < cold[1] && cold[1] < cold[2], `${warm} ${cold}`);
    near([luma(warm), luma(cold)], [0.5, 0.5], 1e-9);
  });

  test('tint turns a grey towards pink or green without making it lighter', () => {
    const [pink, green] = [grade({ tint: 40 }), grade({ tint: -40 })].map((f) => f([0.5, 0.5, 0.5]));
    assert.ok(pink[0] > pink[1] && pink[2] > pink[1] && green[1] > green[0] && green[1] > green[2], `${pink} ${green}`);
    near([luma(pink), luma(green)], [0.5, 0.5], 1e-9);
    near([pink[0]], [pink[2]], 1e-9);
  });

  test('shadows and highlights each move their own part, black and white stay', () => {
    const grey = (tone) => (v) => grade(tone)([v, v, v])[0];
    for (const tone of [{ shadows: 60 }, { shadows: -60 }, { highlights: 60 }, { highlights: -60 }]) near([0, 1].map(grey(tone)), [0, 1], 1e-9, JSON.stringify(tone));
    const [up, down] = [grey({ shadows: 60 }), grey({ highlights: -60 })];
    assert.ok(up(0.25) - 0.25 > 0.1 && up(0.9) - 0.9 < 0.01, `${up(0.25)} ${up(0.9)}`);
    assert.ok(0.75 - down(0.75) > 0.1 && 0.1 - down(0.1) < 0.01, `${down(0.75)} ${down(0.1)}`);
    // The one is the mirror of the other.
    for (const v of [0.1, 0.3, 0.6]) near([1 - down(1 - v)], [up(v)], 1e-9);
  });

  test('whites and blacks move the ends', () => {
    const grey = (tone) => (v) => grade(tone)([v, v, v])[0];
    assert.ok(grey({ whites: -50 })(1) < 0.9 && grey({ whites: 50 })(0.93) === 1 && Math.abs(grey({ whites: 50 })(0.3) - 0.3) < 0.005);
    assert.ok(grey({ blacks: 50 })(0) > 0.1 && grey({ blacks: -50 })(0.07) === 0 && Math.abs(grey({ blacks: -50 })(0.7) - 0.7) < 0.005);
  });

  test('vibrance strengthens pale colours more than strong ones, and greys stay grey', () => {
    const more = grade({ vibrance: 60 });
    const [pale, strong] = [[0.5, 0.55, 0.6], [0.1, 0.4, 0.9]];
    const spread = (c) => Math.max(...c) - Math.min(...c);
    assert.ok(spread(more(pale)) / spread(pale) > 1.4 && spread(more(strong)) / spread(strong) < 1.2, `${more(pale)} ${more(strong)}`);
    for (const g of GREYS) near(more(g), g, 1e-9);
    near([luma(more(pale))], [luma(pale)], 1e-9);
    assert.ok(spread(grade({ vibrance: -100 })(pale)) < 0.02);
  });

  // In its last digit a curve can come out above 1, and what is then below 0 has no root.
  test('white stays white and black black at every light and contrast, in the sum and in the filter', () => {
    const run = (text) => Function('val', 'maxval', `const m = []; const st = (i, v) => { m[i] = v; return v; }, ld = (i) => m[i], { pow, min } = Math, clip = (v, a, b) => Math.min(b, Math.max(a, v)); return (${text.replaceAll(';', ',')});`);
    const bad = [];
    for (let light = -100; light <= 100; light++) for (const contrast of [1, 10, 37, 100]) for (const more of [{}, { shadows: 30, highlights: -40 }]) {
      const tone = { light, contrast, ...more };
      const sum = [0, 1].map((v) => grade(tone)([v, v, v])[0]);
      const curve = run(/r='([^']+)'/.exec(recolour(tone))[1]);
      const drawn = [0, 1020].map((v) => curve(v, 1020) / 1020);
      if (![...sum, ...drawn].every((v, i) => Math.abs(v - (i % 2)) < 1e-5)) bad.push(JSON.stringify([tone, sum, drawn]));
    }
    assert.deepEqual(bad.slice(0, 3), [], `${bad.length} of them`);
    const tones = [{ light: 40, contrast: 10 }, { light: 31, contrast: 20 }, { light: -19, contrast: 30 }, { light: 62, contrast: 5, shadows: 20 }];
    ff(['-f', 'lavfi', '-i', 'color=white:s=64x36:d=0.1', '-vf', tones.flatMap((t) => [tinted(t), recolour(t)]).join(','), '-f', 'null', '-']);
  });

  test('a lighter grey never comes out darker, whatever is set', () => {
    const every = (ways, more, of) => {
      for (let i = 0; i < 3 ** ways.length; i++) {
        const tone = { ...Object.fromEntries(ways.map((k, n) => [k, (Math.floor(i / 3 ** n) % 3 - 1) * 100])), ...more };
        const to = grade(tone);
        let last = [-1, -1, -1];
        for (let v = 0; v <= 1; v += 0.02) {
          const now = of(to([v, v, v]));
          if (now.some((x, k) => x < last[k] - 1e-9)) assert.fail(`${JSON.stringify(tone)} at ${v.toFixed(2)}`);
          last = now;
        }
      }
    };
    every(['light', 'contrast', 'warmth'], { saturation: 100 }, (c) => [luma(c)]);
    every(['light', 'contrast', 'warmth', 'tint', 'shadows', 'highlights', 'whites', 'blacks'], {}, (c) => c);
  });
});

describe('matching', () => {
  // A picture with greys and colours, the same one every time.
  let seed = 7;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const picture = Array.from({ length: 600 }, () => { const y = 0.15 + 0.7 * rand(); return [0, 1, 2].map(() => Math.min(1, Math.max(0, y + 0.3 * (rand() - 0.5)))); });

  test('the same picture taken in another light is brought back', () => {
    for (const tone of [{ light: -30 }, { warmth: 35 }, { tint: -40 }, { tint: 25, warmth: 20 }, { contrast: -40, saturation: -30 }, { light: 25, warmth: -30, contrast: 15 }]) {
      const other = picture.map(grade(tone));
      const found = match(other, picture);
      const mean = (list) => [0, 1, 2].map((i) => list.reduce((n, c) => n + c[i], 0) / list.length);
      const off = (list) => Math.max(...mean(list).map((v, i) => Math.abs(v - mean(picture)[i])));
      assert.ok(off(other.map(grade(found))) < 0.02, `${JSON.stringify(tone)}: ${JSON.stringify(found)} leaves ${off(other.map(grade(found))).toFixed(3)} of ${off(other).toFixed(3)}`);
    }
  });

  test('a picture that is right already is left alone, and black bars do not count', () => {
    assert.deepEqual(match(picture, picture), {});
    assert.deepEqual(match([...picture, ...Array(600).fill([0, 0, 0])], picture), {});
  });

  test('a black and white picture makes the other one so, and is not coloured itself', () => {
    const grey = picture.map(grade({ saturation: -100 }));
    assert.equal(match(picture, grey).saturation, -100);
    assert.equal(match(grey, picture).saturation, undefined);
  });
});

describe('put right by itself', () => {
  let seed = 11;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  // A street, say: many greys from dark to bright, some of it coloured.
  const picture = Array.from({ length: 900 }, (_, i) => { const y = 0.04 + 0.92 * rand(); const much = i % 3 ? 0.03 : 0.35; return [0, 1, 2].map(() => Math.min(1, Math.max(0, y + much * (rand() - 0.5)))); });
  const off = (a, b) => a.reduce((n, c, i) => n + Math.max(...c.map((v, k) => Math.abs(v - b[i][k]))), 0) / a.length;

  test('what is right is left as it is', () => {
    for (const more of [{}, { light: 25 }, { light: -25 }, { contrast: 30 }]) assert.deepEqual(balance(picture.map(grade(more))), { tone: {} }, JSON.stringify(more));
  });

  test('dark and flat pictures come nearer to what they were', () => {
    for (const tone of [{ light: -85 }, { contrast: -90 }, { light: -100, contrast: -60 }]) {
      const other = picture.map(grade(tone));
      const { tone: found } = balance(other);
      const [before, after] = [off(other, picture), off(other.map(grade(found)), picture)];
      assert.ok(after < 0.75 * before, `${JSON.stringify(tone)}: ${JSON.stringify(found)} leaves ${after.toFixed(3)} of ${before.toFixed(3)}`);
    }
  });

  test('a colour that lies over everything is told, with what would take it out', () => {
    for (const tone of [{ warmth: 50 }, { warmth: -45, tint: 25 }]) {
      const { tone: set, cast } = balance(picture.map(grade(tone)));
      assert.ok(!set.warmth && !set.tint);
      for (const k of ['warmth', 'tint']) assert.ok(Math.abs((cast[k] ?? 0) + (tone[k] ?? 0)) <= 12, `${JSON.stringify(tone)}: ${JSON.stringify(cast)}`);
    }
    const sunset = picture.map(([r, g, b]) => { const y = (r + g + b) / 3; return [Math.min(1, y * 1.3 + 0.1), y * 0.7, y * 0.4]; });
    assert.equal(balance(sunset).cast, undefined, 'nothing in it is nearly grey');
  });

  test('a night stays dark, a black and white picture grey', () => {
    assert.deepEqual(balance(picture.map((c) => Array(3).fill(luma(c)))), { tone: {} });
    const night = picture.map((c, i) => c.map((v) => (i % 12 ? v * 0.12 : v)));
    const { tone } = balance(night);
    assert.deepEqual(Object.keys(tone), ['shadows']);
    const seen = night.map(grade(tone)).map(luma).sort((a, b) => a - b);
    assert.ok(seen[Math.floor(seen.length / 2)] < 0.25, `the middle is at ${seen[Math.floor(seen.length / 2)]}`);
    assert.deepEqual(balance([]), { tone: {} });
    // Where there is next to nothing to see, more contrast would only swallow the rest.
    const cave = picture.map((c) => c.map((v) => v * 0.05));
    const lumaOf = (list) => list.map(luma).reduce((n, v) => n + v, 0) / list.length;
    const { tone: raised } = balance(cave);
    assert.ok(raised.light > 0 && lumaOf(cave.map(grade(raised))) > 1.2 * lumaOf(cave), JSON.stringify(raised));
    // Where there is something, light and contrast belong together.
    const dusk = Array.from({ length: 300 }, (_, i) => [0, 1, 2].map(() => 0.03 + (0.27 * i) / 299));
    const { tone: both } = balance(dusk);
    assert.ok(both.light > 20 && both.contrast > 10, JSON.stringify(both));
  });
});

describe('color, the operation', () => {
  const SOURCES = { a: { kind: 'video', audio: true, dur: 20 }, b: { kind: 'video', audio: true, dur: 20 }, logo: { kind: 'image', audio: false, dur: 10 } };
  const asked = [];
  const ctx = {
    sourceIds: Object.keys(SOURCES), source: (id) => SOURCES[id] && { ...SOURCES[id], w: 1920, h: 1080, frames: (f) => SOURCES[id].dur * f }, nonsilent: () => [], checkFont() {},
    pixels: (list) => { asked.push(list.map((c) => c.id).join(' ')); return list[0].src === 'a' ? [[0.2, 0.2, 0.2], [0.4, 0.4, 0.4], [0.3, 0.3, 0.3]] : [[0.5, 0.5, 0.5], [0.7, 0.7, 0.7], [0.6, 0.6, 0.6]]; },
  };
  const start = applyOps({ ...emptyState(), canvas: { w: 1920, h: 1080, fps: 30, fit: 'cover' } }, 'add a 0-2 4-6; add b 0-2 4-6; over logo pos=topright', ctx).state;
  const tones = (state) => [...state.clips, ...state.overs].filter((c) => toneOf(c)).map((c) => `${c.id} ${JSON.stringify(toneOf(c))}`);

  test('it changes what is named, on clips and overlays; off takes all of it away', () => {
    const { state, lines } = applyOps(start, 'color c1 c3 light=20 warmth=-10; color o1 saturation=-100; color c1 light=0 contrast=5', ctx);
    assert.deepEqual(tones(state), ['c1 {"contrast":5,"warmth":-10}', 'c3 {"light":20,"warmth":-10}', 'o1 {"saturation":-100}']);
    assert.deepEqual(lines, ['color c1 c3 light=20 warmth=-10', 'color o1 saturation=-100', 'color c1 light=0 contrast=5']);
    assert.deepEqual(tones(applyOps(state, 'color all off', ctx).state), ['o1 {"saturation":-100}'], 'all is every clip and nothing else');
    assert.deepEqual(tones(applyOps(state, 'color c1..c3 o1 off', ctx).state), []);
  });

  test('whatever is set is listed with the clip', () => {
    const all = PLAIN.map((k, i) => `${k}=${i + 1}`).join(' ');
    const { state } = applyOps(start, `color c1 ${all}; color o1 shadows=20 tint=-5`, ctx);
    const lines = formatShow({ name: 'x', version: 1, sources: SOURCES, state });
    assert.ok(lines.some((l) => l.startsWith('c1 ') && l.endsWith(` ${all}`)), lines.join('\n'));
    assert.ok(lines.some((l) => l.startsWith('o1 ') && l.endsWith(' shadows=20 tint=-5')), lines.join('\n'));
  });

  test('it is kept by split and copied to disk and back', () => {
    const { state } = applyOps(start, 'color c1 light=20; split 1', ctx);
    assert.deepEqual(tones(state), ['c1 {"light":20}', 'c5 {"light":20}']);
    const json = JSON.parse(JSON.stringify(toJson(state)));
    assert.equal(json.clips[0].light, 20);
    assert.deepEqual(tones(fromJson(json, SOURCES)), tones(state));
    assert.throws(() => fromJson({ ...json, clips: [{ ...json.clips[0], light: 200 }] }, SOURCES), /c1.*light must be between -100 and 100/);
  });

  test('like takes over the look of another clip, one tone for everything from one source', () => {
    asked.length = 0;
    const { state, lines } = applyOps(start, 'color c3 warmth=10; color c1 c2 c4 like=c3', ctx);
    assert.deepEqual(tones(state).slice(2), ['c3 {"warmth":10}', 'c4 {"warmth":10}'], 'the same source needs no measuring');
    assert.deepEqual(asked, ['c3', 'c1 c2']);
    const [one, two] = state.clips;
    assert.ok(one.light > 20 && one.light === two.light, JSON.stringify(one));
    assert.match(lines[1], /^color like c3: c1 c2 light=\d+.*; c4 warmth=10$/);
    assert.match(applyOps(start, 'color c1 like=c3', { ...ctx, pixels: () => [[0.5, 0.5, 0.5]] }).lines[0], /^color like c3: c1 as filmed$/);
    const styled = applyOps(start, 'color c3 warmth=10 look=noir:50 blue.light=-20; color c1 c4 like=c3', { ...ctx, checkLook() {}, pixels: () => [[0.5, 0.5, 0.5]] });
    assert.match(styled.lines[1], /^color like c3: c1 warmth=\d+ blue\.light=-20 look=noir:50; c4 warmth=10 blue\.light=-20 look=noir:50$/);
  });

  test('auto measures every source by itself and names what it set', () => {
    asked.length = 0;
    const { state, lines } = applyOps(start, 'color c1 look=film tint=9 vibrance=30; color all auto; color o1 auto', { ...ctx, checkLook() {}, pixels: (list) => ctx.pixels(list).flatMap((c) => Array(20).fill(c)) });
    assert.deepEqual(asked, ['c1 c2', 'c3 c4', 'o1']);
    const [one, two, three] = state.clips.map((c) => toneOf(c));
    assert.ok(one.contrast > 5 && one.contrast === two.contrast && three.contrast > 5, JSON.stringify([one, three]));
    assert.deepEqual([one.look, one.tint, one.vibrance], ['film', 9, undefined], 'only what it can judge is set anew');
    assert.match(lines[1], /^color auto: c1 c2 light=\d+ contrast=\d+; c3 c4 contrast=\d+$/);
    const yellow = applyOps(start, 'color c1 auto', { ...ctx, pixels: () => Array.from({ length: 90 }, (_, i) => [0.1 + i / 100, 0.095 + i / 107, 0.08 + i / 125]) });
    assert.match(yellow.lines[0], /^color auto: c1 as filmed \(what is nearly grey in it leans to yellow; if that is not meant, warmth=-\d+ tint=-?\d+ takes it out\)$/);
    assert.match(applyOps(start, 'color c1 auto', { ...ctx, pixels: () => [] }).lines[0], /^color auto: c1 as filmed$/);
  });

  test('grey takes the colour out of the place that is named, in the frame as it is seen', () => {
    const spots = [];
    const spot = (clip, frame, at) => { spots.push([clip.id, frame, at.map((v) => Math.round(v * 1000) / 1000)]); return [0.6, 0.5, 0.42]; };
    const tall = applyOps(start, 'canvas 1080x1920; fit c1 x=30%; color c1 grey=50%,20%; color c3 warmth=50 light=10; color c3 grey=10%,90% at=4.5', { ...ctx, spot });
    assert.deepEqual(spots, [['c1', 30, [0.3, 0.2]], ['c3', 15, [0.373, 0.9]]]);
    for (const [i, more] of [[0, {}], [2, { light: 10 }]]) {
      const { warmth, tint, ...rest } = toneOf(tall.state.clips[i]);
      assert.deepEqual(rest, more);
      const [r, g, b] = grade({ warmth, tint })([0.6, 0.5, 0.42]);
      assert.ok(Math.max(r, g, b) - Math.min(r, g, b) < 0.015, `${r} ${g} ${b}`);
    }
    assert.match(tall.lines[2], /^color c1 warmth=-\d+ tint=-?\d+: what is at 50%,20% is grey now$/);
    assert.throws(() => applyOps(start, 'color c1 grey=50%,20% at=9', { ...ctx, spot }), /c1 runs from 0\.00 to 2\.00/);
    assert.throws(() => applyOps(start, 'color c1 grey=50%,20%', { ...ctx, spot: () => [0.02, 0.02, 0.02] }), /too dark/);
    assert.throws(() => applyOps(start, 'color c1 grey=50%,20%', { ...ctx, spot: () => [0.9, 0.2, 0.1] }), /clearly coloured/);
    assert.throws(() => applyOps(start, 'canvas 1080x1920 fit=contain; color c1 grey=50%,2%', { ...ctx, spot }), /empty/);
  });

  test('mistakes are named', () => {
    for (const [ops, why] of [['color c1 grey=50', /grey needs a place/], ['color c1 auto light=3', /usage: color/], ['color c1 at=3', /usage: color/], ['color c1', /usage: color/], ['color light=10', /usage: color/], ['color c1 light=120', /light must be between -100 and 100/], ['color c1 brightness=10', /unknown option "brightness"/], ['color c1 off light=3', /usage: color/], ['color c1 like=c2 light=3', /usage: color/]]) assert.throws(() => parseOps(ops), why, ops);
    assert.throws(() => applyOps(start, 'color c9 light=3', ctx), /no clip "c9"/);
    assert.throws(() => applyOps(start, 'color c1 like=c1', ctx), /c1 cannot be made like itself/);
    assert.throws(() => applyOps(start, 'color c1 like=c9', ctx), /no clip "c9"/);
  });
});

describe('color, in pictures', () => {
  // Plain colours, two seconds each: what comes out can be told beforehand, but for the rounding to
  // 8 bits in the source, in its small copy and in the result.
  const ROUND = 5;
  const HEX = { mavi: '406080', ten: 'c89878' };
  const rgb = (hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const by = (tone, hex) => grade(tone)(rgb(hex).map((v) => v / 255)).map((v) => v * 255);
  const at = (file, t, w = 1, h = 1, vf = '') => colours(file, w, h, `trim=start=${t},setpts=PTS-STARTPTS${vf && `,${vf}`}`);
  async function make(ops, more = {}) {
    const dir = tempDir();
    for (const [name, hex] of Object.entries(HEX)) ff(['-f', 'lavfi', '-i', `color=0x${hex}:s=640x360:r=30:d=2,format=gbrp`, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '1', '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', join(dir, `${name}.mp4`)]);
    for (const [name, args] of Object.entries(more)) ff([...args, join(dir, name)]);
    for (const name of [...Object.keys(HEX).map((n) => `${n}.mp4`), ...Object.keys(more)]) await ingestFile(dir, join(dir, name));
    const { p, lines } = await edit(dir, `canvas 1280x720; ${ops}`);
    return { dir, p, lines };
  }

  test('preview and final show the colours the settings ask for', async () => {
    const [one, two] = [{ light: 40, warmth: 30 }, { saturation: -100, contrast: 30 }];
    const { p } = await make('add mavi 0-1; add ten 0-1; add mavi 1-2; color c1 light=40 warmth=30; color c2 saturation=-100 contrast=30');
    for (const file of [(await renderPreview(p)).file, (await renderFinal(p, { encoder: 'x264' })).file]) {
      near(at(file, 0.5)[0], by(one, HEX.mavi), ROUND, `c1 in ${file}`);
      near(at(file, 1.5)[0], by(two, HEX.ten), ROUND, `c2 in ${file}`);
      near(at(file, 2.5)[0], rgb(HEX.mavi), ROUND, `c3 in ${file}`);
    }
  });

  test('every setting comes out in the picture as it is calculated', async () => {
    const tones = [{ shadows: 70, warmth: -20 }, { highlights: -80, tint: 40 }, { whites: -60, blacks: 40 }, { vibrance: 80 }, { light: 20, contrast: 20, shadows: -50, vibrance: -60, saturation: 30 }];
    const { p } = await make(tones.map((tone, i) => `add ${i % 2 ? 'ten' : 'mavi'} 0-1; color c${i + 1} ${Object.entries(tone).map(([k, v]) => `${k}=${v}`).join(' ')}`).join('; '));
    for (const file of [(await renderPreview(p)).file, (await renderFinal(p, { encoder: 'x264' })).file]) tones.forEach((tone, i) => near(at(file, i + 0.5)[0], by(tone, i % 2 ? HEX.ten : HEX.mavi), ROUND, `${JSON.stringify(tone)} in ${file}`));
  });

  test('both sides of a fade keep their own colours, and only what changes is drawn again', async () => {
    const { p, dir } = await make('add mavi 0-2; add ten 0-2; fade c2 0.4; color c1 light=50');
    const first = await renderPreview(p);
    near(at(first.file, 0.5)[0], by({ light: 50 }, HEX.mavi), ROUND, 'before the fade');
    near(at(first.file, 3)[0], rgb(HEX.ten), ROUND, 'behind it');
    const middle = at(first.file, 2)[0];
    const [a, b] = [by({ light: 50 }, HEX.mavi), rgb(HEX.ten)];
    middle.forEach((v, i) => assert.ok(v >= Math.min(a[i], b[i]) - 3 && v <= Math.max(a[i], b[i]) + 3, `${middle} between ${a} and ${b}`));
    const again = await renderPreview((await edit(dir, 'color c2 warmth=20')).p);
    assert.equal(again.cached, 1, 'the first clip stays as it was drawn');
    assert.equal((await renderPreview((await edit(dir, 'color c2 off')).p)).encoded, 0);
  });

  test('pictures over the clips have colours of their own, see-through edges stay clean', async () => {
    const logo = ['-f', 'lavfi', '-i', 'color=0xc89878:s=200x200,format=rgba,geq=r=200:g=152:b=120:a=clip((120-X)*255/40\\,0\\,255)', '-frames:v', '1'];
    const { p } = await make('add mavi 0-2; over ten 0-1 pos=center size=50; over ten 0-1 at=1 opacity=100; over logo at=0 pos=topleft size=20; color o1 light=-40; color o2 warmth=-50; color o3 saturation=-100; color o3 vibrance=50', { 'logo.png': logo });
    for (const [file, wide] of [[(await renderPreview(p)).file, 960], [(await renderFinal(p, { encoder: 'x264' })).file, 1280]]) {
      near(at(file, 0.5, 1, 1, 'crop=iw/4:ih/4')[0], by({ light: -40 }, HEX.ten), 4, `o1 in ${file}`);
      near(at(file, 1.5, 1, 1, 'crop=iw/4:ih/4')[0], by({ warmth: -50 }, HEX.ten), 4, `o2 in ${file}`);
      // A line through the logo, pixel by pixel: grey, then less and less of it, then the clip, and
      // on the way nothing that is darker or lighter than both.
      const line = at(file, 0.5, wide / 4, 2, 'crop=iw/4:2:0:2*floor(ih/12)').slice(0, wide / 4);
      const [clip, grey] = [rgb(HEX.mavi), by({ saturation: -100 }, HEX.ten)];
      const left = line.findIndex((c) => c.every((v, i) => Math.abs(v - grey[i]) <= 8));
      near(line[left + wide * 0.05], grey, 8, `the logo in ${file}`);
      near(line[left + wide * 0.1], clip.map((v, i) => (v + grey[i]) / 2), 10, `its edge in ${file}`);
      near(line[left + wide * 0.15], clip, 8, `beside it in ${file}`);
      const light = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      const odd = line.filter((c) => light(c) < light(clip) - 6 || light(c) > light(grey) + 6);
      assert.equal(odd.length, 0, `${odd[0]} in ${file}`);
    }
  });

  test('grey= finds the place in the picture, however the clip sits in the frame', async () => {
    // Left half orange, right half a white wall in yellow light.
    const two = ['-f', 'lavfi', '-i', 'color=0xf0dcb0:s=1280x720:r=30:d=2,drawbox=x=0:y=0:w=640:h=720:color=0xd06020:t=fill,format=yuv420p', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '4', '-vf', 'scale=out_color_matrix=bt709:out_range=tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'];
    const { p, lines, dir } = await make("add iki 0-2 speed=2; color c1 grey=75%,50%; fit c1 x=25%..75% zoom=2; add iki 0-1 speed=0.5; fit c2 zoom=4 x=60%; color c2 grey=30%,50%", { 'iki.mp4': two });
    assert.match(lines.join('\n'), /color c1 warmth=-\d+ tint=.*is grey now/);
    const wall = colours((await renderPreview(p)).file, 1, 1, 'trim=start=0.97,setpts=PTS-STARTPTS,crop=iw/8:ih/8:iw*0.8:ih/2')[0];
    assert.ok(Math.max(...wall) - Math.min(...wall) <= 7, `the wall is ${wall}`);
    assert.equal(p.state.clips[1].warmth, p.state.clips[0].warmth, 'the same wall');
    await assert.rejects(edit(dir, 'color c2 grey=5%,50%'), /clearly coloured/);
  });

  test('like= measures the pictures and look shows the result', async () => {
    const { p, dir, lines } = await make('add mavi 0-1; color c1 light=30 warmth=20; add mavi 1-2; color c2 like=c1; add ten 0-1; color c3 like=c1');
    assert.ok(lines.includes('color like c1: c2 light=30 warmth=20'), lines.join('\n'));
    assert.match(lines.at(-1), /^color like c1: c3 .*warmth=-\d+/);
    const file = join(dir, 'x.png');
    await look(openProject(dir), { when: '1.5', out: file });
    const got = colours(file, 1, 1, 'crop=iw/2:ih/2')[0];
    near(got, by({ light: 30, warmth: 20 }, HEX.mavi), 4);
    assert.ok(p.state.clips[2].warmth < 0);
  });
});
