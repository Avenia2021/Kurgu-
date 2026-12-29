// The studio as it is seen and used, in a real browser.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { write } from '../src/drawing.mjs';
import { openFilm, renderFilm } from '../src/film.mjs';
import { addIdeas, changeStudio, readStudio } from '../src/studio.mjs';
import { media, tempDir } from './helpers.mjs';
import { eventually, pages, seen, skip } from './page.mjs';

const { copy, open } = pages('say.mp4', 'sessiz.mp4');
const RUN = (...args) => `RUN ${JSON.stringify(args)}`;
const CUT = `${RUN('do', 'canvas 640x360; add say 0-1')}\nSAY Film hazır`;
const PLAN = [['Make this film, from', CUT, true], ['Look at this film', 'SAY NOTHING', true]];
const planned = (plan) => { const file = join(tempDir(), 'plan.json'); writeFileSync(file, JSON.stringify(plan)); return { env: { STAND_IN_PLAN: file } }; };
const scenes = [{ at: '0-4', see: 'Sayaç döner', say: 'Zaman akıyor', from: 'say 0-4' }, { at: '4-10', see: 'Sessizlik', sound: 'rüzgâr' }];
const IDEAS = [{ title: 'Kum saati', line: 'Bir sayaç akar', style: 'masal', seconds: 10, shapes: ['16:9'], scenes }, { title: '<b>Taş</b>', line: 'y', seconds: 12 }];
const text = (page, query) => page.evaluate((q) => { const e = document.querySelector(q); return e && !e.closest('[hidden]') ? e.innerText : null; }, query);
const has = (page, query, words) => page.until((q, w) => { const e = document.querySelector(q); return e && !e.closest('[hidden]') && e.innerText.includes(w); }, query, words);
const press = (page, box, words) => page.until((q, w) => { const b = [...document.querySelectorAll(`${q} button`)].find((x) => x.innerText.trim() === w && !x.disabled); b?.click(); return !!b; }, box, words);
const enter = async (page, dir, ideas = IDEAS) => { if (ideas.length) await addIdeas(dir, JSON.stringify(ideas)); const n = readStudio(dir).ideas.length; await page.click('#views [data-view="studio"]'); await page.until((k) => window.kurgu.state.studio?.ideas.length === k && !document.querySelector('#studio').hidden, n); };
const shot = async (page, name) => { if (process.env.SHOTS) await page.shot(join(process.env.SHOTS, `${name}.png`)); };

