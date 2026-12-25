import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { exposure } from '../src/exposure.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { readProject } from '../src/project.mjs';
import { ff, tempDir } from './helpers.mjs';

// Greys that get brighter from the left to the right, from a to b, seen in light of the colour [r, g, b].
function ramp(dir, name, a, b, [r, g, bl] = [1, 1, 1], { seconds = 1, more = '' } = {}) {
  const v = `255*min(1,(${a}+${b - a}*X/W)*`;
  const still = /\.(png|jpg)$/.test(name);
  ff(['-f', 'lavfi', '-i', `nullsrc=s=320x180:r=30:d=${seconds},format=gbrp,geq=r='${v}${r})':g='${v}${g})':b='${v}${bl})'${more}`,
    ...(still ? ['-frames:v', '1'] : ['-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-colorspace', 'bt709', '-color_range', 'tv', '-crf', '10']), join(dir, name)]);
}
async function project(make, ops) {
  const dir = tempDir();
  const files = [];
  make((name, ...how) => { ramp(dir, name, ...how); files.push(name); });
  for (const f of files) await ingestFile(dir, join(dir, f));
  if (ops) await edit(dir, ops);
  return { dir, p: await readProject(dir) };
}
const rowsIn = (lines) => Object.fromEntries(lines.slice(1).filter((l) => /^ +\S+ +-?\d+ +\d+%/.test(l)).map((l) => { const [id, ...v] = l.trim().split(/ {2,}/); return [id, { light: +v[0], black: parseInt(v[1], 10), burnt: parseInt(v[2], 10), contrast: +v[3], colour: +v[4], warm: +v[5], tint: +v[6], about: v[7] ?? '' }]; }));

