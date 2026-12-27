// The project that is open in the window, when others work on it, things are missing or work breaks off.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { get as ask } from 'node:http';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { startServer } from '../src/app/server.mjs';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { notes, open, readIn } from './house.mjs';
import { media, tempDir } from './helpers.mjs';

// Never the real one: its answers come from the stand-in, whatever is installed here.
const agyLog = join(tempDir(), 'agy');
Object.assign(process.env, { KURGU_NET: 'http://127.0.0.1:9', KURGU_AGY: fileURLToPath(new URL('./stand-in-agy.mjs', import.meta.url)), AGY_LOG: agyLog, AGY_ANSWER: join(tempDir(), 'answer') });
writeFileSync(process.env.AGY_ANSWER, JSON.stringify({ language: 'Turkish', said: [{ from: 0.2, to: 1, who: 'biri', words: 'Selam.', tone: 'cheerful' }] }));
const project = (dir) => JSON.parse(readFileSync(join(dir, 'kurgu.json'), 'utf8'));
// Pictures as they are pasted, one of each colour.
const pasteIn = async (post, dir, ...colours) => {
  const made = (c, codec) => spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `color=${c}:s=64x64`, '-frames:v', '1', '-c:v', codec, '-f', 'image2pipe', '-']).stdout.toString('base64');
  const names = [];
  for (const c of colours) names.push((await post('paste', { dir, data: made(c, 'png'), view: made(c, 'mjpeg') })).body.name);
  return names;
};
const pastedIn = (dir) => readdirSync(join(dir, '.kurgu', 'app', 'pasted')).filter((f) => /small/.test(f)).map((f) => f.split('.')[0]).sort();
const calm = (s) => s.preview.version === s.board.version && !s.preview.busy && !s.reading.length;
const answers = (n) => (s) => !s.chat.busy && s.chat.items.length === n && s.chat.items.at(-1);

