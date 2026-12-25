// What else than a video can be had of the timeline: subtitles, chapters, its sound, a moving picture.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { exportAs } from '../src/export.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { readProject } from '../src/project.mjs';
import { colours, ff, probeJson, tempDir } from './helpers.mjs';

const SRT = '1\n00:00:00,200 --> 00:00:00,900\nMerhaba arkadaşlar\n\n2\n00:00:04,100 --> 00:00:04,800\nTekrar görüşürüz\n';
const loudness = (file) => { const m = /"input_i" : "(-?[\d.]+)"/.exec(ffError(file)); return Number(m?.[1]); };
const ffError = (file) => { const { stderr } = run(['-i', file, '-af', 'loudnorm=print_format=json', '-f', 'null', '-']); return stderr; };
import { spawnSync } from 'node:child_process';
const run = (args) => spawnSync('ffmpeg', ['-hide_banner', ...args], { encoding: 'utf8' });

describe('export', { concurrency: 2 }, () => {
  async function project(ops) {
    const dir = tempDir(['say.mp4', 'sahne.mp4']);
    writeFileSync(join(dir, 'say.srt'), SRT);
    await ingestFile(dir, join(dir, 'say.mp4'));
    await ingestFile(dir, join(dir, 'sahne.mp4'));
    await edit(dir, ops);
    return { dir, p: await readProject(dir) };
  }

  test('subtitles lie beside the finished video under its name', async () => {
    const { dir, p } = await project('add say 0-2 4-6');
    const r = await exportAs(p, 'srt');
    assert.equal(basename(dirname(r.file)), 'Bitenler');
    assert.match(basename(r.file), /_final\.srt$/);
    const text = readFileSync(r.file, 'utf8');
    assert.match(text, /00:00:00,\d+ --> .*\nMerhaba arkadaşlar/);
    assert.match(text, /00:00:02,\d+ --> .*\nTekrar görüşürüz/);
    assert.match(readFileSync((await exportAs(p, 'vtt')).file, 'utf8'), /^WEBVTT/);
    await assert.rejects(exportAs(p, 'srt', { when: '0-1' }), /the whole video/);
    await assert.rejects(exportAs(p, 'srt', { out: join(dir, 'x.txt') }), /\.srt/);
  });

  test('the sound alone, all of it or a part, as loud as in the final', async () => {
    const { dir, p } = await project('add say 0-4; vol all -20');
    const mp3 = await exportAs(p, 'mp3');
    const about = probeJson(mp3.file, '-show_streams', '-show_format');
    assert.equal(about.streams[0].codec_name, 'mp3');
    assert.ok(Math.abs(Number(about.format.duration) - 4) < 0.1, about.format.duration);
    assert.ok(Math.abs(loudness(mp3.file) + 14) < 1.5, `${loudness(mp3.file)}`);
    const wav = await exportAs(p, 'wav', { when: '1-2.5', out: join(dir, 'parca.wav') });
    const part = probeJson(wav.file, '-show_streams', '-show_format');
    assert.deepEqual([part.streams[0].codec_name, part.streams[0].sample_rate], ['pcm_s16le', '48000']);
    assert.ok(Math.abs(Number(part.format.duration) - 1.5) < 0.01, part.format.duration);
    assert.match(mp3.lines[1], /4\.00s .*LUFS/);
    const { p: silent } = await project('add sahne; mute all');
    await assert.rejects(exportAs(silent, 'mp3'), /nothing is heard on the timeline/);
  });

  test('a moving picture of a part, small, in its colours, endlessly', async () => {
    const { p } = await project('add sahne');
    const r = await exportAs(p, 'gif', { when: '0-2', w: 320 });
    const { streams: [v], format } = probeJson(r.file, '-show_streams', '-show_format', '-count_frames');
    assert.deepEqual([v.codec_name, v.width, v.height], ['gif', 320, 180]);
    assert.ok(Math.abs(Number(format.duration) - 2) < 0.1, format.duration);
    const [[r0, g0, b0]] = colours(r.file, 1, 1);
    assert.ok(r0 > 230 && g0 < 25 && b0 < 25, `${[r0, g0, b0]}`);
    const [[r1, g1, b1]] = colours(r.file, 1, 1, 'select=gt(t\\,1.4)');
    assert.ok(b1 > 230 && r1 < 25 && g1 < 25, `${[r1, g1, b1]}`);
    assert.match(readFileSync(r.file).toString('latin1'), /NETSCAPE2\.0/);
    assert.equal(ff(['-i', r.file, '-frames:v', '1', '-f', 'null', '-']).length, 0);
    const { p: long } = await project('add say 0-6 0-6 0-6 0-6 0-6 0-6');
    await assert.rejects(exportAs(long, 'gif'), /36\.00s .*30 at most.*kurgu export gif 0-6/);
  });

  test('chapters are read from the titles, or from the notes that begin with #', async () => {
    const { dir, p } = await project("add say 0-6 0-6 0-6 0-6 0-6 0-6 0-6 0-6; text 'Yola çıkış' 2-4; text 'Köy' 14-16; text 'yakın' 18-19; text 'Dönüş\nyolu' 30-33; name 'Ayşe' 'Rehber' 35-37");
    const r = await exportAs(p, 'chapters');
    assert.match(basename(r.file), /_chapters\.txt$/);
    assert.equal(readFileSync(r.file, 'utf8'), '0:00 Yola çıkış\n0:14 Köy\n0:30 Dönüş yolu\n');
    assert.ok(r.lines.includes('0:14 Köy'));
    assert.match(r.lines.join('\n'), /note: "yakın" at 0:18 was left out; a chapter lasts 10 seconds at least/);
    await edit(dir, "note 0 '# Giriş'; note 12 '#Ana bölüm'; note 13 'burası uzun'; note 25 '# Son'");
    assert.equal(readFileSync((await exportAs(await readProject(dir), 'chapters')).file, 'utf8'), '0:00 Giriş\n0:12 Ana bölüm\n0:25 Son\n');
    await edit(dir, 'rmnote n1; rmnote n4');
    const err = /YouTube wants 3 chapters at least, .*kurgu do "note 0 '# /;
    await assert.rejects(exportAs(await readProject(dir), 'chapters'), err);
    await edit(dir, "note 24 '# Bir'; note 36 '# İki'");
    // The first one has to begin with the video.
    assert.match(readFileSync((await exportAs(await readProject(dir), 'chapters')).file, 'utf8'), /^0:00 Intro\n0:12 Ana bölüm\n/);
  });

  test('what is not known is said', async () => {
    const { p } = await project('add say 0-2');
    await assert.rejects(exportAs(p, 'avi'), /export makes srt, vtt, chapters, mp3, wav or gif, not "avi"; the video itself: kurgu render --final/);
    await assert.rejects(exportAs(p, 'mp3', { w: 100 }), /--w is for gif/);
  });
});
