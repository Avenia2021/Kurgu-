import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { readProject } from '../src/project.mjs';
import { review } from '../src/review.mjs';
import { film, filmed } from './camera.mjs';
import { colours, ff, tempDir } from './helpers.mjs';

// A camera that turns slowly: something always moves.
const slow = (seed, more = {}) => ({ seed, way: (t) => [4 * t, 0], ...more });
const tone = (when, seconds) => ({ sound: `aevalsrc='0.3*sin(2*PI*440*t)*(${when})':s=48000:d=${seconds}` });
// What is told, by title, without the numbers.
function notes({ lines }) {
  const found = { mend: [], think: [] };
  let to = null;
  for (const l of lines) {
    if (l === 'to mend:') to = found.mend; else if (l === 'to think about:') to = found.think; else if (l.startsWith('  ')) to.push(l.trim().replace(/^#\d+ +/, '')); else to = null;
  }
  return found;
}
// The number a line has, and the places on the page at which that number stands.
const numberOf = (r, what) => Number(/^ +#(\d+) /.exec(r.lines.find((l) => what.test(l)))[1]);
const placesOf = (r, n) => r.cells.flatMap((c, i) => (new RegExp(`#${n}\\b`).test(c.label) ? [i] : []));
const told = (r, what) => { const { mend, think } = notes(r); return [...mend, ...think].filter((l) => what.test(l)); };
// Which places on the page have a red line at their left edge.
function redAt(r) {
  const { cols, cw, ch, bar } = r.layout;
  const page = colours(r.file, r.w, r.h);
  return r.cells.flatMap((_, i) => { const [x, y] = [4 + (i % cols) * (cw + 4) + 2, 4 + Math.floor(i / cols) * (ch + bar + 4) + bar + (ch >> 1)]; const [red, green] = page[y * r.w + x]; return red > 180 && green < 90 ? [i] : []; });
}
// Does what a line proposes: everything after its last semicolon.
const follow = async (p, ...lines) => { await edit(p.dir, lines.map((l) => l.slice(l.lastIndexOf('; ') + 2)).join('; ')); return readProject(p.dir); };
// Tells what is said about something, and that it is gone when the advice was followed.
async function mended(p, what) {
  const found = told(await review(p), what);
  assert.equal(found.length, 1, `${what}: ${found.join(' / ')}`);
  const after = await follow(p, found[0]);
  assert.deepEqual(told(await review(after), what), [], 'gone when the advice was followed');
  return { line: found[0], after };
}

describe('review', { concurrency: 2 }, () => {
  test('a video in which nothing stands out hears just that, and is seen on one page', async () => {
    const p = await filmed([['bir', [slow(1), slow(2), slow(3)]]], { files: ['sarki.wav'], ops: "add bir 0-1.8; add bir 2-4; add bir 4-6; music sarki; text 'Merhaba' 0-1.8" });
    const r = await review(p);
    assert.equal(r.lines[0], '5.80s, 3 shots of 1.80 to 2.00s: nothing stands out; whether it tells what it should only you can judge', r.lines.join('\n'));
    assert.equal(r.lines.length, 3);
    assert.equal(r.lines[1], r.file);
    assert.match(r.lines[2], /^\d+x\d+ ~\d+ tokens \| the whole video in 24 frames$/);
    assert.ok(r.layout.cols * r.layout.rows >= 24);
  });

  test('a beginning in which nothing happens is cut off', async () => {
    const p = await filmed([['bir', [{ seed: 1, seconds: 6, way: (t) => [Math.max(0, t - 3) * 8, 0] }], tone('gt(t,3)', 6)]], { ops: 'add bir' });
    const { line, after } = await mended(p, /first/);
    assert.match(line, /^0\.00 nothing moves and nothing is heard for the first [23]\.\ds; trim c1 in=[23]\.\d\d$/);
    assert.ok(Math.abs(after.state.clips[0].in / 30 - 3) <= 0.5, 'where something begins to happen');
    // Something to read holds who watches, too.
    await edit(p.dir, "text 'Merhaba' 0-3");
    assert.deepEqual(told(await review(await readProject(p.dir)), /first/), []);
  });

  test('titles that nobody can read', async () => {
    const p = await filmed([['bir', [slow(1, { seconds: 3 }), slow(2, { seconds: 3, light: () => 0.25 }), slow(3, { seconds: 3 })]]], {
      files: ['sarki.wav'], ops: "add bir 0-2.9; add bir 3-6; add bir 6-9; music sarki; text 'Bugün sizinle uzun bir yürüyüşe çıkıyoruz' 0-1; text 'küçük' 3-5 size=9 pos=top; text 'siyah' 3.2-5.5 color=black; text 'yanda' 6-8.4",
    });
    const r = await review(p);
    const by = (id) => told(r, new RegExp(`\\b${id}\\b`));
    assert.deepEqual(by('t1'), ['0.00 t1 is there for 1.0s, but its 6 words take about 3.2s to read; settext t1 range=0.00-3.20']);
    assert.deepEqual(by('t2'), ['3.00 t2 comes 0.10s after the cut at 2.90; settext t2 range=2.90-5.00', '3.00 the letters of t2 are 9 pixels high, 2.5% of the picture; on a phone nobody can read that; settext t2 size=18']);
    assert.deepEqual(by('t3'), ['3.20 t3 has dark letters on a dark picture; settext t3 color=white']);
    assert.deepEqual(by('t4'), ['6.00 t4 comes 0.10s after the cut at 5.90; settext t4 range=5.90-8.40']);
    const after = await follow(p, ...by('t1'), ...by('t2'), ...by('t3'), ...by('t4'));
    assert.deepEqual(told(await review(after), /\bt\d\b/), []);
  });

  test('pieces of one take that jump, and one picture for a long time', async () => {
    const p = await filmed([['anlat', [{ seed: 1, seconds: 8 }], tone('lt(mod(t,2),1)', 8)], ['uzun', [slow(2, { seconds: 16, way: (t) => [1.5 * t, 0] })]], ['durgun', [{ seed: 3, seconds: 10 }]]], {
      photos: { 'foto.png': ['uzun', 1, 'null'] }, ops: 'add anlat 0-1.5 2-3.5 4-5.5 6-7.5',
    });
    const { line } = await mended(p, /jumps/);
    assert.equal(line, '1.50 the picture jumps at 1.50 3.00 4.50: one view with a piece missing. In talk that is usual; to make it look meant come closer in every second piece; fit c2 c4 zoom=1.2');
    await edit(p.dir, 'clear; add foto 0-6; add uzun 0-16; add durgun 0-10');
    const q = await readProject(p.dir);
    const r = await review(q);
    assert.deepEqual(told(r, /photo/), ['0.00 c5 is a photo that stands still for 6.0s; let it move; fit c5 zoom=1..1.15']);
    assert.deepEqual(told(r, /without a cut/), ['6.00 c6 goes on for 16.0s without a cut and nobody speaks; 3 to 8 are usual; its best part: kurgu best uzun 0.00-16.00 5']);
    assert.deepEqual(told(r, /nothing moves in/), ['22.00 nothing moves in c7 for 10.0s and nobody speaks, which is long; cut 26.00-32.00']);
    const after = await follow(q, ...told(r, /photo/));
    assert.deepEqual(told(await review(after), /photo/), []);
  });

  test('what stands for too long is made shorter where it stands, and only where nothing lies over it', async () => {
    const p = await filmed([['iki', [{ seed: 1, seconds: 8 }, slow(2)]], ['kisa', [{ seed: 3, seconds: 5 }]], ['bir', [slow(4, { seconds: 9 })]]], { ops: 'add iki' });
    // The other scene behind it stays.
    const { line, after } = await mended(p, /nothing moves in/);
    assert.equal(line, '0.00 nothing moves in c1 for 8.0s and nobody speaks, which is long; cut 4.00-8.00');
    assert.deepEqual(after.state.clips.map((c) => [c.in, c.out]), [[0, 120], [240, 300]]);
    const long = async (ops) => { const { p: q } = await edit(p.dir, `clear; ${ops}`); return { q, lines: told(await review(q), /nothing moves in/) }; };
    // Of a slow clip as many seconds of the timeline go.
    const slowed = await long('add kisa speed=0.5');
    assert.match(slowed.lines[0], /^0\.00 nothing moves in c\d+ for 10\.0s and nobody speaks, which is long; cut 4\.00-10\.00$/);
    assert.equal((await follow(slowed.q, ...slowed.lines)).state.clips[0].out, 120);
    // One that lies over the clips is made shorter itself.
    const over = await long('add bir; over iki 0-8 at=0');
    assert.match(over.lines[0], /which is long; setover o1 0\.00-4\.00$/);
    assert.equal((await follow(over.q, ...over.lines)).state.overs[0].end, 120);
    // Titles or a moving picture over it are what is looked at; only what is left without them is too long.
    assert.deepEqual((await long("add iki 0-8; text 'Bir' 0-2.5; text 'İki' 2.5-5; text 'Üç' 5-8")).lines, []);
    assert.deepEqual((await long('add iki 0-8; over bir 0-8 at=0 pos=center size=70')).lines, []);
    assert.match((await long("add kisa speed=0.4; text 'Bir' 0-3")).lines[0], /for 12\.5s and nobody speaks, which is long; cut 7\.00-12\.50$/);
  });

  test('a dark edge is cut off only where it is the edge of the clip and nothing lies over it', async () => {
    const p = await filmed([['aksam', [slow(1, { light: () => 0.15 }), slow(2, { seconds: 4 })]], ['bir', [slow(3)]]], { ops: 'add aksam' });
    const dark = async (ops) => { const { p: q } = await edit(p.dir, `clear; ${ops}`); return told(await review(q), /dark at/); };
    assert.match((await dark('add aksam')).join(), /^0\.00 c\d+ is dark at 0\.00-2\.00; trim c\d+ in=2\.00$/);
    assert.match((await dark('add aksam; over bir 0-1 at=0')).join(), /^1\.00 c\d+ is dark at 1\.00-2\.00$/);
    assert.match((await dark("add aksam; text 'Merhaba' 0-2")).join(), /^0\.00 c\d+ is dark at 0\.00-2\.00$/);
  });

  test('advice about coming closer never goes past what the picture has, nor against other advice', async () => {
    const p = await filmed([['konus', [{ seed: 1, seconds: 5 }]], ['bir', [slow(2, { seconds: 4 })]]], {
      photos: { 'ufak.png': ['bir', 1, 'scale=360:-2'], 'foto.png': ['bir', 1, 'null'] }, ops: 'canvas 9:16; add konus 0-2 3-5; canvas 360x640',
    });
    // Upright the film is enlarged 1.8 times already.
    const settle = async (q, what) => {
      const seen = [];
      for (let i = 0; i < 4; i++) {
        const lines = told(await review(q), what).filter((l) => /; (fit|setover) /.test(l));
        if (!lines.length) return { q, seen };
        seen.push(...lines);
        q = await follow(q, lines[0]);
      }
      return assert.fail(`the advice never ends:\n${seen.join('\n')}`);
    };
    const jump = await settle(p, /jumps|enlarged/);
    assert.ok((jump.q.state.clips[1].zoom ?? 1) <= 1.15, jump.seen.join());
    const { p: photo } = await edit(p.dir, 'clear; canvas 640x360; add ufak 0-6');
    const moved = await settle(photo, /photo|enlarged/);
    assert.equal(moved.seen.length, 1, moved.seen.join('\n'));
    // One that comes too close still moves.
    const { p: far } = await edit(p.dir, 'clear; add ufak 0-6 zoom=1..1.3');
    assert.match(told(await review(far), /enlarged/).join(), /^0\.00 c\d+ is enlarged 2\.3 times and looks soft; fit c\d+ zoom=1\.\.1\.12$/);
    // Whoever chose a detail keeps it.
    const { p: near } = await edit(p.dir, 'clear; add foto 0-6 zoom=2 x=80% y=20%');
    const kept = await settle(near, /photo/);
    assert.match(kept.seen.join(), /still for 6\.0s; let it move; fit c\d+ zoom=2\.\.1\.74$/);
    assert.equal(kept.q.state.clips[0].x, '80%');
    // What is wrong when only a corner is left is the cut, not the film.
    const { p: corner } = await edit(p.dir, 'clear; add bir 0-3 crop=30%,30%,30%,30%');
    assert.match(told(await review(corner), /enlarged/).join(), /^0\.00 c\d+ shows only 192x108 pixels of bir because of its crop, enlarged 3\.3 times; it looks soft$/);
  });

  test('a cut that nobody sees is no cut', async () => {
    const p = await filmed([['bir', [slow(1, { seconds: 6 })]], ['iki', [slow(2, { seconds: 6 })]], ['ust', [slow(3, { seconds: 4 })]]], {
      photos: { 'foto.png': ['ust', 1, 'null'] }, ops: "add bir 0-3; add iki 0-1.9; over ust 0-3 at=1; text 'Kapadokya' 3.1-4.8",
    });
    const r = await review(p);
    assert.match(r.lines[0], /^4\.90s, 3 shots of 0\.90 to 3\.00s: /);
    assert.deepEqual(told(r, /\bt1\b/), []);
    const { p: photo } = await edit(p.dir, 'clear; add bir 0-3; add iki 0-6; over foto 0-6 at=0');
    const over = await review(photo);
    assert.match(over.lines[0], /^9\.00s, 2 shots of 3\.00 to 6\.00s: /);
    assert.equal(told(over, /photo that stands/).length, 1);
    // Through a pale picture the clip below is seen all the time.
    const { p: pale } = await edit(p.dir, 'clear; add bir 0-3; add iki 0-3; over ust 0-2 at=3.2 opacity=50');
    assert.deepEqual(notes(await review(pale)).mend, []);
  });

  test('a title is told of once, with one operation that mends all of it', async () => {
    const p = await filmed([['bir', [slow(1, { seconds: 3 })]], ['iki', [slow(2, { seconds: 3 })]]], { ops: "add bir; add iki; text 'Kapadokya balon turu' 3.1-4" });
    const { line, after } = await mended(p, /\bt1\b/);
    assert.equal(line, '3.10 t1 is there for 0.9s, but its 3 words take about 1.8s to read, and comes 0.10s after the cut at 3.00; settext t1 range=3.00-4.83');
    assert.deepEqual([after.state.texts[0].start, after.state.texts[0].end], [90, 145]);
    // Shorter than a cut has room on both sides: it stands behind it, long enough.
    const { p: tiny } = await edit(p.dir, "rmtext all; text 'Hop' 2.9-3.15");
    const { after: whole } = await mended(tiny, /\bt\d\b/);
    const [t] = whole.state.texts;
    assert.ok(t.start === 90 && t.end >= 90 + 0.7 * 30 * 0.7, JSON.stringify(t));
  });

  test('the same place in another light is told as that, also when the camera has moved on', async () => {
    const p = await filmed([['isik', [{ seed: 1, seconds: 6, way: (t) => [1.6 * t, 0], light: (t) => (t < 3 ? 0.55 : 1) }]]], { ops: 'add isik 3-6 0-3' });
    const r = await review(p);
    assert.deepEqual(told(r, /change much/), [], r.lines.join('\n'));
    assert.match(told(r, /show the same view, but/).join(), /^3\.00 c1 and c2 show the same view, but the second is \d+ darker; color c\d /);
  });

  test('a drawn film whose last picture freezes hears it; a recording, and one in which something goes on, does not', async () => {
    const ends = async (still, { drawn = true, ops = 'add bir', sound = '1' } = {}) => {
      const p = await filmed([['bir', [{ seed: 1, seconds: 5, way: (t) => [Math.min(t, 5 - still) * 8, 0] }], tone(sound, 5)]], { ops });
      if (drawn) p.sources.bir.path = 'cizim/bir.mp4';
      return told(await review(p), /same picture/).join('|');
    };
    const [frozen, mute, moving, filmedOne, cut] = await Promise.all([ends(2), ends(2, { sound: 'lt(t,3.5)' }), ends(0), ends(2, { drawn: false }), ends(2, { ops: 'add bir 0-3.4' })]);
    assert.match(frozen, /^(2\.9\d|3\.0\d) the last (1\.9|2\.0)s are one and the same picture; let something small go on to the end/);
    assert.match(mute, /are one and the same picture, and nothing is heard for 1\.\ds of it; let/);
    assert.deepEqual([moving, filmedOne, cut], ['', '', '']);
  });

  test('a drawn film that stands still in the middle, or falls silent for a moment, hears where; a recording does not', async () => {
    const said = async ({ stops = false, drawn = true, ops = 'add bir', sound = '1' } = {}) => {
      const p = await filmed([['bir', [{ seed: 1, seconds: 6, way: (t) => [(stops ? Math.min(t, 2) + Math.max(0, t - 3.5) : t) * 8, 0] }], tone(sound, 6)]], { ops });
      if (drawn) p.sources.bir.path = 'cizim/bir.mp4';
      return told(await review(p), /stands still at|nothing is heard/).join('|');
    };
    const [still, titled, quiet, goes, filmedOne, talk] = await Promise.all([
      said({ stops: true }), said({ stops: true, ops: "add bir; text 'Bir' 2.7-5" }), said({ sound: 'lt(t,2)+gt(t,2.9)' }), said(), said({ stops: true, drawn: false, sound: 'lt(t,2)+gt(t,2.9)' }), said({ sound: 'lt(t,2)+gt(t,2.4)' }),
    ]);
    assert.match(still, /^(1\.9\d|2\.0\d) the picture stands still at (1\.9|2\.0)\d-3\.[45]\d; let something small go on/);
    assert.match(quiet, /^2\.\d\d nothing is heard at 2\.\d\d-2\.\d\d; .*k\.bed/);
    assert.deepEqual([titled, goes, filmedOne, talk], ['', '', '', ''], 'a title that comes is something that happens');
  });

  test('one dark recording is one line, and what is wrong for a moment is told with its time', async () => {
    const p = await filmed([['gece', [{ seed: 1, seconds: 6, light: () => 0.12, way: (t) => [2 * t, 0] }]], ['bulanik', [slow(2, { seconds: 5, soft: (t) => (t >= 2 && t < 3 ? 4 : 0) })]]], {
      ops: `add gece ${Array.from({ length: 8 }, (_, i) => `${(i * 0.7).toFixed(1)}-${(i * 0.7 + 0.5).toFixed(1)}`).join(' ')}; add bulanik`,
    });
    const r = await review(p);
    const dark = told(r, /dark/);
    assert.equal(dark.length, 1, dark.join('\n'));
    assert.match(dark[0], /color c1\.\.c8 /);
    assert.match(told(r, /blurred/).join(), /^6\.\d\d c9 is blurred at (5|6)\.\d\d-(6|7)\.\d\d; what else there is: kurgu shots bulanik$/);
  });

  test('a file that got shorter: what is wrong is told, and that no more could be looked at', async () => {
    const p = await filmed([['bir', [slow(1, { seconds: 6 })]]], { ops: 'add bir 0-2 4-6' });
    film(p.at('../bir.mp4'), [slow(1, { seconds: 3 })]);
    await ingestFile(p.dir, p.at('../bir.mp4'));
    const r = await review(await readProject(p.dir));
    assert.equal(r.lines[1], 'to mend:');
    assert.match(r.lines[2], /^  #?1? *c2 lies past the end of "bir", which is 3\.00s long; trim or remove it$/);
    assert.match(r.lines.at(-1), /^the rest could not be looked at: /);
  });

  test('sound that breaks off again and again is named, the pauses of somebody who speaks are not', async () => {
    const of = (when) => filmed([['bir', [slow(1, { seconds: 3 }), slow(2, { seconds: 3 }), slow(3, { seconds: 3 })], tone(when, 9)]], { ops: 'add bir' });
    assert.match(told(await review(await of('lt(mod(t,1.5),0.8)')), /heard/).join('|'), /^0\.8\d the sound breaks off again and again: nothing is heard for 4\.\ds of 9\.0s \(0\.8\d-1\.\d\d .*\); [^|]*k\.bed[^|]*$/);
    assert.deepEqual(told(await review(await of('lt(mod(t,3),2.4)')), /heard/), []);
  });

  test('what it sounds like: holes, music that ends too soon, no sound at all, music over a voice', async () => {
    const p = await filmed([['bir', [slow(1, { seconds: 3 }), slow(2, { seconds: 4 }), slow(3, { seconds: 3 })], tone('lt(t,3)+gte(t,7)', 10)]], { files: ['sarki.wav'], ops: 'add bir' });
    assert.deepEqual(told(await review(p), /heard/), ['3.00 nothing is heard at 3.00-7.00; music, or the sound of the place, would carry over that']);
    await edit(p.dir, 'mute all');
    assert.deepEqual(told(await review(await readProject(p.dir)), /sound at all/), ['there is no sound at all; music or a voice would help: kurgu ingest <file>, then music <name>']);
    await edit(p.dir, 'music sarki 0-4');
    assert.match(told(await review(await readProject(p.dir)), /heard/).join(), /^[34]\.\d\d nothing is heard at [34]\.\d\d-10\.00; m1 ends at 4\.00, before the video does; music/);
    await edit(p.dir, 'rmmusic all; unmute all; music sarki vol=6');
    const r = await review(await readProject(p.dir));
    assert.ok(notes(r).mend.some((l) => /music m2 plays about .* 15 to 20 is usual/.test(l)), r.lines.join('\n'));
  });

  test('pictures: twice the same, blurred, shaky, too dark, enlarged', async () => {
    const shake = (t) => [3 * Math.sin(2 * Math.PI * 2.7 * t), 2 * Math.sin(2 * Math.PI * 3.3 * t + 1)];
    const p = await filmed([['bir', [slow(1), slow(2, { soft: () => 4 }), slow(3, { way: shake }), slow(4, { light: () => 0.2 })]]], {
      files: ['sarki.wav'], ops: 'add bir 0-1.9; add bir 2-4; add bir 4-6; add bir 6-8; add bir 0-1.9; fit c1 zoom=3; music sarki',
    });
    const r = await review(p);
    assert.deepEqual(told(r, /play the same part/), ['7.90 c1 and c5 play the same part: bir 0.00-1.90']);
    assert.deepEqual(told(r, /blurred/), ['1.90 c2 is blurred, c3 is shaky; steady c3; what else there is: kurgu shots bir']);
    assert.deepEqual(told(r, /enlarged/), ['0.00 c1 is enlarged 3.0 times and looks soft; fit c1 zoom=2']);
    const [dim, ...more] = told(r, /\bc4\b/);
    assert.equal(dim, '5.90 c4 is dark; if that is not meant: color c4 auto');
    assert.deepEqual(more, []);
    // On the page the number of a note stands at every place it is about: c4 is there from 5.9 to 7.9 of 9.8 s.
    assert.deepEqual(placesOf(r, numberOf(r, /c4 is dark/)), [14, 15, 16, 17, 18, 19]);
    assert.deepEqual(placesOf(r, numberOf(r, /play the same part/)), [0, 1, 2, 3, 4, 19, 20, 21, 22, 23]);
    assert.match(r.lines.at(-1), /the whole video in 24 frames; #: what is said of that place$/);
    assert.deepEqual(redAt(r), []);
    // So little is allowed that it still trembles.
    await edit(p.dir, 'steady c3 1');
    assert.deepEqual(told(await review(await readProject(p.dir)), /shaky/), ['1.90 c2 is blurred, c3 is shaky; steady c3 10; what else there is: kurgu shots bir']);
    await edit(p.dir, 'steady c3');
    assert.deepEqual(told(await review(await readProject(p.dir)), /blurred|shaky/), ['1.90 c2 is blurred; what else there is: kurgu shots bir']);
  });

  test('what was held in the hand is told, and nothing is said any more once it is steadied', async () => {
    const hand = (k) => (t) => [k * Math.sin(2 * Math.PI * 2.7 * t), 0.7 * k * Math.sin(2 * Math.PI * 3.3 * t + 1)];
    const p = await filmed([['bir', [slow(1, { seconds: 4 }), slow(2, { seconds: 4, way: hand(0.3) }), slow(3, { seconds: 4, way: hand(0.3) })]]], {
      files: ['sarki.wav'], ops: 'add bir 0-3.9; add bir 4-7.9; add bir 8-11.9; music sarki',
    });
    const r = await review(p);
    assert.deepEqual(told(r, /tremble/), ['3.90 c2 c3 tremble a little, as if held in the hand; steady c2 c3']);
    assert.deepEqual(told(r, /shaky/), []);
    await edit(p.dir, 'steady c2 c3');
    assert.deepEqual(told(await review(await readProject(p.dir)), /tremble|shaky/), []);
  });

  test('what cannot be held still is not proposed again and again', async () => {
    const dir = tempDir();
    const make = (name, picture) => ff(['-f', 'lavfi', '-i', `${picture},format=yuv420p`, '-t', '3', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '18', join(dir, `${name}.mp4`)]);
    // Waves that run through each other, and a wall with nothing on it but one spot.
    make('su', "nullsrc=s=640x360:r=25,geq=lum='128+30*sin(X/23+N*0.9)*sin(Y/11+N*0.5)+25*sin((X+Y)/17-N*0.7)+15*sin(X/7-Y/9+N*1.3)':cb=140:cr=110");
    make('duvar', "color=0x8a8a8a:s=700x400:r=25,drawbox=x=300:y=180:w=30:h=20:color=black:t=fill,crop=640:360:x='20+1.2*sin(n*1.9)':y='20+1.2*cos(n*2.3)'");
    for (const f of ['su', 'duvar']) await ingestFile(dir, join(dir, `${f}.mp4`));
    await edit(dir, 'add su; add duvar');
    const shaken = async () => told(await review(await readProject(dir)), /shaky|tremble/);
    const before = (await shaken()).join('\n');
    assert.match(before, /c1 is shaky.*steady c1/);
    assert.match(before, /c2 trembles a little, as if held in the hand; steady c2$/m);
    const { lines } = await edit(dir, 'steady all');
    assert.match(lines.join('\n'), /nothing in it to hold on to/);
    // It is still said that it shakes, but not to do once more what did not help.
    const [first, ...more] = await shaken();
    assert.match(first, /c1 is shaky/);
    assert.doesNotMatch(first, /steady/);
    assert.deepEqual(more, []);
  });

  test('a flash of another scene is told once, marked, and not judged by itself', async () => {
    const p = await filmed([['bir', [slow(1, { seconds: 3 }), slow(2, { seconds: 3, soft: () => 4 }), slow(3, { seconds: 3 })]]], {
      files: ['sarki.wav'], ops: "add bir 0-3.1; add bir 6-9; music sarki; text 'Merhaba' 3.1-5",
    });
    const r = await review(p);
    assert.deepEqual(notes(r), { mend: ['3.00 c1 ends with 0.10s of another scene; trim c1 out=3.00'], think: [] });
    assert.equal(numberOf(r, /another scene/), 1);
    // 3.0 of 6.1 seconds.
    assert.deepEqual([redAt(r), placesOf(r, 1)], [[11], [11]]);
    assert.match(r.lines.at(-1), /frames; #: what is said of that place, red: to mend$/);
  });

  test('what is wrong for certain comes first, and a long list is cut short', async () => {
    const p = await filmed([['ses', [slow(1, { seconds: 12, way: (t) => [t, 0] })], tone('lt(mod(t,1),0.7)', 12)]], { ops: `add ses ${Array.from({ length: 11 }, (_, i) => `${i + 0.2}-${i + 0.6}`).join(' ')}` });
    const r = await review(p);
    const { mend, think } = notes(r);
    assert.match(r.lines[0], /^4\.40s, 11 shots of 0\.40s: 1 thing to mend, \d+ to think about$/);
    assert.equal(r.lines[1], 'to mend:');
    // What is wrong in the same way at many places is one line.
    assert.deepEqual(mend, ['0.00 22 edges of clips lie inside sound, maybe mid-word, at 0.00 0.40 0.80 1.20 1.60 2.00 (+6 more); kurgu check tells where the next pause is']);
    assert.ok(think.length);
    await edit(p.dir, ['a', 'b', 'c', 'd', 'e'].map((t) => `text '${t}' 1-3`).join('; '));
    const many = await review(await readProject(p.dir));
    assert.equal(notes(many).mend.length, 9);
    assert.match(notes(many).mend.at(-1), /^\.\.\. 3 more; mend these and ask again, or see them all with kurgu check$/);
    assert.ok(many.lines.length <= 26);
  });

  test('an empty timeline has nothing to look at', async () => {
    const p = await filmed([['bir', [slow(1)]]]);
    await assert.rejects(review(p), /the timeline is empty/);
  });
});