describe('the open project', { concurrency: 3 }, () => {
  test('the folder of kurgu is thrown away while the window is open: all of it is made again', open(['say.mp4', 'sessiz.mp4'], async ({ dir, post, until, state }) => {
    await until(calm);
    const { url } = state.preview;
    rmSync(join(dir, '.kurgu'), { recursive: true });
    await until((s) => s.board.version === 0 && s.board.sources.every((x) => x.sig) && calm(s) && s.preview.url !== url);
    assert.equal((await post('edit', { ops: 'rm c1', base: state.board.version })).status, 200);
    await until((s) => s.board.clips.length === 1 && calm(s));
    assert.equal((await post('undo')).status, 200);
  }, { before: async (dir) => { await readIn('say.mp4', 'sessiz.mp4')(dir); await edit(dir, 'add say 0-2; add say 3-4'); } }));

  test('a change that comes too late is followed by how it is now', open(['say.mp4'], async ({ dir, house, post, until, state }) => {
    rmSync(join(dir, '.kurgu', 'history'), { recursive: true });
    assert.equal((await post('edit', { ops: 'rm c1', base: 2 })).status, 409);
    assert.equal(house.desk.parts.board.version, 0, 'known before the answer comes');
    await until((s) => s.board.version === 0);
    assert.equal((await post('edit', { ops: 'rm c1', base: state.board.version })).status, 200);
  }, { before: async (dir) => { await readIn('say.mp4')(dir); await edit(dir, 'add say 0-2'); await edit(dir, 'add say 3-4'); } }));

  test('what was only half read in is read in when the folder is opened', open(['say.mp4', 'foto.jpg'], async ({ until, state, w }) => {
    await until((s) => s.board.sources.every((x) => x.sig) && !s.reading.length);
    assert.deepEqual(state.board.sources.map((s) => [s.id, s.kind]), [['say', 'video'], ['foto', 'image']]);
    // The window says so, with the names.
    const told = w.history.flatMap((h) => (h.part === 'reading' ? h.value : h.part === 'all' ? h.value.reading ?? [] : []));
    assert.deepEqual([...new Set(told.map((r) => r.name))].sort(), ['foto.jpg', 'say.mp4']);
  }, { before: async (dir) => { await readIn('say.mp4', 'foto.jpg')(dir); for (const id of ['say', 'foto']) rmSync(join(dir, '.kurgu', 'src', id, 'meta.json')); } }));

  test('what kurgu makes itself is no file of the user, neither while it is made nor when it is gone', open(['say.mp4'], async ({ dir, post, until, state, w }) => {
    await until(calm);
    assert.equal((await post('edit', { ops: 'freeze 1; reverse c1', base: state.board.version })).status, 200);
    await until((s) => s.board.clips.length === 3 && s.board.sources.every((x) => x.sig) && calm(s));
    await sleep(500);
    const made = () => { const { sources } = JSON.parse(readFileSync(join(dir, 'kurgu.json'), 'utf8')); return Object.entries(sources).map(([id, s]) => [id, s.made?.how]).sort(); };
    const all = [['say', undefined], ['say_back', 'back'], ['say_still', 'still']];
    assert.deepEqual(made(), all);
    rmSync(join(dir, '.kurgu', 'src', 'say_still'), { recursive: true });
    rmSync(join(dir, '.kurgu', 'made'), { recursive: true });
    await edit(dir, 'mute c1');
    await until((s) => s.board.version === state.board.version && s.board.clips.some((c) => c.mute) && s.board.sources.every((x) => x.sig) && calm(s));
    assert.deepEqual(made(), all);
    assert.deepEqual(w.history.flatMap((h) => (h.part === 'reading' ? h.value : [])), []);
  }, { before: async (dir) => { await readIn('say.mp4')(dir); await edit(dir, 'add say 0-2'); } }));

  test('what cannot be read again says so once', open(['say.mp4', 'sessiz.mp4'], async ({ dir, until, state, post }) => {
    const { reading: [wrong] } = await until((s) => s.reading[0]?.error && s);
    assert.match(wrong.error, /^sessiz\.mp4 (okunamadı|açılamadı)/);
    await post('forget', { id: wrong.id });
    await edit(dir, 'add say 0-1');
    await until((s) => s.board.version === 1 && calm(s));
    await sleep(300);
    assert.deepEqual(state.reading, []);
  }, { before: async (dir) => { await readIn('say.mp4', 'sessiz.mp4')(dir); rmSync(join(dir, '.kurgu', 'src', 'sessiz', 'meta.json')); writeFileSync(join(dir, 'sessiz.mp4'), 'bozuk'); } }));

  test('a file that has changed is read in again while the window still plays it', open(['uzun.mp4'], async ({ dir, house, cookie, until, state }) => {
    const [{ sig }] = state.board.sources;
    // The window has asked for the film and reads on when it needs more of it.
    const film = await new Promise((done, refuse) => { ask(`${house.origin}/media/proxy/uzun.mp4?v=${sig}`, { headers: { cookie: cookie() } }, done).on('error', refuse); });
    const whole = statSync(join(dir, '.kurgu', 'src', 'uzun', 'proxy.mp4')).size;
    copyFileSync(media('say.mp4'), join(dir, 'uzun.mp4'));
    house.desk.add([join(dir, 'uzun.mp4')]);
    await until((s) => s.board.sources[0].dur === 6 && !s.reading.length);
    assert.notEqual(state.board.sources[0].sig, sig);
    // It gets what it was promised.
    let size = 0;
    for await (const part of film) size += part.length;
    assert.equal(size, whole);
  }, { before: readIn('uzun.mp4') }));

  test('Claude is told which clips nobody has reviewed yet', open(['say.mp4', 'sessiz.mp4'], async ({ dir, log, post, until }) => {
    const answers = async (...runs) => {
      const from = existsSync(log) ? notes(log).length : 0;
      await post('say', { text: `${runs.map((r) => `RUN ${JSON.stringify(r)}`).join('\n')}\nSAY Oldu.` });
      await until((s) => s.chat.busy);
      await until((s) => !s.chat.busy);
      return notes(log).slice(from).filter((n) => n.result).map((n) => /^note: (.*) new since the last review.*$/m.exec(n.result.content.map((c) => c.text ?? '').join('\n'))?.[0] ?? null);
    };
    // What was there before is not his work, and a change of a clip makes no new one.
    assert.deepEqual(await answers(['do', 'vol c1 -3']), [null]);
    const said = (what) => `note: ${what} new since the last review; it sees what trembles, is dark or stands out by its sound, so run it before you tell the user that you are done: review`;
    assert.deepEqual(await answers(['do', 'add sessiz 0-1; add say 3-4'], ['do', 'fit c2 zoom=1.2'], ['show'], ['review'], ['do', 'fit c2 zoom=1.3']), [said('c2 c3 are'), said('c2 c3 are'), null, null, null]);
    assert.deepEqual(await answers(['do', 'add say 4-5'], ['do', 'rm c4']), [said('c4 is'), null]);
    // Laid out anew the clips have the old names, and are new all the same.
    assert.deepEqual(await answers(['do', 'clear; add say 0-1; add sessiz 0-1']), [said('c1 c2 are')]);
  }, { before: async (dir) => { await readIn('say.mp4', 'sessiz.mp4')(dir); await edit(dir, 'add say 0-2'); } }));

  test('a preview that a newer change made useless is broken off, and what is ready of it stays', open(['uzun.mp4'], async ({ dir, post, until, state, w }) => {
    await until(calm);
    const pieces = () => readdirSync(join(dir, '.kurgu', 'seg')).filter((f) => /^\w+_\d+-\d+\.mp4$/.test(f));
    const from = w.history.length;
    let t = performance.now();
    await post('edit', { ops: 'color c1 light=10', base: 1 });
    await until((s) => s.board.version === 2 && calm(s), 120_000);
    const whole = performance.now() - t;
    const shares = w.history.slice(from).filter((h) => h.part === 'preview' && h.value.busy).map((h) => h.value.share ?? 0);
    assert.ok(shares.length > 5 && shares.length < 110 && shares.at(-1) > 0.5 && shares.every((x, i) => x >= (shares[i - 1] ?? 0)), `it tells how far it is: ${shares}`);
    assert.equal(pieces().length, 6);
    await post('edit', { ops: 'color c1 light=30', base: 2 });
    await until((s) => s.preview.share > 0.6, 120_000);
    t = performance.now();
    await post('undo');
    await until((s) => s.board.version === 1 || s.board.version === 2, 1000);
    await until((s) => s.board.clips[0].tone.light === 10 && calm(s));
    // How many pieces there are tells below that the work was broken off; the time only that nothing waited for it.
    assert.ok(performance.now() - t < whole, `${performance.now() - t} ms, all of it takes ${whole}`);
    const kept = pieces().length;
    assert.ok(kept > 6 && kept < 12, `${kept}`);
    // Nothing half done is left behind, and the rest is made when it is wanted again.
    assert.deepEqual(readdirSync(join(dir, '.kurgu', 'seg')).filter((f) => /tmp/.test(f)), []);
    await post('redo');
    await until((s) => s.board.clips[0].tone.light === 30 && calm(s), 120_000);
    assert.deepEqual([pieces().length, state.preview.error], [12, null]);
  }, { before: async (dir) => { await readIn('uzun.mp4')(dir); await edit(dir, 'add uzun 0-60'); } }));

  test('a picture that is still being drawn when its project is closed is not there any more, which is no error', open(['say.mp4'], async ({ ask, post, until }) => {
    await until(calm);
    const asked = [0, 10, 20].map((frame) => ask('still', { frame }));
    await post('leave');
    for (const got of await Promise.all(asked)) assert.ok(got.status === 200 && (got.data || got.body === null), JSON.stringify(got).slice(0, 200));
    assert.deepEqual(await ask('still', { frame: 0 }), { status: 200, type: 'application/json', body: null });
  }, { before: async (dir) => { await readIn('say.mp4')(dir); await edit(dir, 'add say 0-2'); } }));

  test('a photo that is changed again before anybody could see it is no mistake', open(['uzun.mp4', 'foto.jpg'], async ({ get, post, until, state }) => {
    await until((s) => s.board.sources.length === 2 && !s.reading.length);
    const sigOf = (id) => state.board.sources.find((s) => s.id === id).sig;
    const first = sigOf('foto');
    // The strip of a long film keeps the photo waiting, and meanwhile a slider is pulled on.
    const strip = get(`/media/strip/uzun.jpg?v=${sigOf('uzun')}`);
    const photo = get(`/media/proxy/foto.mp4?v=${first}`);
    assert.equal((await post('edit', { ops: 'photo foto light=30', base: state.board.version })).status, 200);
    assert.equal((await strip).status, 200);
    assert.equal((await photo).status, 204);
    await until(() => sigOf('foto') !== first);
    assert.equal((await get(`/media/proxy/foto.mp4?v=${sigOf('foto')}`)).status, 200);
  }, { before: async (dir) => { await readIn('uzun.mp4', 'foto.jpg')(dir); await edit(dir, 'photo foto light=20'); } }));

  test('while a new try is under way the old error is gone', open(['say.mp4'], async ({ dir, post, until, w }) => {
    await until((s) => s.preview.error);
    renameSync(join(dir, 'baska.yer'), join(dir, 'say.mp4'));
    const from = w.history.length;
    await post('drawAgain');
    await until((s) => s.preview.url && !s.preview.busy);
    assert.deepEqual(w.history.slice(from).filter((h) => h.part === 'preview' && h.value.error), []);
  }, { before: async (dir) => {
    await readIn('say.mp4')(dir);
    await edit(dir, 'add say 0-2');
    renameSync(join(dir, 'say.mp4'), join(dir, 'baska.yer'));
    rmSync(join(dir, '.kurgu', 'src', 'say'), { recursive: true });
  } }));

  test('subtitles without their video say what to do first', open([], async ({ dir, house, until }) => {
    writeFileSync(join(dir, 'video.srt'), '1\n00:00:00,000 --> 00:00:02,000\nİyi günler\n\n');
    house.desk.add([join(dir, 'video.srt')]);
    const { reading: [{ error }] } = await until((s) => s.reading[0]?.error && s);
    assert.match(error, /Önce bir video ekle/);
    assert.equal(existsSync(join(dir, 'kurgu.json')), false);
  }));
});

