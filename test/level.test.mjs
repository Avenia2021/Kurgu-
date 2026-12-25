import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { check } from '../src/check.mjs';
import { cleanFile } from '../src/clean.mjs';
import { edit } from '../src/edit.mjs';
import { formatShow } from '../src/format.mjs';
import { phrasesIn } from '../src/hearing.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { aimsOf, gainsOf, phrasesOf } from '../src/level.mjs';
import { readProject } from '../src/project.mjs';
import { renderPreview } from '../src/render.mjs';
import { profileOf } from '../src/voice.mjs';
import { ff, tempDir } from './helpers.mjs';
import { isS, isSpoken, level, RATE, speech } from './speaker.mjs';

const times = (dB) => 10 ** (dB / 20);
const spoken = (t) => isSpoken(t) && !isS(t);
const dir = mkdtempSync(join(tmpdir(), 'kurgu-level-'));
test.after(() => rmSync(dir, { recursive: true, force: true }));
const save = (name, x) => {
  const s = new Int16Array(2 * x.length);
  x.forEach((v, i) => { s[2 * i] = s[2 * i + 1] = Math.max(-32768, Math.min(32767, Math.round(v * 32768))); });
  const file = join(dir, name);
  writeFileSync(file, Buffer.from(s.buffer));
  return file;
};
const load = (file) => { const s = new Int16Array(readFileSync(file).buffer); return Float64Array.from({ length: s.length / 2 }, (_, i) => s[2 * i] / 32768); };
const made = async (pcm, { from = 0, to, target = -20, by, clean } = {}) => {
  const phrases = phrasesOf(pcm);
  const out = `${pcm}.${from}-${to}.out`;
  await cleanFile({ pcm, from: from * RATE, to: to * RATE, by: clean, gains: gainsOf(phrases, target), ...(by ? { voice: { by, profile: profileOf(pcm), aims: aimsOf(phrases) } } : {}), out });
  return load(out);
};

describe('everybody equally loud', { concurrency: 2 }, () => {
  // Two who take turns, every six seconds; the second sits 13 dB further away.
  const second = (t) => t % 12 >= 6;
  const two = (t) => (second(t) ? times(-13) : 1);

  test('two who take turns meet, and what is between their words does not come up', async () => {
    const x = speech(36, { gain: two });
    const pcm = save('iki.pcm', x);
    const phrases = phrasesOf(pcm);
    assert.equal(phrases.length, 12);
    const [a, b] = [phrases.filter((p) => !second((p.a + p.b) / 2)), phrases.filter((p) => second((p.a + p.b) / 2))].map((l) => l.reduce((s, p) => s + p.loud, 0) / l.length);
    assert.ok(Math.abs(a - b - 13) < 0.7, `${a} ${b}`);
    const y = await made(pcm, { to: 36 });
    const [one, other] = [level(y, 0, 36, (t) => spoken(t) && !second(t)), level(y, 0, 36, (t) => spoken(t) && second(t))];
    assert.ok(Math.abs(one - other) < 0.6, `${one} ${other}`);
    // Within a turn nothing moves: it is as if a hand had set the level and left it there.
    for (const from of [0, 3, 6, 9]) {
      const [g, h] = [0.4, 1.8].map((s) => level(y, from + s - 0.3, from + s + 0.3, spoken) - level(x, from + s - 0.3, from + s + 0.3, spoken));
      assert.ok(Math.abs(g - h) < 0.2, `${from}: ${g} ${h}`);
    }
  });

  test('a stressed word stays stressed, a small noise stays small', async () => {
    // One person, whose third sentence is 5 dB louder; at 13.4 s a click of the chair, far more quiet.
    const x = speech(24, { gain: (t) => (t >= 6 && t < 9 ? times(5) : 1) });
    for (let i = 0; i < 0.3 * RATE; i++) x[Math.round(17.45 * RATE) + i] += 0.012 * (Math.random() - 0.5) * Math.exp(-i / 3000);
    const y = await made(save('vurgu.pcm', x), { to: 24 });
    const gain = (a, b) => level(y, a, b, spoken) - level(x, a, b, spoken);
    const more = level(y, 6, 9, spoken) - level(y, 9, 12, spoken);
    assert.ok(more > 2.5 && more < 5.2, `the stress is ${more} dB`);
    assert.ok(Math.abs(gain(12, 15) - gain(18, 21)) < 0.3);
  });

  test('one falls into the other\'s word: it changes just there', async () => {
    // Without the pauses between their sentences.
    const flat = (t) => (t < 4 ? 1 : times(-12));
    const whole = speech(12);
    const x = Float64Array.from({ length: 8 * RATE }, (_, i) => { const t = i / RATE; const u = t % 1.98; return whole[Math.round(u * RATE)] * flat(t); });
    const phrases = phrasesOf(save('bitisik.pcm', x));
    const cut = phrases.find((p) => p.a > 3)?.a;
    assert.ok(cut > 3.8 && cut < 4.2, JSON.stringify(phrases));
    const y = await made(join(dir, 'bitisik.pcm'), { to: 8 });
    const [a, b] = [level(y, 1, 3.7), level(y, 4.3, 7)];
    assert.ok(Math.abs(a - b) < 1, `${a} ${b}`);
  });

  test('any part of it sounds like the whole, also with the voice made clearer', async () => {
    const pcm = save('iki2.pcm', speech(30, { gain: two }));
    const whole = await made(pcm, { to: 30 });
    const part = await made(pcm, { from: 7, to: 16 });
    let most = 0;
    part.forEach((v, i) => { most = Math.max(most, Math.abs(v - whole[7 * RATE + i])); });
    assert.ok(most < 2 / 32768, String(most));
    const clear = await made(pcm, { to: 30, by: 100 });
    const [one, other] = [level(clear, 0, 30, (t) => spoken(t) && !second(t)), level(clear, 0, 30, (t) => spoken(t) && second(t))];
    assert.ok(Math.abs(one - other) < 1, `${one} ${other}`);
  });

  test('where nobody speaks there is nothing to level', () => {
    const noise = Float64Array.from({ length: 10 * RATE }, (_, i) => (i % RATE < RATE / 2 ? 0.1 : 0.01) * (Math.random() - 0.5));
    assert.deepEqual(phrasesOf(save('gurultu.pcm', noise)), []);
    assert.deepEqual(phrasesOf(save('sessiz.pcm', new Float64Array(5 * RATE))), []);
  });
});

