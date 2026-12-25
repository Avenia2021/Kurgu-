// What is said in the finished video, and captions made of it.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chunks } from '../src/captions.mjs';
import { check } from '../src/check.mjs';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { parseOps } from '../src/ops.mjs';
import { openProject } from '../src/project.mjs';
import { renderFinal, renderPreview } from '../src/render.mjs';
import { captionsOf, said, subtitles, wantedCaptions, wordsOf } from '../src/speech.mjs';
import { applyOps, emptyState, fromJson, toJson } from '../src/timeline.mjs';
import { wordsFile } from '../src/transcript.mjs';
import { ff, seq, tempDir } from './helpers.mjs';

const F = 30;
const SOURCES = {
  cekim: { kind: 'video', audio: true, dur: 60, w: 1920, h: 1080, fps: 30, path: 'cekim.mp4' },
  kamera: { kind: 'video', audio: true, dur: 30, w: 1280, h: 720, fps: 30, path: 'alt/kamera.mov' },
  sessiz: { kind: 'video', audio: false, dur: 30, w: 1280, h: 720, fps: 30, path: 'sessiz.mp4' },
  anlatim: { kind: 'audio', audio: true, dur: 120, path: 'anlatim.m4a' },
};
const context = (dir) => ({
  sourceIds: Object.keys(SOURCES), source: (id) => SOURCES[id] && { ...SOURCES[id], frames: (f) => Math.round(SOURCES[id].dur * f) }, nonsilent: () => [], checkFont() {},
  captions: (state) => wantedCaptions(project(dir, state)),
});
const project = (dir, state) => ({ dir, name: 'x', sources: structuredClone(SOURCES), state, at: (...parts) => join(dir, '.kurgu', ...parts) });
const start = { ...emptyState(), canvas: { w: 1920, h: 1080, fps: F, fit: 'cover' } };
const srt = (...rows) => rows.map(([a, b, text], i) => `${i + 1}\n00:00:${String(a.toFixed(3)).padStart(6, '0').replace('.', ',')} --> 00:00:${String(b.toFixed(3)).padStart(6, '0').replace('.', ',')}\n${text}\n`).join('\n');
// Every word by itself, so that its times are known.
const whisper = (words) => JSON.stringify({ segments: [{ start: words[0][0], end: words.at(-1)[1], text: words.map((w) => w[2]).join(' '), words: words.map(([start, end, word]) => ({ start, end, word: ` ${word}` })) }] });
const made = (ops, files) => {
  const dir = tempDir();
  mkdirSync(join(dir, 'alt'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  const { state, lines } = applyOps(start, ops, context(dir));
  return { p: project(dir, state), state, lines, dir };
};
const sec = (n) => Math.round((n / F) * 100) / 100;
const heard = (p) => said(p).map((w) => `${w.id} ${sec(w.a)}-${sec(w.b)} ${w.text}`);
const COUNT = whisper([[1, 1.5, 'bir'], [2, 2.5, 'iki'], [3, 3.5, 'üç'], [4, 4.5, 'dört'], [5, 5.5, 'beş']]);

describe('what is said on the timeline', () => {
  test('words follow their clips through cuts, moves and speed', () => {
    const { p } = made('add cekim 2.9-4 1.5-3; add cekim 4-6 speed=2', { 'cekim.json': COUNT });
    assert.deepEqual(heard(p), ['c1 0.1-0.6 üç', 'c2 1.6-2.1 iki', 'c3 2.6-2.85 dört', 'c3 3.1-3.35 beş']);
  });

  test('a word that is cut belongs to the clip that has more of it', () => {
    const { p } = made('add cekim 1.2-2.1 2.1-4.1', { 'cekim.json': COUNT });
    assert.deepEqual(heard(p), ['c1 0-0.3 bir', 'c2 0.9-1.3 iki', 'c2 1.8-2.3 üç']);
    assert.deepEqual(said(p).map((w) => w.cut), ['start', 'start', undefined]);
  });

  test('only what is heard is said: muted clips are not, a narration and an overlay with sound are', () => {
    const files = { 'cekim.json': COUNT, 'anlatim.srt': srt([0, 1, 'anlatım']), 'alt/kamera.srt': srt([0, 1, 'kamera']) };
    assert.deepEqual(heard(made('add cekim 0-3; mute c1; music anlatim at=1; over kamera 0-2 at=1.5; over kamera 0-1 at=2 vol=0', files).p), ['m1 1-2 anlatım', 'o2 2-3 kamera']);
    assert.deepEqual(heard(made('add sessiz 0-3; add cekim 0-1.6 vol=-60', files).p), []);
  });

  test('the file with the words lies beside the source; the one changed last counts, others can be named', () => {
    const { p, dir } = made('add cekim 0-3', { 'cekim.srt': srt([0, 1, 'eski']), 'cekim.tr.vtt': 'WEBVTT\n\n00:00.000 --> 00:01.000\nyeni\n', 'cekim.json': '{"width": 1920}', 'baska.srt': srt([0, 1, 'başka']), 'cekim2.srt': srt([0, 1, 'yanlış']) });
    const now = Date.now() / 1000;
    utimesSync(join(dir, 'cekim.srt'), now - 100, now - 100);
    utimesSync(join(dir, 'cekim.tr.vtt'), now - 50, now - 50);
    assert.deepEqual(heard(p), ['c1 0-1 yeni']);
    utimesSync(join(dir, 'cekim.srt'), now, now);
    assert.deepEqual(heard(p), ['c1 0-1 eski']);
    p.sources.cekim.words = 'baska.srt';
    assert.deepEqual(heard(p), ['c1 0-1 başka']);
    rmSync(join(dir, 'baska.srt'));
    assert.throws(() => said(p), /missing: .*baska\.srt; .*kurgu ingest/);
    assert.equal(wordsFile(p, 'kamera'), null);
    assert.equal(wordsOf(p, 'kamera'), null);
  });

  test('a broken file beside the source is not taken for silence', () => {
    const { p } = made('add cekim 0-3', { 'cekim.srt': 'Merhaba' });
    assert.throws(() => said(p), /cekim\.srt: there is no text with times/);
  });
});

describe('captions', () => {
  const by = (max) => ({ fps: F, fits: (words) => words.join(' ').length <= max, share: (words) => words.join(' ').length / max });
  // Words one after another, each as long as it is written; a number is a pause in seconds.
  const speak = (...parts) => {
    let at = 0;
    let n = 0;
    return parts.flatMap((x) => {
      if (typeof x === 'number') { at += x; return []; }
      return x.split(' ').map((text) => { const a = Math.round(at * F); at += 0.06 * text.length + 0.1; return { a, b: Math.round(at * F), text, id: 'c1', src: 'cekim', n: n++, end: 100000, start: 0 }; });
    });
  };
  const texts = (words, max) => chunks(words, by(max)).map((c) => c.text);

  test('they end where sentences and phrases do, and no word is left alone', () => {
    assert.deepEqual(texts(speak("Bugün Ankara'dayız, hava çok güzel. Yarın İzmir'e gidiyoruz."), 40), ["Bugün Ankara'dayız, hava çok güzel.", "Yarın İzmir'e gidiyoruz."]);
    const phrases = texts(speak("Bugün Ankara'dayız, hava çok güzel, her yer kalabalık."), 40);
    assert.ok(phrases.length === 2 && phrases.every((x) => /[,.]$/.test(x)), phrases.join(' | '));
    assert.deepEqual(texts(speak('Hava çok güzel ama yarın yağmur yağacakmış diyorlar.'), 40), ['Hava çok güzel', 'ama yarın yağmur yağacakmış diyorlar.']);
    assert.deepEqual(texts(speak('bir iki üç dört beş altı yedi'), 24), ['bir iki üç dört', 'beş altı yedi']);
    assert.deepEqual(texts(speak('Evet. Tamam. Şimdi başlıyoruz arkadaşlar.'), 30), ['Evet. Tamam.', 'Şimdi başlıyoruz arkadaşlar.']);
    assert.deepEqual(texts(speak('Hız böyle ölçülür. Örneğin bir araba düşünün.'), 30), ['Hız böyle ölçülür.', 'Örneğin bir araba düşünün.'], 'no sentence begins at the end of a caption');
    assert.deepEqual(texts(speak('Ayın 3. günü Dr. Kaya geldi'), 40), ['Ayın 3. günü Dr. Kaya geldi']);
    assert.deepEqual(texts(speak('Muvaffakiyetsizleştiricileştiriveremeyebileceklerimizdenmişsinizcesine evet'), 20), ['Muvaffakiyetsizleştiricileştiriveremeyebileceklerimizdenmişsinizcesine', 'evet']);
  });

  test('a sentence has its own caption if there is time to read it, else its own line', () => {
    assert.deepEqual(texts(speak('Maliyetler yarıya indi. Peki bundan sonra ne yapacağız?'), 60), ['Maliyetler yarıya indi.', 'Peki bundan sonra ne yapacağız?']);
    const quick = speak('Sonra üç ay boyunca çalıştık. Olmadı. Vazgeçmedik ve yeniden denedik.');
    assert.deepEqual(texts(quick, 45), ['Sonra üç ay boyunca çalıştık. Olmadı.', 'Vazgeçmedik ve yeniden denedik.']);
    const two = { ...by(45), alone: (words) => words.join(' ').length <= 30 };
    assert.equal(chunks(quick, two)[0].text, 'Sonra üç ay boyunca çalıştık.\nOlmadı.');
    assert.equal(chunks(quick, { ...two, alone: (words) => words.join(' ').length <= 20 })[0].text, 'Sonra üç ay boyunca çalıştık. Olmadı.', 'three lines would be too many');
  });

  test('none stays longer than one looks at it, however slowly somebody speaks', () => {
    const words = Array.from({ length: 30 }, (_, i) => ({ a: i * F, b: i * F + 0.7 * F, text: `s${i}`, src: 'a', n: i, start: 0, end: 30 * F }));
    for (const c of chunks(words, by(80))) assert.ok(c.end - c.start <= 8 * F, JSON.stringify(c));
  });

  test('a pause ends one; a short one does not make it flicker', () => {
    const [first, second] = chunks(speak('bir iki üç', 1.5, 'dört beş altı'), by(40));
    assert.deepEqual([first.text, second.text], ['bir iki üç', 'dört beş altı']);
    assert.equal(first.end, 0 + Math.round(0.06 * 8 * F + 0.3 * F) + Math.round(0.4 * F), 'it stays for a moment after the last word');
    const near = chunks(speak('Bir iki üç dört beş.', 0.3, 'Altı yedi sekiz dokuz.'), by(24));
    assert.equal(near[0].end, near[1].start);
    for (const list of [[first, second], near]) for (const c of list) assert.ok(c.end - c.start >= 0.8 * F, `${c.text} ${c.start}-${c.end}`);
  });

  test('they run over a cut inside a sentence, but never from one speaker into another', () => {
    const words = speak('bir iki üç dört').map((w, i) => (i < 2 ? { ...w, end: 20 } : { ...w, id: 'c2', start: 20, n: w.n + 5 }));
    assert.deepEqual(texts(words, 40), ['bir iki üç dört']);
    assert.deepEqual(texts(words.map((w, i) => (i < 2 ? w : { ...w, src: 'kamera' })), 40), ['bir iki', 'üç dört']);
    // The last caption of a clip does not hang over the cut into the next picture.
    const [only] = chunks([{ a: 3, b: 40, text: 'son', id: 'c1', src: 'cekim', n: 0, start: 0, end: 45 }], by(40));
    assert.deepEqual([only.start, only.end], [0, 45]);
  });

  test('captions is an operation: it is turned on, changed and turned off', () => {
    const files = { 'cekim.srt': srt([0, 2, 'Bugün hava çok güzel.'], [3, 5, 'Yarın yağmur var.']) };
    const { state, lines, p, dir } = made('add cekim 0-6; captions', files);
    assert.deepEqual(toJson(state).captions, {});
    assert.equal(lines.at(-1), 'captions: 2 at the bottom, the words of cekim');
    assert.deepEqual(captionsOf(p).map((c) => [c.text, c.start, c.pos, c.size]), [['Bugün hava çok güzel.', 0, 'bottom', 54], ['Yarın yağmur var.', 90, 'bottom', 54]]);
    const next = applyOps(state, 'captions pos=top size=70 color=yellow box=1; captions lines=1', context(dir));
    assert.deepEqual(toJson(next.state).captions, { pos: 'top', size: 70, color: 'yellow', box: true, lines: 1 });
    assert.deepEqual(fromJson(JSON.parse(JSON.stringify(toJson(next.state))), SOURCES).captions, next.state.captions);
    assert.deepEqual(captionsOf(project(dir, next.state))[0].pos, 'top');
    const off = applyOps(next.state, 'captions off', context(dir));
    assert.equal(off.lines[0], 'captions are off');
    assert.equal('captions' in toJson(off.state), false);
    assert.deepEqual(captionsOf(project(dir, off.state)), []);
    assert.equal('captions' in applyOps(next.state, 'clear', context(dir)).state, true, 'the wish for captions outlives an empty timeline');
    // Cuts take them along.
    const cut = applyOps(state, 'cut 0-3', context(dir));
    assert.deepEqual(captionsOf(project(dir, cut.state)).map((c) => [c.text, c.start]), [['Yarın yağmur var.', 0]]);
  });

  test('captions need words', () => {
    assert.throws(() => made('add cekim 0-6; captions', {}), /nothing that is heard has its words written down.*cekim\.srt/);
    assert.deepEqual(made('captions; add cekim 0-6', {}).lines[0], 'captions: none yet, nothing is said on the timeline');
    for (const [ops, why] of [['captions pos=left', /pos must be top, center, bottom/], ['captions lines=5', /lines must be between 1 and 3/], ['captions of', /usage: captions/], ['captions off size=30', /usage: captions/], ['captions fade=1', /unknown option "fade"/]]) assert.throws(() => parseOps(ops), why, ops);
    assert.throws(() => fromJson({ captions: { pos: 'left' } }, {}), /captions.*pos must be/);
    assert.throws(() => fromJson({ captions: 'on' }, {}), /captions/);
  });

  test('a tall video has larger letters and less in a line', () => {
    const long = { 'cekim.srt': srt([0, 6, 'Türev, bir fonksiyonun değişim hızını ölçer. Örneğin konum zamanın karesiyse hız iki katıdır. Şimdi bunu 3 farklı örnekle görelim: birincisi hız, ikincisi ivme.']) };
    const wide = captionsOf(made('add cekim 0-6; captions', long).p);
    const tall = captionsOf(made('canvas 9:16; add cekim 0-6; captions', long).p);
    assert.ok(tall.length > wide.length, `${tall.length} and ${wide.length}`);
    assert.equal(tall[0].size, 65);
  });

  test('subtitles for a player have the times of the finished video', () => {
    const { p } = made('add cekim 3-6 0-2.5', { 'cekim.srt': srt([0, 2, 'Bugün hava çok güzel.'], [3, 5, 'Yarın <yağmur> var.']) });
    assert.equal(subtitles(p, 'srt'), '1\n00:00:00,000 --> 00:00:02,400\nYarın <yağmur> var.\n\n2\n00:00:03,000 --> 00:00:05,500\nBugün hava çok güzel.\n');
    assert.match(subtitles(p, 'vtt'), /^WEBVTT\n\n00:00:00\.000 --> 00:00:02\.400\nYarın &lt;yağmur&gt; var\.\n\n/);
  });
});

describe('captions in pictures', () => {
  // The frames in which something stands in the lower part of a picture that has one colour.
  function written(file, { from = 0.7, h = 0.3 } = {}) {
    const raw = ff(['-i', file, '-map', '0:v:0', '-vf', `crop=iw:ih*${h}:0:ih*${from},scale=32:6:flags=area,format=gray`, '-f', 'rawvideo', '-']);
    return seq(0, raw.length / 192).filter((i) => { const cells = raw.subarray(i * 192, i * 192 + 192); return Math.max(...cells) - Math.min(...cells) > 12; });
  }

  test('they are there while the words are said, in preview and final, follow a cut and a corrected file', async () => {
    const dir = tempDir(['duragan.mp4']);
    writeFileSync(join(dir, 'duragan.srt'), srt([0.5, 1, 'MMMMMM'], [1.8, 1.9, 'MMMMMM']));
    await ingestFile(dir, join(dir, 'duragan.mp4'));
    const { p } = await edit(dir, 'add duragan; captions');
    // The first stays for 0.4 s after its last word, the second to the end of the clip.
    const want = [...seq(15, 42), ...seq(54, 60)];
    assert.deepEqual(written((await renderPreview(p)).file), want);
    assert.deepEqual(written((await renderFinal(p, { encoder: 'x264' })).file), want);
    const cut = await renderPreview((await edit(dir, 'cut 0-0.5; captions pos=top')).p);
    assert.deepEqual([written(cut.file), written(cut.file, { from: 0 })], [[], [...seq(0, 27), ...seq(39, 45)]]);
    assert.equal((await renderPreview(openProject(dir))).fresh, true);
    writeFileSync(join(dir, 'duragan.srt'), srt([0.5, 0.7, 'MMMMMM']));
    const again = await renderPreview(openProject(dir));
    assert.equal(again.fresh, false);
    assert.deepEqual(written(again.file, { from: 0 }), seq(0, 24), 'no caption is gone before it can be read');
  });

  test('check tells what lies on the captions and whose words are missing', async () => {
    const dir = tempDir(['duragan.mp4', 'say.mp4']);
    writeFileSync(join(dir, 'duragan.srt'), srt([0.5, 1, 'bir'], [1.8, 1.9, 'iki']));
    for (const f of ['duragan.mp4', 'say.mp4']) await ingestFile(dir, join(dir, f));
    const told = async (ops) => { await edit(dir, ops); return (await check(openProject(dir))).lines.filter((l) => /captions/.test(l)); };
    assert.deepEqual(await told("add duragan; add say 0-1; captions; text 'x' 0.2-1.2; text 'y' 0-2 pos=top"), [
      't1 and the captions are drawn over each other at 0.50-1.20; e.g. settext t1 pos=top, or captions pos=top',
      'note: the captions leave out what is said in say; its words are not written down',
    ]);
    assert.deepEqual(await told('settext t1 pos=center; mute c2'), []);
  });

  test('a cut through a word is named when the times of the words are known', async () => {
    const dir = tempDir(['ugultu.mp4', 'say.mp4']);
    writeFileSync(join(dir, 'say.json'), whisper([[0, 0.5, 'Merhaba'], [0.5, 1, 'dünya.'], [2, 3, 'Bugün'], [4, 5, 'güzel']]));
    await ingestFile(dir, join(dir, 'say.mp4'));
    const told = async (ops) => { await edit(dir, ops); return (await check(openProject(dir))).lines.filter((l) => /inside/.test(l)); };
    // 0.5 is in the middle of a sound, but between two words.
    assert.deepEqual(await told('add say 0-0.5 2.4-4.7'), ['0.50 c2 starts inside "Bugün" (2.00-3.00); trim c2 in=2.00', '2.80 c2 ends inside "güzel" (4.00-5.00); trim c2 out=5.00']);
    assert.deepEqual(await told('trim c2 in=2 out=5'), []);
    assert.deepEqual(await told('speed c2 2; trim c2 out=4.5'), ['1.77 c2 ends inside "güzel" (4.00-5.00); trim c2 out=5.00']);
  });
});
