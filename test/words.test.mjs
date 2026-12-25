import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { decodeWords, parseWords, spread } from '../src/words.mjs';

const lines = (r) => r.lines.map(({ a, b, text }) => [a, b, text]);
const words = (r) => r.lines.flatMap((l) => l.words ?? []).map(({ a, b, text }) => [a, b, text]);

describe('reading what is said', () => {
  test('srt, as editors write it', () => {
    const r = parseWords([
      '1', '00:00:01,000 --> 00:00:03,500', '<i>Bugün</i> Ankara\'dayız,', 'hava çok güzel.', '',
      '2', '00:00:04,000 --> 00:00:05,250  X1:40 X2:600', '{\\an8}Işık &amp; ses', '', '',
      '3', '01:00:00.500 --> 01:00:02.000', '- 2024', '', '4', '01:00:03,000 --> 01:00:04,000', '', '5', '01:00:05,000 --> 01:00:06,000', 'Bitti',
    ].join('\r\n'));
    assert.deepEqual(lines(r), [
      [1, 3.5, "Bugün Ankara'dayız, hava çok güzel."], [4, 5.25, 'Işık & ses'], [3600.5, 3602, '- 2024'], [3605, 3606, 'Bitti'],
    ]);
    assert.equal(r.exact, false);
  });

  test('srt without numbers, without empty lines, or with an empty line inside a text', () => {
    assert.deepEqual(lines(parseWords('00:01,0 --> 00:02,0\nbir\n00:02,0 --> 00:03,0\niki\nüç\n\n')), [[1, 2, 'bir'], [2, 3, 'iki üç']]);
    assert.deepEqual(lines(parseWords('1\n00:00:01,000 --> 00:00:02,000\nbir\n\niki\n\n2\n00:00:03,000 --> 00:00:04,000\n1999\n')), [[1, 2, 'bir iki'], [3, 4, '1999']]);
  });

  test('vtt: header, notes, styles, names and settings are not said', () => {
    const r = parseWords('WEBVTT - Konuşma\n\nNOTE bu bir\nnot\n\nSTYLE\n::cue { color: red }\n\ngiris\n00:01.000 --> 00:02.500 align:start position:0%\n<v Ayşe>Merhaba</v>&nbsp;arkadaşlar\n\nNOTE son\n\n00:00:03.000 --> 00:00:04.000\n&lt;gülüyor&gt;\n');
    assert.deepEqual(lines(r), [[1, 2.5, 'Merhaba arkadaşlar'], [3, 4, '<gülüyor>']]);
  });

  test('the captions YouTube makes roll: every line comes once, every word with its time', () => {
    const r = parseWords([
      'WEBVTT', 'Kind: captions', 'Language: tr', '',
      '00:00:00.160 --> 00:00:02.629 align:start position:0%', ' ', 'merhaba<00:00:00.640><c> arkadaşlar</c><00:00:01.120><c> bugün</c>', '',
      '00:00:02.629 --> 00:00:02.639 align:start position:0%', 'merhaba arkadaşlar bugün', ' ', '',
      '00:00:02.639 --> 00:00:04.789 align:start position:0%', 'merhaba arkadaşlar bugün', 'sizlerle<00:00:03.040><c> birlikte</c>', '',
      '00:00:04.789 --> 00:00:04.799 align:start position:0%', 'sizlerle birlikte', ' ', '',
      '00:00:04.799 --> 00:00:05.500 align:start position:0%', 'sizlerle birlikte', 'evet', '',
    ].join('\n'));
    assert.deepEqual(lines(r).map((l) => l[2]), ['merhaba arkadaşlar bugün', 'sizlerle birlikte', 'evet']);
    assert.deepEqual(words(r), [
      [0.16, 0.64, 'merhaba'], [0.64, 1.12, 'arkadaşlar'], [1.12, 2.629, 'bugün'], [2.639, 3.04, 'sizlerle'], [3.04, 4.789, 'birlikte'], [4.799, 5.5, 'evet'],
    ]);
    assert.equal(r.exact, true);
  });

  test('a roll that was turned into srt comes once, too, and a word said twice stays', () => {
    const cue = (n, a, b, ...text) => [n, `00:00:0${a} --> 00:00:0${b}`, ...text, ''].join('\n');
    assert.deepEqual(lines(parseWords([cue(1, '0,160', '2,629', 'merhaba arkadaşlar'), cue(2, '2,629', '2,639', 'merhaba arkadaşlar'), cue(3, '2,639', '4,789', 'merhaba arkadaşlar', 'nasılsınız')].join('\n'))),
      [[0.16, 2.629, 'merhaba arkadaşlar'], [2.639, 4.789, 'nasılsınız']]);
    assert.deepEqual(lines(parseWords([cue(1, '1,000', '2,000', 'Evet.'), cue(2, '2,000', '3,000', 'Evet.')].join('\n'))), [[1, 2, 'Evet.'], [2, 3, 'Evet.']]);
  });

  test('json from whisper, with and without the times of words', () => {
    const r = parseWords(JSON.stringify({ language: 'tr', segments: [
      { start: 0.5, end: 2, text: ' Bugün Ankara\'dayız.', words: [{ word: ' Bugün', start: 0.5, end: 0.9 }, { word: ' Ankara', start: 1, end: 1.6 }, { word: '\'dayız.', start: 1.6, end: 1.98 }] },
      { start: 3, end: 4, text: ' Evet', words: [{ word: ' Evet', start: 3.1, end: 3.6 }] },
    ] }));
    assert.deepEqual(words(r), [[0.5, 0.9, 'Bugün'], [1, 1.98, "Ankara'dayız."], [3.1, 3.6, 'Evet']]);
    assert.equal(r.exact, true);
    // A word is one line, whatever somebody wrote into the file.
    assert.deepEqual(words(parseWords(JSON.stringify({ segments: [{ start: 0, end: 1, text: 'a', words: [{ word: ' bir\r\n\tiki', start: 0, end: 1 }] }] }))), [[0, 1, 'bir iki']]);
    // WhisperX leaves out the times of what it cannot place, such as numbers.
    const x = parseWords(JSON.stringify({ segments: [{ start: 1, end: 3, text: 'Saat 5 oldu', words: [{ word: 'Saat', start: 1, end: 1.5 }, { word: '5' }, { word: 'oldu', start: 2.5, end: 3 }] }] }));
    assert.deepEqual(words(x), [[1, 1.5, 'Saat'], [1.5, 2.5, '5'], [2.5, 3, 'oldu']]);
    const plain = parseWords(JSON.stringify({ segments: [{ start: 0, end: 2, text: ' Merhaba dünya ' }, { start: 2, end: 3, text: ' ' }] }));
    assert.deepEqual([lines(plain), plain.exact], [[[0, 2, 'Merhaba dünya']], false]);
  });

  test('json from whisper.cpp counts in thousandths of a second', () => {
    const cpp = { transcription: [{ offsets: { from: 0, to: 2400 }, text: ' Merhaba dünya', tokens: [
      { text: '[_BEG_]', offsets: { from: 0, to: 0 } }, { text: ' Mer', offsets: { from: 100, to: 400 } }, { text: 'haba', offsets: { from: 400, to: 700 } }, { text: ' dünya', offsets: { from: 800, to: 1500 } }, { text: '[_TT_120]', offsets: { from: 2400, to: 2400 } },
    ] }] };
    assert.deepEqual(words(parseWords(JSON.stringify(cpp))), [[0.1, 0.7, 'Merhaba'], [0.8, 1.5, 'dünya']]);
    delete cpp.transcription[0].tokens;
    assert.deepEqual(lines(parseWords(JSON.stringify(cpp))), [[0, 2.4, 'Merhaba dünya']]);
  });

  test('what is no transcript is refused', () => {
    for (const text of ['', 'WEBVTT\n\n', 'Merhaba dünya', '{"width": 3}', '[1, 2]', '{broken']) assert.throws(() => parseWords(text), /no text with times/, text);
  });

  test('lines come in order, end before the next begins, and never end before they begin', () => {
    const cue = (a, b, text) => `00:00:0${a},000 --> 00:00:0${b},000\n${text}\n`;
    assert.deepEqual(lines(parseWords([cue(5, 7, 'üç'), cue(1, 4, 'bir'), cue(3, 5, 'iki'), cue(8, 8, 'boş'), cue(9, 7, 'ters')].join('\n'))), [[1, 3, 'bir'], [3, 5, 'iki'], [5, 7, 'üç']]);
  });

  test('any encoding a subtitle program writes', () => {
    const text = '1\n00:00:01,000 --> 00:00:02,000\nIşığı söndür, şöyle güçlü bir ğ\n';
    const ansi = Buffer.from([...text].map((c) => ({ ı: 0xfd, ş: 0xfe, ğ: 0xf0, ö: 0xf6, ü: 0xfc, ç: 0xe7 })[c] ?? c.charCodeAt(0)));
    const big = Buffer.from(`\ufeff${text}`, 'utf16le').swap16();
    for (const buf of [Buffer.from(text), Buffer.from(`\ufeff${text}`), Buffer.from(`\ufeff${text}`, 'utf16le'), big, ansi]) {
      assert.deepEqual(lines(parseWords(decodeWords(buf))), [[1, 2, 'Işığı söndür, şöyle güçlü bir ğ']]);
    }
  });

  test('words without times share the time of their line, but not its pauses', () => {
    const near = (list) => list.map(({ a, b, text }) => [Math.round(a * 100) / 100, Math.round(b * 100) / 100, text]);
    assert.deepEqual(near(spread({ a: 1, b: 3, text: 'abcd efgh' }, [])), [[1, 2, 'abcd'], [2, 3, 'efgh']]);
    assert.deepEqual(near(spread({ a: 1, b: 4, text: 'abcd efgh' }, [[0, 1.5], [2, 3], [3.5, 9]])), [[1.5, 2, 'abcd'], [3, 3.5, 'efgh']]);
    // A line that lies in silence altogether keeps its own time: the file knows better.
    assert.deepEqual(near(spread({ a: 1, b: 2, text: 'a b' }, [[0, 5]])), [[1, 1.5, 'a'], [1.5, 2, 'b']]);
    const long = spread({ a: 0, b: 10, text: 'bir kelimelerinkinden uzun' }, []);
    assert.ok(long[1].b - long[1].a > long[0].b - long[0].a);
    assert.equal(long.at(-1).b, 10);
  });
});
