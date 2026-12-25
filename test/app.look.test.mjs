// The panel for the picture, used with the mouse and the keys: light, colours, ready looks, turning, cutting.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pulled, written } from '../app/part.js';
import { grade } from '../src/tone.mjs';
import { probeJson } from './helpers.mjs';
import { pages, project, seen, skip } from './page.mjs';

const { open } = pages('duragan.mp4', 'sahne.mp4', 'foto.jpg', 'yan.jpg', 'saydam.png', 'titrek.mp4');
const long = pages('uzun.mp4');
const GREYBLUE = [0x40, 0x60, 0x80];
// What a tone makes of a colour as it is seen without one.
const lit = (tone, c) => grade(tone)(c.map((v) => v / 255)).map((v) => v * 255);
const near = (got, want, by, why) => assert.ok(got && got.every((v, i) => Math.abs(v - want[i]) <= by), `${why}: ${got}, not ${want.map(Math.round)}`);

// The colour of what is seen in the middle, at a place in it.
const colour = (page, x = 0.5, y = 0.5) => page.evaluate((fx, fy) => {
  const e = document.querySelector('.picture .draft:not([hidden])') ?? document.querySelector('.picture .peek.on') ?? document.querySelector('video.show.on');
  const [w, h] = [e.videoWidth ?? e.width, e.videoHeight ?? e.height];
  const c = new OffscreenCanvas(1, 1).getContext('2d');
  c.drawImage(e, Math.floor(w * fx), Math.floor(h * fy), 1, 1, 0, 0, 1, 1);
  return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3);
}, x, y);
// Until it has this colour.
const turns = async (page, want, by, why) => {
  let got;
  for (let i = 0; i < 120; i++) { got = await colour(page); if (got.every((v, k) => Math.abs(v - want[k]) <= by)) return; await sleep(40); }
  near(got, want, by, why);
};
const drawn = (page) => page.evaluate(() => !document.querySelector('.picture .draft').hidden);
// Writes down the colour in the middle of every picture that the screen gets from now on.
const film = (page) => page.evaluate(() => {
  const c = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
  window.film = [];
  const shoot = () => {
    const e = document.querySelector('.picture .draft:not([hidden])') ?? document.querySelector('.picture .peek.on') ?? document.querySelector('video.show.on');
    c.clearRect(0, 0, 1, 1);
    c.drawImage(e, Math.floor((e.videoWidth ?? e.width) / 2), Math.floor((e.videoHeight ?? e.height) / 2), 1, 1, 0, 0, 1, 1);
    window.film.push([...c.getImageData(0, 0, 1, 1).data]);
    requestAnimationFrame(shoot);
  };
  requestAnimationFrame(shoot);
});
const filmed = (page) => page.evaluate(() => window.film);
// From now on every change takes that much longer.
const slowly = (page, ms) => page.evaluate((n) => { const f = window.fetch; window.fetch = async (url, o) => { if (url === '/api/edit') await new Promise((r) => { setTimeout(r, n); }); return f(url, o); }; }, ms);
// Until nothing is laid over the preview any more.
const bare = async (page) => { await page.until(() => document.querySelector('.picture .draft').hidden); await seen(page); };
const panel = async (page, group) => {
  await page.click('#colours');
  await page.until(() => !document.querySelector('#look').hidden);
  // The frame without colours is brought ahead.
  await page.until(() => performance.getEntriesByType('resource').some((e) => /api\/still/.test(e.name) && e.responseEnd));
  if (group) await unfold(page, group);
};
const unfold = async (page, group) => { if (await page.evaluate((g) => { const d = document.querySelector(`[data-group="${g}"]`); return !d.open; }, group)) await page.click(`[data-group="${group}"] summary`); };
const value = (page, key) => page.evaluate((k) => Number(document.querySelector(`.slide[data-key="${k}"] input`).value), key);
// Where the knob of a slider stands for a value.
const knob = async (page, key, v) => {
  const [x, y] = await page.at(`.slide[data-key="${key}"] input`, 0);
  const { w, min, max } = await page.evaluate((k) => { const e = document.querySelector(`.slide[data-key="${k}"] input`); return { w: e.offsetWidth, min: Number(e.min), max: Number(e.max) }; }, key);
  return [x + 7 + ((v - min) / (max - min)) * (w - 14), y];
};
const pull = async (page, key, to, more) => page.drag(await knob(page, key, await value(page, key)), await knob(page, key, to), more);
// In the page: whether these of the bars that count the frames are white in the picture in the middle.
const bars = (want) => {
  const e = document.querySelector('.picture .draft:not([hidden])') ?? document.querySelector('.picture .peek.on') ?? document.querySelector('video.show.on');
  const c = new OffscreenCanvas(96, 8).getContext('2d');
  c.drawImage(e, 0, 0, 96, 8);
  const { data } = c.getImageData(0, 4, 96, 1);
  return Array.from({ length: 12 }, (_, i) => (data[(i * 8 + 4) * 4] > 128 ? 1 : 0)).join('') === want;
};
const say = (page, query) => page.evaluate((q) => { const e = document.querySelector(q); return e && e.offsetWidth ? e.textContent : null; }, query);