describe('an answer of Claude', { concurrency: 3 }, () => {
  test('that only read files in has nothing to take back, one that also put them to use has', open(['dik.mp4', 'say.mp4'], async ({ dir, post, until, state }) => {
    await post('say', { text: 'RUN ["ingest","dik.mp4"]\nRUN ["show"]\nSAY Okudum.' });
    const first = await until(answers(2));
    assert.deepEqual([first.mark, project(dir).canvas.w], [undefined, 360]);
    await post('say', { text: 'RUN ["ingest","say.mp4"]\nRUN ["do","add dik 0-1"]\nSAY Ekledim.' });
    const second = await until(answers(4));
    assert.deepEqual([second.from, second.to, second.mark], [0, 1, state.board.mark]);
    await post('takeBack');
    await until((s) => s.board.version === 0 && !s.board.clips.length);
    assert.deepEqual([project(dir).canvas.w, state.board.sources.length], [360, 2]);
  }));

  test('in a folder where only a photo was: the shape a video gives is not taken away', open(['foto.jpg', 'dik.mp4'], async ({ post, until, state }) => {
    await post('say', { text: 'RUN ["ingest","dik.mp4"]\nSAY Okudum.' });
    assert.equal((await until(answers(2))).mark, undefined);
    assert.equal((await post('takeBack')).status, 409);
    await post('say', { text: 'RUN ["do","canvas 640x640"]\nSAY Kare yaptım.' });
    assert.equal((await until(answers(4))).mark, state.board.mark);
    await post('takeBack');
    await until((s) => s.board.canvas.h === 640 && s.board.canvas.w === 360);
  }, { before: readIn('foto.jpg') }));

  test('what somebody else changes meanwhile is not taken back with it', open(['say.mp4'], async ({ dir, post, until, state }) => {
    const now = join(tempDir(), 'simdi');
    await post('say', { text: `RUN ["do","rm c1"]\nUNTIL ${now}\nSAY Sildim.` });
    await until((s) => s.board.clips.length === 1);
    await edit(dir, "text 'elle' 0-1");
    await until((s) => s.board.texts.length === 1);
    writeFileSync(now, '');
    assert.equal((await until(answers(2))).mark, undefined);
    // Also when it comes between two changes of its own.
    const then = join(tempDir(), 'sonra');
    await post('say', { text: `RUN ["do","text 'bir' 0-1"]\nUNTIL ${then}\nRUN ["do","text 'iki' 0-1"]\nSAY Yazdım.` });
    await until((s) => s.board.texts.length === 2);
    await edit(dir, 'trim c2 out=2.5');
    writeFileSync(then, '');
    assert.equal((await until(answers(4))).mark, undefined);
    assert.equal(state.board.texts.length, 3);
    await post('say', { text: 'RUN ["do","rm c2"]\nSAY Sildim.' });
    assert.equal((await until(answers(6))).mark, state.board.mark);
  }, { before: async (dir) => { await readIn('say.mp4')(dir); await edit(dir, 'add say 0-1; add say 2-3'); } }));

  test('that is cut short does not get the words of the one before', open(['say.mp4'], async ({ dir, post, until }) => {
    await post('say', { text: 'SAY Birinci cevap burada.' });
    await until(answers(2));
    await post('say', { text: 'WAIT 9000\nSAY Geç.' });
    await until((s) => s.chat.busy && s.live);
    await post('open', { dir: tempDir(), sure: true });
    await until((s) => s.house.open !== dir);
    const kept = join(dir, '.kurgu', 'app', 'chat.json');
    for (let i = 0; i < 100 && JSON.parse(readFileSync(kept, 'utf8')).items.length < 4; i++) await sleep(50);
    const { text, stopped } = JSON.parse(readFileSync(kept, 'utf8')).items.at(-1);
    assert.deepEqual([text, stopped], ['', true]);
  }, { before: readIn('say.mp4') }));

  test('hears of work that broke down, and goes on', open(['say.mp4'], async ({ log, post, until }) => {
    const working = () => process._getActiveHandles().filter((h) => h.spawnargs?.some((a) => /hand\.mjs$/.test(a)) && h.exitCode === null);
    await until(calm);
    const before = new Set(working());
    await post('say', { text: 'RUN ["look","0-3"]\nRUN ["show"]\nSAY Baktım.' });
    let fresh = [];
    for (let i = 0; i < 800 && !fresh.length; i++) { fresh = working().filter((h) => !before.has(h)); await sleep(5); }
    for (const h of fresh) h.kill();
    const { text } = await until(answers(2));
    assert.equal(text, 'Baktım.');
    const [first, second] = notes(log).filter((n) => n.result).map((n) => n.result);
    assert.match(first.content[0].text, /^error: the work broke off/);
    assert.deepEqual([first.isError, second.isError], [true, false]);
  }, { before: async (dir) => { await readIn('say.mp4')(dir); await edit(dir, 'add say 0-3'); } }));
});

