import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { COMMANDS, HELP, parseCommand } from '../src/cli.mjs';
import { aboutOperation } from '../src/help.mjs';
import { OPERATIONS, parseOps } from '../src/ops.mjs';
import { film } from './camera.mjs';
import { ff, frameIds, media, probeJson, tempDir } from './helpers.mjs';

const ROOT = join(import.meta.dirname, '..');
const BIN = join(ROOT, 'bin', 'kurgu.mjs');

function cli(dir, args, { input, env } = {}) {
  return new Promise((done) => {
    const c = spawn(process.execPath, [BIN, ...args], { cwd: dir, env: { ...process.env, ...env } });
    let [out, err] = ['', ''];
    c.stdout.on('data', (d) => { out += d; });
    c.stderr.on('data', (d) => { err += d; });
    c.on('close', (code) => done({ code, out: out.replace(/\r/g, ''), err: err.replace(/\r/g, '') }));
    c.stdin.end(input);
  });
}
async function ok(dir, ...args) {
  const r = await cli(dir, args);
  assert.equal(r.code, 0, `kurgu ${args.join(' ')}\n${r.err}${r.out}`);
  assert.equal(r.err, '');
  return r.out;
}
async function bad(dir, args, re, opts) {
  const r = await cli(dir, args, opts);
  assert.equal(r.code, 1, `kurgu ${args.join(' ')} should fail\n${r.out}`);
  assert.match(r.err, /^error: [^\n]+\n$/);
  assert.match(r.err, re);
  assert.equal(r.out, '');
}
const firstLine = (s) => s.split('\n')[0];