describe('a long video', { concurrency: 2, skip }, () => {
  test('whatever changes the picture, it is seen at once, and the note tells how far the preview is', long.open('add uzun 0-60', async ({ page, post, settled }) => {
    const busy = () => page.evaluate(() => window.kurgu.state.preview.busy);
    const shows = (want) => page.until(bars, want);
    const of = (frame) => Array.from({ length: 12 }, (_, b) => (frame >> b) & 1);
    await page.key('ArrowRight');
    await shows('100000000000');
    // By somebody else: mirrored, with something that takes its time.
    await post('edit', { ops: 'fit c1 flip=h; color c1 grain=40', base: 1 });
    await shows('000000000001');
    assert.equal(await busy(), true, 'long before the preview has it');
    await page.until(() => /^Önizleme hazırlanıyor: %\d+$/.test(document.querySelector('#stage .note').textContent));
    // Wherever one goes meanwhile.
    await page.key('ArrowRight');
    await shows('000000000010');
    // Playing shows what there is, and where it is stopped it is right again.
    await page.key(' ');
    await page.until(() => document.querySelector('.picture .draft').hidden && window.kurgu.player.frame > 8);
    await page.key(' ');
    const at = await page.evaluate(() => window.kurgu.player.frame);
    await shows(of(at).reverse().join(''));
    // Taken back.
    await page.key('z', { ctrl: true });
    await settled();
    await shows(of(at).join(''));
    await bare(page);
    assert.equal(await say(page, '#stage .note'), null);
  }));
});

