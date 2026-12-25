import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { permit } from '../src/app/tool.mjs';
import { runHere } from '../src/cli.mjs';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { fetchModel, linesFrom, listen, modelFile, packed, piecesOf } from '../src/listen.mjs';
import { readProject } from '../src/project.mjs';
import { captionsOf } from '../src/speech.mjs';
import { ff, tempDir } from './helpers.mjs';
import { putRight } from '../src/words.mjs';
import { RATE, speech } from './speaker.mjs';

const dir = mkdtempSync(join(tmpdir(), 'kurgu-listen-'));
test.after(() => rmSync(dir, { recursive: true, force: true }));

describe('what is listened to at a time', () => {
  test('pieces end in pauses, none is longer than the model hears at once', () => {
    // Somebody speaks for 9 of every 10 seconds.
    const silences = Array.from({ length: 12 }, (_, i) => [i * 10 + 9, i * 10 + 10]);
    const pieces = piecesOf(120, silences);
    assert.ok(pieces.every(([a, b]) => b - a <= 28.5 && b > a), JSON.stringify(pieces));
    assert.equal(pieces.length, 6);
    // Nothing that is said is left out, and no word is cut.
    for (let t = 0; t < 120; t += 0.1) if (t % 10 < 8.9) assert.equal(pieces.filter(([a, b]) => t >= a && t < b).length, 1, String(t));
    for (const [a, b] of pieces) for (const t of [a, b]) assert.ok(t % 10 >= 9 || t === 0, String(t));
  });

  test('long silence is not listened to, and one who never pauses is cut where it is quietest', () => {
    assert.deepEqual(piecesOf(100, [[0, 40], [45, 100]]).map(([a, b]) => [Math.round(a), Math.round(b)]), [[40, 45]]);
    assert.deepEqual(piecesOf(30, [[0, 30]]), []);
    const asked = [];
    const pieces = piecesOf(70, [], (a, b) => { asked.push([a, b]); return 25; });
    assert.equal(pieces[0][1], 25);
    assert.ok(asked[0][0] >= 15 && asked[0][1] <= 28.5, JSON.stringify(asked));
    assert.equal(pieces.at(-1)[1], 70);
  });

  test('what is said between long pauses is heard together, for every 30 seconds take as long as the others', () => {
    // Five seconds of talk every 20: ten minutes of it are 150 seconds, not 600.
    const silences = Array.from({ length: 30 }, (_, i) => [i * 20 + 5, i * 20 + 20]);
    const windows = packed(piecesOf(600, silences));
    assert.equal(windows.length, 8);
    for (const parts of windows) {
      parts.forEach(({ a, b, at }, i) => {
        assert.ok(b > a && at + b - a <= 29.5, JSON.stringify(parts));
        const last = parts[i - 1];
        assert.ok(!last || (a > last.b && at >= last.at + last.b - last.a + 0.5), 'in their order, with a pause between them');
      });
    }
    assert.deepEqual(windows.flat().map(({ a }) => Math.round(a)).sort((x, y) => x - y), silences.map((_, i) => i * 20));
    assert.deepEqual(packed([]), []);
  });
});

