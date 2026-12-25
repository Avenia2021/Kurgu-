import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { BITS, colours, media, tempDir } from './helpers.mjs';
import { pages, project, seen, skip } from './page.mjs';

const { copy, open } = pages('say.mp4', 'sessiz.mp4', 'foto.jpg', 'muzik.mp3');
const text = (page, query) => page.evaluate((q) => { const e = document.querySelector(q); return e && !e.closest('[hidden]') ? e.textContent : null; }, query);
const chip = (page) => text(page, '#about span');
const toast = (page) => text(page, '#toast');
const say = async (page, ...lines) => { await page.click('#words'); for (const [i, l] of lines.entries()) { if (i) await page.key('Enter', { shift: true }); await page.type(l); } await page.key('Enter'); };
const pieces = async (board) => { const b = await board(); return { clips: b.clips.map((c) => [c.in, c.out]), texts: b.texts.map((t) => `${t.text} ${t.start}-${t.end}`), music: b.music.map((m) => [m.at, m.in, m.out]), overs: b.overs.map((o) => [o.start, o.open ? 'open' : o.end]) }; };

describe('one project and another', { concurrency: 3, skip }, () => {
  test('each shows its own film and its own small pictures', open('add say 0-3', async ({ page, post, frameSeen }) => {
    assert.equal(await frameSeen(), 0);
    // Another film under the same name.
    const next = tempDir();
    copyFileSync(media('sessiz.mp4'), join(next, 'say.mp4'));
    await ingestFile(next, join(next, 'say.mp4'));
    await edit(next, 'add say 1-2');
    const first = await page.evaluate(() => window.kurgu.state.house.open);
    const thumb = () => page.until((bits) => {
      const c = document.querySelector('#sources li[data-id="say"] canvas');
      const { data } = c.getContext('2d').getImageData(0, 7, c.width, 1);
      if (!data[3]) return null;
      let n = 0;
      for (let b = 0; b < bits; b++) if (data[Math.floor(((b + 0.5) * c.width) / bits) * 4] > 125) n |= 1 << b;
      return n + 1;
    }, BITS);
    const there = async (dir) => { await post('open', { dir }); await page.until((d) => window.kurgu.state.house.open === d, dir); };
    // Not even its first pictures are there when the next one comes.
    await there(next);
    await there(first);
    await seen(page);
    const mine = await thumb();
    assert.ok(Math.abs(mine - 1 - 180 * 0.3) < 3, `${mine}`);
    for (const [dir, frame] of [[next, 30], [first, 0], [next, 30]]) {
      await there(dir);
      await seen(page);
      assert.equal(await frameSeen(), frame);
    }
    assert.notEqual(await thumb(), mine);
  }));

  test('what is being done is not cut short without a question, and words are not lost', open('add say 0-3', async ({ page, dir, post, enter, box }) => {
    const next = await copy('add sessiz 0-1');
    await page.click('#words');
    await page.type('yarım söz');
    await post('open', { dir: next });
    await page.until((d) => window.kurgu.state.house.open === d, next);
    assert.equal(await page.evaluate(() => document.querySelector('#words').value), '');
    await post('open', { dir });
    await page.until(() => document.querySelector('#words').value === 'yarım söz');
    await page.evaluate(() => { document.querySelector('#words').value = ''; });
    await say(page, 'SAY Bakıyorum.', 'WAIT 60000');
    await say(page, 'SAY Sıradaki.');
    await page.until(() => window.kurgu.state.live?.text === 'Bakıyorum.' && document.querySelector('.you.waiting'));
    await page.click('#project');
    await page.click('#projects button:nth-of-type(2)');
    await page.until(() => !document.querySelector('#sure').hidden);
    assert.match(await text(page, '#sure'), /açılsın mı\?.*Claude çalışıyor/);
    // The keys of the timeline are quiet meanwhile.
    await page.key('s');
    await page.click('#stay');
    await page.until(() => document.querySelector('#sure').hidden);
    assert.deepEqual([await page.evaluate(() => window.kurgu.state.house.open), project(dir).clips.length], [dir, 1]);
    await post('open', { dir: next });
    await page.until(() => !document.querySelector('#sure').hidden);
    await page.click('#go');
    await page.until((d) => window.kurgu.state.house.open === d && document.querySelector('#sure').hidden, next);
    await post('open', { dir });
    await page.until(() => document.querySelector('#words').value === 'SAY Sıradaki.');
    await box('c1');
    assert.equal(await page.evaluate(() => document.querySelector('#talk .claude small').textContent), 'Durduruldu.');
  }));

  test('a project that cannot be opened is told where one is chosen', open(null, async ({ page, house, post }) => {
    await post('leave');
    const bad = tempDir(['say.mp4']);
    copyFileSync(join(bad, 'say.mp4'), join(bad, 'kurgu.json'));
    await house.begin(bad);
    await page.until(() => !document.querySelector('#start').hidden && /açılamadı.*bozulmuş/.test(document.querySelector('#notice').textContent));
  }, { files: ['say.mp4'] }));
});