describe('light and colours', { concurrency: 3, skip }, () => {
  test('a slider changes the picture while it is pulled, and the timeline once when it is let go', open('add duragan 0-2; text \'Bir\' 0-2 pos=top', async ({ page, dir, settled }) => {
    await panel(page);
    assert.equal(await say(page, '#look .body .which'), '1. klip (duragan.mp4)');
    const [first, base] = [project(dir), await colour(page)];
    near(base, GREYBLUE, 3, 'as filmed');
    await film(page);
    let v;
    await pull(page, 'light', 60, { look: async () => {
      v = await value(page, 'light');
      assert.ok(Math.abs(v - 60) <= 2, `${v}`);
      await page.until(() => !document.querySelector('.picture .draft').hidden);
      await turns(page, lit({ light: v }, base), 3, 'while it is pulled');
      assert.deepEqual(project(dir), first, 'nothing is changed yet');
      // The words lie over the picture and keep their colour.
      assert.ok(await page.evaluate(() => { const c = document.querySelector('.picture .draft'); const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height / 3); for (let i = 0; i < data.length; i += 4) if (data[i] > 250 && data[i + 1] > 250 && data[i + 2] > 250) return true; return false; }));
    } });
    await settled();
    assert.deepEqual(project(dir).clips[0].light, v);
    assert.equal(await page.evaluate(() => window.kurgu.state.board.version), 2);
    await bare(page);
    near(await colour(page), lit({ light: v }, base), 3, 'in the preview');
    // Lighter while it is pulled, and once it is that light it stays so: what was there before is never seen again.
    const green = (await filmed(page)).map((c) => c[1]);
    const there = green.findIndex((g) => g > lit({ light: v }, base)[1] - 4);
    assert.ok(there > 0 && green.slice(there).every((g) => g > lit({ light: v }, base)[1] - 6), `${green}`);
    // Another one comes on top of it.
    await pull(page, 'warmth', -50, { look: async () => { await turns(page, lit({ light: v, warmth: await value(page, 'warmth') }, base), 3, 'both'); } });
    await settled();
    await page.key('z', { ctrl: true });
    await page.key('z', { ctrl: true });
    await settled();
    assert.equal(project(dir).clips[0].light, undefined);
    await page.until(() => document.querySelector('.slide[data-key="light"] input').value === '0');
    await bare(page);
    near(await colour(page), base, 1, 'as before');
  }));

  test('with the keys: where it comes to rest is one step, also when it is taken back at once', open('add duragan 0-2', async ({ page, dir, settled, version }) => {
    await panel(page);
    await page.evaluate(() => document.querySelector('.slide[data-key="contrast"] input').focus());
    await page.keys('ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight');
    await page.until(() => !document.querySelector('.picture .draft').hidden);
    await version(2);
    assert.equal(project(dir).clips[0].contrast, 4);
    assert.equal(await page.evaluate(() => window.kurgu.player.frame), 0, 'the playhead stays');
    await page.keys('ArrowLeft', 'ArrowLeft', ['z', { ctrl: true }]);
    await settled();
    assert.deepEqual([project(dir).clips[0].contrast, await value(page, 'contrast')], [4, 4]);
    await page.key('y', { ctrl: true });
    await settled();
    assert.equal(project(dir).clips[0].contrast, 2);
  }));

  test('how much of it: all parts of the same video, this one, or everything', open('add duragan 0-0.5; add sahne 0-0.5; add duragan 1-1.5; add foto 0-1', async ({ page, dir, box, settled }) => {
    await panel(page);
    const lights = () => project(dir).clips.map((c) => c.light ?? 0);
    const options = () => page.evaluate(() => [...document.querySelectorAll('#reach option')].map((o) => o.textContent));
    assert.deepEqual(await options(), ['Bu videonun bütün parçaları (2)', 'Yalnız bu parça', 'Bütün parçalar (4)']);
    const [a] = [await pull(page, 'light', 30).then(settled).then(() => value(page, 'light'))];
    assert.deepEqual(lights(), [a, 0, a, 0]);
    const choose = (v) => page.evaluate((x) => { const e = document.querySelector('#reach'); e.value = x; e.dispatchEvent(new Event('change', { bubbles: true })); }, v);
    await choose('one');
    await pull(page, 'light', -30);
    await settled();
    const b = await value(page, 'light');
    assert.deepEqual(lights(), [b, 0, a, 0]);
    await choose('all');
    await pull(page, 'light', 50);
    await settled();
    const c = await value(page, 'light');
    assert.deepEqual(lights(), [c, c, c, c]);
    // For another recording it begins anew.
    const { x, y } = await box('c2');
    await page.clickAt(x, y);
    await page.until(() => document.querySelector('#look .body .which').textContent === '2. klip (sahne.mp4)');
    assert.deepEqual([await options(), await page.evaluate(() => document.querySelector('#reach').value)], [['Yalnız bu parça', 'Bütün parçalar (4)'], 'one']);
    assert.equal(await say(page, '#inside'), null);
    const photo = await box('c4');
    await page.clickAt(photo.x, photo.y);
    await page.until(() => document.querySelector('#look .body .which').textContent === '4. klip (foto.jpg)');
    await page.click('#inside');
    await page.until(() => window.kurgu.player.viewing === 'foto');
    // All photos is not all clips.
    await choose('all');
    await page.click('#back');
    await page.until(() => document.querySelector('#look .body .which').textContent === '4. klip (foto.jpg)');
    assert.equal(await page.evaluate(() => document.querySelector('#reach').value), 'one');
  }));

  test('ready looks, how strong they are, one colour by itself, and back', open('add duragan 0-2', async ({ page, dir, settled }) => {
    const base = await colour(page);
    await panel(page);
    // Every one of them is shown on this picture.
    const tile = (name) => page.until((n) => { const c = document.querySelector(`[data-look="${n}"] canvas`); const d = c?.getContext('2d').getImageData(40, 24, 1, 1).data; return d?.[3] ? [...d].slice(0, 3) : null; }, name);
    near(await tile('sepia'), lit({ look: 'sepia' }, base), 14, 'the small picture');
    near(await tile(''), GREYBLUE, 8, 'the one without');
    assert.equal(await say(page, '.slide[data-key="much"]'), null);
    await page.click('[data-look="bw"]');
    await settled();
    assert.equal(project(dir).clips[0].look, 'bw');
    await bare(page);
    near(await colour(page), lit({ look: 'bw' }, base), 3, 'black and white');
    assert.ok(await page.evaluate(() => document.querySelector('[data-look="bw"]').classList.contains('on')));
    await pull(page, 'much', 40, { look: async () => { await turns(page, lit({ look: `bw:${await value(page, 'much')}` }, base), 3, 'half of it'); } });
    await settled();
    assert.match(project(dir).clips[0].look, /^bw:(39|40|41)$/);
    await page.click('[data-look=""]');
    await settled();
    assert.equal(project(dir).clips[0].look, undefined);

    await unfold(page, 'one');
    await page.click('[data-family="blue"]');
    await pull(page, 'one.saturation', -80, { look: async () => { await turns(page, lit({ 'blue.saturation': await value(page, 'one.saturation') }, base), 3, 'less blue'); } });
    await settled();
    assert.ok(Math.abs(project(dir).clips[0]['blue.saturation'] + 80) <= 2);
    await page.click('[data-family="red"]');
    assert.equal(await value(page, 'one.saturation'), 0, 'each colour has its own');
    await page.click('[data-group="one"] .reset');
    await settled();
    assert.equal(project(dir).clips[0]['blue.saturation'], undefined);
    // The number beside a slider takes that one back.
    await pull(page, 'warmth', 40);
    await pull(page, 'tint', 20);
    await settled();
    await page.click('.slide[data-key="warmth"] .value');
    await settled();
    const { warmth, tint } = project(dir).clips[0];
    assert.deepEqual([warmth, Math.abs(tint - 20) <= 2], [undefined, true]);
    await page.click('#plainly');
    await settled();
    assert.deepEqual(Object.keys(project(dir).clips[0]).sort(), ['id', 'in', 'out', 'src']);
  }));

  test('a look out of a file in the folder, and effects: the server draws them', open('add duragan 0-2', async ({ page, dir, settled }) => {
    writeFileSync(join(dir, 'Ters renk.cube'), `LUT_3D_SIZE 2\n${Array.from({ length: 8 }, (_, i) => [i & 1, (i >> 1) & 1, i >> 2].map((v) => 1 - v).join(' ')).join('\n')}\n`);
    await panel(page, 'detail');
    await page.click('[data-look="Ters renk.cube"]');
    await settled();
    assert.equal(project(dir).clips[0].look, 'Ters renk.cube');
    await bare(page);
    near(await colour(page), GREYBLUE.map((v) => 255 - v), 4, 'turned round');
    await page.click('[data-look=""]');
    await settled();
    await bare(page);
    const corner = await colour(page, 0.02, 0.02);
    await pull(page, 'vignette', 90, { look: async () => { await page.until(() => !document.querySelector('.picture .draft').hidden); const now = async () => (await colour(page, 0.02, 0.02))[2]; for (let i = 0; i < 100 && await now() >= corner[2] - 25; i++) await sleep(40); assert.ok(await now() < corner[2] - 25, 'the corner is darker already'); } });
    await settled();
    assert.ok(Math.abs(project(dir).clips[0].vignette - 90) <= 2);
    await page.click('[data-group="detail"] .reset');
    await settled();
    assert.equal(project(dir).clips[0].vignette, undefined);
  }));

  test('by itself, and how it was before while the button is held', open('add duragan 0-2; color c1 light=-40', async ({ page, dir, settled }) => {
    await panel(page);
    const dark = await colour(page);
    const [x, y] = await page.at('#before');
    let base;
    const held = (look) => page.drag([x, y], [x + 1, y], { steps: 1, look: async () => { await turns(page, GREYBLUE, 3, 'as filmed'); await look(); } });
    await held(async () => { base = await colour(page); });
    assert.equal(await drawn(page), false);
    near(dark, lit({ light: -40 }, base), 3, 'as it is set');
    near(await colour(page), dark, 1, 'the same again');
    assert.equal(project(dir).clips[0].light, -40);
    // A change that comes through while it is held does not take it away, and is seen after that.
    await pull(page, 'light', -10);
    await held(async () => { await settled(); await seen(page); await sleep(100); near(await colour(page), base, 2, 'as filmed'); });
    near(await colour(page), lit({ light: await value(page, 'light') }, base), 3, 'as it is set now');
    await page.key('z', { ctrl: true });
    await settled();
    await page.click('#auto');
    await page.until(() => document.querySelector('#auto').textContent === 'Kendiliğinden düzelt');
    await settled();
    assert.notEqual(project(dir).clips[0].light, -40);
    const after = project(dir).clips[0];
    // Nothing is left to do.
    await page.click('#auto');
    await page.until(() => /değiştirmedim/.test(document.querySelector('#toast').textContent));
    await settled();
    assert.deepEqual(project(dir).clips[0], after);
  }));

  test('a trembling picture is held still with a button, and let go again', open('add titrek 0-1.5; add duragan 0-1; add foto 0-1', async ({ page, dir, settled }) => {
    await panel(page);
    const hidden = (id) => page.evaluate((i) => document.querySelector(i).hidden, id);
    const press = async (id) => { await page.click(id); await page.until(() => document.querySelector('#calm').textContent === 'Titremeyi gider'); await settled(); };
    assert.deepEqual([await hidden('#calm'), await hidden('#steady')], [false, true]);
    await press('#calm');
    const { steady } = project(dir).clips[0];
    assert.ok(steady.zoom > 1 && steady.zoom <= 1.05, JSON.stringify(steady));
    await page.until(() => document.querySelector('#calm').hidden && !document.querySelector('#steady').hidden);
    await seen(page);
    await page.click('#steady button');
    await settled();
    assert.equal(project(dir).clips[0].steady, undefined);
    assert.deepEqual([await hidden('#calm'), await hidden('#steady')], [false, true]);
    // One that is calm stays as it is, and that is said.
    await page.click('.block[data-id="c2"]');
    await press('#calm');
    await page.until(() => /değiştirmedim/.test(document.querySelector('#toast').textContent));
    assert.equal(project(dir).clips[1].steady, undefined);
    // A photo does not tremble.
    await page.click('.block[data-id="c3"]');
    await page.until(() => document.querySelector('#calm').hidden);
  }));

  test('what it stands for: the chosen one, the clip at the playhead, a photo, or nothing', open('add duragan 0-1; add sahne 0-1; text \'Bir\' 0-1; over foto 0-1 pos=topright size=20; over saydam 0-1 pos=bottomleft size=20; color c2 light=33; color o1 warmth=12', async ({ page, box, dir, settled }) => {
    await panel(page);
    const which = () => say(page, '#look .body .which');
    assert.equal(await which(), '1. klip (duragan.mp4)');
    // Words that are chosen have a panel of their own; the button for the colours means the picture under them.
    const t = await box('t1');
    await page.clickAt(t.x, t.y);
    assert.deepEqual([await which(), await say(page, '#look .title .which')], [null, 'Yazı']);
    await page.click('#colours');
    assert.deepEqual([await which(), await say(page, '#look .title .which')], ['1. klip (duragan.mp4)', null]);
    await page.evaluate(() => window.kurgu.player.seek(40));
    await page.until(() => document.querySelector('#look .body .which').textContent === '2. klip (sahne.mp4)');
    assert.equal(await value(page, 'light'), 33);
    const o = await box('o1');
    await page.clickAt(o.x, o.y);
    const has = async (group) => !!(await say(page, `[data-group="${group}"]`));
    assert.deepEqual([await which(), await value(page, 'warmth'), await has('detail'), await has('frame')], ['üstteki görüntü (foto.jpg)', 12, true, false]);
    // At the edges of what is see-through a blur would show what is hidden there.
    const clear = await box('o2');
    await page.clickAt(clear.x, clear.y);
    assert.deepEqual([await which(), await has('detail')], ['üstteki görüntü (saydam.png)', false]);
    await page.clickAt(o.x, o.y);
    await pull(page, 'warmth', -40);
    await settled();
    assert.ok(Math.abs(project(dir).overs[0].warmth + 40) <= 2);
    // Chosen, but the playhead is elsewhere: it goes there first.
    const c = await box('c1');
    await page.clickAt(c.x, c.y);
    await page.evaluate(() => window.kurgu.player.seek(50));
    await pull(page, 'light', 20);
    await settled();
    assert.ok(await page.evaluate(() => window.kurgu.player.frame) < 30);
    await page.click('#sources li[data-id="duragan"]');
    await page.until(() => window.kurgu.player.viewing === 'duragan');
    assert.match(await say(page, '#look .empty'), /henüz çizelgede değil/);
    await page.click('#look .empty button');
    await page.until(() => window.kurgu.state.board.clips.length === 3 && !window.kurgu.player.viewing);
    await page.click('#chat-tab');
    assert.deepEqual([await say(page, '#look'), !!(await say(page, '#chat'))], [null, true]);
  }));

  test('a frame that was asked for just before everything was taken back is no mistake', open('add duragan 0-2', async ({ page, settled, board }) => {
    await panel(page);
    const answered = () => page.evaluate(() => performance.getEntriesByType('resource').filter((e) => /api\/still/.test(e.name) && e.responseEnd).length);
    // From now on frames wait until they are let go.
    await page.evaluate(() => { const f = window.fetch; window.held = []; window.fetch = async (url, o) => { if (url === '/api/still') await new Promise((go) => { window.held.push(go); }); return f(url, o); }; });
    await page.key('ArrowRight');
    await page.until(() => window.held.length === 1);
    await page.key('z', { ctrl: true });
    await settled();
    assert.equal((await board()).total, 0);
    const before = await answered();
    await page.evaluate(() => { for (const go of window.held) go(); });
    await page.until((n) => performance.getEntriesByType('resource').filter((e) => /api\/still/.test(e.name) && e.responseEnd).length > n, before);
  }));

  test('while it plays, while the preview is still being made, and when it cannot be', open('add duragan 0-2', async ({ page, dir, settled }) => {
    const base = await colour(page);
    await panel(page);
    await page.key(' ');
    await page.until(() => window.kurgu.player.frame > 5);
    await pull(page, 'light', 30);
    assert.equal(await page.evaluate(() => document.querySelector('#player').classList.contains('playing')), false);
    // The next one before the first one is through.
    await pull(page, 'warmth', 30);
    await pull(page, 'tint', -30, { look: async () => { await turns(page, lit({ light: await value(page, 'light'), warmth: await value(page, 'warmth'), tint: await value(page, 'tint') }, base), 3, 'all three'); } });
    await settled();
    const { light, warmth, tint } = project(dir).clips[0];
    assert.deepEqual([light, warmth, tint].map((v) => Math.round(v / 10) * 10), [30, 30, -30]);
    await bare(page);
    near(await colour(page), lit({ light, warmth, tint }, base), 3, 'in the preview');
    // Somewhere else there is nothing laid over it.
    await pull(page, 'light', 60);
    await page.evaluate(() => window.kurgu.player.seek(3));
    assert.equal(await drawn(page), false);
    await settled();
    // Somebody else has changed the timeline just now.
    await page.evaluate(() => { const f = window.fetch; window.fetch = (url, o) => (url === '/api/edit' ? Promise.resolve(new Response('{"error":"Olmadı.","code":"MOVED"}', { status: 409 })) : f(url, o)); });
    const now = await value(page, 'light');
    await pull(page, 'light', -20);
    await page.until(() => document.querySelector('#toast').textContent === 'Olmadı.');
    await page.until((v) => Number(document.querySelector('.slide[data-key="light"] input').value) === v, now);
    assert.equal(await drawn(page), false);
  }));

  test('what was set before lands while the next one is pulled: nothing of it is lost', open('add duragan 0-2', async ({ page, dir, settled }) => {
    const base = await colour(page);
    await panel(page);
    await slowly(page, 900);
    await pull(page, 'light', 40);
    const light = await value(page, 'light');
    const [from, to] = [await knob(page, 'warmth', 0), await knob(page, 'warmth', 60)];
    await page.drag(from, to, { look: async (move) => {
      await settled();
      await seen(page);
      await move(to[0] + 4, to[1]);
      await turns(page, lit({ light, warmth: await value(page, 'warmth') }, base), 3, 'both');
    } });
    await settled();
    await bare(page);
    assert.equal(project(dir).clips[0].light, light);
    // Pulled out and back to where it was is no change, and what is on its way stays to be seen.
    await pull(page, 'warmth', 0);
    await film(page);
    await pull(page, 'light', -40);
    const [there, away] = [await knob(page, 'tint', 0), await knob(page, 'tint', 50)];
    await page.drag(there, away, { look: (move) => move(...there) });
    await settled();
    await bare(page);
    const last = lit({ light: await value(page, 'light') }, base)[1];
    const green = (await filmed(page)).map((c) => c[1]);
    assert.ok(green.slice(green.findIndex((g) => g < last + 4)).every((g) => g < last + 12), `${green}`);
    assert.equal(project(dir).clips[0].tint, undefined);
  }));

  test('the dot on the tab of Claude tells that there is an answer', open('add duragan 0-1', async ({ page }) => {
    await page.click('#words');
    await page.type('WAIT 600\nSAY Hazır.');
    await page.key('Enter');
    await panel(page);
    await page.until(() => document.querySelector('#chat-tab').className === 'busy');
    await page.until(() => document.querySelector('#chat-tab').className === 'news');
    await page.click('#chat-tab');
    assert.equal(await page.evaluate(() => document.querySelector('#chat-tab').className), '');
  }));
});