describe('what the model wrote', () => {
  const word = (start, end, text, language = 'tr') => ({ start, end, text, language });

  test('words get their place in the recording and make lines', () => {
    // The second piece was listened to first.
    const pieces = [[{ a: 100, b: 110, at: 0 }], [{ a: 5, b: 20, at: 0 }]];
    const { segments, language } = linesFrom([
      word(500, 900, 'Sonra'), word(900, 1400, 'gittik.'), word(12_000, 13_000, 'hayalet'),
      word(30_200, 30_600, 'Merhaba,'), word(30_600, 31_000, 'ben'), word(31_000, 31_500, 'Ayşe.'), word(33_000, 33_400, 'Bugün'), word(33_400, 33_400, '.'),
    ], pieces);
    assert.equal(language, 'tr');
    assert.deepEqual(segments.map((s) => [s.start, s.end, s.text]), [[5.2, 6.5, 'Merhaba, ben Ayşe.'], [8, 8.4, 'Bugün.'], [100.5, 101.4, 'Sonra gittik.']]);
    assert.deepEqual(segments[0].words[2], { start: 6, end: 6.5, word: 'Ayşe.' });
  });

  test('two that were heard in one go are two again, and what falls between them belongs to the nearer one', () => {
    const { segments } = linesFrom([word(1000, 1500, 'Bir'), word(1900, 2600, 'iki'), word(2750, 3400, 'üç'), word(3500, 4000, 'dört')], [[{ a: 10, b: 12, at: 0 }, { a: 50, b: 55, at: 3 }]]);
    assert.deepEqual(segments.map((s) => [s.start, s.end, s.text]), [[11, 12, 'Bir iki'], [50, 51, 'üç dört']]);
  });

  test('what it makes up where nobody speaks is left out', () => {
    const pieces = [[{ a: 0, b: 28, at: 0 }], [{ a: 28, b: 56, at: 0 }]];
    const made = (rows, spoken) => linesFrom(rows, pieces, spoken).segments.map((s) => s.text);
    assert.deepEqual(made([word(0, 900, '[Müzik]'), word(900, 1500, '♪♪'), word(2000, 2400, '(Alkış)')]), []);
    assert.deepEqual(made([word(0, 900, '[Müzik'), word(900, 1500, 'çalıyor]'), word(2000, 2400, 'Evet.')]), ['Evet.']);
    assert.deepEqual(made([word(0, 900, '*Sounds'), word(900, 1500, 'of'), word(1500, 1900, 'machines*'), word(2000, 2400, 'Evet.')]), ['Evet.']);
    assert.deepEqual(made([word(0, 900, '♪'), word(900, 1500, 'la'), word(1500, 1900, '♪'), word(2000, 2400, 'Evet.')]), ['Evet.']);
    assert.deepEqual(made([word(0, 900, 'Evet'), word(900, 1300, '*'), word(1300, 1900, 'olur.')]), ['Evet olur.']);
    // Whisper knows these from films; they count only where somebody does speak.
    const film = [word(0, 500, 'Altyazı'), word(500, 900, 'M.K.')];
    assert.deepEqual(made(film, () => false), []);
    assert.deepEqual(made(film, () => true), ['Altyazı M.K.']);
    // One word over and over.
    assert.deepEqual(made(Array.from({ length: 30 }, (_, i) => word(i * 100, i * 100 + 100, 'evet'))).join(' ').split(' ').length <= 3, true);
  });
});

describe('the model', () => {
  const data = Buffer.from(Array.from({ length: 300_000 }, (_, i) => (i * 7919) % 251));
  const model = (port, over = {}) => ({ name: 'kucuk.bin', size: data.length, sha256: createHash('sha256').update(data).digest('hex'), from: `http://127.0.0.1:${port}/kucuk.bin`, ...over });
  // breaks: after how many bytes the line goes dead, for one request after the other.
  const serve = async (breaks, fn) => {
    const asked = [];
    const server = createServer((req, res) => {
      const from = Number(/bytes=(\d+)-/.exec(req.headers.range ?? '')?.[1] ?? 0);
      asked.push(from);
      res.writeHead(from ? 206 : 200, { 'content-length': data.length - from, ...(from ? { 'content-range': `bytes ${from}-${data.length - 1}/${data.length}` } : {}) });
      const end = breaks[asked.length - 1];
      if (end) res.write(data.subarray(from, end), () => setTimeout(() => res.destroy(), 50)); else res.end(data.subarray(from));
    });
    await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
    try { await fn(server.address().port, asked); } finally { server.closeAllConnections(); server.close(); }
  };

  test('comes once, goes on where the line broke, and is checked', () => serve([100_000], async (port, asked) => {
    const file = join(dir, 'a', 'kucuk.bin');
    const told = [];
    await assert.rejects(fetchModel({ model: model(port), file }), /broke off/);
    assert.equal(existsSync(file), false);
    await fetchModel({ model: model(port), file, tell: (share) => told.push(share) });
    assert.deepEqual(readFileSync(file), data);
    assert.ok(asked[0] === 0 && asked[1] > 0, JSON.stringify(asked));
    assert.equal(told.at(-1), 1);
    assert.ok(told.every((x, i) => !i || x >= told[i - 1]));
    await fetchModel({ model: model(port), file });
    assert.equal(asked.length, 2);
  }));

  test('something else under its name is not kept; a stop leaves what came', () => serve([0, 0, 100_000], async (port) => {
    const file = join(dir, 'b', 'kucuk.bin');
    await assert.rejects(fetchModel({ model: model(port, { sha256: '0'.repeat(64) }), file }), /not what it should be/);
    assert.deepEqual([existsSync(file), existsSync(`${file}.part`)], [false, false]);
    await assert.rejects(fetchModel({ model: model(port, { size: 5 }), file }), /not what it should be/);
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 30);
    await assert.rejects(fetchModel({ model: model(port), file, signal: stop.signal }));
    assert.equal(existsSync(file), false);
  }));
});