describe('command line', { concurrency: 3 }, () => {
  test('a whole edit from the command line', async () => {
    const dir = tempDir(['say.mp4', 'muzik.mp3']);
    const read = await ok(dir, 'ingest', 'say.mp4', 'muzik.mp3');
    assert.match(read, /^say {2}6\.00s {2}640x360@30/m);
    assert.match(read, /3 silences, 3\.0\ds/);
    assert.match(read, /^muzik {2}8\.0\ds {2}sound only/m);
    assert.match(read, /^canvas 640x360@30 cover, taken from say; to change it: kurgu do "canvas 9:16 fps=30"$/m);
    assert.match(await ok(dir, 'ingest', 'say.mp4'), /^canvas 640x360@30 cover$/m);
    assert.match(await ok(dir, 'sources'), /say.*640x360.*say\.mp4\nmuzik.*muzik\.mp3/);
    assert.match(await ok(dir, 'info', 'say'), /silences \(3, 3\.0\ds\): 1\.0\d-2\.0\d/);

    const edited = await ok(dir, 'do', "add say 0-1 2-3; vol c2 -3; text 'Merhaba dünya' 0.5-1.5 pos=top; music muzik vol=-20 duck=6");
    assert.match(edited, /^added c1\.\.c2 from say at 0\.00$/m);
    assert.match(edited, /\| v1 \| 2\.00s \| 2 clips \| 640x360@30 cover/);
    assert.match(edited, /^c2 {2}1\.00-2\.00 {2}say 2\.00-3\.00 {2}vol=-3$/m);
    assert.match(edited, /^t1 {2}0\.50-1\.50 {2}"Merhaba dünya" +top$/m);
    assert.match(edited, /^m1 {2}0\.00-2\.00 {2}muzik 0\.00-2\.00 {2}vol=-20 duck=6$/m);

    const [picture, about] = (await ok(dir, 'look')).split('\n');
    assert.ok(existsSync(picture), picture);
    assert.match(about, /~\d+ tokens \| 16 frames of the timeline/);
    assert.match(await ok(dir, 'look', 'say', '2.5'), /960x566 .*say at 2\.50/);
    assert.ok(existsSync(firstLine(await ok(dir, 'look', '0-2', '--strip'))));
    assert.match(await ok(dir, 'clip', '0-1.5'), /_0\.00-1\.50_360\.mp4\n640x360 1\.50s/);
    assert.match(await ok(dir, 'check'), /^1 cut, no warnings\nnote: c1 is dark at 0\.00-0\.30 .*\nnote: music m1 plays about \d\d dB under .*while they speak.*\n.*check\.jpg\n/);

    const preview = (await ok(dir, 'render')).split('\n');
    assert.equal(basename(preview[0]), 'preview.mp4');
    assert.match(preview[1], /^2\.00s 960x540 \| 4 pieces, (all ready|\d made now) \| \d+\.\ds$/);
    assert.match(await ok(dir, 'render'), /already up to date/);
    assert.match(await ok(dir, 'undo'), /^v1 -> v0\n/);
    assert.match(await ok(dir, 'redo'), /^v0 -> v1\n[\s\S]*c1 /);
    assert.match(await ok(dir, 'log'), /^\* v1 {2}\d{4}-\d\d-\d\d \d\d:\d\d {2}add say 0-1 2-3; vol/m);

    const final = (await ok(dir, 'render', '--final', '--out', 'çıktı/son.mp4')).split('\n');
    assert.equal(final[0], join(dir, 'çıktı', 'son.mp4'));
    assert.match(final[1], /^2\.00s 640x360@30 \| [\d.]+ MB \| (qsv|x264) \| 4 pieces, 4 made now \| sound -?[\d.]+ -> -1[345](\.\d+)? LUFS/);
    assert.equal(frameIds(final[0]).length, 60);
  });

  const talk = (...rows) => rows.map(([a, b, text], i) => `${i + 1}\n00:00:0${a},000 --> 00:00:0${b},000\n${text}\n`).join('\n');

  test('what was filmed, told and shown: shots, the best of it, its light, its sound, a grid over it', async () => {
    const dir = tempDir(['say.mp4']);
    film(join(dir, 'gezi.mp4'), [{ seed: 1, seconds: 3 }, { seed: 2, seconds: 2, soft: () => 3 }, { seed: 3, seconds: 3 }]);
    await ok(dir, 'ingest', 'gezi.mp4', 'say.mp4');
    assert.match(await ok(dir, 'shots', 'gezi'), /^gezi 8\.00s, 3 shots, no sound\n +# +from-to .*\n +1 +0\.00-3\.00 .*\n[\s\S]*blurred\n[\s\S]*_shots\.jpg\n\d+x\d+ .*shot\n$/);
    assert.match(await ok(dir, 'shots', 'gezi', '3-8'), /^gezi 3\.00-8\.00, 2 shots/);
    const both = await ok(dir, 'shots');
    assert.match(both, /^gezi 8\.00s/m);
    assert.match(both, /^say 6\.00s/m);

    const [, ops] = /^kurgu do "(add gezi [^"]+)"$/m.exec(await ok(dir, 'best', 'gezi', '4')) ?? [];
    assert.match(await ok(dir, 'do', ops), /^added c1.* from gezi at 0\.00$/m);
    // The length, the part and the names can stand in any order; only a length has to be there.
    assert.match(await ok(dir, 'best', '2', 'gezi', '5-8', '--each', '1'), /^the best 2\.00s of gezi \(3\.00s\), in /);
    await bad(dir, ['best', 'gezi'], /how many seconds.*kurgu best gezi 20/);
    await bad(dir, ['best', 'gezi', '4', '8'], /one length.*"4".*"8"/);
    await bad(dir, ['shots', 'gezi', '4'], /range.*kurgu shots gezi 4-/);
    await bad(dir, ['shots', 'gezi', '1-2', '4-5'], /one range/);
    await bad(dir, ['shots', 'yok'], /"yok"/);

    assert.match(await ok(dir, 'measure'), /^ *clip +light .*\n *c1 /);
    assert.match(await ok(dir, 'measure', 'say'), /^ *source +light .*\n *say /);
    assert.match(await ok(dir, 'look', 'say', '--sound'), /_sound\.jpg\n.*from 60 Hz/);
    assert.match(await ok(dir, 'look', 'say', '2', '--grid'), /_grid\.jpg\n.*every 10%/);
  });

  test('looking back: where a view is seen, what was filmed twice, what a step changed, what stands out', async () => {
    const dir = tempDir();
    film(join(dir, 'gezi.mp4'), [{ seed: 1 }, { seed: 2 }]);
    film(join(dir, 'tekrar.mp4'), [{ seed: 2, way: () => [2, 1] }]);
    ff(['-ss', '2.5', '-i', join(dir, 'gezi.mp4'), '-frames:v', '1', join(dir, 'ekran.png')]);
    await ok(dir, 'ingest', 'gezi.mp4', 'tekrar.mp4', 'ekran.png');
    assert.match(await ok(dir, 'find', 'ekran'), /^ekran, looked for in 2 files\n.*\n +1 +gezi +2\.00-4\.00 .*\n +2 +tekrar .*\n.*_found\.jpg\n/);
    assert.match(await ok(dir, 'find', 'ekran', 'in', 'tekrar'), /^ekran, looked for in tekrar\n/);
    assert.match(await ok(dir, 'find', 'gezi', '2.5', 'in', 'tekrar'), /^gezi at 2\.50, looked for in tekrar\n/);
    await bad(dir, ['find'], /say what to look for/);
    await bad(dir, ['find', 'ekran', 'tekrar'], /comes after "in": kurgu find ekran in tekrar/);
    await bad(dir, ['find', 'ekran', 'in'], /say where to look after "in"/);

    assert.match(await ok(dir, 'repeats'), /^1 view was filmed more than once, .*\n[\s\S]*_repeats\.jpg\n/);
    await bad(dir, ['repeats', 'tl'], /the timeline is empty/);
    await bad(dir, ['compare'], /nothing has been edited yet/);
    await bad(dir, ['review'], /the timeline is empty/);

    await ok(dir, 'do', 'add gezi 0-1.8; add tekrar 0-1.5');
    await ok(dir, 'do', 'fit c2 zoom=1.3');
    assert.match(await ok(dir, 'find', '2.5'), /^the timeline at 2\.50, c2 with tekrar 0\.70, looked for in 3 files; it lies in tekrar 0\.00-2\.00\n/);
    assert.equal(await ok(dir, 'repeats', 'tl'), 'nothing is shown or said twice on the timeline\n');
    assert.match(await ok(dir, 'compare'), /^v1 -> v2 .*\nv2 did: fit c2 zoom=1\.3\nc2 {2}\+zoom=1\.3\n.*_compare-v1\.jpg\n/);
    assert.match(await ok(dir, 'compare', '0', '1'), /^v0 -> v1 /);
    await bad(dir, ['compare', '9'], /there is no v9/);
    assert.match(await ok(dir, 'review', '--w', '600'), /^3\.30s, 2 shots of 1\.50 to 1\.80s: .*\n[\s\S]*no sound at all[\s\S]*_review\.jpg\n\d+x\d+ .*the whole video in 24 frames/);
    await bad(dir, ['review', 'gezi'], /review/);
  });

  test('from a first draft to what goes along with the video: kept cuts, other shapes, a cover, subtitles', async () => {
    const dir = tempDir();
    film(join(dir, 'bir.mp4'), [{ seed: 1, seconds: 3 }]);
    film(join(dir, 'iki.mp4'), [{ seed: 3, seconds: 3 }]);
    await ok(dir, 'ingest', 'bir.mp4', 'iki.mp4');
    await bad(dir, ['frame', '1'], /timeline is empty/);
    await bad(dir, ['draft'], /how many seconds|usage/);
    const made = await ok(dir, 'draft', 'all', '4', '--title', 'Bir gün', '--canvas', '16:9');
    assert.match(made, /^a first draft of \d\.\d\ds out of 2 files, in \d clips/);
    assert.match(made, /^t1 {2}0\.00-1\.30 {2}"Bir gün"/m);

    assert.match(await ok(dir, 'keep'), /^no cut is kept yet/);
    assert.match(await ok(dir, 'keep', 'ilk', 'hali'), /^kept "ilk hali": 4\.\d\ds, \d clips, 1920x1080/);
    await ok(dir, 'do', "rm c2; note 0.5 'burası\\nuzun'");
    assert.match(await ok(dir, 'show'), /^n1 {2}0\.50 {2}note "burası\\nuzun"$/m);
    assert.match(await ok(dir, 'open', 'ilk hali'), /^opened "ilk hali"; .*\n(?:.*\n)*c2 /);
    await bad(dir, ['open', 'yok'], /no cut "yok" \(kept: ilk hali\)/);
    await bad(dir, ['keep', '--off'], /usage: kurgu keep/);

    assert.match(await ok(dir, 'check', '--for', 'instagram'), /^instagram: 1 thing\nthe picture is 16:9 .*canvas 9:16\n$/);
    await bad(dir, ['check', '0-1', '--for', 'tiktok'], /whole video/);
    const [tall] = (await ok(dir, 'look', 'tl', '--as', '9:16')).split('\n').filter((l) => /\.jpg$/.test(l));
    assert.match(basename(tall), /_9x16/);
    await bad(dir, ['look', 'bir', '--as', '9:16'], /goes with the timeline/);
    await bad(dir, ['look', 'tl', '--as', '9:16,1:1', '--out', 'x.jpg'], /leave out --out/);
    await bad(dir, ['draft', '3', '--canvas', '9:16,1:1'], /--canvas takes one shape/);
    await bad(dir, ['render', '--as', '9:16'], /--final/);
    const cover = await ok(dir, 'frame', '1', '--out', 'kapak.png');
    assert.equal(basename(firstLine(cover)), 'kapak.png');
    assert.match(cover, /^1920x1080 \| 1\.00 of the timeline/m);
    assert.match(await ok(dir, 'frame', 'best'), /^\d moments? for a cover, the best first: /);
    await bad(dir, ['frame', 'best', '--out', 'x.jpg'], /only shows/);
    const gif = firstLine(await ok(dir, 'export', 'gif', '0-1', '--w', '160'));
    assert.deepEqual([basename(dirname(gif)), /\.gif$/.test(gif), existsSync(gif)], ['Bitenler', true, true]);
    await bad(dir, ['export', 'mov'], /export makes srt, vtt, chapters, mp3, wav or gif/);
    assert.match(await ok(dir, 'show', '--json'), /"clips"/);
  });

  test('one command makes the video in several shapes', async () => {
    const dir = tempDir(['say.mp4']);
    await ok(dir, 'ingest', 'say.mp4');
    await ok(dir, 'do', 'add say 0-1; canvas 640x360');
    const files = (await ok(dir, 'render', '--final', '--as', '9:16,1:1')).split('\n').filter((l) => /\.mp4$/.test(l));
    assert.deepEqual(files.map((f) => /_(\w+)\.mp4$/.exec(f)[1]), ['9x16', '1x1']);
    for (const [f, w, h] of [[files[0], 1080, 1920], [files[1], 1080, 1080]]) { const v = probeJson(f, '-show_streams').streams.find((s) => s.codec_type === 'video'); assert.deepEqual([v.width, v.height], [w, h]); }
    assert.match(await ok(dir, 'show'), /640x360@30/);
  });

  test('subtitles beside a video are read, printed, followed on the timeline and written anew', async () => {
    const dir = tempDir(['say.mp4', 'sessiz.mp4']);
    writeFileSync(join(dir, 'say.srt'), talk([0, 1, 'Merhaba dünya.'], [2, 3, "Bugün Ankara'dayız."], [4, 5, 'Hoşça kalın.']));
    assert.match(await ok(dir, 'ingest', 'say.mp4', 'sessiz.mp4'), /^ {2}words: say\.srt, 6 in 3 lines; kurgu words say prints them$/m);
    assert.match(await ok(dir, 'info', 'say'), /^words: say\.srt, 6 in 3 lines; kurgu words say prints them$/m);
    assert.equal(await ok(dir, 'words', 'say'), "say.srt: the lines have times, those of single words are guessed\n0.00-1.00  Merhaba dünya.\n2.00-3.00  Bugün Ankara'dayız.\n4.00-5.00  Hoşça kalın.\n");
    assert.equal(await ok(dir, 'words', 'say', '2.5-5'), "say.srt: the lines have times, those of single words are guessed\n2.00-3.00  Bugün Ankara'dayız.\n4.00-5.00  Hoşça kalın.\n");
    assert.match(await ok(dir, 'words', 'say', '2-3', '--each'), /^2\.00 Bugün 2\.\d\d Ankara'dayız\. 3\.00$/m);
    await bad(dir, ['words'], /the timeline is empty/);
    await bad(dir, ['words', 'sessiz'], /"sessiz" has no sound/);

    const edited = await ok(dir, 'do', 'add say 2-5 0-1; captions size=40');
    assert.match(edited, /^captions: 3 at the bottom, the words of say$/m);
    assert.match(edited, /^captions {2}3 at the bottom, size=40$/m);
    assert.equal(await ok(dir, 'words'), "c1  0.00-1.00  Bugün Ankara'dayız.\nc1  2.00-3.00  Hoşça kalın.\nc2  3.00-4.00  Merhaba dünya.\n");
    assert.equal(await ok(dir, 'words', '2-3.5'), 'c1  2.00-3.00  Hoşça kalın.\nc2  3.00-4.00  Merhaba dünya.\n');
    assert.equal(JSON.parse(await ok(dir, 'show', '--json')).captions.size, 40);

    const [file, about] = (await ok(dir, 'words', '--out', 'altyazı.srt')).split('\n');
    assert.equal(file, join(dir, 'altyazı.srt'));
    assert.equal(about, '3 captions with the times of the finished video');
    assert.match(readFileSync(file, 'utf8'), /^1\n00:00:00,000 --> 00:00:01,400\nBugün Ankara'dayız\.\n\n2\n00:00:02,000 --> /);
    assert.match(await ok(dir, 'words', '--out', 'x.vtt'), /x\.vtt/);
    for (const [args, why] of [[['--out', 'say.vtt'], /would be taken for the words of "say"/], [['--out', 'x.txt'], /must end in \.srt or \.vtt/], [['say', '--out', 'y.srt'], /whole video/]]) await bad(dir, ['words', ...args], why);
    await ok(dir, 'do', 'captions off');
    assert.doesNotMatch(await ok(dir, 'show'), /captions/);
  });

  test('words from a file of another name stay with the source they were given to', async () => {
    const dir = tempDir(['say.mp4', 'duragan.mp4']);
    writeFileSync(join(dir, 'metin.srt'), talk([0, 1, 'Merhaba.']));
    writeFileSync(join(dir, 'boş.srt'), 'Merhaba');
    await bad(dir, ['ingest', 'metin.srt'], /no project/);
    // Whatever their order, a video is read in before its words.
    assert.match(await ok(dir, 'ingest', 'metin.srt', 'say.mp4'), /^say +6\.00s [^]*^say {2}words: metin\.srt/m);
    assert.equal(await ok(dir, 'ingest', 'metin.srt'), 'say  words: metin.srt, 1 in 1 line; kurgu words say prints them\ncanvas 640x360@30 cover\n');
    await ok(dir, 'ingest', 'duragan.mp4');
    await bad(dir, ['ingest', 'metin.srt'], /whose words are these\? kurgu ingest "metin\.srt" --id <say \| duragan>/);
    await bad(dir, ['ingest', 'metin.srt', '--id', 'yok'], /no source "yok"/);
    await bad(dir, ['ingest', 'boş.srt', '--id', 'say'], /boş\.srt: there is no text with times/);
    assert.match(await ok(dir, 'ingest', 'say.mp4'), /^ {2}words: metin\.srt, 1 in 1 line/m);
    writeFileSync(join(dir, 'duragan.srt'), 'Merhaba');
    assert.match(await ok(dir, 'ingest', 'duragan.mp4'), /^ {2}note: duragan\.srt: there is no text with times/m);
  });

  test('dark stretches are told when reading in and when they are used', async () => {
    const dir = tempDir(['karanlik.mp4']);
    assert.match(await ok(dir, 'ingest', 'karanlik.mp4'), /^ {2}dark: 0\.00-1\.00 3\.00-4\.00$/m);
    assert.match(await ok(dir, 'info', 'karanlik'), /^dark: 0\.00-1\.00 3\.00-4\.00$/m);
    await ok(dir, 'do', 'add karanlik 1-2 2.5-3.2');
    assert.match(await ok(dir, 'check'), /^note: c2 is dark at 1\.50-1\.70 of the timeline$/m);
  });

  test('operations come from a file in any encoding, or from standard input', async () => {
    const dir = tempDir(['sessiz.mp4']);
    await ok(dir, 'ingest', 'sessiz.mp4');
    const ops = "add sessiz 0-2 # not a comment here\n";
    const text = "# başlık\nadd sessiz 0-2\r\ntext 'Şu \"alıntı\" ve %100' 0-1\n";
    writeFileSync(join(dir, 'a.txt'), text);
    writeFileSync(join(dir, 'b.txt'), `\ufeff${text}`);
    writeFileSync(join(dir, 'c.txt'), Buffer.from(`\ufeff${text}`, 'utf16le'));
    for (const f of ['a.txt', 'b.txt', 'c.txt']) assert.match(await ok(dir, 'do', '-f', f), /"Şu \\?"alıntı\\?" ve %100"/, f);
    const piped = await cli(dir, ['do', '-'], { input: text });
    assert.match(piped.out, /\| v4 \| 8\.00s \| 4 clips/);
    await bad(dir, ['do', '-'], /unexpected|unknown|bad/, { input: ops });
    await bad(dir, ['do', '-f', 'yok.txt'], /no such file: yok\.txt/);
  });

  test('mistakes are one line that says what to do', async () => {
    const dir = tempDir(['sessiz.mp4']);
    await bad(dir, ['show'], /no project in .*kurgu ingest/);
    await ok(dir, 'ingest', 'sessiz.mp4');
    await bad(dir, ['renderr'], /unknown command "renderr".*render/);
    // An operation written as if it were a command.
    await bad(dir, ['setover', 'o1', 'at=2'], /"setover" is an operation.*kurgu do "setover o1 at=2"/);
    await bad(dir, ['look', '--dens'], /look has no option --dens.*--dense/);
    await bad(dir, ['look', 'sessiz', '-n'], /-n needs a value/);
    await bad(dir, ['look', 'sessiz', '-n', 'on'], /-n must be a whole number from 1 to 48/);
    await bad(dir, ['look', 'sessiz', '1', '2'], /one time or range.*1-2/);
    await bad(dir, ['do'], /usage: kurgu do/);
    await bad(dir, ['do', 'add', 'sessiz', '0-1'], /quote the operations.*double quotes outside.*kurgu do "text 'Merhaba' 0-3"/);
    await bad(dir, ['do', 'add sessiz 0-1; rm c9'], /op 2 "rm c9": no clip "c9"/);
    await bad(dir, ['clip', 'sessiz'], /clip needs a range/);
    await bad(dir, ['render'], /timeline is empty/);
    await ok(dir, 'do', 'add sessiz 0-1');
    await bad(dir, ['render', '--out', 'x.mp4'], /--out needs --final/);
    await bad(dir, ['undo', '0'], /whole number/);
    await bad(dir, ['ingest', 'yok.mp4'], /no such file: yok\.mp4/);
    await bad(dir, ['ingest'], /usage: kurgu ingest/);
    await bad(dir, ['new'], /already a project/);
    assert.match(await ok(dir, 'show'), /v1 /);
  });

  test('words that would come out garbled are refused', async () => {
    const dir = tempDir(['sessiz.mp4']);
    await ok(dir, 'ingest', 'sessiz.mp4');
    await ok(dir, 'do', 'add sessiz 0-2');
    writeFileSync(join(dir, 'ansi.txt'), Buffer.from("text '\xddlk ba\xfel\xfdk' 0-1", 'latin1'));
    await bad(dir, ['do', '-f', 'ansi.txt'], /ansi\.txt is not UTF-8.*-Encoding utf8/);
    await bad(dir, ['do', "text 'Smiths' evi' 0-2"], /a quote inside the words needs a backslash: \\'/);
    assert.match(await ok(dir, 'do', "text 'Smiths\\' evi' 0-2"), /"Smiths' evi"/);
    assert.match(await ok(dir, 'do', 'mute all'), /^muted all clips$/m);
  });

  test('a project name with characters that files cannot have still gives a final', async () => {
    const dir = tempDir(['sessiz.mp4']);
    await ok(dir, 'new', '--name', 'Tatil: Ankara / 2026?', '--size', '640x360');
    await ok(dir, 'ingest', 'sessiz.mp4');
    await ok(dir, 'do', 'add sessiz 0-0.5');
    const out = await ok(dir, 'render', '--final', '--encoder', 'x264');
    const file = out.split(/\r?\n/)[0];
    assert.ok(existsSync(file), file);
    assert.match(basename(file), /^Tatil.*Ankara.*2026.*_final\.mp4$/);
  });

  test('one unreadable file does not stop the others', async () => {
    const dir = tempDir(['sessiz.mp4']);
    mkdirSync(join(dir, 'çekimler'));
    writeFileSync(join(dir, 'çekimler', 'a bozuk.mp4'), 'video değil');
    ff(['-i', media('sessiz.mp4'), '-c', 'copy', '-t', '1', join(dir, 'çekimler', 'b.mp4')]);
    const r = await cli(dir, ['ingest', 'çekimler']);
    assert.equal(r.code, 1);
    assert.match(r.out, /^b {2}/m);
    assert.match(r.err, /^error: cannot read a bozuk\.mp4: [^\n]+\n$/);
  });

  test('the project is found from a subfolder or with -C', async () => {
    const dir = tempDir(['sessiz.mp4']);
    assert.match(await ok(dir, 'new', '--size', '9:16', '--fps', '25', '--name', 'tanıtım'), /tanıtım \| v0 \| 0\.00s \| 0 clips \| 1080x1920@25 cover/);
    mkdirSync(join(dir, 'alt', 'klasör'), { recursive: true });
    await ok(join(dir, 'alt', 'klasör'), 'ingest', join(dir, 'sessiz.mp4'), '--id', 'ekran');
    await ok(ROOT, '-C', dir, 'do', 'add ekran 0-1');
    assert.match(await ok(join(dir, 'alt'), 'show'), /c1 {2}0\.00-1\.00 {2}ekran 0\.00-1\.00[\s\S]*sources: ekran 3\.00s 640x360/);
    assert.ok(!existsSync(join(dir, 'alt', '.kurgu')));
    await bad(ROOT, ['-C', join(dir, 'yok'), 'show'], /no such folder/);
  });

  test('reading in from a subfolder says which project it joins', async () => {
    const dir = tempDir(['sessiz.mp4']);
    const sub = join(dir, 'Düğün 2026');
    mkdirSync(sub);
    assert.doesNotMatch(await ok(dir, 'ingest', 'sessiz.mp4'), /note:/);
    assert.equal(firstLine(await ok(sub, 'ingest', '../sessiz.mp4')), `note: this joins the project in ${dir}; for a separate one here, run kurgu new first`);
    await ok(sub, 'new');
    assert.doesNotMatch(await ok(sub, 'ingest', '../sessiz.mp4'), /note:/);
  });

  test('finals are not read in with their folder, and each shape keeps its own', async () => {
    const dir = tempDir(['sessiz.mp4']);
    const final = async (...more) => relative(dir, firstLine(await ok(dir, 'render', '--final', ...more)));
    await ok(dir, 'ingest', '.');
    await ok(dir, 'do', 'add sessiz 0-0.3');
    const wide = await final();
    assert.equal(dirname(wide), 'Bitenler');
    // One that is wanted beside the recordings is left out by its name.
    assert.equal(await final('--out', 'burada.mp4'), 'burada.mp4');
    assert.match(await ok(dir, 'ingest', '.'), /^skipped burada.mp4: kurgu made it$/m);
    assert.match(await ok(dir, 'ingest', '*.mp4'), /^skipped /m);
    assert.equal((await ok(dir, 'sources')).trim().split('\n').length, 1);
    assert.equal(await final(), wide);

    await ok(dir, 'do', 'canvas 9:16');
    const tall = await final();
    assert.notEqual(tall, wide);
    assert.equal(await final(), tall);
    const { streams: [s] } = probeJson(join(dir, wide), '-select_streams', 'v', '-show_entries', 'stream=width,height');
    assert.deepEqual([s.width, s.height], [640, 360]);

    // Asked for by name it is a source like any other, and the next final gets a new name.
    await ok(dir, 'ingest', tall);
    assert.ok(![wide, tall].includes(await final()));
  });

  test('long timelines print only what changed; show and --json give the rest', async () => {
    const dir = tempDir(['sessiz.mp4']);
    await ok(dir, 'ingest', 'sessiz.mp4');
    const many = await ok(dir, 'do', `add sessiz ${Array.from({ length: 60 }, (_, i) => `${(i % 20) / 10}+0.2`).join(' ')}`);
    assert.ok(many.split('\n').length < 45, many);
    assert.match(many, /more clips/);
    const one = await ok(dir, 'do', 'vol c30 -6');
    const rows = one.split('\n').filter((l) => /^c\d/.test(l)).map((l) => l.split(' ')[0]);
    assert.deepEqual(rows, ['c29', 'c30', 'c31']);
    assert.equal((await ok(dir, 'show')).split('\n').filter((l) => /^c\d/.test(l)).length, 60);
    assert.deepEqual((await ok(dir, 'show', '2-2.5')).split('\n').filter((l) => /^c\d/.test(l)).map((l) => l.split(' ')[0]), ['c11', 'c12', 'c13']);
    const j = JSON.parse(await ok(dir, 'show', '--json'));
    assert.deepEqual([j.version, j.duration, j.clips.length], [2, 12, 60]);
    assert.deepEqual([j.clips[29].id, j.clips[29].start, j.clips[29].vol], ['c30', 5.8, -6]);
    assert.equal(j.sources.sessiz.dur, 3);
  });

  test('a shortened list says how to see all of it', async () => {
    const { formatInfo, formatIngest } = await import('../src/format.mjs');
    const spans = Array.from({ length: 20 }, (_, i) => [i, i + 0.5]);
    const meta = { dur: 40, kind: 'video', silences: spans, scenes: spans.map(([a]) => a), dark: spans, audio: { peak: -1, speech: -20, floor: -60, thr: -40 }, probe: { kind: 'video', vcodec: 'h264', acodec: 'aac' } };
    const source = { kind: 'video', w: 640, h: 360, fps: 30, dur: 40 };
    const p = { sources: { cekim: source }, state: { clips: [], overs: [], music: [] } };
    const text = formatInfo(p, 'cekim', meta, 'x.mp4').join('\n');
    assert.match(text, /^silences .* \.\.\. 6 more \(--silences lists all\)$/m);
    assert.match(text, /^scene changes .* \.\.\. 6 more \(--scenes lists all\)$/m);
    assert.match(text, /^dark: 0\.00-0\.50 .* 19\.00-19\.50$/m);
    assert.doesNotMatch(formatInfo(p, 'cekim', meta, 'x.mp4', { silences: true, scenes: true }).join('\n'), /more/);
    assert.match(formatIngest({ id: 'cekim', meta, ms: 1 }, source).join('\n'), /^ {2}dark: .* 6 more \(kurgu info cekim lists all\)\n.* 6 more \(kurgu info cekim --scenes lists all\)/m);
  });

  test('install-skill writes only where asked, with the path of this tool', async () => {
    const dir = tempDir();
    const env = { HOME: dir, USERPROFILE: dir, CLAUDE_CONFIG_DIR: '' };
    await bad(dir, ['install-skill'], /--claude.*--antigravity/, { env });
    const r = await cli(dir, ['install-skill', '--claude'], { env });
    const claude = join(dir, '.claude', 'skills', 'kurgu', 'SKILL.md');
    const antigravity = join(dir, '.gemini', 'config', 'skills', 'kurgu', 'SKILL.md');
    assert.equal(r.out, `${claude}\n`);
    assert.ok(!existsSync(join(dir, '.gemini')));
    const text = readFileSync(claude, 'utf8');
    assert.match(text, /^---\nname: kurgu\ndescription: \S[^\n]+\n---\n/);
    // Longer ones are cut off or refused, and what stands at the end tells when it is to be used.
    assert.ok(/^description: (.*)$/m.exec(text)[1].length <= 1024);
    assert.ok(text.includes(`node "${BIN}"`), 'the fallback command points here');
    assert.equal((await cli(dir, ['install-skill', '--claude', '--antigravity'], { env })).out, `${claude}\n${antigravity}\n`);

    // After an update the agents would go on reading the instructions of the version before.
    writeFileSync(claude, text.replace('## Rules', '## Old rules'));
    const { out } = await cli(dir, ['doctor'], { env });
    assert.match(out, /^info +skill for claude: .*SKILL\.md is from another version; renew it: kurgu install-skill --claude$/m);
    assert.match(out, /^info +skill for antigravity: .*SKILL\.md$/m);
  });

  test('doctor reports on this computer', async () => {
    const out = await ok(tempDir(), 'doctor');
    assert.match(out, /^ok +node \d+/m);
    assert.match(out, /^ok +ffmpeg \d/m);
    assert.match(out, /^ok +font .*\.ttf/m);
    assert.match(out, /encoder/);
  });
});

test('the change list begins with this version', async () => {
  const version = (await ok(ROOT, '--version')).trim();
  const [, newest] = /^## (\S+) \(\d{4}-\d\d-\d\d\)$/m.exec(readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8')) ?? [];
  assert.equal(newest, version);
});

test('starting up is quick', async () => {
  await cli(ROOT, ['help']);
  // The best of a few: what else this computer is doing just then says nothing about kurgu.
  let best = Infinity;
  for (let i = 0; i < 5 && best >= 1000; i++) {
    const t0 = performance.now();
    assert.match(await ok(ROOT, 'help'), /kurgu ingest/);
    best = Math.min(best, performance.now() - t0);
  }
  assert.ok(best < 1000, `${best} ms`);
});

test('help on one operation is about that one', async () => {
  const about = await ok(ROOT, 'help', 'color');
  assert.match(about, /^color <clip\|overlay\|all> \.\.\. auto$/m);
  assert.match(about, /highlights/);
  assert.doesNotMatch(about, /^(fit|photo|fade) </m);
  // A command and an operation of the same name.
  assert.match(await ok(ROOT, 'help', 'photo'), /^kurgu photo <[\s\S]*--longest[\s\S]*^photo <photo\|all>/m);
  for (const op of OPERATIONS) assert.match(aboutOperation(op), new RegExp(`^${op}\\b`), `no help for ${op}`);
  assert.match((await cli(ROOT, ['help', 'yok'])).err, /no help for "yok"/);
});

test('output marks are plain ASCII, so no shell garbles them', () => {
  for (const f of ['cli', 'format', 'timeline', 'ops', 'look', 'clip', 'check', 'render', 'edit', 'pieces', 'ingest', 'timeparse', 'view', 'project', 'hearing', 'framing', 'help', 'area', 'measure', 'save', 'palette', 'cube', 'shots', 'best', 'judge', 'sight', 'exposure', 'spectrum', 'faults', 'views', 'find', 'repeats', 'compare', 'review']) {
    const code = readFileSync(join(ROOT, 'src', `${f}.mjs`), 'utf8').split('\n').filter((l) => !/^\s*(\/\/|const QUOTES)/.test(l)).join('\n').replace(/\/\/ .*$/gm, '');
    assert.deepEqual([...new Set(code.match(/[→·…–—×]/gu) ?? [])], [], `${f}.mjs`);
  }
});

// Every command and operation written down anywhere must really exist.
test('help, skill and README only show commands that parse', () => {
  const docs = { help: Object.values(HELP).join('\n'), skill: readFileSync(join(ROOT, 'skill', 'kurgu', 'SKILL.md'), 'utf8'), readme: readFileSync(join(ROOT, 'README.md'), 'utf8') };
  for (const [name, text] of Object.entries(docs)) {
    let seen = 0;
    for (const [, line] of text.matchAll(/^(?:\s*|.*?`)(kurgu [^`\n]+)/gm)) {
      const words = [...line.replace(/\s{2,}.*$/, '').matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]).slice(1);
      if (!words.length || /</.test(line) || /[[|]/.test(line.replace(/"[^"]*"/g, '')) || words[0] === '-') continue;
      assert.doesNotThrow(() => parseCommand(words), `${name}: ${line}`);
      if (words[0] === 'do' && words[1] && !words[1].startsWith('-')) assert.ok(parseOps(words[1]).length, `${name}: ${line}`);
      seen++;
    }
    assert.ok(seen >= 5, `${name}: only ${seen} commands found`);
  }
  for (const [name, c] of Object.entries(COMMANDS)) {
    assert.ok(HELP[name], `no help for ${name}`);
    for (const flag of Object.keys(c.flags ?? {})) assert.ok(HELP[name].includes(flag), `help ${name} does not mention ${flag}`);
  }
  const listed = parseOps(docs.skill.match(/```ops\n([\s\S]*?)```/)[1]).map((o) => o.op);
  assert.deepEqual([...new Set(listed)].sort(), [...OPERATIONS].sort());
});
