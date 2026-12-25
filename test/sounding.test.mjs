import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mixToWav } from '../src/audio.mjs';
import { edit } from '../src/edit.mjs';
import { formatShow } from '../src/format.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { paced } from '../src/pace.mjs';
import { readProject } from '../src/project.mjs';
import { timelineSound } from '../src/render.mjs';
import { filterOf, readAir, readPitch, readTones, soundingOf, tonesOf } from '../src/sounding.mjs';
import { captionsOf } from '../src/speech.mjs';
import { duration } from '../src/timeline.mjs';
import { ff, tempDir } from './helpers.mjs';

const RATE = 48000;
// A film whose sound is what an expression says, by the name that is given to it.
const film = (dir, name, sound, seconds = 6) => ff(['-f', 'lavfi', '-i', `color=gray:s=320x180:r=30:d=${seconds}`, '-f', 'lavfi', '-i', `aevalsrc='${sound}':s=48000:c=stereo:d=${seconds}`,
  '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'pcm_s16le', join(dir, `${name}.mov`)]);
// The mixed sound of a timeline, left ear, from -1 to 1.
async function heard(dir) {
  const p = paced(await readProject(dir));
  const { fps } = p.state.canvas;
  const out = join(dir, `mix-${p.version}.wav`);
  mixToWav({ fps, frames: duration(p.state), items: await timelineSound(p), out });
  const s = new Int16Array(readFileSync(out).buffer.slice(44));
  return Float64Array.from({ length: s.length / 2 }, (_, i) => s[2 * i] / 32768);
}
// How loud one tone is from second a to second b, dB.
function tone(x, hz, a, b) {
  let [re, im] = [0, 0];
  const [from, n] = [Math.round(a * RATE), Math.round((b - a) * RATE)];
  for (let i = 0; i < n; i++) { const w = (2 * Math.PI * hz * i) / RATE; re += x[from + i] * Math.cos(w); im += x[from + i] * Math.sin(w); }
  return 20 * Math.log10((2 * Math.hypot(re, im)) / n + 1e-9);
}
const near = (is, want, by = 1) => assert.ok(Math.abs(is - want) <= by, `${is} instead of ${want}`);
async function project(...films) {
  const dir = tempDir();
  for (const [name, sound, seconds] of films) { film(dir, name, sound, seconds); await ingestFile(dir, join(dir, `${name}.mov`)); }
  return { dir, p: await readProject(dir), do: (ops) => edit(dir, ops).then((r) => r.lines) };
}

test('what a sound is to be like is read and written in one way', () => {
  assert.equal(readTones('treble=3,bass=-6.04'), 'bass=-6,treble=3');
  assert.equal(tonesOf({ bass: 0, mid: 0 }), '');
  assert.deepEqual([readAir('Hall:40%'), readAir('phone:100'), readPitch('-3')], ['hall:40', 'phone', -3]);
  for (const [f, v, why] of [[readTones, 'bass=30', /from -20 to 20/], [readTones, 'low=3', /eq must hold bass, mid, treble/], [readAir, 'cave', /air must be phone/], [readAir, 'hall:0', /from 1 to 100/], [readPitch, '13', /between -12 and 12/]]) assert.throws(() => f(v), why);
  assert.equal(soundingOf({ pitch: -3, eq: 'bass=-6', vol: 3 }), 'eq:bass=-6|pitch:-3');
  assert.match(filterOf('eq:bass=-6|pitch:-3'), /^rubberband=pitch=0\.840896:.*,bass=.*:g=-6$/);
});

describe('how a sound is made to sound', { concurrency: 2 }, () => {
  const three = '0.1*sin(2*PI*60*t)+0.1*sin(2*PI*1200*t)+0.1*sin(2*PI*9000*t)';
  test('bass, middle and treble', async () => {
    const x = await project(['ses', three]);
    await x.do('add ses 0-3');
    const plain = await heard(x.dir);
    assert.deepEqual(await x.do('eq c1 bass=-8 treble=5'), ['eq of c1 bass=-8 treble=5']);
    const y = await heard(x.dir);
    near(tone(y, 60, 1, 2) - tone(plain, 60, 1, 2), -8, 1.5);
    near(tone(y, 1200, 1, 2) - tone(plain, 1200, 1, 2), 0, 0.7);
    near(tone(y, 9000, 1, 2) - tone(plain, 9000, 1, 2), 5, 1.5);
    // Only what is named changes; 0 takes one back, off all of them.
    assert.deepEqual(await x.do('eq c1 mid=4 treble=0'), ['eq of c1 bass=-8 mid=4']);
    assert.match(formatShow(await readProject(x.dir)).join('\n'), /eq=bass=-8,mid=4/);
    assert.deepEqual(await x.do('eq c1 off'), ['eq of c1 as recorded']);
    assert.equal((await readProject(x.dir)).state.clips[0].eq, undefined);
    await assert.rejects(x.do('eq c1'), /usage: eq/);
    await assert.rejects(x.do('eq c1 bass=25'), /bass must be between -20 and 20/);
  });

  test('a phone lets the middle through, a wall the low, and part of it is a mixture', async () => {
    const x = await project(['ses', three]);
    await x.do('add ses 0-3; air c1 phone');
    const [phone, first] = [await heard(x.dir), await x.do('air c1 wall')];
    assert.deepEqual(first, ['c1 sounds like from behind a wall']);
    const wall = await heard(x.dir);
    assert.ok(tone(phone, 1200, 1, 2) - tone(phone, 60, 1, 2) > 25 && tone(phone, 1200, 1, 2) - tone(phone, 9000, 1, 2) > 25);
    assert.ok(tone(wall, 60, 1, 2) - tone(wall, 1200, 1, 2) > 25);
    await x.do('air c1 wall:50');
    near(tone(await heard(x.dir), 1200, 1, 2) - tone(wall, 1200, 1, 2) > 15 ? 0 : 99, 0);
    await assert.rejects(x.do('air c1 kitchen'), /air must be phone, radio, megaphone, wall, room, hall, echo/);
  });

  test('a hall goes on after the sound, and every kind stays as loud as it was, more or less', async () => {
    const x = await project(['ses', '0.25*lt(mod(t,3),1)*(sin(2*PI*400*t)+sin(2*PI*900*t)+sin(2*PI*2100*t))/2']);
    await x.do('add ses 0-3');
    const level = (y, a, b) => { let s = 0; for (let i = Math.round(a * RATE); i < Math.round(b * RATE); i++) s += y[i] ** 2; return 10 * Math.log10(s / ((b - a) * RATE) + 1e-12); };
    const plain = await heard(x.dir);
    const said = {};
    for (const kind of ['phone', 'radio', 'megaphone', 'room', 'hall', 'echo']) {
      await x.do(`air c1 ${kind}`);
      const y = await heard(x.dir);
      said[kind] = [Math.round(level(y, 0.4, 0.9) - level(plain, 0.4, 0.9)), Math.round(level(y, 1.1, 1.3))];
      assert.ok(Math.abs(said[kind][0]) <= 5, JSON.stringify(said));
    }
    assert.ok(said.hall[1] > -45 && said.hall[1] > said.room[1] + 8 && said.room[1] > said.phone[1], JSON.stringify(said));
    assert.ok(said.echo[1] > -40, JSON.stringify(said));
  });

  test('higher and deeper, as long as before and at the same moment', async () => {
    const x = await project(['ses', '0.3*sin(2*PI*400*t)*gte(t,1)']);
    await x.do('add ses 0-3; pitch c1 -12');
    const y = await heard(x.dir);
    assert.equal(y.length, 3 * RATE);
    assert.ok(tone(y, 200, 1.5, 2.5) > tone(y, 400, 1.5, 2.5) + 20);
    const start = y.findIndex((v) => Math.abs(v) > 0.05) / RATE;
    near(start, 1, 0.04);
    assert.deepEqual(await x.do('pitch c1 off'), ['c1 as high as recorded']);
  });

  test('two parts of one take have the same sound, with a cut between them or not', async () => {
    const x = await project(['ses', '0.2*sin(2*PI*(300+40*t)*t)']);
    await x.do('add ses 0-4; air c1 hall; eq c1 bass=4');
    const whole = await heard(x.dir);
    await x.do('split 2');
    const parts = await heard(x.dir);
    let far = 0;
    for (let i = 0; i < whole.length; i++) far = Math.max(far, Math.abs(whole[i] - parts[i]));
    assert.ok(far < 0.002, far);
  });
});

describe('a level for a part of the timeline', { concurrency: 2 }, () => {
  test('music gets softer there and comes back, and it goes along with the pictures', async () => {
    const x = await project(['ses', '0', 12], ['muzik', '0.2*sin(2*PI*440*t)', 12]);
    await x.do('add ses 0-4 4-8 8-12; music muzik');
    assert.deepEqual(await x.do('vol m1 -20 5-7'), ['level m1 -20 dB over 5.00-7.00']);
    let y = await heard(x.dir);
    const usual = tone(y, 440, 1, 2);
    for (const [a, b, want] of [[3.9, 4.8, 0], [5.2, 6.8, -20], [7.2, 8, 0]]) near(tone(y, 440, a, b) - usual, want, 0.5);
    // No click where it changes.
    let jump = 0;
    for (let i = 4.5 * RATE; i < 7.5 * RATE; i++) jump = Math.max(jump, Math.abs(y[i] - y[i - 1]));
    assert.ok(jump < 0.0125, jump);
    await x.do('cut 1-2');
    y = await heard(x.dir);
    near(tone(y, 440, 4.2, 5.8) - usual, -20, 0.5);
    assert.match(formatShow(await readProject(x.dir)).join('\n'), /m1 vol -20 at 4\.00-6\.00/);
    // Another level in the middle of it, and the usual one again.
    await x.do('vol m1 -6 4.5-5');
    assert.deepEqual((await readProject(x.dir)).state.music[0].quiet, [{ start: 120, end: 135, db: -20 }, { start: 135, end: 150, db: -6 }, { start: 150, end: 180, db: -20 }]);
    await x.do('vol m1 0 0-11');
    assert.equal((await readProject(x.dir)).state.music[0].quiet, undefined);
    await assert.rejects(x.do('vol m1 -10 20-30'), /the timeline is 11\.00s long/);
  });

  test('a clip is divided there', async () => {
    const x = await project(['ses', '0.2*sin(2*PI*440*t)']);
    assert.deepEqual(await x.do('add ses 0-6; vol all -12 2-3').then((l) => l[1]), 'level c2 -12 dB over 2.00-3.00; split c1|c2 at 2.00; split c2|c3 at 3.00');
    const y = await heard(x.dir);
    near(tone(y, 440, 2.2, 2.8) - tone(y, 440, 1, 1.8), -12, 0.3);
    near(tone(y, 440, 3.2, 3.8) - tone(y, 440, 1, 1.8), 0, 0.3);
  });
});

describe('sound that changes before or after the picture', { concurrency: 2 }, () => {
  test('the next clip is heard early, or the one before for longer', async () => {
    const x = await project(['a', '0.2*sin(2*PI*300*t)'], ['b', '0.2*sin(2*PI*700*t)']);
    await x.do('add a 0-3; add b 2-5');
    assert.deepEqual(await x.do('lead c2 1'), ['c2 is heard from 2.00 on, 1.00s before it is seen, and c1 until then']);
    let y = await heard(x.dir);
    assert.ok(tone(y, 300, 1, 1.8) > -20 && tone(y, 700, 1, 1.8) < -60 && tone(y, 700, 2.2, 2.9) > -20 && tone(y, 300, 2.2, 2.9) < -60);
    assert.deepEqual(await x.do('lead c2 -1'), ['c1 is heard until 4.00, 1.00s into c2, and c2 from then on']);
    y = await heard(x.dir);
    assert.ok(tone(y, 300, 3.1, 3.8) > -20 && tone(y, 700, 3.1, 3.8) < -60 && tone(y, 700, 4.2, 5.8) > -20);
    // Where it changes neither of them stops short, nor do both together get loud.
    const top = (a, b) => { let m = 0; for (let i = Math.round(a * RATE); i < Math.round(b * RATE); i++) m = Math.max(m, Math.abs(y[i])); return m; };
    assert.ok(top(3.95, 4.05) > 0.14 && top(3.9, 4.1) < 0.3, `${top(3.95, 4.05)} ${top(3.9, 4.1)}`);
    assert.match(formatShow(await readProject(x.dir)).join('\n'), /lead=-1/);
    assert.deepEqual(await x.do('lead all off'), ['lead all off: the sound changes with the picture']);
  });

  test('no more than there is, and not where there is no cut', async () => {
    const x = await project(['a', '0.2*sin(2*PI*300*t)'], ['b', '0.2*sin(2*PI*700*t)']);
    await x.do('add a 0-3 3-5.5; add b 0.4-5');
    assert.deepEqual(await x.do('lead c3 1'), ['c3 is heard from 5.10 on, 0.40s before it is seen (there is no more), and c2 until then']);
    assert.deepEqual(await x.do('lead c3 -1'), ['c2 is heard until 6.00, 0.50s into c3 (there is no more), and c3 from then on']);
    await assert.rejects(x.do('lead c2 1'), /c2 carries on where c1 stops/);
    await assert.rejects(x.do('lead c1 1'), /c1 is the first clip/);
    // A part that is split off begins with its picture again.
    await x.do('split 7');
    assert.deepEqual((await readProject(x.dir)).state.clips.map((c) => c.lead), [undefined, undefined, -0.5, undefined]);
  });

  test('what is heard early is read early', async () => {
    const x = await project(['a', '0.2*sin(2*PI*300*t)'], ['b', '0.2*sin(2*PI*700*t)']);
    writeFileSync(join(x.dir, 'b.srt'), '1\n00:00:01,200 --> 00:00:01,800\nMerhaba\n\n2\n00:00:03,000 --> 00:00:04,000\nArkadaşlar\n');
    await x.do('add a 0-3; add b 2-5; captions; lead c2 1');
    assert.deepEqual(captionsOf(await readProject(x.dir)).map((c) => [c.text, (c.start / 30).toFixed(1)]), [['Merhaba', '2.2'], ['Arkadaşlar', '4.0']]);
  });
});

describe('a word is covered', { concurrency: 2 }, () => {
  test('a tone in its place, wherever it is said, and stars in the captions', async () => {
    const x = await project(['ses', '0.2*sin(2*PI*300*t)']);
    writeFileSync(join(x.dir, 'ses.json'), JSON.stringify({ segments: [{ start: 1, end: 3, text: 'bu lanet makine', words: [{ start: 1, end: 1.4, word: ' bu' }, { start: 1.5, end: 2, word: ' lanet,' }, { start: 2.1, end: 3, word: ' makine' }] }] }));
    await x.do('add ses 0-4; add ses 1-3; captions');
    assert.deepEqual(await x.do("bleep 'Lanet'"), ['a tone covers "Lanet" 2 times: 1.50-2.00 4.50-5.00']);
    let y = await heard(x.dir);
    for (const t of [1.55, 4.55]) assert.ok(tone(y, 1000, t, t + 0.4) > -22 && tone(y, 300, t, t + 0.4) < -60, `${t}: ${tone(y, 1000, t, t + 0.4)} ${tone(y, 300, t, t + 0.4)}`);
    assert.ok(tone(y, 300, 1, 1.4) > -16 && tone(y, 300, 2.1, 2.5) > -16);
    assert.deepEqual(captionsOf(await readProject(x.dir)).map((c) => c.text), ['bu l***, makine', 'bu l***, makine']);
    assert.match(formatShow(await readProject(x.dir)).join('\n'), /bleep {5}'Lanet'/);
    await assert.rejects(x.do("bleep 'yok'"), /"yok" is not said on the timeline/);
    assert.deepEqual(await x.do("bleep 'lanet' off"), ['"lanet" is heard again']);
    y = await heard(x.dir);
    assert.ok(tone(y, 1000, 1.55, 1.95) < -60);
    await assert.rejects(x.do("bleep 'lanet' off"), /"lanet" is not covered/);
  });
});