describe('turning and cutting', { concurrency: 3, skip }, () => {
  test('to the left, to the right, mirrored, straightened', open('add sahne 0-1; add sahne 0-0.5; fit c2 flip=h', async ({ page, dir, settled }) => {
    await panel(page);
    const shapes = () => project(dir).clips.map(({ turn = 0, flip = 0, straighten = 0 }) => [turn, flip, straighten]);
    await page.click('#turnright');
    await settled();
    assert.deepEqual(shapes(), [[90, 0, 0], [270, 'h', 0]], 'each as it is seen');
    await page.click('#turnleft');
    await page.click('#mirror');
    await settled();
    assert.deepEqual(shapes(), [[0, 'h', 0], [0, 0, 0]]);
    // The next one before the last one is through.
    await page.click('#mirror');
    await page.click('#turnright');
    await page.click('#turnright');
    await settled();
    assert.deepEqual(shapes(), [[180, 0, 0], [0, 'v', 0]], 'a mirrored half turn is the other mirror');
    await page.click('#turnleft');
    await page.click('#turnleft');
    await page.click('#mirror');
    await settled();
    assert.deepEqual(shapes(), [[0, 'h', 0], [0, 0, 0]]);
    await pull(page, 'straighten', 5, { look: async () => { assert.ok(await page.evaluate(() => document.querySelector('.picture').classList.contains('lines'))); await page.until(() => !document.querySelector('.picture .draft').hidden); } });
    await settled();
    assert.ok(shapes().every(([, , s]) => Math.abs(s - 5) <= 0.5), JSON.stringify(shapes()));
    assert.equal(await page.evaluate(() => document.querySelector('.picture').classList.contains('lines')), false);
    await page.click('[data-group="shape"] .reset');
    await settled();
    assert.deepEqual(shapes(), [[0, 0, 0], [0, 0, 0]]);
    await bare(page);
  }));

  test('the frame over all of the picture: what is in it fills the video', open('add sahne 0-1; fit c1 zoom=2 x=1', async ({ page, dir, settled }) => {
    await panel(page);
    const frame = () => page.until(() => { const e = document.querySelector('.cut'); if (!e) return null; const [r, p] = [e, document.querySelector('.picture')].map((x) => x.getBoundingClientRect()); return { x: (r.left - p.left) / p.width, y: (r.top - p.top) / p.height, w: r.width / p.width, h: r.height / p.height, px: r.left, py: r.top, pw: r.width, ph: r.height, W: p.width, H: p.height }; });
    await page.click('#cut');
    let f = await frame();
    near([f.x, f.y, f.w, f.h], [0.5, 0.25, 0.5, 0.5], 0.01, 'what is seen now');
    // By a corner: it keeps the shape of the video.
    await page.drag([f.px + 8, f.py + 8], [f.px - f.W * 0.25 + 8, f.py - 20], { steps: 5 });
    f = await frame();
    near([f.x, f.y, f.w, f.h], [0.25, 0, 0.75, 0.75], 0.02, 'larger');
    assert.equal(project(dir).clips[0].crop, undefined);
    await page.key('Escape');
    assert.equal(await page.evaluate(() => document.querySelector('.cutter')), null);
    assert.equal(await drawn(page), false);
    await page.click('#cut');
    f = await frame();
    await page.drag([f.px + f.pw / 2, f.py + f.ph / 2], [f.px + f.pw / 2 - f.W * 0.3, f.py + f.ph / 2 + 900], { steps: 5 });
    await page.key('ArrowRight');
    f = await frame();
    near([f.x, f.y, f.w, f.h], [0.205, 0.5, 0.5, 0.5], 0.01, 'moved, but not out of the picture');
    await page.click('#cutdone');
    await settled();
    const { crop, zoom, x } = project(dir).clips[0];
    near(crop.split(',').map(parseFloat), [20.5, 50, 50, 50], 1, 'cut');
    assert.deepEqual([zoom, x], [undefined, undefined]);
    await bare(page);
    // All of it again is no cut at all.
    await page.click('#cut');
    await frame();
    await page.click('#cutall');
    await page.key('Enter');
    await settled();
    assert.equal(project(dir).clips[0].crop, undefined);
  }));

  test('the frame goes when one goes elsewhere', open('add sahne 0-1; add duragan 0-1', async ({ page, dir }) => {
    await panel(page);
    const there = () => page.evaluate(() => !!document.querySelector('.cutter') || !document.querySelector('.picture .draft').hidden);
    for (const leave of [() => page.evaluate(() => window.kurgu.player.seek(40)), () => page.key(' '), () => page.click('#chat-tab')]) {
      await page.click('#cut');
      await page.until(() => document.querySelector('.cutter'));
      await leave();
      assert.equal(await there(), false, `${leave}`);
      await page.evaluate(() => window.kurgu.player.pause());
      if (await page.evaluate(() => document.querySelector('#look').hidden)) await page.click('#look-tab');
    }
    assert.equal(project(dir).clips[0].crop, undefined);
  }));

  test('pulled by every side, free or in a shape', () => {
    const at = [0.2, 0.2, 0.4, 0.4];
    const all = (list) => list.map((v) => Number(v.toFixed(4)));
    assert.deepEqual(all(pulled(at, 'e', 0.1, 0.3)), [0.2, 0.2, 0.5, 0.4]);
    assert.deepEqual(all(pulled(at, 'n', 0.1, -0.5)), [0.2, 0, 0.4, 0.6]);
    assert.deepEqual(all(pulled(at, 'se', 9, 9)), [0.2, 0.2, 0.8, 0.8]);
    assert.deepEqual(all(pulled(at, 'nw', 9, 9)), [0.55, 0.55, 0.05, 0.05]);
    assert.deepEqual(all(pulled(at, 'move', -9, 0.1)), [0, 0.3, 0.4, 0.4]);
    assert.deepEqual(all(pulled(at, 'e', 0.2, 0, 1)), [0.2, 0.1, 0.6, 0.6]);
    assert.deepEqual(all(pulled(at, 'e', 0.9, 0, 1)), [0.2, 0, 0.8, 0.8]);
    assert.deepEqual(all(pulled(at, 'ne', 0.1, -0.9, 1)), [0.2, 0, 0.6, 0.6]);
    assert.deepEqual(all(pulled(at, 's', 0, 0.2, 2)), [0, 0.2, 0.8, 0.4]);
    assert.equal(written([0, 0, 1, 1]), 0);
    assert.equal(written([0.123456, 0, 0.876544, 0.5]), '12.35%,0%,87.65%,50%');
  });
});

