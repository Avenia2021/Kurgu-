// The finished films, and the studio as the window drives it.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listFilms, poster, READY, setAside } from '../src/app/outputs.mjs';
import { awake } from '../src/app/windows.mjs';
import { findBrowser } from '../src/closed.mjs';
import { UserError } from '../src/errors.mjs';
import { openFilm } from '../src/film.mjs';
import { addIdeas, STUDIO } from '../src/studio.mjs';
import { media, probeJson, tempDir } from './helpers.mjs';
import { notes, open, readIn } from './house.mjs';

// No test asks the real Neon.
process.env.KURGU_AGY = fileURLToPath(new URL('./stand-in-agy.mjs', import.meta.url));
process.env.AGY_LOG = join(tempDir(), 'agy');
const SCENE = 'export const film = { seconds: 1 };\nexport function draw(x, t, k) { x.fillStyle = "#c83214"; x.fillRect(0, 0, k.w, k.h); }';
const RUN = (...args) => `RUN ${JSON.stringify(args)}`;
const CUT = `${RUN('do', 'canvas 640x360; add say 0-1')}\nSAY Film hazır`;

describe('the finished films', () => {
  const made = () => {
    const dir = tempDir();
    mkdirSync(join(dir, 'Bitenler', 'Kum'), { recursive: true });
    copyFileSync(media('say.mp4'), join(dir, 'Bitenler', 'Kum', 'Kum_yatay.mp4'));
    copyFileSync(media('dikine.mp4'), join(dir, 'Bitenler', '1 #ş %41.mp4'));
    writeFileSync(join(dir, 'Bitenler', 'bozuk.mp4'), 'x');
    writeFileSync(join(dir, 'Bitenler', 'not.txt'), 'x');
    return dir;
  };

  test('are all that lie there, with a picture of each', async () => {
    const dir = made();
    assert.deepEqual(await listFilms(tempDir()), []);
    const films = await listFilms(dir);
    assert.deepEqual(films.map((f) => f.name).sort(), ['1 #ş %41.mp4', 'Kum/Kum_yatay.mp4']);
    const kum = films.find((f) => f.folder === 'Kum');
    assert.deepEqual([kum.title, kum.ready, kum.w > kum.h, kum.seconds > 1], ['Kum_yatay', false, true, true]);
    const file = await poster(dir, '1 #ş %41.mp4');
    const { streams: [{ width, height }] } = probeJson(file, '-show_streams');
    assert.ok(width === 480 && height === 270);
    const { mtimeMs } = statSync(file);
    assert.equal(statSync(await poster(dir, '1 #ş %41.mp4')).mtimeMs, mtimeMs);
    for (const bad of ['../kurgu.json', '../../x.mp4', 'yok.mp4', 'not.txt', '']) await assert.rejects(() => poster(dir, bad), UserError, bad);
  });

  test('are set aside without taking room twice, and taking one out never takes the film', async () => {
    const dir = made();
    const film = join(dir, 'Bitenler', 'Kum', 'Kum_yatay.mp4');
    const aside = join(dir, 'Bitenler', READY, 'Kum', 'Kum_yatay.mp4');
    setAside(dir, 'Kum/Kum_yatay.mp4', true);
    setAside(dir, 'Kum/Kum_yatay.mp4', true);
    assert.equal(statSync(aside).ino, statSync(film).ino);
    const films = await listFilms(dir);
    assert.deepEqual(films.filter((f) => f.ready).map((f) => f.name).sort(), ['Kum/Kum_yatay.mp4', `${READY}/Kum/Kum_yatay.mp4`]);
    setAside(dir, 'Kum/Kum_yatay.mp4', false);
    assert.deepEqual([existsSync(aside), existsSync(film)], [false, true]);
    // What lies only there is the film itself.
    mkdirSync(join(dir, 'Bitenler', READY, 'Tek'), { recursive: true });
    copyFileSync(media('say.mp4'), join(dir, 'Bitenler', READY, 'Tek', 'Tek.mp4'));
    assert.throws(() => setAside(dir, `${READY}/Tek/Tek.mp4`, false), /only there/);
    assert.ok(existsSync(join(dir, 'Bitenler', READY, 'Tek', 'Tek.mp4')));
  });
});