describe('the studio', { concurrency: 3, skip }, () => {
  test('from an idea to a film that is watched, set aside and changed by hand', open('add say 0-3', async ({ page, dir, asked }) => {
    await enter(page, dir);
    // The one that is not worked out yet is shown first, and cannot be made.
    await has(page, '#concept h1', '<b>Taş</b>');
    assert.equal(await page.evaluate(() => document.querySelector('#approve').disabled), true);
    await page.click('[data-idea="f1"]');
    await has(page, '#concept', 'Zaman akıyor');
    await shot(page, '1-konsept');
    // How films are made is asked once, and nothing begins without an answer.
    await page.click('#approve');
    await page.until(() => document.querySelector('#ways').open);
    await shot(page, '2-yol');
    await page.key('Escape');
    assert.equal(readStudio(dir).ideas[0].state, 'new');
    await page.click('#approve');
    await page.click('[data-way="free"]');
    await page.until(() => window.kurgu.state.studio.way === 'free' && window.kurgu.state.studio.run);
    // It holds for the talk beside the timeline, too, and that says so.
    assert.equal(await page.evaluate(() => document.querySelector('#code').textContent), 'Serbest kod açık');
    await has(page, '#run', 'Kum saati');
    await shot(page, '3-yapılıyor');
    await page.until(() => !window.kurgu.state.studio.run && window.kurgu.state.studio.ideas[0].state === 'done');
    await has(page, '#concept', 'Kum saati_yatay.mp4');
    await has(page, '#way', 'serbest kod');
    // The keys of the timeline do nothing here.
    await page.key('Delete');
    assert.equal(await page.evaluate(() => window.kurgu.state.board.clips.length), 1);

    await page.click('#outputs');
    await page.until(() => document.querySelector('.poster img')?.naturalWidth > 0);
    await shot(page, '4-çıktılar');
    await page.click('.poster');
    await page.until(() => { const v = document.querySelector('#screen video'); return document.querySelector('#screen').open && v.readyState >= 2 && v.videoWidth === 640; });
    await page.key('Escape');
    await page.until(() => !document.querySelector('#screen').open && !document.querySelector('#screen video').hasAttribute('src'));
    await press(page, '#films', 'Paylaşılacaklara ayır');
    await press(page, '#films', 'Ayrıldı');
    await press(page, '#films', 'Klasörde göster');
    await page.until(() => window.kurgu.state.studio.films.length === 1);
    assert.equal(asked.at(-1)[0], 'reveal');

    await press(page, '#films', 'Değiştir');
    await page.click('#openfilm');
    await page.until(() => window.kurgu.state.house.film?.id === 'f1' && document.querySelector('#studio').hidden && window.kurgu.state.board.clips.length === 1);
    await has(page, '#leavefilm', 'Filmden çık');
    await shot(page, '5-film çizelgede');
    await page.click('#leavefilm');
    await page.until(() => !window.kurgu.state.house.film && !document.querySelector('#studio').hidden);
    await page.until(() => window.kurgu.state.board.clips[0].out > 60);
  }, { options: planned(PLAN) }));

  test('what was stopped goes on with one button', open('add say 0-3', async ({ page, dir }) => {
    await enter(page, dir);
    await page.click('#ideawords');
    await page.type('uzun düşün');
    await page.key('Enter');
    await page.until(() => window.kurgu.state.studio.talk.busy);
    await page.key('Enter');
    await has(page, '#ideatalk', 'Durduruldu');
    await page.click('#goon');
    await page.click('[data-way="plain"]'); // nobody has chosen that here yet
    await page.until(() => window.kurgu.state.studio.talk.items.length === 3 && window.kurgu.state.studio.talk.busy);
    assert.equal(await page.evaluate(() => window.kurgu.state.studio.talk.items[2].text), 'uzun düşün');
    assert.equal(await page.evaluate(() => document.querySelector('#goon')), null);
    await page.click('#ideawords');
    await page.key('Enter');
    await page.until(() => !window.kurgu.state.studio.talk.busy);
    assert.equal(await page.evaluate(() => window.kurgu.state.studio.talk.items[3].stopped), true);
  }, { options: planned([['uzun', 'WAIT 20000\nSAY Düşündüm', true]]) }));

  test('a talk about an idea changes the concept beside it, and what is being written stays', open('add say 0-3', async ({ page, dir }) => {
    await enter(page, dir);
    await page.click('[data-idea="f1"]');
    await has(page, '#ideaabout', 'Kum saati');
    await page.click('#ideawords');
    await page.type('daha kısa');
    await page.key('Enter');
    await has(page, '#concept', '8 saniye');
    await has(page, '#ideatalk', 'Kısalttım');
    assert.equal(await page.evaluate(() => document.querySelector('#ideawords').value), '');
    // What can be thought up depends on how films are made, so that is asked first.
    await page.click('#think');
    await page.click('[data-way="plain"]');
    await page.until(() => window.kurgu.state.studio.way === 'plain');
    await has(page, '#ideatalk', 'Buldum');
    await has(page, '#ideas', 'Yepyeni');
    await press(page, '#ideatalk', 'Yepyeni');
    await has(page, '#concept h1', 'Yepyeni');
    await press(page, '#concept', 'Kenara at');
    await has(page, '#ideas', 'Kenara atılanlar (1)');
    await shot(page, '6-konuşma');
  }, { options: planned([['daha kısa', `${RUN('idea', 'set', 'f1', '{"seconds":8}')}\nSAY Kısalttım`], ['Then think up', `${RUN('idea', 'add', JSON.stringify({ title: 'Yepyeni', line: 'z', seconds: 15, scenes }))}\nSAY Buldum`]]) }));

  test('the loop is set to an end and stopped again', open('add say 0-3', async ({ page, dir }) => {
    await enter(page, dir, []);
    await has(page, '#films', 'Çıktılar');
    await page.click('#tolerate');
    await shot(page, '7-döngü');
    await page.evaluate(() => { document.querySelector('#endtime').value = new Date(Date.now() + 3_600_000).toTimeString().slice(0, 5); document.querySelector('#count').value = 2; });
    await press(page, '#looping', 'Başlat');
    await page.click('[data-way="plain"]');
    await has(page, '#run', 'ya da 2 film sonra bitecek');
    await has(page, '#run', 'Yeni fikir arıyor');
    // While it only looks for ideas there is no film to be finished, so it is over at once.
    await press(page, '#run', 'Döngüyü bitir');
    await page.until(() => !window.kurgu.state.studio.run);
    await has(page, '#run', 'yapılmıyor');
    assert.equal(existsSync(join(dir, 'Bitenler')), false);
  }, { options: planned([['The loop is on', 'WAIT 60000', true]]) }));

  // A film that is done, without having it made.
  const done = async (dir, id = 'f1') => {
    mkdirSync(join(dir, 'Bitenler', 'Bir'), { recursive: true });
    copyFileSync(media('say.mp4'), join(dir, 'Bitenler', 'Bir', 'Bir_yatay.mp4'));
    await changeStudio(dir, (s) => { Object.assign(s.ideas.find((i) => i.id === id), { state: 'done', files: [{ shape: '16:9', name: 'Bitenler/Bir/Bir_yatay.mp4', seconds: 5 }] }); });
  };
  const wish = (page) => page.evaluate(() => { const b = document.querySelector('#wish textarea'); return [b?.value, document.activeElement === b]; });

  test('a film can be given hours, says how it is getting on, and is told that it is enough', open('add say 0-3', async ({ page, dir }) => {
    await enter(page, dir, [{ ...IDEAS[0], seconds: 4 }]);
    await page.until(() => { const e = document.querySelector('#effort'); if (!e) return false; e.value = '180'; e.dispatchEvent(new Event('change')); return true; });
    await page.click('#approve');
    await page.click('[data-way="closed"]');
    await has(page, '#concept', '1. tur, 0 kez daha iyisi çıktı, 3 saat kaldı.');
    await shot(page, '6-uğraşıyor');
    assert.equal(readStudio(dir).ideas[0].effort, 180);
    await page.click('#enough');
    await has(page, '#concept', 'Bu turdan sonra bitiyor.');
    await has(page, '#concept', '1 kez yeniden denendi, ilk hali daha iyi kaldı.');
    assert.equal(await page.evaluate(() => document.querySelector('#effort').value), '60');
    await shot(page, '7-uğraşıldı');
    assert.ok(await page.evaluate(() => !!document.querySelector('#more')));
  }, { options: planned([['^Make this film', CUT.replace('0-1', '0-4')], ['^Look at this film', 'SAY NOTHING'], ['^This film is finished', 'SAY WEAK: 1. Başı'], ['^The film is good enough', 'WAIT 4000\nSAY Denedim'], ['^Here are two', 'SAY BETTER: SAME']]) }));

  test('a wish that is being written outlives what changes around it', open('add say 0-3', async ({ page, dir, post }) => {
    await addIdeas(dir, JSON.stringify([...IDEAS, { title: 'Üç', line: 'z', seconds: 9, scenes }]));
    await done(dir);
    await enter(page, dir, []);
    await page.click('[data-idea="f1"]');
    await page.click('#wish textarea');
    await page.type('müzik ');
    await post('studio', { root: dir, does: 'approve', id: 'f3' });
    await page.until(() => window.kurgu.state.studio.run?.id === 'f3');
    await page.type('kısıl');
    await post('studio', { root: dir, does: 'stop' });
    await page.until(() => !window.kurgu.state.studio.run);
    await page.type('sın');
    assert.deepEqual(await wish(page), ['müzik kısılsın', true]);
  }, { options: planned([['Make this film', 'WAIT 60000', true]]) }));

  test('another folder brings its own films, and one whose studio cannot be read shows the timeline', open('add say 0-3', async ({ page, dir, post }) => {
    const [other, broken] = await Promise.all([copy('add say 0-1'), copy('add say 0-1')]);
    await addIdeas(dir, JSON.stringify(IDEAS));
    await done(dir);
    await post('open', { dir: other });
    await page.until((d) => window.kurgu.state.house.open === d, other);
    await seen(page);
    await addIdeas(other, JSON.stringify({ title: 'Öteki', line: 'x', seconds: 9, scenes }));
    await done(other);
    await post('open', { dir });
    await page.until((d) => window.kurgu.state.house.open === d && window.kurgu.state.studio?.root === d, dir);
    await seen(page);
    await enter(page, dir, []);
    await page.click('[data-idea="f1"]');
    await page.click('#wish textarea');
    await page.type('yarım');
    await post('open', { dir: other });
    await page.until((d) => window.kurgu.state.studio?.root === d, other);
    await page.click('[data-idea="f1"]');
    await has(page, '#concept h1', 'Öteki');
    assert.equal((await wish(page))[0], '');
    await page.until(() => window.kurgu.state.studio.films?.length === 1);
    await press(page, '#concept', 'İzle');
    await page.until(() => document.querySelector('#screen').open);
    await page.key('Escape');
    await seen(page);
    mkdirSync(join(broken, 'Studyo'), { recursive: true });
    writeFileSync(join(broken, 'Studyo', 'studyo.json'), '{');
    await post('open', { dir: broken });
    await page.until((d) => window.kurgu.state.house.open === d && document.querySelector('#studio').hidden && document.querySelector('#views').hidden, broken);
    await has(page, '#toast', 'studyo.json');
  }));

  test('says why it stands still and offers what helps', open('add say 0-3', async ({ page, dir, asked }) => {
    await enter(page, dir);
    await page.click('[data-idea="f1"]');
    await page.click('#approve');
    await page.click('[data-way="closed"]');
    await has(page, '#way', 'kapalı alan');
    await has(page, '#run', 'girişin süresi dolmuş');
    await has(page, '#goon', 'Sürdür');
    await shot(page, '9-giriş');
    await press(page, '#run', 'Girişi yenile');
    for (let i = 0; i < 100 && asked.at(-1)?.[0] !== 'login'; i++) await new Promise((r) => { setTimeout(r, 50); });
    assert.equal(asked.at(-1)[0], 'login');
  }, { options: planned([['Make this film', 'FAIL login', true]]) }));

  test('in a small window everything can still be reached', open('add say 0-3', async ({ page, dir }) => {
    await enter(page, dir);
    await page.click('[data-idea="f1"]');
    await has(page, '#concept', 'Zaman akıyor');
    await shot(page, '8-küçük');
    const over = await page.evaluate(() => ['#studio', '#line', '#middle', '#brain', '#ideas'].filter((q) => { const e = document.querySelector(q); const r = e.getBoundingClientRect(); return e.scrollWidth > e.clientWidth + 1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1; }));
    assert.deepEqual(over, []);
  }, { size: { width: 900, height: 600 } }));
});