describe('files that were made', () => {
  test('stand in the talk and can be played or shown where they lie, also when the project is opened again', open(['say.mp4', 'foto.jpg'], async ({ dir, asked, post, until, state }) => {
    await until(calm);
    await post('say', { text: 'RUN ["render","--final"]\nRUN ["photo","foto"]\nRUN ["look","0"]\nSAY Hazır.' });
    const item = await until(answers(2));
    assert.equal(item.files.length, 2);
    const [film, photo] = item.files.map((f) => f.name);
    assert.deepEqual([dirname(film), /_final\.mp4$/.test(film), dirname(photo), /\.jpg$/.test(photo)], ['Bitenler', true, '.', true]);
    for (const f of [film, photo]) assert.ok(existsSync(join(dir, f)), f);
    assert.deepEqual(asked.splice(0), [['reveal', join(dir, film)]], 'the folder of the film opens by itself');
    assert.equal((await post('playMade', { dir, name: film })).status, 200);
    assert.equal((await post('showMade', { dir, name: photo })).status, 200);
    assert.deepEqual(asked, [['play', join(dir, film)], ['reveal', join(dir, photo)]]);
    // Nothing else can be opened with it, and not in another project.
    for (const body of [{ dir, name: 'say.mp4' }, { dir, name: '..\\x.mp4' }, { dir: tempDir(), name: film }, { dir }]) assert.equal((await post('showMade', body)).status, 400);
    // What the user has made by the button stands there, too.
    await post('final', {});
    const { who, files: [mine] } = await until((s) => s.chat.items[2]);
    // One of the same shape takes the place of the one before.
    assert.deepEqual([who, mine.name], ['made', film]);
    rmSync(join(dir, photo));
    const { status, body } = await post('playMade', { dir, name: photo });
    assert.deepEqual([status, body.error], [400, `Dosya bulunamadı: ${photo}`]);
    // Kept with the talk.
    await post('leave');
    await post('open', { dir });
    await until((s) => s.house.open === dir && s.chat?.items.length === 3);
    assert.equal((await post('showMade', { dir, name: mine.name })).status, 200);
  }, { before: async (dir) => { await readIn('say.mp4', 'foto.jpg')(dir); await edit(dir, 'add say 0-1'); } }));
});

