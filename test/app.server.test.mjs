import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { edit } from '../src/edit.mjs';
import { tableOf } from '../src/grading.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { inTurkish } from '../src/app/turkish.mjs';
import { film } from './camera.mjs';
import { notes, open, readIn, startHouse } from './house.mjs';
import { frameIds, media, probeJson, tempDir } from './helpers.mjs';

const raw = (url, options) => new Promise((done, refuse) => { request(url, options, (res) => { res.resume(); done(res); }).on('error', refuse).end(); });

const project = (dir) => JSON.parse(readFileSync(join(dir, 'kurgu.json'), 'utf8'));

describe('the server of the window', { concurrency: 3 }, () => {
  test('lets nobody in but the window', open(['say.mp4'], async ({ house, get, post, cookie, dir }) => {
    const { port } = new URL(house.origin);
    assert.equal((await fetch(`${house.origin}/`)).status, 403);
    assert.equal((await fetch(`${house.origin}/media/proxy/say.mp4`)).status, 403);
    assert.equal((await fetch(`${house.origin}/api/edit`, { method: 'POST', headers: { origin: house.origin }, body: '{"ops":"add say"}' })).status, 403);
    // A key works once.
    const door = house.door();
    assert.equal((await fetch(door, { redirect: 'manual' })).status, 302);
    assert.equal((await fetch(door, { redirect: 'manual' })).status, 403);
    assert.equal((await fetch(`${house.origin}/?key=x`, { redirect: 'manual' })).status, 403);
    // Another site that reaches the port by a name of its own, or sends a form to it.
    assert.equal((await raw(`${house.origin}/`, { headers: { host: `kotu.example:${port}`, cookie: cookie() } })).statusCode, 403);
    assert.equal((await post('undo', {}, { origin: 'http://kotu.example' })).status, 403);
    assert.equal((await fetch(`${house.origin}/api/undo`, { method: 'POST', headers: { cookie: cookie() }, body: '{}' })).status, 405);
    // The tool is for Claude, with a key of its own.
    const line = house.tool(async () => ({ content: [], isError: false }));
    const ask = (headers) => fetch(line.url, { method: 'POST', headers, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' });
    assert.equal((await ask({ cookie: cookie() })).status, 401);
    assert.equal((await ask({ authorization: 'Bearer ' })).status, 401);
    assert.equal((await ask({ authorization: `Bearer ${line.key}`, origin: house.origin })).status, 401);
    assert.equal((await ask({ authorization: `Bearer ${line.key}` })).status, 200);
    line.close();
    assert.equal((await ask({ authorization: `Bearer ${line.key}` })).status, 401);
    // Files of the page only, and media only of what is in the project.
    writeFileSync(join(dir, 'gizli.txt'), 'x');
    for (const path of ['/../package.json', '/..%2fpackage.json', '/package.json', '/media/proxy/..%2f..%2fgizli.txt', '/media/show/../../gizli.txt', '/media/show/99.mp4', '/api/../gizli.txt']) assert.equal((await get(path)).status, 404, path);
    // What is not in the project any more is no mistake of the page.
    const none = await get('/media/strip/yok.jpg');
    assert.deepEqual([none.status, await none.text()], [204, '']);
    const page = await get('/');
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-security-policy'), /default-src 'none'/);
  }));

  test('reads files in, edits, and the preview follows', open(['say.mp4', 'sessiz.mp4', 'muzik.mp3'], async ({ dir, get, post, state, until, w }) => {
    assert.deepEqual(state.found, ['muzik.mp3', 'say.mp4', 'sessiz.mp4']);
    assert.equal(existsSync(join(dir, 'kurgu.json')), false);
    // Names that are not in the list are not read, wherever they lead.
    await post('add', { names: ['say.mp4', 'sessiz.mp4', '../../a.mp4'] });
    await until((s) => s.board.sources.length === 2 && !s.reading.length);
    assert.deepEqual(state.found, ['muzik.mp3']);
    assert.ok(w.history.some((h) => h.part === 'reading' && h.value.some((r) => r.share > 0 && r.share < 1)));
    const done = await post('edit', { ops: "add say 1-3; add sessiz 0-1; text 'Ş' 0-1", base: 0 });
    assert.deepEqual([done.status, done.body.version], [200, 1]);
    const { url } = await until((s) => s.preview.version === 1 && !s.preview.busy && s.preview);
    const video = await get(url);
    assert.equal(video.headers.get('content-type'), 'video/mp4');
    const whole = Buffer.from(await video.arrayBuffer());
    const file = join(dir, 'gelen.mp4');
    writeFileSync(file, whole);
    assert.deepEqual(frameIds(file, { vf: 'crop=iw:ih/2:0:0' }).filter((_, i) => i % 30 === 0), [30, 60, 0]);
    // In pieces, as a player asks for it.
    const part = await get(url, { range: 'bytes=100-199' });
    assert.deepEqual([part.status, part.headers.get('content-range'), Buffer.from(await part.arrayBuffer()).equals(whole.subarray(100, 200))], [206, `bytes 100-199/${whole.length}`, true]);
    const tail = await get(url, { range: 'bytes=-50' });
    assert.ok(Buffer.from(await tail.arrayBuffer()).equals(whole.subarray(-50)));
    assert.equal((await get(url, { range: `bytes=${whole.length}-` })).status, 416);
    // A change made while looking at an older timeline is not done.
    const late = await post('edit', { ops: 'rm c1', base: 0 });
    assert.deepEqual([late.status, late.body.code, late.body.error], [409, 'MOVED', 'Kurgu bu arada değişti. Bir daha dene.']);
    assert.equal(project(dir).clips.length, 2);
    // Many changes in a row: the last one is what is shown in the end.
    for (const ops of ['trim c1 out=2.5', 'trim c1 out=2', 'rm c2', 'trim c1 out=1.5']) assert.equal((await post('edit', { ops })).status, 200);
    const last = await until((s) => s.preview.version === 5 && !s.preview.busy && s.preview);
    writeFileSync(file, Buffer.from(await (await get(last.url)).arrayBuffer()));
    assert.equal(Number(probeJson(file, '-show_streams').streams.find((s) => s.codec_type === 'video').nb_frames), 15);
    await post('undo');
    await until((s) => s.board.version === 4 && s.preview.version === 4 && !s.preview.busy);
    await post('redo');
    await until((s) => s.board.version === 5);
    assert.deepEqual([state.board.last, (await post('redo')).body.error], [5, 'Yinelenecek bir şey yok.']);
    // Old previews do not pile up.
    assert.ok(readdirSync(join(dir, '.kurgu', 'app')).filter((f) => f.startsWith('show-')).length <= 3);
  }));

  test('whatever changes the picture or the sound makes a new preview', open(['say.mp4', 'foto.jpg'], async ({ post, until }) => {
    await post('edit', { ops: "add say 0-2; add foto 0-1; text 'Ş' 0-1" });
    const seen = (version) => until((s) => s.board.version === version && s.preview.version === version && !s.preview.busy && s.preview.url);
    let [was, version] = [await seen(1), 1];
    for (const ops of ['color c1 light=60', 'fit c1 zoom=2', 'fit c2 zoom=1..1.2', 'area c1 50%,50% 20%,20% blur=50', 'photo foto turn=90', 'settext t1 size=80', 'vol c1 -6', 'fade start 0.5']) {
      const { status, body } = await post('edit', { ops });
      assert.equal(status, 200, `${ops}: ${JSON.stringify(body)}`);
      assert.equal(body.version, ++version, 'one change is one step');
      const url = await seen(version);
      assert.notEqual(url, was, ops);
      was = url;
    }
    await post('undo');
    assert.notEqual(await seen(version - 1), was, 'undo');
  }, { before: readIn('say.mp4', 'foto.jpg') }));

  test('pictures, waves and sound of the sources', open(['say.mp4', 'foto.jpg', 'muzik.mp3'], async ({ get, state, dir }) => {
    const sources = Object.fromEntries(state.board.sources.map((s) => [s.id, s]));
    const strip = await get(`/media/strip/say.jpg?v=${sources.say.sig}`);
    assert.deepEqual([strip.status, strip.headers.get('content-type')], [200, 'image/jpeg']);
    assert.equal((await get('/media/strip/muzik.jpg')).status, 404);
    const wave = new Uint8Array(await (await get('/media/wave/say.bin')).arrayBuffer());
    assert.ok(Math.abs(wave.length - 300) <= 2 && wave[25] > 180 && wave[75] < 40);
    const file = join(dir, 'ses.wav');
    writeFileSync(file, Buffer.from(await (await get('/media/sound/muzik.wav')).arrayBuffer()));
    const { streams: [s] } = probeJson(file, '-show_streams');
    assert.deepEqual([s.codec_name, s.sample_rate, s.channels, Math.round(Number(s.duration))], ['pcm_s16le', '48000', 2, 8]);
    const proxy = join(dir, 'kucuk.mp4');
    writeFileSync(proxy, Buffer.from(await (await get('/media/proxy/say.mp4')).arrayBuffer()));
    assert.deepEqual(frameIds(proxy).slice(0, 3), [0, 1, 2]);
  }, { before: readIn('say.mp4', 'foto.jpg', 'muzik.mp3') }));

  test('a photo that is edited is seen as it is now, wherever it is shown', open(['foto.jpg'], async ({ get, post, state, until, dir }) => {
    const [before] = state.board.sources;
    assert.equal((await post('edit', { ops: 'photo foto turn=90 light=30' })).status, 200);
    await until((s) => s.board.version === 1);
    const [after] = state.board.sources;
    assert.notEqual(after.sig, before.sig);
    assert.deepEqual([after.w, after.h], [before.h, before.w]);
    // Nobody has made its small copy yet.
    const film = async () => { const r = await get(`/media/proxy/foto.mp4?v=${after.sig}`); assert.equal(r.status, 200); return Buffer.from(await r.arrayBuffer()); };
    const file = join(dir, 'foto-kopya.mp4');
    writeFileSync(file, await film());
    const [{ width, height }] = probeJson(file, '-show_streams').streams;
    assert.ok(width < height, `${width}x${height}`);
    assert.equal((await get(`/media/strip/foto.jpg?v=${after.sig}`)).status, 200);
    // Nor is it lost when that was thrown away to make room.
    rmSync(join(dir, '.kurgu', 'src', 'foto', 'edited'), { recursive: true });
    assert.ok((await film()).length > 1000);
    assert.equal((await get(`/media/proxy/foto.mp4?v=${before.sig}`)).status, 204);
  }, { before: readIn('foto.jpg') }));

  test('a frame as it would be with a change, which changes nothing', open(['say.mp4', 'foto.jpg'], async ({ dir, ask, post, state, until }) => {
    await post('edit', { ops: 'add foto 0-1' });
    await until((s) => s.preview.version === 1 && !s.preview.busy);
    const before = readFileSync(join(dir, 'kurgu.json'), 'utf8');
    const plain = await ask('still', { frame: 3, bare: 'c1' });
    assert.deepEqual([plain.status, plain.type, plain.head], [200, 'application/octet-stream', { w: 960, h: 540, two: false }]);
    assert.equal(plain.data.length, 960 * 540 * 4);
    const near = ({ data }, want) => assert.ok(want.every((v, i) => Math.abs(data[i] - v) <= 3), `${[...data.subarray(0, 4)]}, not ${want}`);
    near(plain, [0x30, 0x60, 0xC0, 255]);
    near(await ask('still', { frame: 3, ops: 'color c1 saturation=-100' }), [0x5D, 0x5D, 0x5D, 255]);
    const photo = await ask('still', { photo: 'foto', bare: true, ops: 'photo foto frame=10:white' });
    near(photo, [255, 255, 255, 255]);
    assert.ok(photo.head.own.x > 20);
    // Nothing to show there, and a mistake.
    const none = await ask('still', { frame: 3, bare: 'c9' });
    assert.deepEqual([none.status, none.type, none.body], [200, 'application/json', null]);
    // What the page still saw when it asked may be gone by now. That is no mistake of anybody.
    const late = await ask('still', { frame: 3, ops: 'color c7 light=5', version: 7 });
    assert.deepEqual([late.status, late.type, late.body], [200, 'application/json', null]);
    const wrong = await ask('still', { frame: 3, ops: 'color c7 light=5', version: 1 });
    assert.deepEqual([wrong.status, wrong.type], [400, 'application/json']);
    assert.equal(readFileSync(join(dir, 'kurgu.json'), 'utf8'), before);
    assert.equal(state.board.version, 1);
  }, { before: readIn('say.mp4', 'foto.jpg') }));

  test('a photo is saved under a name of its own each time, and shown in its folder', open(['foto.jpg', 'say.mp4'], async ({ dir, post, asked }) => {
    writeFileSync(join(dir, 'foto-kurgu.jpg'), 'von mir');
    await post('edit', { ops: 'photo foto turn=90' });
    const one = await post('savePhoto', { id: 'foto' });
    assert.deepEqual([one.status, one.body], [200, { name: 'foto-kurgu-2.jpg' }]);
    assert.equal((await post('savePhoto', { id: 'foto' })).body.name, 'foto-kurgu-3.jpg');
    assert.equal(readFileSync(join(dir, 'foto-kurgu.jpg'), 'utf8'), 'von mir');
    const [{ width, height }] = probeJson(join(dir, one.body.name), '-show_streams').streams;
    assert.deepEqual([width, height], [600, 800]);
    await post('showPhoto', { name: one.body.name });
    assert.deepEqual(asked, [['reveal', join(dir, one.body.name)]]);
    // Only what was saved here can be shown.
    for (const name of ['foto.jpg', '..\\x', undefined]) assert.equal((await post('showPhoto', { name })).status, 400);
    assert.equal((await post('savePhoto', { id: 'say' })).status, 400);
  }, { before: readIn('foto.jpg', 'say.mp4') }));

  test('the page gets the modules it works out colours with, and no others', open([], async ({ get }) => {
    const seen = new Set();
    const load = async (path) => {
      if (seen.has(path)) return;
      seen.add(path);
      const res = await get(path);
      assert.deepEqual([res.status, res.headers.get('content-type')], [200, 'text/javascript; charset=utf-8'], path);
      const text = await res.text();
      for (const [, name] of text.matchAll(/^(?:import|export) .*?from '(.+?)';$/gm)) { assert.match(name, /^\.\/[\w-]+\.mjs$/, `${path} needs ${name}`); await load(`/kurgu/${name.slice(2)}`); }
    };
    for (const name of ['tone', 'shade', 'geometry', 'palette']) await load(`/kurgu/${name}.mjs`);
    for (const path of ['/kurgu/project.mjs', '/kurgu/ff.mjs', '/kurgu/..%2fpackage.json', '/kurgu/app/server.mjs', '/kurgu/']) assert.equal((await get(path)).status, 404, path);
  }));

  test('sees what others do in the folder', open(['say.mp4'], async ({ dir, until, state }) => {
    writeFileSync(join(dir, 'renk.cube'), 'LUT_3D_SIZE 2\n');
    await until((s) => s.board.looks.includes('renk.cube'));
    await edit(dir, 'add say 0-1');
    await until((s) => s.board.version === 1 && s.preview.version === 1 && s.preview.url);
    copyFileSync(media('foto.jpg'), join(dir, 'yeni.jpg'));
    await until((s) => s.found.includes('yeni.jpg'));
    assert.deepEqual(state.found, ['yeni.jpg']);
  }, { before: readIn('say.mp4') }));

  test('what cannot be read says so, and the rest goes on', open(['say.mp4'], async ({ dir, post, until, state }) => {
    writeFileSync(join(dir, 'bozuk.mp4'), 'bu bir video değil');
    await until((s) => s.found.includes('bozuk.mp4'));
    await post('add', { names: ['bozuk.mp4', 'say.mp4'] });
    const { reading: [wrong] } = await until((s) => s.board.sources.length === 1 && s.reading.length === 1 && s.reading[0].error && s);
    assert.match(wrong.error, /^bozuk\.mp4 (okunamadı|açılamadı)/);
    await post('forget', { id: wrong.id });
    await until((s) => !s.reading.length);
    assert.equal((await post('edit', { ops: 'rm c7' })).status, 400);
    assert.deepEqual(state.board.clips, []);
  }));

  test('the finished file: how far it is, stopping it, and opening it', open(['uzun.mp4'], async ({ dir, post, until, asked, w }) => {
    await post('edit', { ops: 'add uzun; speed c1 0.5' });
    await post('final', {});
    await until((s) => s.final?.share > 0);
    await post('stopFinal');
    await until((s) => s.final === true); // null: there is nothing to tell any more
    assert.deepEqual(readdirSync(dir).filter((f) => /final|Bitenler/.test(f)), []);
    await post('edit', { ops: 'speed c1 1; trim c1 out=2' });
    await post('final', { max: 1 });
    const { name } = await until((s) => s.final?.name && s.final);
    assert.match(name, /_final\.mp4$/);
    const file = join(dir, 'Bitenler', name);
    assert.ok(existsSync(file));
    // Its folder opens by itself, unless the user does not want that.
    assert.deepEqual(asked.splice(0), [['reveal', file]]);
    await post('play');
    await post('reveal');
    assert.deepEqual(asked.splice(0), [['play', file], ['reveal', file]]);
    await post('showDone', { on: false });
    await until((s) => s.house.show === false);
    await post('closeFinal');
    await post('final', {});
    await until((s) => s.final?.name);
    assert.deepEqual(asked, []);
    await until((s) => !s.found.length);
    assert.ok(w.history.filter((h) => h.part === 'final' && h.value?.share).length > 2);
  }, { before: readIn('uzun.mp4') }));

  test('files that the user picks, from anywhere, also at a new place, and words with their video', async () => {
    const [other, words] = [tempDir(['say.mp4', 'fan.mp4']), tempDir()];
    let picked = [join(other, 'say.mp4')];
    await open([], async ({ dir, post, until }) => {
      await post('pickFiles');
      await until((s) => s.board.sources.length === 1 && !s.reading.length);
      assert.equal(project(dir).sources.say.path.replace(/\\/g, '/').endsWith('/say.mp4'), true);
      picked = [];
      assert.deepEqual((await post('pickFiles')).body, { files: 0 });
      // The file has moved: chosen where it is now, it is the same source again.
      renameSync(join(other, 'say.mp4'), join(other, 'başka ad.mp4'));
      await post('edit', { ops: 'add say 0-1' });
      await until((s) => s.board.sources[0].lost);
      picked = [join(other, 'başka ad.mp4')];
      await post('pickFiles');
      await until((s) => !s.reading.length && !s.board.sources[0].lost);
      assert.deepEqual(Object.keys(project(dir).sources), ['say']);
      // Words can only be read in once their video is there, whichever was picked first.
      writeFileSync(join(words, 'fan.srt'), '1\n00:00:00,000 --> 00:00:01,000\nMerhaba\n');
      picked = [join(words, 'fan.srt'), join(other, 'fan.mp4')];
      await post('pickFiles');
      const { reading } = await until((s) => s.reading.every((r) => r.error) && s.board.sources.length === 2 && s);
      assert.deepEqual(reading, []);
      assert.match(project(dir).sources.fan.words, /fan\.srt$/);
    }, { options: { windows: { pickFiles: async () => picked } } })();
  });

  test('pictures of the files do not wait for others that are being read in', open(['say.mp4', 'uzun.mp4'], async ({ dir, get, post, until, state }) => {
    await post('add', { names: ['uzun.mp4'] });
    await until((s) => s.reading.length === 1);
    const { sig } = state.board.sources.find((s) => s.id === 'say');
    assert.equal((await get(`/media/strip/say.jpg?v=${sig}`)).status, 200);
    assert.equal(state.reading.length, 1, 'the other one is still being read');
    assert.ok(existsSync(join(dir, 'kurgu.json')));
  }, { before: readIn('say.mp4') }));

  test('another project, one that is gone, and the newest window stays', open(['say.mp4'], async ({ dir, home, house, post, until, state, w, watch }) => {
    const next = tempDir(['sessiz.mp4']);
    await post('open', { dir: next });
    await until((s) => s.house.open === next && s.found.includes('sessiz.mp4') && !s.board.sources.length);
    assert.deepEqual(state.house.recent.map((r) => r.dir), [dir]);
    assert.match((await post('open', { dir: join(dir, 'yok') })).body.error, /^Dosya bulunamadı/);
    if (process.platform === 'win32') assert.match((await post('open', { dir: join(dir, 'k'.repeat(200)) })).body.error, /yolu çok uzun/);
    assert.equal(state.house.open, next);
    // What the app is started with may be damaged; then the window tells it.
    const bad = tempDir();
    writeFileSync(join(bad, 'kurgu.json'), '{ "sources": ');
    await house.begin(bad);
    await until((s) => /^kurgu .* açılamadı\. Projenin dosyası \(kurgu\.json\) bozulmuş/.test(s.house.notice));
    assert.equal(state.house.open, next);
    await post('open', { dir: next });
    await until((s) => s.house.notice === null);
    await post('leave');
    await until((s) => s.house.open === null && !s.board);
    assert.match((await post('edit', { ops: 'rm c1' })).body.error, /^Olmadı/);
    assert.deepEqual(JSON.parse(readFileSync(join(home, 'app.json'), 'utf8')).recent, [next, dir]);
    // Its processes let go of the folder.
    rmSync(next, { recursive: true });
    const second = watch();
    await second.until((s) => s.house);
    await until((s) => s.bye && s.ended);
    assert.ok(!second.state.bye);
    second.stop();
  }, { before: readIn('say.mp4') }));
});

describe('the talk with Claude', { concurrency: 3 }, () => {
  test('Claude edits, the window follows, one click takes it all back', open(['say.mp4', 'sessiz.mp4'], async ({ dir, log, post, until, state }) => {
    await post('edit', { ops: 'add say 0-4' });
    await post('edit', { ops: 'trim c1 out=3' });
    await post('say', { text: 'Şunu kısalt\nRUN ["do","trim c1 out=2"]\nRUN ["do","text \'Ankara\' 0-1"]\nRUN ["look","tl","0.5"]\nSAY Kısalttım ve başına yazı koydum.', where: { at: 45, selected: 'c1' } });
    const { items } = await until((s) => !s.chat.busy && s.chat.items.length === 2 && s.chat);
    assert.deepEqual([items[1].who, items[1].text, items[1].from, items[1].to], ['claude', 'Kısalttım ve başına yazı koydum.', 2, 4]);
    assert.deepEqual([state.board.version, state.board.total, state.board.texts[0].text], [4, 60, 'Ankara']);
    const sent = notes(log).find((n) => n.text).text;
    const [first, second] = sent.split('\n');
    assert.match(first, /^\[window v2 \| 3\.00s long \| playhead at 1\.50s \| selected: c1 \| changed by hand since your last answer: add say 0-4; trim c1 out=3 \| in the folder but not read in: sessiz\.mp4\]$/);
    assert.equal(second, 'Şunu kısalt');
    const results = notes(log).filter((n) => n.result).map((n) => n.result);
    assert.match(results[0].content[0].text, /c1/);
    assert.equal(results[2].content[0].type, 'image');
    await until((s) => s.preview.version === 4 && !s.preview.busy);
    await post('takeBack');
    await until((s) => s.board.version === 2 && !s.board.texts.length);
    assert.equal(project(dir).clips[0].out, 3);
  }, { before: readIn('say.mp4') }));

  test('it can touch nothing but the folder, and hears why', open(['say.mp4'], async ({ log, post, until }) => {
    await post('say', { text: 'RUN ["ingest","C:/Windows/Media/tada.wav"]\nRUN ["-C","..","show"]\nRUN ["do","rm c9"]\nSAY Olmadı.' });
    // The clip that is not there is asked about once more, what is not allowed is not.
    const { items } = (await until((s) => !s.chat.busy && s.chat.items.length === 4 && s.chat));
    assert.equal(items[2].text, 'Film değişmedi, bir daha dene.');
    const results = notes(log).filter((n) => n.result).map((n) => n.result);
    assert.deepEqual(results.map((r) => r.isError), [true, true, true]);
    assert.match(results[0].content[0].text, /not in the folder/);
    assert.match(results[2].content[0].text, /no clip "c9"/);
  }, { before: readIn('say.mp4') }));

  test('in a new folder it reads the files in by itself', open(['say.mp4'], async ({ dir, post, until, state }) => {
    // A project in a folder above must not swallow this one.
    writeFileSync(join(dir, '..', 'baska.txt'), '');
    rmSync(join(dir, '..', 'baska.txt'));
    await post('say', { text: 'RUN ["ingest","say.mp4"]\nRUN ["do","add say 0-2"]\nSAY Ekledim.' });
    await until((s) => !s.chat.busy && s.chat.items.length === 2 && s.board.clips.length === 1);
    assert.deepEqual(state.found, []);
    assert.deepEqual([state.chat.items[1].from, state.chat.items[1].to], [0, 1]);
  }));

  test('it is asked before something is cut short, and a Claude that was let go can do nothing any more', open(['say.mp4'], async ({ dir, house, post, until, state }) => {
    const next = tempDir(['say.mp4']);
    await readIn('say.mp4')(next);
    await edit(next, 'add say 0-2');
    await post('edit', { ops: 'add say 0-4' });
    const now = join(tempDir(), 'simdi');
    await post('say', { text: `SAY Bakıyorum.\nUNTIL ${now}\nRUN ["do","rm c1"]\nSAY Sildim.` });
    await post('say', { text: 'SAY Bekleyen.' });
    await until((s) => s.live?.text === 'Bakıyorum.' && s.chat.waiting.length === 1);
    await post('open', { dir: next });
    const { open: still, wish } = (await until((s) => s.house.wish && s.house));
    assert.deepEqual([still, wish.dir, wish.name], [dir, next, next.split(/[\\/]/).at(-1)]);
    assert.match(wish.why, /Claude/);
    await post('stay');
    await until((s) => !s.house.wish);
    // The same from the icon.
    await house.want(next);
    await until((s) => s.house.wish);
    await post('open', { dir: next, sure: true });
    await until((s) => s.house.open === next && !s.house.wish);
    writeFileSync(now, '');
    await sleep(1000);
    assert.deepEqual([project(next).clips.length, project(dir).clips.length, state.chat.items], [1, 1, []]);
    // What was said and what was still to be said is there when one comes back.
    await house.want(dir);
    const { chat } = await until((s) => s.house.open === dir && s);
    assert.deepEqual(chat.items.map((i) => [i.who, i.text.split('\n')[0], !!i.stopped]), [['you', 'SAY Bakıyorum.', false], ['claude', 'Bakıyorum.', true]]);
    assert.deepEqual([chat.draft, chat.waiting, chat.busy], ['SAY Bekleyen.', [], false]);
    await post('say', { text: 'SAY Bir daha.' });
    await until((s) => !s.chat.busy && s.chat.items.length === 4 && !s.chat.draft);
  }, { before: readIn('say.mp4') }));

  test('a message right after a new talk was begun belongs to the new one', open([], async ({ post, until }) => {
    await post('say', { text: 'SAY Bir.' });
    await until((s) => !s.chat.busy && s.chat.items.length === 2);
    const begun = post('newChat');
    await sleep(80);
    await post('say', { text: 'SAY İki.' });
    await begun;
    await until((s) => !s.chat.busy && s.chat.items.length >= 2);
    await post('say', { text: 'SAY Üç.' });
    const { items } = await until((s) => !s.chat.busy && s.chat.items.length === 4 && s.chat);
    assert.deepEqual(items.map((i) => i.text), ['SAY İki.', 'İki.', 'SAY Üç.', 'Üç.']);
  }, { options: { env: { STAND_IN_LINGER: '900' } } }));

  test('it goes on where the talk cannot be kept', open([], async ({ dir, post, until }) => {
    mkdirSync(join(dir, '.kurgu', 'app', 'chat.json'), { recursive: true }); // nothing can be written over a folder
    for (const n of [2, 4]) {
      await post('say', { text: 'SAY Buradayım.' });
      const { items } = await until((s) => !s.chat.busy && s.chat.items.length === n && s.chat);
      assert.equal(items.at(-1).text, 'Buradayım.');
    }
  }));

  test('Claude goes through what was filmed, and the pictures come with the answers', open([], async ({ log, post, until }) => {
    await post('say', { text: 'RUN ["shots"]\nRUN ["best","gezi","2"]\nRUN ["look","gezi","1-3","--sound"]\nRUN ["measure"]\nSAY Baktım.' });
    await until((s) => !s.chat.busy && s.chat.items.length === 2);
    const results = notes(log).filter((n) => n.result).map((n) => n.result);
    assert.deepEqual(results.map(({ isError, content }) => [isError, ...content.map((c) => c.type)]), [[false, 'image', 'text'], [false, 'image', 'text'], [false, 'image', 'text'], [false, 'text']]);
    const [table, found, sound, light] = results.map(({ content }) => content.at(-1).text);
    assert.match(table, /^gezi 4\.00s, 2 shots/);
    assert.match(found, /^the best 2\.00s of gezi[\s\S]*^kurgu do "add gezi /m);
    assert.match(sound, /^loud parts /m);
    assert.match(light, /^ *source +light/);
  }, { before: async (dir) => { film(join(dir, 'gezi.mp4'), [{ seed: 1 }, { seed: 2 }], { sound: 'sine=330:d=4' }); await readIn('gezi.mp4')(dir); } }));

  test('a Claude Code that does not start is told, and the talk goes on', async () => {
    const bad = join(tempDir(), 'claude.exe');
    writeFileSync(bad, 'not a program');
    await open([], async ({ post, until }) => {
      for (const n of [2, 4]) {
        await post('say', { text: 'Merhaba' });
        const { items } = await until((s) => !s.chat.busy && s.chat.items.length === n && s.chat);
        assert.equal(items.at(-1).trouble, 'broken');
      }
    }, { options: { claude: { program: [bad] } } })();
  });

  test('stopping it leaves alone what the user began', open(['uzun.mp4', 'say.mp4'], async ({ log, post, until, state }) => {
    await post('edit', { ops: 'add uzun; speed c1 0.4' });
    await post('final', {});
    await until((s) => s.final?.share > 0);
    await post('add', { names: ['say.mp4'] });
    await post('say', { text: 'RUN ["render","--final"]\nRUN ["ingest","say.mp4"]\nWAIT 60000\nSAY Bitti.' });
    await until(() => existsSync(log) && notes(log).some((n) => n.result));
    assert.match(notes(log).find((n) => n.result).result.content[0].text, /being made already/);
    await post('stop');
    await until((s) => !s.chat.busy);
    await until((s) => s.board.sources.length === 2 && !s.reading.length);
    assert.ok(state.final.share > 0, JSON.stringify(state.final));
    await post('stopFinal');
    await until((s) => s.final === true);
  }, { before: readIn('uzun.mp4') }));

  test('a change that waits for a file holds up nobody, and stopping takes it back', open(['say.mp4', 'uzun.mp4'], async ({ dir, log, post, until, state }) => {
    await post('edit', { ops: 'add say 0-4' });
    rmSync(join(dir, '.kurgu', 'src', 'uzun'), { recursive: true });
    await post('say', { text: 'RUN ["do","over uzun 0-1 at=0 pos=topleft"]\nSAY Koydum.' });
    await until((s) => s.live?.doing === 'Kurguyu değiştiriyor');
    await sleep(300);
    assert.equal((await post('edit', { ops: 'split 1' })).status, 200);
    assert.ok(!notes(log).some((n) => n.result), 'the change of Claude still waits');
    await post('stop');
    const { items } = await until((s) => !s.chat.busy && s.chat);
    assert.equal(items.at(-1).stopped, true);
    await sleep(2500);
    assert.deepEqual([state.board.clips.length, state.board.overs, project(dir).overs], [2, [], []]);
  }, { before: readIn('say.mp4', 'uzun.mp4') }));

  test('an answer is taken back to how it was before it, whatever was done in it', open(['say.mp4'], async ({ post, until, state }) => {
    await post('edit', { ops: 'add say 0-4' });
    await post('edit', { ops: 'trim c1 out=3' });
    const said = async (text) => { const n = state.chat.items.length + 2; await post('say', { text }); return until((s) => !s.chat.busy && s.chat.items.length === n && s.chat.items.at(-1)); };
    // It goes back a step itself and gives the numbers of the steps to others.
    const answer = await said('RUN ["undo"]\nRUN ["do","trim c1 out=2"]\nRUN ["do","text \'a\' 0-1"]\nSAY Tamam.');
    assert.deepEqual([answer.to, answer.mark], [3, state.board.mark]);
    await post('takeBack');
    await until((s) => s.board.version === 4 && s.board.total === 90 && !s.board.texts.length);
    const { mark } = state.board;
    // Taken back by hand; another step then gets its number, and that is not taken back with it.
    const again = await said('RUN ["do","text \'b\' 0-1"]\nSAY Yazdım.');
    assert.equal(again.to, 5);
    await post('undo');
    await until((s) => s.board.mark === mark);
    await post('edit', { ops: "text 'elle' 0-1" });
    await until((s) => s.board.version === 5);
    assert.notEqual(state.board.mark, again.mark);
    assert.equal((await post('takeBack')).status, 409);
    assert.deepEqual(state.board.texts.map((t) => t.text), ['elle']);
    // The usual case goes back in the history, so that it can be done once more.
    await said('RUN ["do","rm c1"]\nSAY Sildim.');
    await post('takeBack');
    await until((s) => s.board.version === 5 && s.board.last === 6 && s.board.clips.length === 1);
  }, { before: readIn('say.mp4') }));

  test('stopping it also stops what it is having done', open(['uzun.mp4'], async ({ dir, post, until, state }) => {
    await post('edit', { ops: 'add uzun; speed c1 0.4' });
    await post('say', { text: 'RUN ["render","--final"]\nSAY Bitti.' });
    await until((s) => s.live?.doing === 'Son hali hazırlıyor' && s.final);
    await new Promise((r) => { setTimeout(r, 1200); });
    await post('stop');
    await until((s) => !s.chat.busy);
    assert.equal(state.chat.items[1].stopped, true);
    assert.deepEqual(readdirSync(dir).filter((f) => /final|Bitenler/.test(f)), []);
    await until((s) => s.final === true);
  }, { before: readIn('uzun.mp4') }));

  test('a second message waits its turn; what the user does meanwhile is not taken back', open(['say.mp4'], async ({ log, post, until, state }) => {
    await post('edit', { ops: 'add say 0-4' });
    const now = join(tempDir(), 'simdi');
    await post('say', { text: `UNTIL ${now}\nRUN ["do","trim c1 out=3"]\nSAY Bir.` });
    await post('say', { text: 'SAY İki.' });
    await until((s) => s.chat.waiting.length === 1);
    await post('edit', { ops: "text 'elle' 0-1" });
    writeFileSync(now, '');
    await until((s) => !s.chat.busy && s.chat.items.length === 4);
    assert.deepEqual(state.chat.items.map((i) => i.text.split('\n').at(-1)), ['SAY Bir.', 'Bir.', 'SAY İki.', 'İki.']);
    assert.equal(state.chat.items[1].from, undefined);
    // It is told at once, with the answer of the command.
    const { result } = notes(log).find((n) => n.result);
    assert.match(result.content.at(-1).text, /meanwhile the user changed by hand: text 'elle' 0-1/);
  }, { before: readIn('say.mp4') }));

  test('an old sign-in is told, the talk is kept and goes on', async () => {
    const dir = tempDir(['say.mp4']);
    // It is the same computer: a talk is found again only from the folder it was held in.
    const options = { home: tempDir() };
    let session;
    await open([], async ({ post, until, asked }) => {
      await post('open', { dir });
      await until((s) => s.house.open === dir);
      await post('say', { text: 'FAIL login' });
      const { items } = await until((s) => !s.chat.busy && s.chat.items.length === 2 && s.chat);
      assert.equal(items[1].trouble, 'login');
      await post('login');
      assert.deepEqual(asked, [['login']]);
      await post('say', { text: 'SAY Buradayım.' });
      await until((s) => !s.chat.busy && s.chat.items.length === 4);
      session = JSON.parse(readFileSync(join(dir, '.kurgu', 'app', 'chat.json'), 'utf8')).session;
      assert.ok(session);
    }, { options })();
    await open([], async ({ post, until, log, state }) => {
      await post('open', { dir });
      await until((s) => s.house.open === dir && s.chat.items.length === 4);
      await post('model', { model: 'opus' });
      await post('say', { text: 'SAY Yine ben.' });
      await until((s) => !s.chat.busy && s.chat.items.length === 6);
      const { argv } = notes(log).findLast((n) => n.argv);
      assert.equal(argv[argv.indexOf('--resume') + 1], session);
      assert.equal(argv[argv.indexOf('--model') + 1], 'opus');
      await post('newChat');
      await until((s) => !s.chat.items.length);
      assert.equal(state.house.model, 'opus');
    }, { options })();
  });
});

test('a change that is refused is told in Turkish, and not as an operation that nobody wrote', async () => {
  const dir = tempDir(['top.mp4', 'foto.jpg']);
  for (const f of ['top.mp4', 'foto.jpg']) await ingestFile(dir, join(dir, f));
  await edit(dir, 'canvas 640x360 fps=30; add top 0-0.3; area c1 20%,50% 12%,20% follow blur=60; photo foto light=10');
  const told = async (work) => { try { await work(); return 'went well'; } catch (e) { return inTurkish(e); } };
  assert.match(await told(() => edit(dir, "color c1 look='yok.cube'")), /^Renk dosyası yerinde değil: yok\.cube/);
  assert.match(await told(() => edit(dir, Array(13).fill('area c1 50%,50% 40%,40% blur=20').join('; '))), /^Üst üste çok fazla ayar/);
  assert.equal(await told(() => edit(dir, 'rm c9')), 'Olmadı: no clip "c9" (clips: c1)');
  rmSync(join(dir, 'foto.jpg'));
  copyFileSync(media('sessiz.mp4'), join(dir, 'foto.mp4'));
  assert.match(await told(() => ingestFile(dir, join(dir, 'foto.mp4'), { id: 'foto' })), /^foto\.mp4 bir fotoğraf değil, ama foto fotoğraf olarak düzenlenmiş/);
  // Its small copy would do; here that is gone, too.
  for (const gone of ['top.mp4', '.kurgu/src/top']) rmSync(join(dir, gone), { recursive: true });
  assert.match(await told(() => edit(dir, 'trim c1 out+=1.5')), /^Dosya yerinde değil: .*top\.mp4\. İçinde takip edilen bir yer var/);
});

test('what goes wrong is said in Turkish', () => {
  assert.equal(inTurkish(new Error('a video of 2:05 cannot be made that small; it needs at least 9 MB, or has to get shorter')), '2:05 uzunluğundaki video bu kadar küçülmez. En az 9 MB gerekiyor.');
  assert.equal(inTurkish(new Error('nothing to undo')), 'Geri alınacak bir şey yok.');
  assert.match(inTurkish(new Error('something new')), /^Olmadı: something new$/);
  for (const [said, tr] of [
    ['op 1 "steady o1": o1 shows logo, which has see-through parts; it was drawn, not filmed', /^logo çizilmiş bir görüntü/],
    ['c1 shows a photo; nothing trembles in it', /^Fotoğraf titremez/],
    ['there is no clip with a video', /video yok/],
    ['steady is measured at one frame rate; give canvas fps= by itself first', /kare hızı/],
  ]) assert.match(inTurkish(new Error(said)), tr);
  assert.match(inTurkish(new Error('reading kesik film.mp4 failed: Invalid NAL unit size (1 > 0). | Error')), /^kesik film\.mp4 okunamadı/);
  assert.match(inTurkish(new Error("EPERM: operation not permitted, mkdir 'D:\\Tatil\\.kurgu'")), /^Buraya yazılamadı: D:\\Tatil\\\.kurgu\. Klasöre yazma izni/);
  const dir = tempDir();
  writeFileSync(join(dir, 'yarim.cube'), 'LUT_3D_SIZE 3\n0 0 0\n');
  const said = (name) => { try { tableOf({ dir }, name); } catch (e) { return inTurkish(e); } };
  assert.match(said('film.cube'), /^Renk dosyası yerinde değil: film\.cube\./);
  assert.match(said('yarim.cube'), /^yarim\.cube okunamadı\. Başka bir renk dosyası/);
  for (const full of ['ENOSPC: no space left on device, write', 'encoding a fade failed: av_interleaved_write_frame(): No space left on device']) assert.match(inTurkish(new Error(full)), /^Disk dolu/);
});