describe('words that were heard wrong', () => {
  const words = (text) => text.split(' ').map((w, i) => ({ a: i, b: i + 0.8, text: w }));
  const right = (text, ...pairs) => putRight(words(text), pairs).map((w) => w.text).join(' ');

  test('are put right wherever they stand, with their signs and what hangs on them', () => {
    assert.equal(right("Biz Norvan'da çalışıyoruz, norvan. Norvan’ın yeri", ['norvan', 'Morvan']), "Biz Morvan'da çalışıyoruz, Morvan. Morvan’ın yeri");
    assert.equal(right('Norvanlar geldi', ['norvan', 'Morvan']), 'Norvanlar geldi');
    assert.equal(right('(Nor van) burada. İyi ISI', ['nor van', 'Morvan'], ['ısı', 'ışığı']), '(Morvan) burada. İyi ışığı');
    assert.equal(right('Burası Morvan aşe.', ['morvan aşe', 'Morvan A.Ş.']), 'Burası Morvan A.Ş.');
    assert.equal(right('Geldik eee. Sonra eee, gittik', ['eee', '']), 'Geldik. Sonra gittik');
    // One after the other: the second sees what the first wrote.
    assert.equal(right('norvan', ['norvan', 'Morvon'], ['morvon', 'Morvan']), 'Morvan');
  });

  test('share the time of those they replace', () => {
    assert.deepEqual(putRight(words('bir ikiuc dort'), [['ikiuc', 'iki üç']]).map((w) => [w.a, w.text, w.b]), [[0, 'bir', 0.8], [1, 'iki', 1.48], [1.48, 'üç', 1.8], [2, 'dort', 2.8]].map(([a, t, b]) => [a, t, b]));
  });
});