describe('what Claude wants Neon to watch', () => {
  test('goes to Google only when the user says yes, and no more when they take it back', open(['say.mp4'], async ({ dir, log, post, until, state }) => {
    const results = () => notes(log).filter((n) => n.result).map((n) => n.result.content[0].text);
    const sent = () => (existsSync(agyLog) ? notes(agyLog).filter((n) => n.media).length : 0);
    const RUN = (...args) => `RUN ${JSON.stringify(['watch', ...args])}`;
    await until(calm);
    assert.deepEqual(state.neon, { allowed: false, asking: null });
    // No: neither this time nor for the rest of this answer.
    await post('say', { text: `${RUN('say')}\n${RUN('tl')}\nSAY Olmadı.` });
    assert.deepEqual(await until((s) => s.neon.asking), { what: 'say' });
    assert.equal(state.live.doing, 'Senden cevap bekliyor');
    await post('neon', { yes: false });
    await until(answers(2));
    for (const text of results()) assert.match(text, /^error: the user does not want Neon to watch/);
    assert.deepEqual([results().length, sent(), state.neon], [2, 0, { allowed: false, asking: null }]);
    // Stopped while it waits for the answer; a yes that comes after that starts nothing.
    await post('say', { text: `${RUN('tl', '0-1')}\nSAY Geç.` });
    assert.deepEqual(await until((s) => s.neon.asking), { what: 'tl' });
    await post('stop');
    await until(answers(4));
    assert.equal(state.neon.asking, null);
    await post('neon', { yes: true });
    await sleep(300);
    assert.deepEqual([state.neon.allowed, existsSync(join(dir, '.kurgu', 'neon', 'allowed')), sent()], [false, false, 0]);
    // Yes: from then on it is not asked again, and the words are known.
    await post('say', { text: `${RUN('say')}\n${RUN('say', '0-1')}\nRUN ["words","say"]\nSAY Dinledim.` });
    await until((s) => s.neon.asking);
    await post('neon', { yes: true });
    await until(answers(6));
    const [first, second, words] = results().slice(-3);
    assert.match(first, /watched by Neon[\s\S]*biri: "Selam\." \(cheerful\)/);
    assert.match(second, /watched by Neon/);
    assert.match(words, /Selam\./);
    assert.deepEqual([sent(), state.neon], [2, { allowed: true, asking: null }]);
    await post('neon', { yes: false });
    await post('say', { text: `${RUN('say', '1-2')}\nSAY Yine.` });
    await until((s) => s.neon.asking);
    await post('neon', { yes: false });
    await until(answers(8));
    assert.equal(sent(), 2);
    // Two at once are one question, and it names what would be sent.
    await post('say', { text: 'BOTH [["watch","Ne oluyor?","say","0-1.5"],["watch","tl","0-1.5"]]\nSAY Durdu.' });
    assert.deepEqual(await until((s) => s.neon.asking), { what: 'say' });
    process.env.AGY_WAIT = '60000';
    await post('neon', { yes: true });
    for (let i = 0; i < 400 && sent() < 3; i++) await sleep(50);
    // Taken back while one is being watched: that ends, and the other is not sent.
    await post('neon', { yes: false });
    await until(answers(10));
    for (const text of results().slice(-2)) assert.match(text, /^error: the user does not want Neon to watch/);
    assert.deepEqual([sent(), state.neon], [3, { allowed: false, asking: null }]);
    delete process.env.AGY_WAIT;
  }, { before: async (dir) => { await readIn('say.mp4')(dir); await edit(dir, 'add say 0-2'); } }));
});