describe('measure', { concurrency: 2 }, () => {
  test('light and colours of every clip in numbers, and what they mean', async () => {
    const { dir, p } = await project((make) => {
      // From orange at the top to blue at the bottom.
      make('iyi.mp4', 0.02, 1.3, ['(1-0.6*Y/H)', '0.7', '(0.4+0.6*Y/H)']);
      make('karanlik.mp4', 0.03, 0.3);
      make('yanik.mp4', 0.3, 1.9);
      make('sari.mp4', 0.05, 0.8, [1.1, 1, 0.8]);
    }, 'add iyi; add karanlik; add yanik; add sari');
    const { lines } = await exposure(p, {});
    assert.match(lines[0], /^ +clip +light +black +burnt +contrast +colour +warm +tint$/);
    const { c1, c2, c3, c4 } = rowsIn(lines);
    assert.ok(Math.abs(c1.light - 43) < 6 && Math.abs(c2.light - 16) < 4 && c3.light > 75, JSON.stringify([c1, c2, c3]));
    assert.ok(c3.burnt > 45 && c3.burnt < 65 && c1.burnt < 5, JSON.stringify([c1, c3]));
    assert.ok(Math.abs(c2.warm) < 6 && c4.warm > 60 && c4.colour > c2.colour + 10 && c1.colour > c4.colour, JSON.stringify([c2, c4]));
    assert.equal(c1.about, '', lines.join('\n'));
    assert.match(c3.about, /burnt out/);
    assert.match(c4.about, /leans to yellow; if that is not meant: color c4 warmth=-\d+/);

    // The advice is what auto does.
    const advice = /dark, flat: (color c2 light=\d+ contrast=\d+)/.exec(c2.about)?.[1];
    assert.ok(advice, c2.about);
    const auto = (await edit(dir, 'color c2 auto')).p.state.clips[1];
    assert.equal(advice, `color c2 light=${auto.light} contrast=${auto.contrast}`);
    // They are measured as they are seen now.
    const after = rowsIn((await exposure(await readProject(dir), { names: ['c2'] })).lines).c2;
    assert.ok(after.light > c2.light + 4 && after.contrast > c2.contrast + 10, JSON.stringify([c2, after]));
    assert.doesNotMatch(after.about, /color/);
  });

  test('what helps a whole recording is told where it helps, not beside something else', async () => {
    // First coloured greys, then almost nothing but white. Together they are pale; neither of them is.
    const part = (k) => `if(lt(T,1),${k}*(0.05+0.85*X/W),0.85+0.1*X/W)`;
    const { p } = await project((make) => make('iki.mp4', 1, 1, [part(1.1), part(1), part(0.9)], { seconds: 2 }), 'add iki 0-1; add iki 1-2');
    const { c1, c2 } = rowsIn((await exposure(p, {})).lines);
    assert.deepEqual([c1.about, c2.about], ['leans to yellow; if that is not meant: color c1 c2 warmth=-20', 'too bright, flat']);
  });

  test('clips that do not go together are named, with what helps', async () => {
    const { dir, p } = await project((make) => {
      make('gun.mp4', 0.1, 0.9);
      make('golge.mp4', 0.04, 0.55, [0.85, 0.95, 1.1]);
      make('gece.mp4', 0.01, 0.25);
      make('gun2.mp4', 0.12, 0.88);
    }, 'add gun; add gun2; add golge; add gun; add gece');
    const { lines } = await exposure(p, {});
    const told = lines.filter((l) => / -> /.test(l));
    assert.equal(told.length, 3, lines.join('\n'));
    assert.match(told[0], /^c2 -> c3: \d\d darker, \d\d cooler; if it is the same scene: color c3 like=c2$/);
    await edit(dir, 'color c3 like=c2; color c5 like=c4');
    // The night cannot be made day. What was tried already is not advised again.
    const after = (await exposure(await readProject(dir), {})).lines.filter((l) => / -> /.test(l));
    assert.equal(after.length, 1, after.join('\n'));
    assert.match(after[0], /^c4 -> c5: \d\d darker$/);
    // Only of clips that were asked for.
    assert.doesNotMatch((await exposure(p, { names: ['c1', 'c3'] })).lines.join('\n'), / -> /);
  });

  test('two clips are compared where they meet, as they are seen there', async () => {
    const all = (light) => [light, light, light];
    const { dir, p } = await project((make) => {
      make('gun.mp4', 0.1, 0.9);
      make('gece.mp4', 0.01, 0.2);
      // It gets dark at its very end.
      make('aksam.mp4', 0.1, 0.9, all('if(lt(T,2.7),1,0.2)'), { seconds: 3 });
    }, 'add aksam; add gun; add aksam; add gece; add gun; add gun');
    const told = async (project) => (await exposure(project, {})).lines.filter((l) => / -> /.test(l)).map((l) => l.replace(/^(\S+ -> \S+): \d+ (\w+)[,;]?.*/, '$1 $2'));
    assert.deepEqual(await told(p), ['c1 -> c2 lighter', 'c4 -> c5 lighter']);
    // What melts into the next one does not jump, and what lies under another picture is not seen.
    assert.deepEqual(await told((await edit(dir, 'fade c2 1; over gece 0-1 at=7.5')).p), ['o1 -> c5 lighter']);
  });

  test('of two clips the one that is worse is to be changed, and in one recording by its own settings', async () => {
    const { dir, p } = await project((make) => {
      make('gun.mp4', 0.1, 0.9);
      make('gece.mp4', 0.01, 0.25);
      // A cloud after a second and a half.
      const cloud = 'if(lt(T,1.5),1,0.6)';
      make('tek.mp4', 0.1, 0.95, [cloud, cloud, cloud], { seconds: 3 });
    }, 'add gece; add gun; add tek 0-1 2-3');
    const lines = (await exposure(p, {})).lines.filter((l) => / -> /.test(l));
    assert.match(lines[0], /^c1 -> c2: \d+ lighter; if it is the same scene: color c1 like=c2$/);
    const own = /^c3 -> c4: \d+ darker; if it is the same scene: (color c4 light=\d+.*)$/.exec(lines.at(-1))?.[1];
    assert.ok(own, lines.join('\n'));
    const after = (await exposure((await edit(dir, own)).p, {})).lines;
    assert.ok(!after.some((l) => /^c3 -> c4/.test(l)), after.join('\n'));
    // A take that is only divided does not jump there.
    const { p: whole } = await edit(dir, 'clear; add tek 0-1; split 0.5');
    assert.ok(!(await exposure(whole, {})).lines.some((l) => / -> /.test(l)));
  });

  test('only what the frame shows counts, for the numbers and for auto', async () => {
    const sides = 'if(between(X,W*0.3,W*0.7),0.12,1)';
    const { dir, p } = await project((make) => make('pencere.mp4', 0.5, 1.2, [sides, sides, sides]), 'add pencere');
    const wide = rowsIn((await exposure(p, {})).lines).c1;
    const tall = rowsIn((await exposure((await edit(dir, 'canvas 9:16')).p, {})).lines).c1;
    assert.ok(wide.light > 45 && tall.light < 15, JSON.stringify([wide, tall]));
    const advice = /^dark: color c1 (.*)$/.exec(tall.about)?.[1];
    assert.ok(advice, tall.about);
    const { p: auto } = await edit(dir, 'color c1 auto');
    assert.equal(advice, ['light', 'contrast', 'shadows', 'vibrance'].filter((k) => auto.state.clips[0][k]).map((k) => `${k}=${auto.state.clips[0][k]}`).join(' '));
    // The same by coming closer.
    assert.ok(rowsIn((await exposure((await edit(dir, 'canvas 16:9; color c1 off; fit c1 zoom=3')).p, {})).lines).c1.light < 15);
  });

  test('one recording gets one advice for all its clips, and a look that was chosen none', async () => {
    const dawn = '(0.2+0.8*T/3)';
    const { dir, p } = await project((make) => { make('safak.mp4', 0.02, 0.5, [dawn, dawn, dawn], { seconds: 3 }); make('gun.mp4', 0.1, 0.9); }, 'add safak; split 1; add gun');
    const { c1, c2, c3 } = rowsIn((await exposure(p, {})).lines);
    assert.match(c1.about, /^dark: color c1 c2 light=\d+ contrast=\d+/);
    assert.doesNotMatch(c2.about + c3.about, /color/);
    const settings = / (light=.*)$/.exec(c1.about)[1];
    const { p: auto } = await edit(dir, 'color all auto');
    assert.equal(settings, ['light', 'contrast', 'shadows', 'vibrance'].filter((k) => auto.state.clips[0][k]).map((k) => `${k}=${auto.state.clips[0][k]}`).join(' '));
    const { lines } = await exposure((await edit(dir, 'color all off; color all look=night')).p, {});
    assert.doesNotMatch(lines.join('\n'), /: color|color c/);
    // Where one part of it was put right already, the other is to follow it.
    const { lines: half } = await exposure((await edit(dir, 'color all off; color c1 auto')).p, {});
    assert.match(rowsIn(half).c2.about, /has its colours: color c2 same=c1$/);
    assert.doesNotMatch(rowsIn(half).c1.about, /color/);
  });

  test('photos, files and what lies over the clips', async () => {
    const { dir, p } = await project((make) => { make('gun.mp4', 0.1, 0.9); make('foto.png', 0.03, 0.3); });
    // Nothing on the timeline yet: every file.
    const first = await exposure(p, {});
    assert.match(first.lines[0], /^ +source +light/);
    assert.deepEqual(Object.keys(rowsIn(first.lines)).sort(), ['foto', 'gun']);
    assert.match(rowsIn(first.lines).foto.about, /dark, flat: photo foto light=\d+ contrast=\d+/);
    const { p: later } = await edit(dir, 'add gun 0-1; over foto 0-1 size=30; photo foto light=40; color o1 warmth=60');
    const { foto, o1, c1 } = rowsIn((await exposure(later, { names: ['c1', 'o1', 'foto'] })).lines);
    assert.ok(foto.light > rowsIn(first.lines).foto.light + 6, JSON.stringify(foto));
    assert.ok(Math.abs(o1.light - foto.light) < 4 && o1.warm > foto.warm + 40, JSON.stringify([o1, foto]));
    assert.ok(c1.light > 40);
  });

  test('many clips, ranges, and what cannot be measured', async () => {
    const { dir, p } = await project((make) => make('gun.mp4', 0.1, 0.9), `add gun ${Array.from({ length: 45 }, () => '0-0.2').join(' ')}`);
    const { lines } = await exposure(p, {});
    assert.equal(Object.keys(rowsIn(lines)).length, 40);
    assert.match(lines.at(-1), /^ +\.\.\. 5 more: kurgu measure c41\.\.c45$/);
    // Where the list ends the comparing does not.
    const { p: dark } = await edit(dir, 'color c41..c45 light=-80');
    assert.ok((await exposure(dark, {})).lines.some((l) => /^c40 -> c41: \d+ darker$/.test(l)));
    // Paper with a small sign on it, most of it see-through.
    ff(['-f', 'lavfi', '-i', "color=red:s=320x180,format=rgba,geq=r=220:g=30:b=30:a='if(lt(hypot(X-160,Y-90),30),255,0)'", '-frames:v', '1', join(dir, 'logo.png')]);
    await ingestFile(dir, join(dir, 'logo.png'));
    const { logo } = rowsIn((await exposure(await readProject(dir), { names: ['logo'] })).lines);
    // Its edge is mixed with the black around it.
    assert.ok(logo.light > 15 && logo.light < 35, JSON.stringify(logo));
    assert.equal(logo.about, 'measured without its see-through parts');
    assert.deepEqual(Object.keys(rowsIn((await exposure(p, { names: ['c3..c5', 'c9'] })).lines)), ['c3', 'c4', 'c5', 'c9']);
    await assert.rejects(exposure(p, { names: ['c99'] }), /no clip "c99"/);
    await assert.rejects(exposure(p, { names: ['yok'] }), /no clip or file "yok" \(clips: c1 \.\. c45; files: gun\)/);
    ff(['-f', 'lavfi', '-i', 'sine=d=1', join(dir, 'ses.wav')]);
    await ingestFile(dir, join(dir, 'ses.wav'));
    await assert.rejects(exposure(await readProject(dir), { names: ['ses'] }), /"ses" has no picture/);
  });
});