const PICTURE = (colour) => `export const film = { seconds: 1 };\nexport const knobs = { zemin: '${colour}', yazi: 'Şimdilik\\ntohum.' };\nexport function draw(x, t, k) { x.fillStyle = k.knobs.zemin; x.fillRect(0, 0, k.w, k.h); k.say(x, k.knobs.yazi); }`;
const POST = { kind: 'post', title: 'Tohum', line: 'Küçük tohum, koca gölge', shapes: ['4:5'], scenes: [{ see: 'Ağacın gölgesi', say: 'Şimdilik tohum.' }, { see: 'Tarla' }] };
const POST_PLAN = [['only gather', 'SAY Liste'], ['Now be the judge', `${RUN('idea', 'add', JSON.stringify(POST))}\nSAY Bir post buldum`],
  ['^Draw this post', `${RUN('draw', 'gorsel1', PICTURE('#c83214'), '&&', 'draw', 'gorsel2', PICTURE('#1432c8').replace("export const knobs = { zemin: '#1432c8', yazi: 'Şimdilik\\ntohum.' };\n", '').replaceAll('k.knobs.zemin', "'#1432c8'").replace('k.say(x, k.knobs.yazi);', ''))}\nSAY Çizdim`], ['^Look at this post', 'SAY NOTHING']];