test('a picture that waited for its turn when the project was closed is there again afterwards', open([], async ({ dir, post, w, state }) => {
  const [first, next] = await pasteIn(post, dir, 'red', 'blue');
  await post('say', { text: 'WAIT 20000' });
  await w.until((s) => s.chat.busy);
  await post('say', { text: 'Şuna bak', pictures: [first] });
  await post('say', { text: 'Buna da', pictures: [next] });
  await w.until((s) => s.chat.waiting.length === 2);
  await post('leave', { sure: true });
  await w.until((s) => !s.house.open);
  await post('open', { dir });
  await w.until((s) => s.house.open === dir && s.chat);
  assert.deepEqual([state.chat.draft, state.chat.drafted], ['Şuna bak\nBuna da', [first, next]]);
  assert.deepEqual(pastedIn(dir), [first, next].sort());
}));

test('a picture that is not sent yet outlives a new talk and another project; without its file nothing is sent', open([], async ({ dir, post, w, log }) => {
  const [kept, other] = await pasteIn(post, dir, 'red', 'blue');
  await post('newChat', { pictures: [kept] });
  assert.deepEqual(pastedIn(dir), [kept]);
  await post('open', { dir: tempDir() });
  await w.until((s) => s.house.open !== dir && s.house.open);
  await post('open', { dir });
  await w.until((s) => s.house.open === dir && s.chat);
  assert.deepEqual(pastedIn(dir), [kept]);
  const refused = await post('say', { text: 'Şunlara bak', pictures: [kept, other] });
  assert.deepEqual([refused.status, refused.body.error], [400, 'Yapıştırdığın bir resim artık yerinde değil. Kutudan çıkarıp yeniden yapıştır.']);
  assert.ok(!existsSync(log), 'Claude was not asked');
  // What nobody has asked for in a day goes when the project is opened.
  const old = (Date.now() - 25 * 3600_000) / 1000;
  for (const f of readdirSync(join(dir, '.kurgu', 'app', 'pasted'))) utimesSync(join(dir, '.kurgu', 'app', 'pasted', f), old, old);
  await post('leave', { sure: true });
  await w.until((s) => !s.house.open);
  await post('open', { dir });
  await w.until((s) => s.house.open === dir && s.chat);
  assert.deepEqual(pastedIn(dir), []);
}));