describe('a photo that is looked at', { concurrency: 3, skip }, () => {
  test('is edited, framed, cut and saved', open('add duragan 0-1', async ({ page, dir, asked, settled }) => {
    await page.click('#sources li[data-id="yan"]');
    await page.until(() => window.kurgu.player.viewing === 'yan');
    await page.click('#retouch');
    await page.until(() => document.querySelector('#look .body .which').textContent === 'yan.jpg');
    const BLUE = [0x30, 0x60, 0xC0];
    const peeked = () => page.until(() => { const v = document.querySelector('.peek.on'); return document.querySelector('.picture .draft').hidden && v.readyState >= 2 && !v.seeking; });
    await pull(page, 'light', 40, { look: async () => { await page.until(() => !document.querySelector('.picture .draft').hidden); await turns(page, lit({ light: await value(page, 'light') }, BLUE), 4, 'while it is pulled'); } });
    await settled();
    const { light } = project(dir).photos.yan;
    assert.ok(Math.abs(light - 40) <= 2);
    await peeked();
    near(await colour(page), lit({ light }, BLUE), 5, 'the photo as it is now');
    // Lying down: the place for it takes its shape.
    const shape = () => page.evaluate(() => { const p = document.querySelector('.picture'); return p.offsetWidth / p.offsetHeight; });
    near([await shape()], [0.75], 0.01, 'upright');
    await page.click('#turnright');
    await settled();
    await peeked();
    near([await shape()], [1.333], 0.01, 'on its side');
    near(await colour(page, 0.95, 0.5), lit({ light }, [254, 0, 0]), 6, 'what was above is on the right');
    await page.click('#cut');
    await page.until(() => document.querySelector('.cutter'));
    await page.click('[data-shape="Kare"]');
    await page.key('Enter');
    await settled();
    near(project(dir).photos.yan.crop.split(',').map(parseFloat), [12.5, 0, 75, 100], 0.1, 'a square out of its middle');
    await unfold(page, 'frame');
    await page.click('[data-frame="black"]');
    await settled();
    assert.equal(project(dir).photos.yan.frame, '4:black');
    await peeked();
    near(await colour(page, 0.01, 0.5), [0, 0, 0], 3, 'its frame');
    await page.click('#savephoto');
    await page.until(() => /Kaydedildi: yan-kurgu\.jpg/.test(document.querySelector('#savedphoto').textContent));
    assert.ok(existsSync(join(dir, 'yan-kurgu.jpg')));
    const { streams: [{ width, height }] } = probeJson(join(dir, 'yan-kurgu.jpg'), '-show_streams');
    assert.deepEqual([width, height], [648, 648]);
    await page.click('#savedphoto button');
    await page.until(() => true);
    for (let i = 0; i < 40 && !asked.length; i++) await sleep(50);
    assert.deepEqual(asked.map(([what, file]) => [what, file.split(/[\\/]/).at(-1)]), [['reveal', 'yan-kurgu.jpg']]);
    await page.click('#savephoto');
    await page.until(() => /yan-kurgu-2\.jpg/.test(document.querySelector('#savedphoto').textContent));
    await page.click('#plainly');
    await settled();
    assert.equal(project(dir).photos, undefined);
    assert.deepEqual(readdirSync(dir).filter((f) => /^yan/.test(f)).sort(), ['yan-kurgu-2.jpg', 'yan-kurgu.jpg', 'yan.jpg']);
  }));

  test('what Claude changes in it is seen without a blink', open(null, async ({ page, dir, post }) => {
    await page.until(() => window.kurgu.state.board?.sources.length === 6);
    await page.click('#sources li[data-id="foto"]');
    await page.until(() => window.kurgu.player.viewing === 'foto' && document.querySelector('.peek').readyState >= 2 && document.querySelector('#sources li[data-id="foto"] canvas').getContext('2d').getImageData(20, 10, 1, 1).data[3]);
    await page.evaluate(() => {
      // Every picture the screen gets: it must never be black.
      Object.assign(window, { dark: 0, blank: 0 });
      const c = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
      const watch = () => {
        const e = document.querySelector('.picture .draft:not([hidden])') ?? document.querySelector('.peek.on');
        c.clearRect(0, 0, 1, 1);
        if (e) c.drawImage(e, 100, 100, 1, 1, 0, 0, 1, 1);
        const [r, g, b, a] = c.getImageData(0, 0, 1, 1).data;
        if (!a || r + g + b < 30) window.dark++;
        const small = document.querySelector('#sources li[data-id="foto"] canvas');
        if (!small.getContext('2d').getImageData(20, 10, 1, 1).data[3]) window.blank++;
        window.last = [r, g, b];
        requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
    });
    await post('say', { text: 'RUN ["do","photo foto look=bw"]\nSAY Siyah beyaz yaptım.' });
    await page.until(() => window.last && Math.max(...window.last) - Math.min(...window.last) < 6);
    assert.equal(project(dir).photos.foto.look, 'bw');
    await page.until(() => document.querySelector('.picture .draft').hidden);
    // The small one in the list as well.
    await page.until(() => { const [r, g, b] = document.querySelector('#sources li[data-id="foto"] canvas').getContext('2d').getImageData(20, 10, 1, 1).data; return Math.max(r, g, b) - Math.min(r, g, b) < 6; });
    assert.deepEqual(await page.evaluate(() => [window.dark, window.blank]), [0, 0]);
  }));
});
