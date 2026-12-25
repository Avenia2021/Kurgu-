import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, cpSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { make, write } from '../src/drawing.mjs';
import { edit } from '../src/edit.mjs';
import { BITS, tempDir } from './helpers.mjs';
import { eventually, pages, project, seen, skip } from './page.mjs';

// Never the real one, whatever is installed here.
Object.assign(process.env, { KURGU_AGY: fileURLToPath(new URL('./stand-in-agy.mjs', import.meta.url)), AGY_ANSWER: join(tempDir(), 'answer') });
writeFileSync(process.env.AGY_ANSWER, JSON.stringify({ language: 'Turkish', said: [{ from: 0.2, to: 1, who: 'biri', words: 'Selam.', tone: 'cheerful' }] }));
const { open } = pages('say.mp4', 'sessiz.mp4', 'foto.jpg', 'muzik.mp3');
const { open: openQuiet } = pages('say.mp4', 'sessiz.mp4', 'konusma.wav');

describe('the window', { concurrency: 3, skip }, () => {
  test('from an empty folder to a video', open(null, async ({ page, dir, board, version, frameSeen, playhead }) => {
    await page.until(() => document.querySelectorAll('#found li').length === 2);
    assert.equal(await page.evaluate(() => document.querySelector('#stage .hint').textContent), 'Soldan dosyalarını ekle.');
    await page.click('#found li:nth-child(1) input'); // not the photo
    assert.equal(await page.evaluate(() => document.querySelector('#found .main').textContent), 'Ekle');
    await page.click('#found .main');
    await page.until(() => document.querySelectorAll('#sources li').length === 1);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#found label')].map((l) => l.textContent)), ['foto.jpg']);
    await page.hover(...await page.at('#sources li'));
    await page.click('#sources .put');
    await version(1);
    await seen(page);
    const { total, clips } = await board();
    assert.deepEqual([total, clips.length, project(dir).clips[0].src], [180, 1, 'say']);
    await page.key('ArrowRight');
    await page.key('ArrowRight', { shift: true });
    assert.equal(await playhead(), 31);
    await page.until(() => !document.querySelector('video.show.on').seeking);
    assert.equal(await frameSeen(), 31);
    // It plays, with sound that is really there, and the clock runs with it.
    await page.key(' ');
    await page.until(() => window.kurgu.player.frame > 50);
    await page.key(' ');
    const at = await playhead();
    await new Promise((r) => { setTimeout(r, 200); });
    assert.equal(await playhead(), at);
  }, { files: ['foto.jpg', 'say.mp4'] }));

  test('a loop is begun in the box, tells how far it is, and is ended with a click', open('add say 0-2', async ({ page }) => {
    await page.click('#words');
    await page.type('/döngü 3 tur WAIT 2500');
    await page.key('Enter');
    await page.until(() => /^Döngü: 1\. tur \/ 3$/.test(document.querySelector('.looping .doing')?.textContent));
    if (process.env.LOOP_SHOT) await page.shot(process.env.LOOP_SHOT);
    await page.click('.looping button');
    await page.until(() => /Bu tur bitince duracak/.test(document.querySelector('.looping')?.textContent));
    await page.until(() => !document.querySelector('.looping') && document.querySelector('#talk').lastElementChild.textContent === 'Döngü bitti.');
  }));

  test('the files on the left can be narrowed down to one kind, also to what was drawn', open('add say 0-2', async ({ page, dir }) => {
    const chips = () => page.evaluate(() => [...document.querySelectorAll('#kinds button')].map((b) => `${b.textContent}${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}`).join(' '));
    const files = () => page.evaluate(() => [...document.querySelectorAll('#sources li')].map((li) => li.dataset.id).join(' '));
    assert.equal(await chips(), 'Hepsi* Video Foto Ses');
    const all = await files();
    await write(dir, 'adam', 'export const film = { seconds: 0.2 };\nexport function draw(x, t, k) { x.fillStyle = "red"; x.fillRect(0, 0, k.w, k.h); }');
    await make(dir, 'adam');
    await page.until(() => document.querySelectorAll('#kinds button').length === 5);
    await page.click('#sources li'); // a video, marked
    await page.click('#kinds button:nth-child(5)');
    assert.deepEqual([await chips(), await files()], ['Hepsi Video Foto Ses Çizim*', 'adam']);
    assert.equal(await page.evaluate(() => document.querySelectorAll('#sources li.on').length), 0);
    if (process.env.KIND_SHOT) await page.shot(process.env.KIND_SHOT);
    await page.click('#kinds button:nth-child(4)');
    assert.equal(await files(), 'muzik');
    await page.click('#kinds button:nth-child(1)');
    assert.equal(await files(), `${all} adam`);
  }));

  test('a slash opens the list of ready commands; a click or Tab puts one in the box', open('add say 0-2', async ({ page }) => {
    const list = () => page.evaluate(() => [document.querySelector('#orders').hidden, [...document.querySelectorAll('#orders b')].map((b) => b.textContent)]);
    await page.click('#words');
    await page.type('/');
    assert.deepEqual(await list(), [false, ['/izle', '/düzelt', '/kısalt', '/farklı', '/fikir', '/döngü', '/dur']]);
    if (process.env.ORDER_SHOT) await page.shot(process.env.ORDER_SHOT);
    await page.click('#orders button:nth-child(3)');
    assert.deepEqual([await page.evaluate(() => document.querySelector('#words').value), ...await list()], ['/kısalt ', true, []]);
    await page.evaluate(() => { document.querySelector('#words').value = ''; });
    await page.type('/i');
    assert.deepEqual((await list())[1], ['/izle']);
    await page.key('Tab');
    assert.equal(await page.evaluate(() => document.querySelector('#words').value), '/izle ');
    await page.key('Enter');
    await page.until(() => [...document.querySelectorAll('#talk .you')].some((e) => e.textContent.trim() === '/izle'));
  }));

  test('an edge that is pulled cuts there, and shows the frame it is at', open('add say 0-3; add say 4-6', async ({ page, dir, box, scale, version, settled, frameSeen, board }) => {
    const s = await scale();
    let b = await box('c1');
    const during = await page.drag([b.r - 3, b.y], [b.r - 3 - 30 * s, b.y], { look: async () => {
      await page.until(() => { const p = document.querySelector('.peek.on'); return p && p.readyState >= 2 && !p.seeking && p.want === undefined; });
      return [await frameSeen(), await page.evaluate(() => [document.querySelector('.tip').textContent, document.querySelector('[data-id="c2"]').piece.left])];
    } });
    assert.deepEqual(during, [59, ['2,0 sn (−1,0)', 60]]);
    await version(2);
    assert.deepEqual(project(dir).clips.map((c) => [c.in, c.out]), [[0, 2], [4, 6]]);
    await seen(page);
    assert.equal(await page.evaluate(() => document.querySelector('.peek').classList.contains('on')), false);
    // The left edge: the clip starts later and what follows closes up.
    b = await box('c2');
    await page.drag([b.l + 3, b.y], [b.l + 3 + 15 * await scale(), b.y]);
    await version(3);
    assert.deepEqual(project(dir).clips.map((c) => [c.in, c.out]), [[0, 2], [4.5, 6]]);
    assert.equal((await board()).total, 105);
    // Not further than there is film.
    b = await box('c2');
    await page.drag([b.r - 3, b.y], [b.r + 200, b.y]);
    await settled();
    assert.equal((await board()).version, 3);
    b = await box('c1');
    await page.drag([b.l + 3, b.y], [b.r + 100, b.y]);
    await version(4);
    assert.deepEqual(project(dir).clips.map((c) => [c.in, c.out])[0], [2 - 1 / 30, 2].map((x) => Math.round(x * 1e4) / 1e4));
    // Let go where it was: nothing has changed. Escape gives up.
    b = await box('c2');
    await page.drag([b.r - 3, b.y], [b.r - 60, b.y], { look: () => page.key('Escape') });
    await settled();
    assert.equal((await board()).version, 4);
    assert.equal((await box('c2')).r, b.r);
  }));

  test('the timeline shows the frames that are there', open('add say 1-5; speed c1 2; add sessiz 0-3; music say 0-5', async ({ page, box, scale, version, dir }) => {
    const cell = (id, k) => page.until((i, n, bits) => {
      const e = document.querySelector(`[data-id="${i}"]`);
      const { strip } = window.kurgu.state.board.sources.find((y) => y.id === e.piece.item.src);
      const w = (strip.w * 70) / strip.h;
      const c = e.querySelector('canvas');
      const { data } = c.getContext('2d').getImageData(0, 30, c.width, 1);
      if (!data[3]) return null;
      let v = 0;
      for (let b = 0; b < bits; b++) if (data[Math.floor(n * w + ((b + 0.5) * w) / bits) * 4] > 125) v |= 1 << b;
      return [v, ((n + 0.5) * w), strip.every];
    }, id, k, BITS);
    const s = await scale();
    for (const [id, k, from, speed] of [['c1', 0, 30, 2], ['c1', 1, 30, 2], ['c2', 1, 0, 1]]) {
      const [v, middle, every] = await cell(id, k);
      const wanted = from + (middle / s) * speed;
      assert.ok(v <= wanted + 0.5 && v > wanted - every - 0.5, `${id} ${k}: ${v}, wanted ${wanted}`);
    }
    // Loud and quiet: a second of tone, a second of silence.
    const wave = await page.until((px) => {
      const c = document.querySelector('[data-id="m1"] canvas').getContext('2d');
      const high = (f) => { const { data } = c.getImageData(Math.round(f * px / 3) * 3, 0, 1, 40); let n = 0; for (let y = 0; y < 40; y++) if (data[y * 4 + 3]) n++; return n; };
      return high(15) && [high(15), high(45), high(75)];
    }, s);
    assert.ok(wave[0] > 15 && wave[1] <= 2 && wave[2] > 15, `${wave}`);
    // A clip that runs twice as fast: the edge moves two frames of film for one of the timeline.
    const b = await box('c1');
    await page.drag([b.r - 3, b.y], [b.r - 3 - 15 * s, b.y]);
    await version(2);
    assert.deepEqual([project(dir).clips[0].in, project(dir).clips[0].out], [1, 4]);
  }));

  test('clips are carried to another place, files are dragged in', open('add say 0-2; add sessiz 0-1; add say 3-6', async ({ page, dir, box, version, settled, board }) => {
    const order = async () => (await board()).clips.map((c) => c.id);
    let [a, b] = [await box('c1'), await box('c3')];
    await page.drag([b.x, b.y], [a.l + 5, b.y], { look: async () => assert.equal(await page.evaluate(() => document.querySelector('.slot').style.left), '0px') });
    await version(2);
    assert.deepEqual(await order(), ['c3', 'c1', 'c2']);
    // Let go in its own place: nothing.
    a = await box('c1');
    await page.drag([a.x, a.y], [a.x + 12, a.y]);
    await settled();
    assert.equal((await board()).version, 2);
    // A photo between two clips.
    b = await box('c2');
    await page.drag(await page.at('#sources li[data-id="foto"]'), [b.l + 4, b.y]);
    await version(3);
    assert.deepEqual((await board()).clips.map((c) => [c.src, c.out - c.in]), [['say', 90], ['say', 60], ['foto', 120], ['sessiz', 30]]);
    // Music where it is let go, near the cut it jumps to it.
    const song = await page.at('.lane[data-kind="song"]');
    a = await box('c1');
    await page.drag(await page.at('#sources li[data-id="muzik"]'), [a.l + 5, song[1]]);
    await version(4);
    assert.deepEqual((await board()).music.map((m) => [m.src, m.at]), [['muzik', 90]]);
    // A click only shows the file.
    await page.click('#sources li[data-id="sessiz"]');
    await page.until(() => document.querySelector('#viewing b').textContent === 'sessiz.mp4' && document.querySelector('.peek.on')?.readyState >= 2);
    await page.key('Escape');
    assert.equal(await page.evaluate(() => document.querySelector('#viewing').hidden), true);
    assert.equal((await board()).version, 4);
    assert.equal(project(dir).clips.length, 4);
  }));

  test('titles: moved, made longer, written anew', open("add say 0-6; text 'Bir gün' 1-3; text 'Üstte\\nkalan' 2-4", async ({ page, dir, box, scale, version, board }) => {
    const s = await scale();
    let t = await box('t1');
    assert.notEqual(t.y, (await box('t2')).y); // they overlap, so each has a row
    await page.drag([t.x, t.y], [t.x + 20 * s, t.y]);
    await version(2);
    const spans = async () => (await board()).texts.map((x) => [x.start, x.end]);
    assert.deepEqual(await spans(), [[50, 110], [60, 120]]);
    // Its end jumps to the playhead when that is near.
    await page.evaluate(() => window.kurgu.player.seek(131));
    t = await box('t1');
    await page.drag([t.r - 2, t.y], [t.r - 2 + 21 * s + 5, t.y]);
    await version(3);
    assert.deepEqual((await spans())[0], [50, 131]);
    // With Alt it does not jump.
    t = await box('t1');
    await page.drag([t.l + 2, t.y], [t.l + 2 + 9 * s, t.y], { modifiers: 1 });
    await version(4);
    assert.deepEqual((await spans())[0], [59, 131]);
    await page.click('[data-id="t2"]', 2);
    await page.until(() => document.activeElement.tagName === 'TEXTAREA' && document.querySelector('.editor'));
    assert.equal(await page.evaluate(() => document.activeElement.value), 'Üstte\nkalan');
    await page.type("Annem'in \\ evi");
    await page.key('Enter', { shift: true });
    await page.type('; rm c1 # "x"');
    await page.key('Enter');
    await version(5);
    assert.deepEqual(project(dir).texts.map((x) => x.text), ['Bir gün', 'Annem\'in \\ evi\n; rm c1 # "x"']);
    // A new one at the playhead.
    await page.click('#title');
    await page.until(() => document.querySelector('.editor textarea') === document.activeElement);
    await page.type('Son');
    await page.click('.editor .main');
    await version(6);
    assert.deepEqual((await board()).texts.at(-1).text, 'Son');
    assert.deepEqual((await spans()).at(-1), [90, 180]); // the click has put the playhead there
    await page.evaluate(() => { const s = document.querySelector('#spot select'); s.value = 'top'; s.dispatchEvent(new Event('change')); });
    await version(7);
    assert.equal((await board()).texts.at(-1).pos, 'top');
    // How it comes and goes.
    const pick = (where, way) => page.evaluate((q, v) => { const s = document.querySelector(q); s.value = v; s.dispatchEvent(new Event('change')); }, `${where} select`, way);
    assert.deepEqual(await page.evaluate(() => ['#coming', '#going'].map((q) => document.querySelector(`${q} select`).value)), ['off', 'off']);
    await pick('#coming', 'pop');
    await version(8);
    await pick('#going', 'left');
    await version(9);
    const { enter, leave } = (await board()).texts.at(-1);
    assert.deepEqual([enter, leave], ['pop', 'left']);
    await pick('#coming', 'off');
    await version(10);
    assert.deepEqual(await page.evaluate(() => ['#coming', '#going'].map((q) => document.querySelector(`${q} select`).value)), ['off', 'left']);
    await page.key('Delete');
    await version(11);
    assert.equal((await board()).texts.length, 2);
    assert.equal(await page.evaluate(() => document.querySelector('#spot').hidden), true);
  }));

  test('music and pictures on top: moved and trimmed', open('add say 0-6; music muzik 1-5 at=1; over sessiz 0.5-2.5 at=2', async ({ page, box, scale, version, board }) => {
    const s = await scale();
    const music = async () => { const [m] = (await board()).music; return [m.at, m.in, m.out]; };
    const over = async () => { const [o] = (await board()).overs; return [o.start, o.end, o.in]; };
    assert.deepEqual([await music(), await over()], [[30, 30, 150], [60, 120, 15]]);
    let m = await box('m1');
    await page.drag([m.x, m.y], [m.x - 12 * s, m.y], { modifiers: 1 });
    await version(2);
    assert.deepEqual(await music(), [18, 30, 150]);
    m = await box('m1');
    await page.drag([m.l + 2, m.y], [m.l + 2 + 30 * s, m.y], { modifiers: 1 });
    await version(3);
    assert.deepEqual(await music(), [48, 60, 150]);
    m = await box('m1');
    await page.drag([m.r - 2, m.y], [m.r - 2 - 20 * s, m.y], { modifiers: 1 });
    await version(4);
    assert.deepEqual(await music(), [48, 60, 130]);
    let o = await box('o1');
    await page.drag([o.x, o.y], [o.x + 25 * s, o.y], { modifiers: 1 });
    await version(5);
    assert.deepEqual(await over(), [85, 145, 15]);
    // Not before its own beginning, not beyond its end.
    o = await box('o1');
    await page.drag([o.l + 2, o.y], [o.l - 60 * s, o.y], { modifiers: 1 });
    await version(6);
    assert.deepEqual(await over(), [70, 145, 0]);
    o = await box('o1');
    await page.drag([o.r - 2, o.y], [o.r + 90 * s, o.y], { modifiers: 1 });
    await version(7);
    assert.deepEqual(await over(), [70, 160, 0]);
  }));

  test('a photo: longer and shorter from both ends, as far as it goes', open('add foto 0-8; add say 0-2; over foto 0-9 at=0', async ({ page, box, scale, version, board }) => {
    const photo = async () => { const [c] = (await board()).clips; return [c.in, c.out]; };
    let p = await box('c1');
    await page.drag([p.r - 3, p.y], [p.r - 3 + 100 * (await scale()), p.y], { modifiers: 1 });
    await version(2);
    assert.deepEqual(await photo(), [0, 300]);
    p = await box('c1');
    await page.drag([p.l + 2, p.y], [p.l + 2 + 60 * (await scale()), p.y], { modifiers: 1 });
    await version(3);
    assert.deepEqual(await photo(), [60, 300]);
    p = await box('c1');
    await page.drag([p.l + 2, p.y], [p.l + 2 - 10 * (await scale()), p.y], { modifiers: 1 });
    await version(4);
    assert.deepEqual(await photo(), [50, 300]);
    p = await box('o1');
    await page.drag([p.r - 2, p.y], [p.r - 2 + 90 * (await scale()), p.y], { modifiers: 1 });
    await version(5);
    assert.deepEqual((await board()).overs.map((o) => [o.start, o.end]), [[0, 300]]);
  }));

  test('quickly one after the other: each works on what the one before left', open('add say 0-6', async ({ page, settled, board }) => {
    // All at once, long before the first answer is there.
    const press = (keys) => page.evaluate((list) => {
      for (const [key, at] of list) {
        if (typeof at === 'number') window.kurgu.player.seek(at);
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: at === 'ctrl', bubbles: true, cancelable: true }));
      }
    }, keys);
    const [back, forth] = [['z', 'ctrl'], ['y', 'ctrl']];
    await press([['s', 60], ['s', 120], back, back, back, back, forth, forth, forth, forth, forth]);
    await settled();
    assert.deepEqual([(await board()).version, (await board()).clips.map((c) => [c.in, c.out])], [3, [[0, 60], [60, 120], [120, 180]]]);
    await page.click(`[data-id="${(await board()).clips[1].id}"] em`);
    await press([['Delete'], ['Delete'], ['s', 170]]); // it can only go once, and then the end is before 170
    await settled();
    assert.deepEqual([(await board()).version, (await board()).clips.map((c) => [c.in, c.out])], [4, [[0, 60], [120, 180]]]);
    assert.equal(await page.evaluate(() => document.querySelector('#toast').hidden), true);
  }));

  test('buttons and keys: split, delete, back and forth, louder, silent', open('add say 0-4', async ({ page, dir, version, board, playhead }) => {
    const at = async (f) => page.evaluate((n) => window.kurgu.player.seek(n), f);
    await at(45);
    await page.click('#split');
    await version(2);
    assert.deepEqual((await board()).clips.map((c) => [c.in, c.out]), [[0, 45], [45, 120]]);
    assert.equal(await page.evaluate(() => document.querySelector('#split').disabled), true); // on a cut there is nothing to split
    await at(90);
    await page.key('s');
    await version(3);
    await page.click('[data-id="c1"] em');
    const chip = () => page.evaluate(() => (document.querySelector('#about').hidden ? null : document.querySelector('#about span').textContent));
    assert.equal(await chip(), 'Seçili: 1. klip (say.mp4)');
    await page.key('Delete');
    await version(4);
    assert.deepEqual([(await board()).total, await chip()], [75, null]);
    await page.key('z', { ctrl: true });
    await version(3);
    await page.key('y', { ctrl: true });
    await version(4);
    await page.click('#undo');
    await version(3);
    await page.click('#redo');
    await version(4);
    assert.equal(await page.evaluate(() => document.querySelector('#redo').disabled), true);
    const { clips } = await board();
    await page.click(`[data-id="${clips[0].id}"] em`);
    await page.click('#loud button');
    await version(5);
    assert.equal(project(dir).clips[0].mute, true);
    assert.equal(await page.evaluate(() => document.querySelector('#loud output').textContent), 'kapalı');
    await page.click('#loud button');
    await version(6);
    await page.evaluate(() => { const i = document.querySelector('#loud input'); i.value = -6; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change')); });
    await version(7);
    assert.equal(project(dir).clips[0].vol, -6);
    assert.equal(await page.evaluate(() => document.querySelector('#loud output').textContent), '%50');
    // While writing, the same keys write.
    await page.click('#words');
    const before = await playhead();
    for (const k of ['s', ' ', 'Home', 'Delete', 'z']) await page.key(k);
    assert.deepEqual([await playhead(), (await board()).version], [before, 7]);
  }));

  test('all voices are made equally loud with one click, and put back', openQuiet('add say 0-1; add say 1-3; music konusma 0-3', async ({ page, dir, version, settled }) => {
    const levels = () => { const { clips, music } = project(dir); return [...clips, ...music].map((x) => x.level); };
    const button = () => page.evaluate(() => { const b = document.querySelector('#evenly'); return b.hidden ? null : [b.textContent, b.getAttribute('aria-pressed'), b.disabled]; });
    assert.equal(await button(), null);
    // A narration by itself; one of the clips stands for all of them.
    await page.click('[data-id="m1"] em');
    await page.click('#evenly');
    await version(2);
    await settled();
    assert.deepEqual([levels(), await button()], [[undefined, undefined, -20], ['Sesleri eşitle', 'true', false]]);
    await page.click('#evenly');
    await version(3);
    await settled();
    assert.deepEqual([levels(), await button()], [[undefined, undefined, undefined], ['Sesleri eşitle', 'false', false]]);
    await page.click('[data-id="c2"] em');
    await page.click('#evenly');
    await version(4);
    await settled();
    assert.deepEqual(levels(), [-20, -20, undefined]);
    // Nobody speaks in it: that is told.
    assert.match(await page.evaluate(() => document.querySelector('#toast').textContent), /konuşma duymadım/);
  }));

  test('a voice is made clearer and put back; where there is none it is told', openQuiet('add say 0-3; add sessiz 0-1; music konusma 0-3', async ({ page, dir, version, settled }) => {
    const button = () => page.evaluate(() => { const b = document.querySelector('#clearer'); return b.hidden ? null : [b.textContent, b.getAttribute('aria-pressed'), b.disabled]; });
    assert.equal(await button(), null);
    await page.click('[data-id="m1"] em');
    assert.deepEqual(await button(), ['Konuşmayı netleştir', 'false', false]);
    await page.click('#clearer');
    await version(2);
    await settled();
    assert.equal(project(dir).music[0].voice, 70);
    assert.deepEqual(await button(), ['Konuşmayı netleştir', 'true', false]);
    await page.click('#clearer');
    await version(3);
    assert.equal(project(dir).music[0].voice, undefined);
    assert.deepEqual(await button(), ['Konuşmayı netleştir', 'false', false]);
    // A tone is no voice: it is put back at once, and told.
    await page.click('[data-id="c1"] em');
    await page.click('#clearer');
    await version(5);
    await settled();
    assert.equal(project(dir).clips[0].voice, undefined);
    assert.match(await page.evaluate(() => document.querySelector('#toast').textContent), /konuşma duymadım/);
    // A clip without sound, and one whose sound is turned off.
    await page.click('[data-id="c2"] em');
    assert.equal(await button(), null);
    await page.click('[data-id="c1"] em');
    await page.click('#loud button');
    await version(6);
    assert.equal(await button(), null);
  }));

  test('closer and further, with what is under the mouse staying there', open('add say 0-6; add say 0-6; add say 0-6', async ({ page, box, board }) => {
    const wide = await box('c2');
    const under = () => page.evaluate((px) => { const e = document.querySelector('[data-id="c2"]'); const r = e.getBoundingClientRect(); return e.piece.a + ((px - r.left) / (r.width + 2)) * (e.piece.b - e.piece.a); }, wide.x);
    const f = await under();
    for (let i = 0; i < 4; i++) await page.call('Input.dispatchMouseEvent', { type: 'mouseWheel', x: wide.x, y: wide.y, deltaX: 0, deltaY: -200, modifiers: 2 });
    const near = await page.until((w) => { const r = document.querySelector('[data-id="c2"]').getBoundingClientRect(); return r.width > w * 2 && r.width; }, wide.r - wide.l);
    assert.ok(Math.abs(await under() - f) < 1.5, `${await under()} is not ${f}`);
    // The picture is only painted where it can be seen.
    const canvas = await page.evaluate(() => document.querySelector('[data-id="c2"] canvas').getBoundingClientRect().width);
    assert.ok(canvas <= await page.evaluate(() => document.querySelector('.scroll').clientWidth) + 1 && canvas < near);
    await page.key('End');
    await page.evaluate(() => { document.querySelector('#zoom').value = 0; document.querySelector('#zoom').dispatchEvent(new Event('input')); });
    const b = await box('c2');
    assert.ok(Math.abs(b.l - wide.l) < 1);
    assert.equal((await board()).version, 1);
  }));

  test('a change of someone else lets go of what is being pulled; reading a file does not', open('add say 0-3', async ({ page, box, scale, version, settled, dir, post, board }) => {
    const s = await scale();
    const b = await box('c1');
    await page.drag([b.r - 3, b.y], [b.r - 3 - 20 * s, b.y], { look: async () => { await edit(dir, 'add sessiz 0-1'); await version(2); } });
    await settled();
    assert.deepEqual([(await board()).version, project(dir).clips.map((c) => c.out)], [2, [3, 1]]);
    const c = await box('c1');
    await page.drag([c.r - 3, c.y], [c.r - 3 - 30 * (await scale()), c.y], { look: async () => { cpSync(join(dir, 'foto.jpg'), join(dir, 'baska.jpg')); await page.until(() => window.kurgu.state.found.length === 1); await post('add', { names: ['baska.jpg'] }); await page.until(() => window.kurgu.state.board.sources.length === 5); } });
    await version(3);
    assert.deepEqual(project(dir).clips.map((x) => x.out), [2, 1]);
    await page.until(() => document.querySelectorAll('#sources li').length === 5);
  }));

  test('the preview that is seen belongs to the newest timeline, at the same place', open('add say 0-6; add say 0-6; add say 0-6', async ({ page, frameSeen, version, post }) => {
    await page.evaluate(() => window.kurgu.player.seek(40));
    await page.until(() => !document.querySelector('video.show.on').seeking);
    assert.equal(await frameSeen(), 40);
    await post('edit', { ops: 'trim c1 in=1' });
    await version(2);
    await seen(page);
    await page.until(() => !document.querySelector('video.show.on').seeking);
    assert.equal(await frameSeen(), 70);
    // While it plays, the new one takes over and goes on playing. (It is long enough not to end before that.)
    await page.key(' ');
    await post('edit', { ops: 'trim c1 in=2' });
    await version(3);
    await seen(page);
    const [a, playing] = await page.evaluate(() => [window.kurgu.player.frame, !document.querySelector('video.show.on').paused]);
    assert.equal(playing, true);
    await page.until((f) => window.kurgu.player.frame > f + 5, a);
    // Everything gone: the hint comes back.
    await post('edit', { ops: 'clear' });
    await page.until(() => !document.querySelector('#stage .hint').hidden && !document.querySelector('video.show.on'));
  }));
});