const scenes = [{ at: '0-10', see: 'sayaç', from: 'say 0-5' }];
const before = async (dir) => { await readIn('say.mp4')(dir); await addIdeas(dir, JSON.stringify([{ title: 'Kum saati', line: 'x', seconds: 10, shapes: ['16:9'], scenes }, { title: 'Taş', line: 'y', seconds: 10, shapes: ['16:9'], scenes }])); };
// What the stand-in does, by a file that lies there before the house does.
const planned = (plan) => { const file = join(tempDir(), 'plan.json'); writeFileSync(file, JSON.stringify(plan)); return file; };
const PLAN = [['Make this film, from', CUT, true], ['Look at this film', 'SAY NOTHING', true]];

describe('the studio in the window', () => {
  test('makes a film, which is then opened, watched and changed by hand', open(['say.mp4'], async ({ dir, post, get, until, state, house, asked, log }) => {
    assert.deepEqual([state.studio.ideas.length, state.studio.way, state.house.studioModel, state.house.film], [2, null, 'opus', null]);
    const does = (what, more = {}) => post('studio', { root: dir, does: what, ...more });
    assert.equal((await post('studio', { root: `${dir}x`, does: 'start' })).status, 400);
    assert.equal((await does('close')).status, 400);
    assert.equal((await does('way', { way: 'free' })).status, 400);
    assert.equal((await does('approve', { id: 'f1' })).status, 200);
    await until((s) => s.studio.run?.doing);
    assert.equal(house.working, true);
    // The film that is being made cannot be opened; the video of the user goes on as ever.
    const film = join(dir, STUDIO, 'f1-kum-saati');
    assert.match((await post('open', { dir: film })).body.error, /şu an yapılıyor/);
    assert.equal((await post('edit', { ops: 'add say 0-2', base: 0 })).status, 200);
    await until((s) => !s.studio.run && s.studio.films?.length === 1);
    const [f] = state.studio.films;
    assert.deepEqual([f.name, f.idea, asked.filter(([w]) => w === 'reveal').length], ['Kum saati/Kum saati_yatay.mp4', 'f1', 0]);
    const url = (kind) => `/media/${kind}/${encodeURIComponent(f.name)}?v=${f.mark}`;
    const [film1, pic] = [await get(url('made'), { range: 'bytes=0-99' }), await get(url('poster'))];
    assert.deepEqual([film1.status, film1.headers.get('content-type'), pic.status, pic.headers.get('content-type')], [206, 'video/mp4', 200, 'image/jpeg']);
    assert.equal((await get('/media/made/..%2Fkurgu.json')).status, 204);
    await post('showFilm', { root: dir, name: f.name });
    assert.equal(asked.at(-1)[1], join(dir, 'Bitenler', 'Kum saati', 'Kum saati_yatay.mp4'));
    await does('setAside', { name: f.name });
    await until((s) => s.studio.films.length === 2);

    await post('openFilm', { root: dir, id: 'f1' });
    await until((s) => s.house.film?.id === 'f1' && s.board.clips.length === 1);
    assert.deepEqual([state.house.open, state.house.root, state.chat.items.some((i) => i.text === 'Film hazır')], [film, dir, true]);
    assert.equal(house.studio.root, dir);
    // The recordings are only lent to it.
    assert.match((await post('remove', { dir: film, files: [{ id: 'say' }] })).body.error, /bütün filmler/);
    assert.ok(existsSync(join(dir, 'say.mp4')));
    // The same Claude goes on, and knows now that somebody is there.
    await post('say', { text: 'SAY Buradayım' });
    await until((s) => !s.chat.busy && s.chat.items.at(-1).text === 'Buradayım');
    assert.match(notes(log).filter((n) => n.text).at(-1).text, /^\[window v1/);
    assert.ok(notes(log).filter((n) => n.argv).at(-1).argv.includes('--resume'));
    // A wish waits until it is off the timeline.
    await does('wish', { id: 'f1', text: 'kısalsın' });
    await until((s) => s.studio.run?.wait?.why === 'open');
    await post('open', { dir });
    await until((s) => s.house.film === null && s.board.clips.length === 1);
    await until((s) => s.studio.run?.step === 'change' || s.studio.ideas[0].files.length > 0);
    await until((s) => !s.studio.run);
    assert.deepEqual(state.house.recent, []);
  }, { before, options: { env: { STAND_IN_PLAN: planned([...PLAN, ['The user has seen', 'SAY Kısalttım', true]]) } } }));

  test('what is agreed or taken back in the studio holds for what is open on the timeline, too', open(['say.mp4'], async ({ dir, post, until, state, house, log }) => {
    const does = (what, more = {}) => post('studio', { root: dir, does: what, ...more });
    await does('way', { way: 'free', sure: true });
    await post('openFilm', { root: dir, id: 'f1' });
    await until((s) => s.house.film?.id === 'f1');
    await post('say', { text: 'WAIT 60000' });
    for (let i = 0; !existsSync(log) || !notes(log).some((n) => n.text); i++) { assert.ok(i < 200); await new Promise((r) => { setTimeout(r, 50); }); }
    assert.ok(notes(log).filter((n) => n.argv).at(-1).argv.join(' ').includes('Bash'));
    await does('way', { way: 'plain' });
    await until((s) => !s.chat.busy);
    await post('say', { text: 'SAY Buradayım' });
    await until((s) => !s.chat.busy && s.chat.items.at(-1).text === 'Buradayım');
    assert.ok(!notes(log).filter((n) => n.argv).at(-1).argv.join(' ').includes('Bash'));
    assert.equal(state.neon.allowed, false);
    await does('say', { text: RUN('watch', 'say') });
    await until((s) => s.studio.talk.asking === 'neon');
    await does('neon', { yes: true });
    await until((s) => s.neon.allowed === true);
    await until((s) => !s.studio.talk.busy);
  }, { before: async (dir) => { await before(dir); await openFilm(dir, 'f1'); } }));

  test('a scene that no camera filmed is drawn in the closed area, and not where the user wants none', { skip: !findBrowser() && 'no Edge or Chrome' }, open(['say.mp4'], async ({ dir, post, until, state, log }) => {
    const does = (what, more = {}) => post('studio', { root: dir, does: what, ...more });
    const said = () => notes(log).filter((n) => n.result).map((n) => n.result);
    for (const [id, way] of [['f1', 'closed'], ['f2', 'plain']]) {
      await does('way', { way });
      await does('approve', { id });
      await until((s) => !s.studio.run && s.studio.ideas.find((i) => i.id === id).state === 'done');
    }
    const project = (folder) => JSON.parse(readFileSync(join(dir, STUDIO, folder, 'kurgu.json'), 'utf8'));
    assert.deepEqual([project('f1-kum-saati').clips.map((c) => c.src), project('f2-tas').clips.map((c) => c.src)], [['say', 'sahne'], ['say']]);
    const [, written, made] = said();
    assert.deepEqual([written.content[0].type, /a source now/.test(made.content[0].text)], ['image', true]);
    assert.ok(said().some((r) => r.isError && /no drawn scenes/.test(r.content[0].text)));
    // Each was told what holds for it.
    const guides = notes(log).filter((n) => n.argv).map((n) => n.argv.join(' '));
    assert.ok(guides.some((g) => /maker-closed\.md/.test(g)) && guides.some((g) => /maker-plain\.md/.test(g)));
    assert.equal(state.studio.known.files, 1);
  }, { before, options: { env: { STAND_IN_PLAN: planned([['Make this film, from', `${RUN('do', 'canvas 320x180; add say 0-1')}\n${RUN('draw', 'sahne', SCENE)}\n${RUN('draw', 'sahne', 'make')}\n${RUN('do', 'add sahne 0-1')}\nSAY Film hazır`, true], PLAN[1]]) } } }));

  test('another folder asks first; closing the house ends the film but not what was made of it', open(['say.mp4'], async ({ dir, post, until, state, house }) => {
    const other = tempDir();
    await post('studio', { root: dir, does: 'approve', id: 'f2' });
    await until((s) => s.studio.run?.doing);
    await post('open', { dir: other });
    await until((s) => s.house.wish);
    assert.match(state.house.wish.why, /stüdyo film yapıyor/);
    await post('stay');
    await post('open', { dir: other, sure: true });
    await until((s) => s.house.open === other && s.studio.ideas.length === 0);
    assert.equal(house.working, false);
    assert.equal(JSON.parse(readFileSync(join(dir, STUDIO, 'studyo.json'), 'utf8')).ideas[1].state, 'making');
  }, { before, options: { env: { STAND_IN_PLAN: planned([['Make this film, from', 'WAIT 60000', true]]) } } }));
});

test('the computer is kept awake for as long as somebody wants it', { skip: process.platform !== 'win32' }, async () => {
  const lives = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const pid = awake(true, 'bir');
  assert.ok(lives(pid));
  assert.equal(awake(true, 'iki'), pid);
  assert.equal(awake(true, 'iki'), pid);
  awake(false, 'bir');
  await new Promise((r) => { setTimeout(r, 1500); });
  assert.ok(lives(pid));
  assert.equal(awake(false, 'iki'), null);
  for (let i = 0; i < 100 && lives(pid); i++) await new Promise((r) => { setTimeout(r, 100); });
  assert.equal(lives(pid), false);
});