describe('a recording is written down', { concurrency: 1 }, () => {
  const film = join(dir, 'anlatim.mov');
  const make = (x) => {
    const s = new Int16Array(2 * x.length);
    x.forEach((v, i) => { s[2 * i] = s[2 * i + 1] = Math.round(v * 32767); });
    writeFileSync(join(dir, 'ses.pcm'), Buffer.from(s.buffer));
    ff(['-f', 'lavfi', '-i', `color=0x707070:s=320x180:r=25:d=${x.length / RATE}`, '-f', 's16le', '-ar', String(RATE), '-ac', '2', '-i', join(dir, 'ses.pcm'), '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'pcm_s16le', '-shortest', '-y', film]);
  };
  let calls = 0;
  // Stands in for the model: a word a second.
  const hear = async ({ windows, sound, language }) => {
    calls++;
    assert.equal(statSync(sound).size, windows.length * 30 * 16_000 * 2);
    return windows.flatMap((parts, w) => parts.flatMap(({ a, b, at }) => Array.from({ length: Math.floor(b - a) }, (_, i) => ({ start: w * 30_000 + (at + i) * 1000 + 100, end: w * 30_000 + (at + i) * 1000 + 700, text: `s${Math.round(a + i)}`, language: language || 'tr' }))));
  };

  test('its words are there for captions, until the file is another one', async () => {
    make(speech(40));
    const home = tempDir();
    await ingestFile(home, film);
    await edit(home, 'add anlatim 0-40');
    await assert.rejects(edit(home, 'captions'), /kurgu listen anlatim/);
    const told = await listen(await readProject(home), 'anlatim', { hear });
    assert.match(told.lines[0], /^anlatim: \d+ words? in \d+ lines?, Turkish$/);
    await edit(home, 'captions');
    const p = await readProject(home);
    const captions = captionsOf(p);
    assert.ok(captions.length >= 4, JSON.stringify([captions, told]));
    assert.match(captions[0].text, /^s0 s1/);
    // Known already: the model is not asked again, unless that is wanted or the language is another one.
    await listen(p, 'anlatim', { hear });
    assert.equal(calls, 1);
    await listen(p, 'anlatim', { hear, language: 'en' });
    await listen(p, 'anlatim', { hear, fresh: true });
    assert.equal(calls, 3);
    // What it heard wrong is put right, for the captions and the list, and can be taken back.
    const { lines } = await edit(home, 'say "s3 s4" "Morvan"');
    assert.match(lines.join('\n'), /once "Morvan" in the place of "s3 s4"/);
    assert.match(captionsOf(await readProject(home))[0].text, /^s0 s1 s2 Morvan/);
    await assert.rejects(edit(home, 'say "s3 s4" "Morvan A.S."; say yok "var"'), /nobody says "yok"/);
    assert.match(readFileSync(join(home, 'kurgu.json'), 'utf8'), /"said": \[\["s3 s4","Morvan"\]\]/);
    await edit(home, 'say "s3 s4" "Morvan AS"');
    assert.match(captionsOf(await readProject(home))[0].text, /^s0 s1 s2 Morvan AS/);
    await edit(home, 'say "s3 s4" off');
    assert.match(captionsOf(await readProject(home))[0].text, /^s0 s1 s2 s3 s4/);
    // A file with words beside the recording counts more: somebody wrote it.
    const { file } = p.sources.anlatim.path ? { file: film.replace('.mov', '.srt') } : {};
    writeFileSync(file, '1\n00:00:01,000 --> 00:00:03,000\nElle yazildi\n');
    assert.match(captionsOf(await readProject(home))[0].text, /Elle/);
    rmSync(file);
    utimesSync(film, new Date(), new Date(Date.now() - 5000));
    assert.equal(captionsOf(await readProject(home)).length, 0);
  });

  test('without the model it says what is needed; only the user can have it fetched', async () => {
    const home = tempDir();
    make(speech(6));
    await ingestFile(home, film);
    const [was, here] = [process.env.KURGU_MODEL, process.cwd()];
    process.env.KURGU_MODEL = join(dir, 'yok.bin');
    try {
      const { code, lines } = await runHere(['-C', home, 'listen', 'anlatim']);
      assert.equal(code, 1);
      assert.match(lines.join('\n'), /yok\.bin/);
    } finally { process.chdir(here); if (was === undefined) delete process.env.KURGU_MODEL; else process.env.KURGU_MODEL = was; }
    assert.throws(() => permit(['listen', '--fetch'], home), /only the user/);
    assert.equal(permit(['listen', 'anlatim'], home).lane, 'ear');
    assert.match(modelFile({ KURGU_HOME: home }), /ggml-large-v3-turbo-q5_0\.bin$/);
  });

  test('many short recordings are listened to together, and each gets its own words', async () => {
    const home = tempDir();
    for (const [name, words] of [['bir', 4], ['iki', 6], ['uc', 3]]) {
      make(speech(words));
      copyFileSync(film, join(home, `${name}.mov`));
      await ingestFile(home, join(home, `${name}.mov`));
    }
    calls = 0;
    const asked = [];
    const p = await readProject(home);
    const shares = [];
    const heard = async (x) => { asked.push(x.windows.length); x.tell(1); return x.windows.flatMap((parts, w) => parts.map(({ id, at }) => ({ start: (w * 30 + at) * 1000 + 100, end: (w * 30 + at) * 1000 + 600, text: id, language: 'tr' }))); };
    const { lines } = await listen(p, ['bir', 'iki', 'uc'], { hear: heard, tell: (s) => shares.push(s) });
    assert.deepEqual([asked, shares.at(-1)], [[1], 1]);
    assert.deepEqual(lines.map((l) => l.replace(/\d+ words? in \d+ lines?/, 'n')), ['bir: n, Turkish', 'iki: n, Turkish', 'uc: n, Turkish']);
    for (const id of ['bir', 'iki', 'uc']) assert.deepEqual([...new Set(JSON.parse(readFileSync(p.at('src', id, 'listened.json'), 'utf8')).segments.flatMap((s) => s.words.map((x) => x.word)))], [id]);
    // Known ones are not listened to again beside a new one, and one that cannot be is told before anything begins.
    await listen(p, ['bir', 'iki'], { hear: heard });
    await assert.rejects(listen(p, ['uc', 'yok'], { hear: heard, fresh: true }), /no source "yok"/);
    assert.equal(asked.length, 1);
  });

  test('what is done stays when a later part fails', async () => {
    const home = tempDir();
    make(speech(15));
    for (const name of ['uzun', 'uzun2']) { ff(['-stream_loop', '9', '-i', film, '-c', 'copy', join(home, `${name}.mov`)]); await ingestFile(home, join(home, `${name}.mov`)); }
    let n = 0;
    const p = await readProject(home);
    await assert.rejects(listen(p, ['uzun', 'uzun2'], { hear: async () => { if (n++) throw new Error('kesildi'); return [{ start: 100, end: 500, text: 'evet', language: 'tr' }]; } }), /kesildi/);
    assert.deepEqual(['uzun', 'uzun2'].map((id) => existsSync(p.at('src', id, 'listened.json'))), [true, false]);
  });

  test('what has no sound, and what is not there', async () => {
    const home = tempDir(['sessiz.mp4']);
    await ingestFile(home, join(home, 'sessiz.mp4'));
    const p = await readProject(home);
    await assert.rejects(listen(p, 'sessiz', { hear }), /has no sound/);
    await assert.rejects(listen(p, 'baska', { hear }), /no source "baska"/);
  });
});