describe('a post in the studio', { skip }, () => {
  test('is asked for, made, and seen side by side', open('', async ({ page, dir, asked }) => {
    await page.click('#views [data-view="studio"]');
    await page.click('#thinkpost');
    await page.until(() => document.querySelector('#ways').open);
    await page.click('[data-way="closed"]');
    await page.until(() => window.kurgu.state.studio?.ideas.length === 1 && !window.kurgu.state.studio.talk.busy);
    await page.click('[data-idea="f1"]');
    await has(page, '#ideas', 'Post, 2 görsel');
    await has(page, '#concept', '2. görsel');
    assert.doesNotMatch(await text(page, '#concept'), /undefined|saniye/);
    assert.equal(await page.evaluate(() => document.querySelector('#effort')), null); // hours of work are for films
    await page.click('#approve');
    await has(page, '#run', 'Çiziyor');
    await page.until(() => !window.kurgu.state.studio.run && window.kurgu.state.studio.ideas[0].state === 'done');
    await page.until(() => { const all = [...document.querySelectorAll('.pictures img')]; return all.length === 2 && all.every((i) => i.naturalWidth === 1080 && i.naturalHeight === 1350); });
    const buttons = () => page.evaluate(() => [...document.querySelectorAll('#concept button')].map((b) => b.innerText.trim()).filter(Boolean));
    // One of them has knobs. Neither the timeline nor the calendar is offered.
    assert.deepEqual(await buttons(), ['Klasörü aç', 'Kenara at', 'Düzenle', 'Değiştir']);
    await shot(page, 'post');
    await page.click('#openfolder');
    await eventually(() => asked.at(-1)?.[0] === 'reveal');
    assert.match(asked.at(-1)[1], /Tohum_02\.png$/);
    await page.click('#outputs');
    await has(page, '#films', 'Çıktılar');
    assert.equal(await page.evaluate(() => window.kurgu.state.studio.films.length), 0); // no film to be shared
  }, { files: [], options: planned(POST_PLAN) }));

  test('is turned by hand, and gets a new file for it', open('add say 0-1', async ({ page, dir, post }) => {
    await addIdeas(dir, JSON.stringify({ ...POST, scenes: POST.scenes.slice(0, 1) }));
    const { dir: at } = await openFilm(dir, 'f1');
    await write(at, 'gorsel1', PICTURE('#c83214'));
    await renderFilm(at);
    await changeStudio(dir, (s) => { s.ideas[0].state = 'done'; });
    await post('studio', { root: dir, does: 'films' });
    await page.click('#views [data-view="studio"]');
    await page.until(() => document.querySelector('[data-idea="f1"]'));
    await page.click('[data-idea="f1"]');
    await press(page, '.pictures', 'Düzenle');
    await page.until(() => document.querySelector('#drawer').open && document.querySelector('#drawer figure span').hidden && !document.querySelector('#drawer figure').classList.contains('busy'));
    assert.equal(await page.evaluate(() => document.querySelector('#drawer .main').disabled), true);
    assert.equal(await page.evaluate(() => document.querySelector('#drawer textarea').value), 'Şimdilik\ntohum.');
    await shot(page, 'post-düzenle');
    await page.evaluate(() => { const e = document.querySelector('#drawer [name=zemin]'); e.value = '#14c832'; e.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.click('#drawer .main');
    await page.until(() => !document.querySelector('#drawer').open);
    await page.until(() => document.querySelector('.pictures img').src.includes('Tohum_01-2.png') && document.querySelector('.pictures img').naturalWidth === 1080);
    assert.ok(existsSync(join(dir, 'Bitenler', 'Tohum', 'Tohum_01.png'))); // the one before stays
  }));
});