describe('the talk in the window', { concurrency: 3, skip }, () => {
  const items = (page) => page.evaluate(() => [...document.querySelectorAll('#talk > :not(.ideas)')].map((e) => [e.className, e.textContent]));

  test('ask, see it happen, take it back', open('add say 0-4', async ({ page, box, version, board }) => {
    assert.equal(await page.evaluate(() => document.querySelectorAll('.ideas button').length), 6);
    await page.click('[data-id="c1"] em');
    await page.click('#words');
    await page.type('Bunu kısalt');
    await page.key('Enter', { shift: true });
    await page.type('RUN ["do","trim c1 out=2"]');
    await page.key('Enter', { shift: true });
    await page.type('SAY **Kısalttım**, <b>2 saniye</b> oldu.');
    await page.key('Enter');
    await version(2);
    await page.until(() => document.querySelector('#talk .claude small button'));
    const [mine, answer] = await items(page);
    assert.equal(mine[0], 'you');
    assert.deepEqual(answer, ['claude', 'Kısalttım, <b>2 saniye</b> oldu.Bunu geri al']);
    assert.equal(await page.evaluate(() => document.querySelector('#words').value), '');
    await page.click('#talk .claude small button');
    await version(1);
    assert.equal((await board()).total, 120);
    await page.until(() => !document.querySelector('#talk .claude small button'));
    await box('c1');
  }));

  test('stop, wait in line, and the troubles', open('add say 0-4', async ({ page, asked }) => {
    const write = async (...lines) => { await page.click('#words'); for (const [i, l] of lines.entries()) { if (i) await page.key('Enter', { shift: true }); await page.type(l); } await page.key('Enter'); };
    await write('WAIT 20000');
    await page.until(() => document.querySelector('#send').classList.contains('stop') && document.querySelector('#talk .doing'));
    await write('SAY Sıradaki.');
    await page.until(() => document.querySelector('.you.waiting'));
    await page.click('#send');
    const said = (text) => page.until((t) => [...document.querySelectorAll('#talk .claude')].some((e) => e.textContent === t), text);
    await said('Durduruldu.');
    // Stopping stops all of it; what was written is not lost.
    await page.until(() => !document.querySelector('.you.waiting') && document.querySelector('#words').value === 'SAY Sıradaki.');
    await page.click('#send');
    await said('Sıradaki.');
    // Without stopping, one comes after the other.
    await write('WAIT 700', 'SAY Bir.');
    await write('SAY İki.');
    await said('Bir.');
    await said('İki.');
    assert.equal(await page.evaluate(() => document.querySelector('#words').value), '');
    await write('FAIL login');
    await page.until(() => document.querySelector('.trouble .main'));
    assert.match((await items(page)).at(-1)[1], /^Claude’un girişi yenilenmeli/);
    await page.click('.trouble .main');
    await eventually(() => asked.length);
    assert.deepEqual(asked, [['login']]);
    await write('FAIL limit');
    await page.until(() => /limitin doldu/.test(document.querySelector('#talk > :last-child').textContent));
    await page.click('#fresh');
    assert.equal(await page.evaluate(() => document.querySelector('#fresh').textContent), 'Silinsin mi?');
    await page.click('#fresh');
    await page.until(() => document.querySelector('.ideas'));
  }));

  test('Neon watches only when the user lets it', open('add say 0-2', async ({ page }) => {
    const write = async (...lines) => { await page.click('#words'); for (const [i, l] of lines.entries()) { if (i) await page.key('Enter', { shift: true }); await page.type(l); } await page.key('Enter'); };
    assert.equal(await page.evaluate(() => document.querySelector('#neon').hidden), true);
    // It is asked for while something else is shown on the right: a dot tells so.
    await write('WAIT 500', 'RUN ["watch","say"]', 'SAY Dinledim.');
    await page.click('#look-tab');
    await page.until(() => document.querySelector('#chat-tab').classList.contains('news'));
    await page.click('#chat-tab');
    await page.until(() => document.querySelector('.asks'));
    const [text, seen] = await page.evaluate(() => { const [t, e] = [document.querySelector('#talk').getBoundingClientRect(), document.querySelector('.asks .main').getBoundingClientRect()]; return [document.querySelector('.asks').textContent, e.bottom <= t.bottom + 1]; });
    assert.ok(/“say(\.mp4)?” dosyasını/.test(text) && /Google'a gönderilir/.test(text) && seen, text);
    await page.click('.asks .main');
    await page.until(() => !document.querySelector('.asks') && [...document.querySelectorAll('#talk .claude')].some((e) => e.textContent === 'Dinledim.'));
    await page.click('#neon');
    await page.until(() => document.querySelector('#neon').hidden && /yeniden sorulur/.test(document.querySelector('#toast').textContent));
    await write('RUN ["watch","tl"]', 'SAY Peki.');
    await page.until(() => /videonun şu anki halini/.test(document.querySelector('.asks')?.textContent));
    await page.click('.asks button:not(.main)');
    await page.until(() => !document.querySelector('.asks') && document.querySelector('#talk > :last-child').textContent === 'Peki.');
    assert.equal(await page.evaluate(() => document.querySelector('#neon').hidden), true);
  }));

  test('a finished file stands under the answer, with a button that shows it in its folder', open('add say 0-1', async ({ page, dir, asked }) => {
    const write = async (...lines) => { await page.click('#words'); for (const [i, l] of lines.entries()) { if (i) await page.key('Enter', { shift: true }); await page.type(l); } await page.key('Enter'); };
    await write('RUN ["render","--final"]', 'SAY Hazır.');
    const card = await page.until(() => document.querySelector('#talk .claude .file')?.textContent);
    assert.deepEqual(asked.splice(0).map(([a]) => a), ['reveal']);
    assert.match(card, /\.mp4.*Oynat.*Klasörde göster/);
    await page.click('#talk .claude .file button:last-child');
    await eventually(() => asked.length === 1);
    const [[what, file]] = asked;
    assert.deepEqual([what, file.startsWith(dir), /\.mp4$/.test(file)], ['reveal', true, true]);
    await page.click('#talk .claude .file button');
    await eventually(() => asked.length === 2);
    assert.deepEqual(asked[1], ['play', file]);
    // Many at once are one line.
    await write(...Array.from({ length: 5 }, (_, i) => `RUN ["photo","foto","--out","resim${i}.jpg"]`), 'SAY Beş resim.');
    await page.until(() => /5 dosya hazır/.test(document.querySelector('#talk > :last-child .file')?.textContent));
    await page.click('#talk > :last-child .file button');
    await eventually(() => asked.length === 3);
    assert.deepEqual(asked[2], ['reveal', join(dir, 'resim0.jpg')]);
  }));

  test('a file is thrown away with the right button, but not before it was asked', open('add say 0-2; add sessiz 0-1', async ({ page, dir, asked, version, board }) => {
    const menu = () => page.evaluate(() => { const m = document.querySelector('#filemenu'); return m.hidden ? null : [...m.querySelectorAll('button')].map((b) => b.textContent); });
    const inView = () => page.evaluate(() => { const r = document.querySelector('#filemenu').getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; });
    const say = '#sources li[data-id=say]';
    await page.rightClick(say);
    assert.deepEqual(await menu(), ['Klasörde göster', 'Sil…']);
    await page.click('#filemenu button:first-child');
    await eventually(() => asked.length === 1);
    assert.deepEqual(asked[0], ['reveal', join(dir, 'say.mp4')]);
    await page.rightClick(say);
    await page.click('#filemenu button:last-child');
    assert.deepEqual(await menu(), ['Sil', 'Vazgeç']);
    assert.match(await page.evaluate(() => document.querySelector('#filemenu').textContent), /say\.mp4.*Geri Dönüşüm Kutusu.*Videodaki 1 parçası da çıkar/);
    assert.ok(await inView());
    await page.click('#filemenu .two button:last-child');
    assert.deepEqual([await menu(), asked.length, (await board()).clips.length], [null, 1, 2]);
    // Another click lets it be, too.
    await page.rightClick(say);
    await page.click('#stage');
    assert.equal(await menu(), null);
    await page.rightClick(say);
    await page.click('#filemenu button:last-child');
    await page.click('#filemenu .main');
    await version(2);
    await page.until(() => !document.querySelector('#sources li[data-id=say]') && document.querySelectorAll('.block').length === 1);
    assert.deepEqual(asked[1], ['recycle', join(dir, 'say.mp4')]);
    // One that is only in the folder.
    copyFileSync(join(dir, 'sessiz.mp4'), join(dir, 'yedek.mp4'));
    await page.rightClick('#found li:first-child label');
    await page.click('#filemenu button:last-child');
    await page.click('#filemenu .main');
    await page.until(() => !document.querySelector('#found label'));
    assert.deepEqual(asked[2], ['recycle', join(dir, 'yedek.mp4')]);
    // A step back shows the clip again, though its file is gone.
    await page.click('#undo');
    await page.until(() => document.querySelectorAll('.block').length === 2 && document.querySelector('#sources li[data-id=say] .bad'));
  }));

  test('the letters of a title: font, size, colour and box are chosen by seeing them', open("add say 0-2; text 'Işıl ışıl' 0-1; text 'Son' 1-2 font=impact", async ({ page, board, settled, version }) => {
    await page.until(() => document.querySelector('#letters').hidden);
    await page.click('.block[data-id=t1]');
    await page.click('#letters');
    const fonts = () => page.evaluate(() => [...document.querySelectorAll('#fonts [data-font]')].map((b) => b.dataset.font));
    await page.until(() => document.querySelectorAll('#fonts [data-font]').length >= 10);
    assert.equal(await page.evaluate(() => document.querySelector('#fonts .list .on').dataset.font), 'Segoe UI Bold');
    assert.ok(await page.evaluate(() => { const r = document.querySelector('#fonts').getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }));
    // Each shows itself: the fonts are there, and the same words are of another width in each of them.
    const names = await fonts();
    await page.until(() => [...document.fonts].length >= 10 && [...document.fonts].every((f) => f.status !== 'loading' && f.status !== 'unloaded'));
    assert.deepEqual(await page.evaluate(() => [...document.fonts].filter((f) => f.status !== 'loaded').map((f) => f.family)), []);
    assert.equal(await page.evaluate(() => document.querySelector('#fonts .list span').textContent), 'Işıl ışıl');
    await page.click('#fonts [data-font="Georgia Bold"]');
    await version(2);
    await page.until(() => document.querySelector('#fonts .list .on')?.dataset.font === 'Georgia Bold');
    await page.evaluate(() => { const c = document.querySelector('#fonts [type=color]'); c.value = '#ffcc00'; c.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.click('#fonts [name=box]');
    await page.evaluate(() => { const r = document.querySelector('#fonts [type=range]'); r.value = 200; r.dispatchEvent(new Event('input', { bubbles: true })); });
    await version(5);
    const { canvas, texts: [t1] } = await board();
    assert.deepEqual([t1.font, t1.rgb, t1.box, t1.size], ['Georgia Bold', '#ffcc00', true, Math.round(canvas.h / 5)]);
    // Looking for one by its name, then the same font for all.
    await page.click('#fonts [type=search]');
    await page.type('gothic');
    await page.until(() => document.querySelectorAll('#fonts [data-font]').length && [...document.querySelectorAll('#fonts [data-font]')].every((b) => /gothic/i.test(b.dataset.font)));
    assert.ok((await fonts()).length !== names.length);
    await page.click('#everywhere');
    await settled();
    assert.deepEqual((await board()).texts.map((t) => t.font), ['Georgia Bold', 'Georgia Bold']);
    await page.click('#stage');
    assert.equal(await page.evaluate(() => document.querySelector('#fonts').hidden), true);
  }));

  test('a click on a title in the picture opens all there is to set, and it can be pulled elsewhere', open("add say 0-2; text 'Selam' 0.5-1.5 font='Georgia'", async ({ page, board, settled }) => {
    await seen(page);
    assert.equal(await page.evaluate(() => document.querySelectorAll('#titles div').length), 0, 'it is not there yet');
    await page.evaluate(() => window.kurgu.player.seek(30));
    await page.until(() => document.querySelector('#titles [data-id=t1]'));
    const now = async () => { await settled(); return (await board()).texts[0]; };
    await page.click('#titles [data-id=t1]');
    await page.until(() => document.activeElement.id === 'says' && !document.querySelector('#look').hidden && document.querySelector('.block.on')?.dataset.id === 't1');
    assert.equal(await page.evaluate(() => document.querySelector('#look-tab').textContent), 'Yazı');
    await page.type('Merhaba');
    await page.key('Enter');
    assert.equal((await now()).text, 'Merhaba');
    await page.click('#bold');
    await now();
    await page.click('#italic');
    await now();
    await page.click('#look .dots [data-rgb="#ffd700"]');
    let t = await now();
    assert.deepEqual([t.bold, t.italic, t.rgb, t.font], [true, true, '#ffd700', 'Georgia']);
    assert.deepEqual(await page.evaluate(() => ['bold', 'italic'].map((id) => document.getElementById(id).getAttribute('aria-pressed'))), ['true', 'true']);
    await page.click('#bold');
    assert.equal((await now()).bold, false);
    // Its edge, its shadow and the colour of its box.
    const slide = (id, v) => page.evaluate((q, to) => { const i = document.querySelector(q); i.value = to; i.dispatchEvent(new Event(i.type === 'color' ? 'change' : 'input')); }, id, v).then(() => new Promise((r) => { setTimeout(r, 600); }));
    await slide('#edge', 12);
    assert.equal((await now()).edge, 12);
    await slide('#edgergb', '#20a020');
    await slide('#shade', 60);
    assert.deepEqual([(await now()).edge, (await now()).edgeRgb, (await now()).shadow], [12, '#20a020', 60]);
    await page.click('#boxed');
    await now();
    await page.click('#spots [data-pos=top]');
    t = await now();
    assert.deepEqual([t.box, t.pos], [true, 'top']);
    await page.evaluate(() => { const s = [...document.querySelectorAll('#look .way select')][0]; s.value = 'pop'; s.dispatchEvent(new Event('change', { bubbles: true })); });
    assert.equal((await now()).enter, 'pop');
    // Pulled to the lower left.
    await page.until(() => document.querySelector('#titles .on'));
    const picture = await page.evaluate(() => { const r = document.querySelector('#titles').getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height }; });
    const from = await page.at('#titles .on');
    await page.drag(from, [picture.l + picture.w * 0.3, picture.t + picture.h * 0.7]);
    t = await now();
    const [x, y] = t.pos.split(',').map(parseFloat);
    assert.ok(Math.abs(x - 30) < 1.5 && Math.abs(y - 70) < 1.5, t.pos);
    // The fonts open beside the panel; the picture plays on when it is clicked elsewhere.
    await page.click('#whichfont');
    await page.until(() => document.querySelectorAll('#fonts [data-font]').length >= 10);
    await page.click('#fonts [data-font="Impact"]');
    assert.equal((await now()).font, 'Impact');
    await page.click('#notitle');
    await settled();
    assert.equal((await board()).texts.length, 0);
    await page.until(() => document.querySelector('#look-tab').textContent === 'Görüntü' && !document.querySelector('#titles div'));
  }));

  test('the box of a title follows what others write, and writes only what was typed, once', open("add say 0-3; text '  Boşluklu ' 0-3", async ({ page, dir, board, settled }) => {
    await seen(page);
    await page.evaluate(() => window.kurgu.player.seek(30));
    const now = async () => { await settled(); await new Promise((r) => { setTimeout(r, 500); }); await settled(); const { texts, version } = await board(); return [texts[0].text, version]; };
    const open = async () => { await page.click('#titles [data-id=t1]'); await page.until(() => document.activeElement.id === 'says'); };
    const before = await now();
    await open();
    await page.click('#chat-tab');
    assert.deepEqual(await now(), before, 'only looked at');
    await open();
    await edit(dir, "settext t1 text='Claude yazdı'");
    await page.until(() => document.querySelector('#says').value === 'Claude yazdı');
    await page.click('#chat-tab');
    assert.deepEqual(await now(), ['Claude yazdı', before[1] + 1]);
    await open();
    await page.type('Benim');
    await page.click('#chat-tab');
    assert.deepEqual(await now(), ['Benim', before[1] + 2]);
  }));

  test('two titles can be pulled one right after the other', open("add say 0-3; text 'Bir' 0-3 pos=top; text 'İki' 0-3 pos=bottom", async ({ page, board, settled }) => {
    await seen(page);
    await page.evaluate(() => window.kurgu.player.seek(30));
    await page.until(() => document.querySelectorAll('#titles div').length === 2);
    const p = await page.evaluate(() => { const r = document.querySelector('#titles').getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height }; });
    const [one, two] = [await page.at('#titles [data-id=t1]'), await page.at('#titles [data-id=t2]')];
    await page.drag(one, [p.l + p.w * 0.4, p.t + p.h * 0.3]);
    // While this one is under way the first arrives.
    await page.drag(two, [p.l + p.w * 0.6, p.t + p.h * 0.6], { steps: 3, look: () => page.until(() => window.kurgu.state.board.texts[0].pos.includes('%')).then(() => new Promise((r) => { setTimeout(r, 150); })) });
    await page.until(() => window.kurgu.state.board.texts.every((t) => t.pos.includes('%')));
    await settled();
    assert.deepEqual((await board()).texts.map((t) => t.pos.split(',').map((v) => Math.round(parseFloat(v) / 5) * 5)), [[40, 30], [60, 60]]);
  }));

  test('captions are clicked in the picture too: only their looks are set, their words come from the talk', open('add say 0-4', async ({ page, dir, board, settled }) => {
    writeFileSync(join(dir, 'say.srt'), '1\n00:00:00,000 --> 00:00:02,000\nBir iki\n\n2\n00:00:02,000 --> 00:00:03,500\nüç dört\n');
    await edit(dir, 'captions');
    await page.until(() => window.kurgu.state.board.captions?.items.length === 2);
    await seen(page);
    await page.evaluate(() => window.kurgu.player.seek(30));
    await page.click('#titles [data-id=captions]');
    await page.until(() => !document.querySelector('#look').hidden && !document.querySelector('#look .title').hidden);
    assert.deepEqual(await page.evaluate(() => [document.querySelector('#look .title .which').textContent, document.querySelector('#says').offsetParent === null]), ['Altyazılar', true]);
    await page.click('#italic');
    await settled();
    await page.click('#look .dots [data-rgb="#ffd700"]');
    await settled();
    await page.click('#spots [data-pos=top]');
    await settled();
    const { look } = (await board()).captions;
    assert.deepEqual([look.italic, look.rgb, look.pos], [true, '#ffd700', 'top']);
    // The same by a click on their row, after something else was selected.
    await page.click('.block[data-id=c1]');
    await page.until(() => document.querySelector('#look .title').hidden);
    await page.click('.block.caption');
    await page.until(() => !document.querySelector('#look .title').hidden);
    await page.click('#notitle');
    await settled();
    assert.equal((await board()).captions, null);
    await page.until(() => document.querySelector('#look .title').hidden);
  }));

  test('the finished file', open('add say 0-2', async ({ page, asked, dir }) => {
    await page.click('#final');
    await page.until(() => document.activeElement.textContent === 'Başla');
    assert.equal(await page.evaluate(() => document.querySelector('#showit').checked), true);
    await page.click('#showit');
    await page.until(() => !document.querySelector('#showit').checked);
    await page.click('#making button');
    await page.until(() => /^Hazır: .*_final\.mp4/.test(document.querySelector('#made').textContent));
    await page.click('#made button.main');
    await eventually(() => asked.length === 1);
    await page.click('#made button:nth-of-type(2)');
    await eventually(() => asked.length === 2);
    assert.deepEqual(asked.map(([a]) => a), ['play', 'reveal']);
    assert.ok(asked[0][1].startsWith(dir));
    await page.click('#made .plain');
    await page.until(() => document.querySelector('#made').hidden);
  }));
});