describe('the mouse on the timeline', { concurrency: 3, skip }, () => {
  test('photos: what lies on them stays with the side that is not pulled', open("add foto 0-6; text 'Baş' 0.5-1; text 'Son' 4.5-5.8; add foto 0-6; split 9; text 'İki' 9.5-10.5", async ({ page, box, scale, version, board }) => {
    const alt = { modifiers: 1 };
    let c = await box('c1');
    await page.drag([c.l + 2, c.y], [c.l + 2 + 45 * await scale(), c.y], alt);
    await version(2);
    assert.deepEqual((await pieces(board)).texts, ['Son 90-129', 'İki 240-270']);
    assert.deepEqual((await pieces(board)).clips, [[45, 180], [0, 90], [90, 180]]);
    c = await box('c1');
    await page.drag([c.l + 2, c.y], [c.l + 2 - 60 * await scale(), c.y], alt);
    await version(3);
    assert.deepEqual((await pieces(board)).clips[0], [0, 195]);
    assert.deepEqual((await pieces(board)).texts, ['Son 150-189', 'İki 300-330']);
    // The second half of a photo that was split.
    c = await box('c3');
    await page.drag([c.r - 3, c.y], [c.r - 3 - 10 * await scale(), c.y], alt);
    await version(4);
    assert.deepEqual([(await pieces(board)).texts[1], (await board()).total], ['İki 300-330', 365]);
  }));

  test('the end of the video can be pulled out and held still', open('add say 0-4', async ({ page, box, scale, version, board }) => {
    const c = await box('c1');
    const s = await scale();
    const label = () => page.evaluate(() => document.querySelector('.tip')?.textContent);
    const seenThere = await page.drag([c.r - 3, c.y], [c.r - 3 + 40, c.y], { modifiers: 1, look: async () => { const a = await label(); await sleep(400); return [a, await label()]; } });
    assert.equal(seenThere[0], seenThere[1]);
    await version(2);
    assert.equal((await board()).total, 120 + Math.round(40 / s));
    // The wheel does not change the measure while something is held.
    const [x, y] = [(await box('c1')).r - 3, c.y];
    await page.drag([x, y], [x - 30, y], { look: async () => { await page.call('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: -400, modifiers: 2 }); await page.key('Escape'); } });
    await sleep(200);
    assert.deepEqual([await scale(), (await board()).version], [(await board()).total ? await page.evaluate(() => { const [e] = document.querySelectorAll('.clip'); return (e.offsetWidth + 2) / (e.piece.right - e.piece.left); }) : 0, 2]);
    assert.equal(await page.evaluate(() => document.querySelector('#zoom').value), '0');
  }));

  test('slow and fast clips go as far as there is film, and no pull is refused', open('add say speed=16; add say 0-3 speed=0.3', async ({ page, box, scale, version, board }) => {
    const alt = { modifiers: 1 };
    const lens = async () => (await board()).clips.map((c) => c.out - c.in);
    assert.deepEqual(await lens(), [11, 300]);
    let c = await box('c1');
    await page.drag([c.r - 3, c.y], [c.r - 3 - 5 * await scale(), c.y], alt);
    await version(2);
    assert.equal((await lens())[0], 6);
    c = await box('c1');
    await page.drag([c.r - 3, c.y], [c.r + 60, c.y], alt);
    await version(3);
    assert.equal((await lens())[0], 11);
    c = await box('c2');
    const label = await page.drag([c.r - 3, c.y], [c.l - 40, c.y], { ...alt, look: () => page.evaluate(() => document.querySelector('.tip').textContent) });
    await version(4);
    assert.deepEqual([(await lens())[1], label], [3, '0,1 sn (−9,9)']);
    // A frame of the film lasts longer than one of the video there.
    c = await box('c2');
    await page.drag([c.r - 3, c.y], [c.r - 3 + 5 * await scale(), c.y], alt);
    await version(5);
    c = await box('c2');
    await page.drag([c.l + 3, c.y], [c.r + 40, c.y], alt);
    await version(6);
    assert.ok((await lens())[1] <= 4, `${await lens()}`);
    assert.equal(await toast(page), null);
  }));

  test('a pull that is refused leaves nothing standing over the video', open('add say 0-4', async ({ page, box, post }) => {
    const c = await box('c1');
    await page.evaluate(() => { const real = window.fetch; window.fetch = (url, how) => (String(url).endsWith('/edit') ? Promise.resolve(new Response('{"error":"Olmadı: deneme"}', { status: 400 })) : real(url, how)); });
    await page.drag([c.r - 3, c.y], [c.r - 60, c.y]);
    await page.until(() => !document.querySelector('.peek').classList.contains('on') && !document.querySelector('#toast').hidden);
    assert.equal((await box('c1')).r, c.r);
    await post('undo');
  }));

  test('a pull that comes before the answer to the last one goes on from there', open('add say 0-6', async ({ page, box, scale, version, board }) => {
    const slow = () => page.evaluate(() => { const real = window.fetch; window.fetch = async (...a) => { if (String(a[0]).endsWith('/edit')) await new Promise((r) => setTimeout(r, 700)); return real(...a); }; });
    await slow();
    const [c, s, alt] = [await box('c1'), await scale(), { modifiers: 1, steps: 2 }];
    await page.drag([c.r - 3, c.y], [c.r - 3 - 100 * s, c.y], alt);
    await page.drag([c.l + 3, c.y], [c.l + 3 + 120 * s, c.y], alt);
    await version(2);
    assert.deepEqual((await pieces(board)).clips, [[0, 80]]);
    await version(3);
    assert.deepEqual([(await pieces(board)).clips, await toast(page)], [[[79, 80]], null]);
  }));

  test('while an edge is held the frame there stays, whatever arrives', open('add say 0-4', async ({ page, box, post, version }) => {
    const c = await box('c1');
    await post('edit', { ops: 'vol c1 -3' });
    await version(2);
    await page.drag([c.r - 3, c.y], [c.r - 60, c.y], { look: async () => { await seen(page); await sleep(600); assert.equal(await page.evaluate(() => document.querySelector('.peek').classList.contains('on')), true); } });
    await version(3);
    await seen(page);
    await page.until(() => !document.querySelector('.peek').classList.contains('on'));
  }));

  test('music under a short video and a logo that stays are not cut by the way', open('add say 0-3; music muzik; over foto pos=topright size=20% at=0.5', async ({ page, box, scale, version, board }) => {
    const alt = { modifiers: 1 };
    const { music: [song] } = await pieces(board);
    const m = await box('m1');
    await page.drag([m.r - 2, m.y], [m.r + 30, m.y], alt);
    let o = await box('o1');
    await page.drag([o.l + 2, o.y], [o.l + 2 + 15 * await scale(), o.y], alt);
    await version(2);
    assert.deepEqual(await pieces(board).then((p) => [p.music, p.overs]), [[song], [[30, 'open']]]);
    o = await box('o1');
    await page.drag([o.r - 2, o.y], [o.r - 2 - 20 * await scale(), o.y], alt);
    await version(3);
    assert.deepEqual((await pieces(board)).overs, [[30, 70]]);
    await page.drag([m.r - 2, m.y], [m.r - 2 - 15 * await scale(), m.y], alt);
    await version(4);
    assert.deepEqual((await pieces(board)).music, [[0, song[1], song[1] + 75]]);
  }));

  test('hundreds of clips: only what is wide enough gets a picture', open(`add say ${'0-0.1 '.repeat(400)}`, async ({ page, box, version, scale }) => {
    const drawn = () => page.evaluate(() => document.querySelectorAll('.clip canvas:not([hidden])').length);
    assert.equal(await drawn(), 0);
    await page.evaluate(() => { document.querySelector('#zoom').value = 60; document.querySelector('#zoom').dispatchEvent(new Event('input')); });
    await page.until(() => document.querySelectorAll('.clip canvas:not([hidden])').length > 5);
    assert.ok(await drawn() < 120, `${await drawn()}`);
    const c = await box('c2');
    await page.drag([c.r - 3, c.y], [c.r - 3 - await scale(), c.y], { modifiers: 1 });
    await version(2);
  }));
});

describe('what "this" is, words, and keys', { concurrency: 3, skip }, () => {
  test('a file that is looked at is "this", for Claude and for the keys', open('add say 0-2; add say 3-5', async ({ page, log, board, box, playhead }) => {
    await page.click('[data-id="c2"] em');
    assert.equal(await chip(page), 'Seçili: 2. klip (say.mp4)');
    await page.click('#sources li[data-id="sessiz"]');
    await page.until(() => !document.querySelector('#viewing').hidden);
    assert.equal(await chip(page), 'Seçili: sessiz.mp4');
    const at = await playhead();
    for (const k of ['Delete', 's', 'End']) await page.key(k);
    await sleep(200);
    assert.deepEqual([(await board()).version, await playhead(), await page.evaluate(() => [document.querySelector('#viewing').hidden, document.querySelector('#track').value === document.querySelector('#track').max])], [1, at, [false, true]]);
    await page.key('Home');
    assert.equal(await page.evaluate(() => document.querySelector('#track').value), '0');
    await say(page, 'Bunu sil');
    await page.until(() => document.querySelectorAll('#talk .claude').length && !window.kurgu.state.chat.busy);
    const told = () => readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((x) => x.text).at(-1).text;
    assert.match(told(), /selected: sessiz\b/);
    await page.click('#about button');
    assert.deepEqual([await chip(page), await page.evaluate(() => document.querySelector('#viewing').hidden)], [null, true]);
    // A piece on the timeline takes its place.
    await page.click('#sources li[data-id="sessiz"]');
    const c = await box('c1');
    await page.click('[data-id="c1"] em');
    assert.deepEqual([await chip(page), await page.evaluate(() => document.querySelector('#viewing').hidden), c.y > 0], ['Seçili: 1. klip (say.mp4)', true, true]);
  }));

  test('several things can be marked, the talk keeps which they were, and a click on one shows it', open("add say 0-2; add say 3-5; text 'Merhaba' 0-1; music muzik", async ({ page, log, board, settled, version }) => {
    const marks = () => page.evaluate(() => [[...document.querySelectorAll('.block.on, #sources li.on')].map((b) => b.dataset.id).sort(), [...document.querySelectorAll('#about b')].map((b) => b.title)]);
    const viewed = () => page.evaluate(() => window.kurgu.player.viewing);
    await page.click('[data-id="c2"] em');
    await page.ctrlClick('#sources li[data-id="sessiz"]');
    await page.ctrlClick('.block[data-id="t1"]');
    await page.ctrlClick('.block[data-id="m1"]');
    assert.deepEqual(await marks(), [['c2', 'm1', 'sessiz', 't1'], ['2. klip (say.mp4)', 'sessiz.mp4', 'yazı “Merhaba”', 'müzik (muzik.mp3)']]);
    assert.equal(await chip(page), 'Seçili 4:');
    // What works on one piece only is not there now.
    assert.deepEqual(await page.evaluate(() => ['#loud', '#spot', '#remove'].map((q) => document.querySelector(q).hidden || document.querySelector(q).disabled)), [true, true, false]);
    await page.ctrlClick('.block[data-id="m1"]');
    await say(page, 'Bunları kısalt');
    await page.until(() => document.querySelectorAll('#talk .claude').length && !window.kurgu.state.chat.busy);
    const told = readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((x) => x.text).at(-1).text;
    assert.match(told, /\| selected: c2, sessiz, t1[\]\s|]/);
    const kept = () => page.evaluate(() => [...document.querySelectorAll('#talk .you .of button')].map((b) => [b.textContent, b.disabled]));
    assert.deepEqual(await kept(), [['2. klip (say.mp4)', false], ['sessiz.mp4', false], ['yazı “Merhaba”', false]]);
    await page.click('#talk .you .of button:nth-child(2)');
    await page.until(() => window.kurgu.player.viewing === 'sessiz');
    assert.deepEqual(await marks(), [['sessiz'], []]);
    await page.click('#talk .you .of button:nth-child(1)');
    assert.deepEqual([await viewed(), (await marks())[0], await page.evaluate(() => window.kurgu.player.frame)], [null, ['c2'], 60]);
    // All that is marked goes with one key; what the talk speaks of is shown as its file then, or not at all.
    await page.ctrlClick('.block[data-id="t1"]');
    await page.ctrlClick('#sources li[data-id="sessiz"]');
    await page.key('Delete');
    await version(2);
    await settled();
    const { clips, texts, sources } = await board();
    assert.deepEqual([clips.map((c) => c.id), texts.length, sources.some((s) => s.id === 'sessiz')], [['c1'], 0, true]);
    assert.deepEqual(await marks(), [['sessiz'], []]);
    await page.until(() => document.querySelector('#talk .you .of button:nth-child(3)').disabled);
    await page.click('#talk .you .of button:nth-child(1)');
    await page.until(() => window.kurgu.player.viewing === 'say');
    await page.key('Escape');
    assert.deepEqual([await viewed(), await marks()], [null, [[], []]]);
  }));

  test('with Shift everything in between is marked: pieces of a row, pieces of a time, files', open("add say 0-1 2-3; add sessiz 0-1; add say 4-5; text 'bir' 0.2-0.8; text 'iki' 2.2-2.8; text 'uzak' 3.5-4", async ({ page, board, version }) => {
    const marks = () => page.evaluate(() => [...document.querySelectorAll('.block.on, #sources li.on')].map((b) => b.dataset.id).sort());
    await page.click('.block[data-id="c1"]');
    await page.shiftClick('.block[data-id="c3"]');
    assert.deepEqual(await marks(), ['c1', 'c2', 'c3']);
    // It goes on from where it began, also backwards; without Shift one thing is marked again.
    await page.shiftClick('.block[data-id="c2"]');
    assert.deepEqual(await marks(), ['c1', 'c2']);
    await page.click('.block[data-id="c3"]');
    await page.shiftClick('.block[data-id="c2"]');
    assert.deepEqual(await marks(), ['c2', 'c3']);
    await page.shiftClick('.block[data-id="t2"]');
    assert.deepEqual(await marks(), ['c3', 't2'], 'from a clip to a title: what lies between the beginning of the one and the end of the other');
    // Ctrl adds one and is where the next row begins.
    await page.click('.block[data-id="c4"]');
    await page.ctrlClick('.block[data-id="c1"]');
    await page.shiftClick('.block[data-id="c2"]');
    assert.deepEqual(await marks(), ['c1', 'c2']);
    const files = await page.evaluate(() => [...document.querySelectorAll('#sources li')].map((li) => li.dataset.id));
    await page.click(`#sources li[data-id="${files[0]}"]`);
    await page.shiftClick(`#sources li[data-id="${files.at(-1)}"]`);
    assert.deepEqual([await marks(), files.length > 2, await page.evaluate(() => String(getSelection()))], [[...files].sort(), true, '']);
    // With nothing marked it is a click like any other.
    await page.key('Escape');
    await page.shiftClick('.block[data-id="c2"]');
    assert.deepEqual(await marks(), ['c2']);
    await page.shiftClick('.block[data-id="c4"]');
    await page.key('Delete');
    await version(2);
    assert.deepEqual((await board()).clips.map((c) => c.id), ['c1']);
  }));

  test('the keys take back a change also after a message was sent, but not what is being written', open('add say 0-2; rm c1; add say 0-1', async ({ page, version }) => {
    const words = () => page.evaluate(() => [document.activeElement.id, document.activeElement.value]);
    await say(page, 'Bak bakalım');
    await page.until(() => document.querySelectorAll('#talk .claude').length && !window.kurgu.state.chat.busy);
    const now = await page.evaluate(() => { document.querySelector('#words').focus(); return window.kurgu.state.board.version; });
    await page.key('z', { ctrl: true });
    await version(now - 1);
    await page.key('y', { ctrl: true });
    await version(now);
    await page.type('yarım');
    await page.key('z', { ctrl: true });
    await new Promise((r) => { setTimeout(r, 400); });
    assert.equal(await page.evaluate(() => window.kurgu.state.board.version), now);
    assert.equal((await words())[0], 'words');
  }));

  // As the picture of a screen comes from the clipboard: red on the left, blue on the right.
  const paster = (page) => (w, h, type = 'image/png', text = '') => page.evaluate(async (width, height, kind, words) => {
      const canvas = Object.assign(document.createElement('canvas'), { width, height });
      const pen = canvas.getContext('2d');
      pen.fillStyle = '#f00'; pen.fillRect(0, 0, width, height);
      pen.fillStyle = '#00f'; pen.fillRect(width / 2, 0, width, height);
      const blob = await new Promise((r) => { canvas.toBlob(r, 'image/png'); });
      const clipboardData = new DataTransfer();
      clipboardData.items.add(new File([blob], 'image.png', { type: kind }));
      if (words) clipboardData.setData('text/plain', words);
      return !document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    }, w, h, type, text);

  test('a picture that is pasted goes to Claude with the message and stays in the talk', open('add say 0-2', async ({ page, log, post, dir }) => {
    const paste = paster(page);
    const waiting = (n) => page.until((k) => document.querySelectorAll('#shots .shot img').length === k && [...document.querySelectorAll('#shots img')].every((i) => i.naturalWidth), n);
    await page.click('#look-tab');
    assert.equal(await paste(2400, 1200), true);
    await waiting(1);
    assert.deepEqual(await page.evaluate(() => [document.querySelector('#chat').hidden, document.activeElement.id, document.querySelector('#send').disabled, document.querySelector('#shots img').naturalWidth]), [false, 'words', false, 1568]);
    // The same once more is one; another can be taken away again; cells of a table are words.
    await paste(2400, 1200);
    await paste(300, 200);
    await waiting(2);
    await page.click('#shots span:nth-child(2) .plain');
    await waiting(1);
    assert.equal(await paste(300, 200, 'image/png', 'A1\tB1'), false);
    await paste(300, 200, 'video/mp4');
    await page.until(() => !document.querySelector('#toast').hidden && document.querySelector('#toast').textContent.includes('yalnız resim'));
    await waiting(1);
    // A picture alone is a message, too.
    await page.key('Enter');
    await page.until(() => document.querySelectorAll('#talk .claude').length && !window.kurgu.state.chat.busy);
    const told = readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((x) => x.pictures).at(-1);
    assert.match(told.text, /\| a picture pasted\]?.*\n\(no words, only the picture\)/s);
    assert.deepEqual(told.pictures.map((x) => [x.type, x.media_type]), [['base64', 'image/jpeg']]);
    const file = join(tempDir(), 'giden.jpg');
    writeFileSync(file, Buffer.from(told.pictures[0].data, 'base64'));
    const [left, right] = colours(file, 2, 1);
    assert.ok(left[0] > 230 && left[2] < 40 && right[2] > 230 && right[0] < 40, JSON.stringify([left, right]));
    // It is seen in the talk, larger with a click, and is not sent again with the next message.
    await page.until(() => document.querySelector('#talk .you .shot img')?.naturalWidth === 1568 && document.querySelector('#shots').hidden);
    await page.click('#talk .you .shot');
    await page.until(() => document.querySelector('#large').open);
    await page.key('Escape');
    await page.until(() => !document.querySelector('#large').open);
    await say(page, 'Bunu düzelt');
    await page.until(() => document.querySelectorAll('#talk .claude').length === 2 && !window.kurgu.state.chat.busy);
    assert.equal(readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((x) => x.text).at(-1).pictures, undefined);
    const lying = () => readdirSync(join(dir, '.kurgu', 'app', 'pasted')).length;
    assert.ok(lying() >= 2);
    await post('newChat');
    await page.until(() => !document.querySelector('#talk .you'));
    assert.equal(lying(), 0);
  }));

  test('a picture whose turn has not come goes back into the box with its words when Claude is stopped', open('add say 0-2', async ({ page }) => {
    await say(page, 'WAIT 20000');
    await page.until(() => window.kurgu.state.chat.busy);
    await paster(page)(300, 200);
    await page.until(() => document.querySelectorAll('#shots .shot').length === 1);
    await say(page, 'Bir de buna bak');
    await page.until(() => document.querySelector('#talk .you.waiting .shot') && document.querySelector('#shots').hidden);
    await page.click('#send');
    await page.until(() => !window.kurgu.state.chat.busy && !document.querySelector('.waiting'));
    assert.deepEqual(await page.evaluate(() => [document.querySelector('#words').value, document.querySelectorAll('#shots .shot').length]), ['Bir de buna bak', 1]);
  }));

  test('what lies in the box is still there after a new talk, and more pictures than one message takes go with the next', open('add say 0-2', async ({ page, log, dir }) => {
    const shots = () => page.evaluate(() => document.querySelectorAll('#shots .shot').length);
    const told = () => readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((x) => x.text !== undefined);
    const done = (n) => page.until((k) => document.querySelectorAll('#talk .claude').length === k && !window.kurgu.state.chat.busy, n);
    await say(page, 'SAY Tamam.');
    await done(1);
    await paster(page)(300, 200);
    await page.until(() => document.querySelectorAll('#shots .shot').length === 1);
    await page.click('#fresh');
    await page.click('#fresh');
    await page.until(() => !window.kurgu.state.chat.items.length);
    assert.equal(readdirSync(join(dir, '.kurgu', 'app', 'pasted')).length, 2);
    await say(page, 'SAY Baktım.');
    await done(1);
    assert.equal(told().at(-1).pictures.length, 1);
    // Two messages of three each come back together.
    await say(page, 'WAIT 20000');
    await page.until(() => window.kurgu.state.chat.busy);
    for (const [k, text] of ['bir', 'iki'].entries()) {
      for (let i = 0; i < 3; i++) await paster(page)(100 + 10 * (3 * k + i), 100);
      await page.until(() => document.querySelectorAll('#shots .shot').length === 3);
      await say(page, text);
      await page.until((n) => document.querySelectorAll('#talk .you.waiting').length === n, k + 1);
    }
    await page.click('#send');
    await page.until(() => !window.kurgu.state.chat.busy && document.querySelectorAll('#shots .shot').length === 6);
    await say(page, 'SAY Gördüm.');
    await page.until(() => /en çok 5 resim/.test(document.querySelector('#toast').textContent));
    await page.until(() => !window.kurgu.state.chat.busy && document.querySelectorAll('#talk .claude').length === 3);
    assert.deepEqual([told().at(-1).pictures.length, await shots()], [5, 1]);
    await page.key('Enter');
    await done(4);
    assert.deepEqual([told().at(-1).pictures.length, await shots()], [1, 0]);
  }));

  test('words that were rubbed out by hand come back into the box, not a change of the timeline', open('add say 0-2; rm c1; add say 0-1', async ({ page }) => {
    const now = () => page.evaluate(() => [document.querySelector('#words').value, window.kurgu.state.board.version]);
    const [, version] = await now();
    await page.click('#words');
    await page.type('Uzun bir istek');
    await page.evaluate(() => document.querySelector('#words').select());
    await page.key('Delete');
    assert.deepEqual(await now(), ['', version]);
    // The browser itself brings them back, if the key gets to it.
    assert.equal(await page.evaluate(() => { let free = null; addEventListener('keydown', (e) => { free = !e.defaultPrevented; }, { once: true }); document.querySelector('#words').dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true })); return free; }), true);
    await new Promise((r) => { setTimeout(r, 400); });
    assert.equal((await now())[1], version);
  }));

  test('a clip and the title over it are taken away together', open("add say 0-2; add sessiz 0-2; text 'x' 2.5-3.5; over foto 0-1 at=2.5 pos=top size=20%", async ({ page, board, version }) => {
    await page.click('.block[data-id="c2"]');
    await page.ctrlClick('.block[data-id="t1"]');
    await page.ctrlClick('.block[data-id="o1"]');
    await page.key('Delete');
    await version(2);
    const { clips, texts, overs } = await board();
    assert.deepEqual([clips.map((c) => c.id), texts.length, overs.length], [['c1'], 0, 0]);
  }));

  test('a question about a file goes away with its project', open('add say 0-2', async ({ page, asked, post }) => {
    await page.rightClick('#sources li[data-id="say"]');
    await page.click('#filemenu button:last-child');
    await page.until(() => document.querySelector('#filemenu .main'));
    const next = tempDir(['say.mp4']);
    await post('open', { dir: next });
    await page.until((d) => window.kurgu.state.house.open === d && document.querySelector('#filemenu').hidden, next);
    assert.deepEqual(asked, []);
  }));

  test('several files are thrown away together', open('add say 0-2; add sessiz 0-1', async ({ page, asked, version }) => {
    await page.click('#sources li[data-id="say"]');
    await page.ctrlClick('#sources li[data-id="sessiz"]');
    await page.rightClick('#sources li[data-id="sessiz"]');
    assert.equal(await page.evaluate(() => document.querySelector('#filemenu button:last-child').textContent), 'Seçili 2 dosyayı sil…');
    await page.click('#filemenu button:last-child');
    assert.match(await page.evaluate(() => document.querySelector('#filemenu').textContent), /say\.mp4, sessiz\.mp4.*Dosyalar Geri.*2 parçası da çıkar, üstlerindeki/);
    await page.click('#filemenu .main');
    await version(2); // one step for all of them
    await page.until(() => !document.querySelector('#sources li[data-id="say"], #sources li[data-id="sessiz"]'));
    assert.deepEqual(asked.map(([what, file]) => [what, basename(file)]), [['recycle', 'say.mp4'], ['recycle', 'sessiz.mp4']]);
  }));

  test('titles: another click keeps the words, "Vazgeç" leaves nothing, and it is one step', open("add say 0-6; text 'Ankara' 1-3", async ({ page, version, board, playhead }) => {
    const box = () => page.until(() => document.querySelector('.editor textarea') === document.activeElement && document.activeElement);
    await page.click('.block[data-id="t1"]', 2);
    await box();
    await page.type('Kapadokya, sabah');
    await page.click('#stage .hint, header b');
    await version(2);
    assert.deepEqual((await pieces(board)).texts, ['Kapadokya, sabah 30-90']);
    await page.click('#title');
    await box();
    await page.click('.editor button:not(.main)');
    await page.click('#title');
    await box();
    await page.key('Escape');
    await sleep(250);
    assert.equal((await board()).version, 2);
    const at = await playhead();
    await page.click('#title');
    await box();
    await page.type('Son');
    await page.key('Enter');
    await version(3);
    assert.deepEqual([(await pieces(board)).texts[1], await chip(page)], [`Son ${at}-${Math.min(180, at + 90)}`, 'Seçili: yazı “Son”']);
    // Emptied, it goes.
    await page.click('.block[data-id="t2"]', 2);
    await box();
    await page.key('Delete');
    await page.key('Enter');
    await version(4);
    assert.equal((await board()).texts.length, 1);
  }));

  test('the browser behind the window hears nothing, wherever one writes', open("add say 0-4; text 'a' 0-2", async ({ page, board }) => {
    const probe = () => page.evaluate(() => {
      const free = [];
      for (const [key, ctrlKey] of [['s', 1], ['p', 1], ['f', 1], ['r', 1], ['0', 1], ['F5', 0], ['F3', 0]]) {
        const e = new KeyboardEvent('keydown', { key, ctrlKey: !!ctrlKey, bubbles: true, cancelable: true });
        document.activeElement.dispatchEvent(e);
        if (!e.defaultPrevented) free.push(key);
      }
      const w = new WheelEvent('wheel', { deltaY: 100, ctrlKey: true, bubbles: true, cancelable: true });
      document.activeElement.dispatchEvent(w);
      if (!w.defaultPrevented) free.push('wheel');
      return free;
    });
    await page.click('.block[data-id="t1"]', 2);
    await page.until(() => document.querySelector('.editor textarea') === document.activeElement);
    assert.deepEqual(await probe(), []);
    await page.key('Escape');
    await page.click('#words');
    assert.deepEqual(await probe(), []);
    assert.equal((await board()).version, 1);
  }));

  test('without a mouse: choose a piece, make it louder, go on', open("add say 0-2; add say 3-5; text 'a' 0-1", async ({ page, version, board, playhead }) => {
    await page.key('ArrowDown');
    assert.equal(await chip(page), 'Seçili: 1. klip (say.mp4)');
    await page.key('ArrowDown');
    await page.key('ArrowDown');
    assert.equal(await chip(page), 'Seçili: yazı “a”');
    await page.key('ArrowUp');
    assert.equal(await chip(page), 'Seçili: 2. klip (say.mp4)');
    const at = await playhead();
    await page.evaluate(() => document.querySelector('#loud input').focus());
    await page.keys('ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowLeft');
    await version(2);
    assert.deepEqual([(await board()).clips[1].vol, await playhead(), await page.evaluate(() => document.activeElement === document.querySelector('#loud input'))], [-4, at, true]);
    // There is room to set it with the mouse, too; what was chosen with that gives the keys back.
    assert.ok(await page.evaluate(() => document.querySelector('#loud input').offsetWidth) >= 90);
    await page.click('#loud input');
    await version(3);
    await page.key(' ');
    await page.until(() => document.querySelector('#player').classList.contains('playing'));
    await page.key(' ');
    await page.evaluate(() => { const s = document.querySelector('#model'); s.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); s.focus(); s.value = 'opus'; s.dispatchEvent(new Event('change', { bubbles: true })); });
    assert.equal(await page.evaluate(() => document.activeElement === document.body), true);
  }));

  test('files that are dropped are told the way in; words that are dragged about are not', open("add say 0-2; text 'a' 0-1", async ({ page }) => {
    const drop = (query, kind) => page.evaluate((q, k) => {
      const dataTransfer = new DataTransfer();
      if (k === 'file') dataTransfer.items.add(new File(['x'], 'x.mp4')); else dataTransfer.setData('text/plain', 'x');
      const e = new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true });
      document.querySelector(q).dispatchEvent(e);
      return e.defaultPrevented;
    }, query, kind);
    assert.deepEqual([await drop('#stage', 'words'), await drop('#words', 'words'), await toast(page)], [true, false, null]);
    assert.deepEqual([await drop('#words', 'file'), /Dosya ekle/.test(await toast(page))], [true, true]);
  }));

  test('what goes wrong on the way is said, and nothing that was written is lost', open('add say 0-2', async ({ page }) => {
    await page.evaluate(() => { window.real = window.fetch; window.fetch = () => Promise.reject(new TypeError('Failed to fetch')); });
    await say(page, 'Bunu kısalt');
    await page.until(() => /Kurgu cevap vermiyor/.test(document.querySelector('#toast').textContent) && document.querySelector('#words').value === 'Bunu kısalt');
    await page.evaluate(() => { window.fetch = window.real; });
    // A limit without a number is none, so it is asked for.
    await page.click('#final');
    await page.click('#most');
    await page.evaluate(() => { document.querySelector('#most').value = ''; });
    await page.click('#making .main');
    await sleep(200);
    assert.deepEqual(await page.evaluate(() => [window.kurgu.state.final, document.querySelector('#making').hidden]), [null, false]);
    assert.match(await toast(page), /Kaç MB/);
  }));

  test('long names: the end of them is seen, and the button stands where it should', open(null, async ({ page, dir }) => {
    for (const name of ['WhatsApp Video 2026-12-20 at 14.33.21.mp4', 'WhatsApp Video 2026-12-20 at 14.33.21 (1).mp4', `${'uzun'.repeat(18)}.mp4`]) copyFileSync(media('sessiz.mp4'), join(dir, name));
    await page.until(() => document.querySelectorAll('#found li').length === 3);
    const seenNames = await page.evaluate(() => {
      const right = document.querySelector('#files .list').getBoundingClientRect().right;
      return [...document.querySelectorAll('#found label')].map((l) => { const end = l.querySelector('.name i:last-child').getBoundingClientRect(); return [l.textContent, end.width > 20 && end.right <= right]; });
    });
    assert.deepEqual(seenNames.map(([, ok]) => ok), [true, true, true]);
    assert.ok(seenNames.some(([name]) => name === 'WhatsApp Video 2026-12-20 at 14.33.21 (1).mp4'), JSON.stringify(seenNames));
    assert.deepEqual(await page.evaluate(() => { const [b, f] = ['#found .main', '#files .list'].map((q) => document.querySelector(q).getBoundingClientRect()); const l = document.querySelector('#files .list'); return [b.right <= f.right, l.scrollWidth <= l.clientWidth]; }), [true, true]);
  }, { files: [] }));
});