test('an address the user wrote is still known after the project was opened again', open([], async ({ dir, post, w, log }) => {
  await post('say', { text: 'Logomuz ornek.invalid sitesinde\nSAY Tamam.' });
  await w.until(answers(2));
  await post('leave', { sure: true });
  await w.until((s) => !s.house.open);
  await post('open', { dir });
  await w.until((s) => s.house.open === dir && s.chat?.items.length === 2);
  await post('say', { text: `RUN ${JSON.stringify(['get', 'https://ornek.invalid/']).replaceAll('.', '\\u002e')}` });
  await w.until(answers(4));
  assert.match(notes(log).filter((x) => x.result).at(-1).result.content.at(-1).text, /ornek\.invalid cannot be reached/);
}));

test('stopped before the question came up: it does not come up', open([], async ({ dir, post, until, state }) => {
  const working = () => process._getActiveHandles().filter((h) => h.spawnargs?.some((a) => /hand\.mjs$/.test(a)) && h.exitCode === null).length;
  await post('say', { text: 'RUN ["watch","tl"]\nSAY Geç.' });
  // The project is being made for it.
  for (let i = 0; i < 1000 && !working(); i++) await sleep(5);
  await post('stop');
  for (let i = 0; i < 200 && !existsSync(join(dir, 'kurgu.json')); i++) await sleep(20);
  await sleep(500);
  assert.equal(state.neon.asking, null);
  await until((s) => !s.chat.busy);
}));

test('a window whose line was ended is told nothing more', async () => {
  let line;
  const server = await startServer({ page: tempDir(), post() {}, media: () => null, enter(send, end) { line = { send, end }; send({ part: 'all' }); return () => {}; } });
  try {
    const door = await fetch(server.door(), { redirect: 'manual' });
    const res = await fetch(`${server.origin}/api/events`, { headers: { cookie: door.headers.get('set-cookie').split(';')[0] } });
    line.send({ part: 'bye' });
    line.end();
    line.send({ part: 'house' });
    assert.equal(await res.text(), 'data: {"part":"all"}\n\ndata: {"part":"bye"}\n\n');
    await sleep(50); // a mistake would come by itself
  } finally { await server.close(); }
});