// The same as a video: a grey picture with this sound.
const film = (name, x) => {
  const file = join(dir, `${name}.mp4`);
  ff(['-f', 'lavfi', '-i', `color=0x707070:s=320x180:r=25:d=${x.length / RATE}`, '-f', 's16le', '-ar', String(RATE), '-ac', '2', '-i', save(`${name}.wav.pcm`, x), '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'pcm_s16le', '-shortest', file.replace('.mp4', '.mov')]);
  return file.replace('.mp4', '.mov');
};

describe('in a video', { concurrency: 2 }, () => {
  const project = async (ops, ...files) => {
    const home = tempDir();
    for (const f of files) await ingestFile(home, f);
    await edit(home, ops);
    return home;
  };
  const notes = async (home) => (await check(await readProject(home))).lines.filter((l) => l.startsWith('note: not equally loud'));
  const heard = async (home) => { const p = await readProject(home); await renderPreview(p); return p; };

  test('check says who is more quiet and where, and what it names makes them equal', async () => {
    const home = await project('add iki 0-12; add uzak 0-6; add iki 12-18', film('iki', speech(18, { gain: (t) => (t % 12 >= 6 ? times(-11) : 1) })), film('uzak', speech(6, { gain: () => times(-9) })));
    const [note, ...rest] = await notes(home);
    assert.deepEqual(rest, []);
    assert.match(note, /^note: not equally loud: most is said at -\d+ dB, but .*\((\d|\.)+-.*\).*; level all$/);
    await edit(home, 'level all');
    assert.deepEqual(await notes(home), []);
    const p = await readProject(home);
    assert.deepEqual(p.state.clips.map((c) => c.level), [-20, -20, -20]);
    assert.match(formatShow(p).join('\n'), /level=-20/);
    // Somebody set a level by hand before: that comes on top, and is told.
    await edit(home, 'vol c2 10');
    assert.match((await notes(home))[0], /10 dB louder in c2 .*; vol c2 0$/);
    // A new clip gets the level the others have.
    await edit(home, 'vol c2 0; level all -24; add uzak 0-6; vol c4 -3');
    assert.match((await notes(home))[0] ?? '', /; level c4 -24$/);
    await edit(home, 'level all off');
    assert.equal((await readProject(home)).state.clips.some((c) => c.level), false);
  });

  // Follows what the note proposes, until there is nothing more to follow.
  const followed = async (home, ops) => {
    await edit(home, ops);
    const said = [];
    for (let i = 0; i < 4; i++) {
      const [note] = await notes(home);
      if (!note) return said;
      const what = /; ((?:level|vol) .*)$/.exec(note)?.[1];
      assert.ok(what, `it proposes nothing: ${note}`);
      said.push(what);
      await edit(home, what);
    }
    return assert.fail(`it never ends: ${said.join(' / ')}`);
  };

  test('what it proposes makes it go away, whatever was set by hand before', async () => {
    const home = await project('add bir 0-6', film('bir', speech(6)), film('kisik', speech(6, { gain: () => times(-12) })), film('cok', speech(6, { gain: () => times(-30), noise: 0.00002 })));
    const start = 'clear; add bir 0-6; add kisik 0-6';
    const ids = async () => (await readProject(home)).state.clips.map((c) => c.id);
    assert.deepEqual(await followed(home, start), ['level all']);
    await edit(home, start);
    let [a, b] = await ids();
    assert.deepEqual(await followed(home, `vol ${b} -9`), [`level all; vol ${b} 0`]);
    await edit(home, start);
    [a, b] = await ids();
    assert.deepEqual(await followed(home, `vol ${a} 9; vol ${b} 9`), ['level all']);
    // Only the one that most is as loud as was changed by hand.
    await edit(home, `clear; add bir 0-6; add bir 0-6; add kisik 0-3`);
    const [c, d] = await ids();
    assert.deepEqual(await followed(home, `vol ${c} 9; vol ${d} 9`), [`level all; vol ${c} ${d} 0`]);
    // Somebody so far away that no more can be done for them: once is enough.
    assert.deepEqual(await followed(home, 'clear; add bir 0-6; add cok 0-6'), ['level all']);
    // One was levelled to something else.
    await edit(home, 'clear; add bir 0-6; add kisik 0-3; level all');
    const other = (await ids())[1];
    assert.deepEqual(await followed(home, `level ${other} -30`), [`level ${other} -20`]);
  });

  test('music is not levelled, and many clips are one word', async () => {
    const quiet = Float64Array.from({ length: 6 * RATE }, (_, i) => 0.02 * (Math.random() - 0.5) * (1 + Math.sin(i / 20000)));
    const home = await project('add konusan 0-6', film('konusan', speech(6)), film('uzaktan', speech(6, { gain: () => times(-12) })), film('sokak', quiet));
    // A tune with pauses that was turned down: nobody narrates there.
    await edit(home, 'clear; add konusan 0-6; music uzaktan vol=-6');
    assert.deepEqual(await notes(home), []);
    // Without that nobody can tell; it is asked.
    await edit(home, 'clear; add konusan 0-6; music uzaktan');
    assert.match((await notes(home))[0], /, if that is a voice; level c\d+ m\d+$/);
    // Clips in which nobody speaks do not make it a long list.
    await edit(home, 'clear; add konusan 0-1 1-2 2-3 3-4; add sokak 0-3; add uzaktan 0-3');
    const [note] = await notes(home);
    assert.match(note, /; level all$/);
    const r = await edit(home, 'level all');
    assert.doesNotMatch(r.lines.join('\n'), /nobody is heard/);
    assert.deepEqual(await notes(home), []);
  });

  test('it is heard so in the video, at another speed too, and also in a narration', async () => {
    const [near, far] = [film('yakin', speech(6)), film('uzak2', speech(6, { gain: () => times(-14) }))];
    const home = await project('add yakin 0-6; add uzak2 0-6 speed=1.5; music uzak2 at=10; level all; level m1', near, far);
    const p = await heard(home);
    const mix = join(home, '.kurgu', 'ses.wav');
    const { preview } = await renderPreview(p).then((r) => ({ preview: r.file ?? r }));
    ff(['-i', preview, '-map', '0:a', '-f', 's16le', '-ar', String(RATE), '-ac', '2', mix]);
    const y = load(mix);
    const top = (a, b) => { const all = []; for (let t = a; t < b; t += 0.05) all.push(level(y, t, t + 0.05)); return all.sort((u, v) => v - u)[Math.floor(all.length * 0.2)]; };
    const [one, two] = [top(0.1, 5.9), top(6.1, 9.9)];
    assert.ok(Math.abs(one - two) < 1.5, `${one} ${two}`);
  });

  test('who speaks when is read once, however many clips ask', async () => {
    const p = await readProject(await project('add tek 0-6', film('tek', speech(6))));
    assert.equal(phrasesIn(p, 'tek'), phrasesIn(p, 'tek'));
  });

  test('what cannot be is said', async () => {
    const home = await project('add yakin2 0-6; text \'a\' 0-1', film('yakin2', speech(6)));
    for (const [ops, why] of [['level', /usage/], ['level -20', /usage/], ['level c1 -50', /between -36 and -10/], ['level c1 3', /between -36 and -10/], ['level t1', /t1/]]) await assert.rejects(edit(home, ops), why, ops);
  });
});
