// The knobs of a drawing in the window: colours, sliders and switches, a picture of the change, and the film made anew.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { drawings, knobsNow, make, write } from '../src/drawing.mjs';
import { openProject } from '../src/project.mjs';
import { pages, skip } from './page.mjs';

const { open } = pages('say.mp4');
const ADAM = `export const film = { seconds: 0.4, size: [100, 100] };
export const knobs = { ten: '#c83214', boy: [1, 0.2, 1], hiz: 3, yuru: true, ad: 'Pofuduk' };
export function draw(x, t, k) { x.fillStyle = k.knobs.ten; x.fillRect(0, 0, k.w, k.h * k.knobs.boy); }`;
const SCENE = "export const film = { seconds: 0.2, size: [100, 100] };\nexport const uses = { a: 'adam piece' };\nexport function draw(x, t, k) { k.piece('a', { x: 0.5, y: 1, h: 1 }); }";
const states = (dir) => drawings(openProject(dir)).map((d) => `${d.name} ${d.state}`).join(', ');
// Puts a value into a field as a hand would.
const put = (page, query, value) => page.evaluate((q, v) => { const e = document.querySelector(q); if (typeof v === 'boolean') e.checked = v; else e.value = v; for (const n of ['input', 'change']) e.dispatchEvent(new Event(n, { bubbles: true })); }, query, value);
const MENU = '#sources li[data-id=adam]';

describe('the knobs of a drawing in the window', { concurrency: 1, skip }, () => {
  test('are turned while a picture shows it, and the drawing and its scene are made anew', open('add say 0-1', async ({ page, dir }) => {
    for (const [name, code] of [['adam', ADAM], ['sahne', SCENE]]) { await write(dir, name, code); await make(dir, name); }
    await page.until((q) => document.querySelector(q), MENU);
    await page.rightClick(MENU);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#filemenu button')].map((b) => b.textContent)), ['Düzenle…', 'Canlandır', 'Klasörde göster', 'Sil…']);
    await page.click('#filemenu button:first-child');
    await page.until(() => document.querySelector('#drawer').open);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#drawer .knobs label')].map((l) => `${l.firstChild.textContent} ${[...l.querySelectorAll('input')].map((i) => i.type).join('+')}`)), ['Ten color', 'Boy number+range', 'Hiz number+range', 'Yuru checkbox', 'Ad text']);
    assert.match(await page.evaluate(() => document.querySelector('#drawer').textContent), /Bunu kullanan sahneler de yenilenir: sahne/);
    const dot = (x, y) => page.evaluate((a, b) => { const c = document.querySelector('#drawer canvas'); return [...c.getContext('2d').getImageData(a, b, 1, 1).data].join(); }, x, y);
    const isDrawn = () => page.until(() => !document.querySelector('#drawer figure').classList.contains('busy') && document.querySelector('#drawer figure span').hidden);
    await isDrawn();
    assert.equal(await dot(50, 90), '200,50,20,255');
    assert.equal(await page.evaluate(() => document.querySelector('#drawer .main').disabled), true);
    await put(page, '#drawer [name=ten]', '#1432c8');
    await put(page, '#drawer [name=boy]', 0.5);
    await page.until(() => { const d = document.querySelector('#drawer canvas').getContext('2d').getImageData(50, 10, 1, 1).data; return d[2] === 200; });
    await isDrawn();
    assert.deepEqual([await dot(50, 10), await dot(50, 90)], ['20,50,200,255', '0,0,0,255']);
    if (process.env.DRAWER_SHOT) await page.shot(process.env.DRAWER_SHOT);
    // Only a picture until now.
    assert.equal(states(dir), 'adam made, sahne made');
    await page.click('#drawer .main');
    await page.until(() => !document.querySelector('#drawer').open);
    assert.equal(states(dir), 'adam made, sahne made');
    assert.deepEqual(knobsNow(openProject(dir), 'adam').map((k) => k.now), ['#1432c8', 0.5, 3, true, 'Pofuduk']);
    assert.equal(await page.evaluate(() => window.kurgu.state.redraw), null);
  }));

  test('the making can be stopped; what was set stays, and the drawing counts as old until it is made', open('add say 0-1', async ({ page, dir }) => {
    await write(dir, 'adam', ADAM);
    await make(dir, 'adam');
    await write(dir, 'adam', ADAM.replace('seconds: 0.4', 'seconds: 170').replace('x.fillStyle', 'for (let i = 0; i < 3e6; i++) Math.sqrt(i); x.fillStyle'));
    await page.until((q) => document.querySelector(q), MENU);
    await page.rightClick(MENU);
    await page.click('#filemenu button:first-child');
    await page.until(() => document.querySelector('#drawer .main'));
    // It was changed since it was made, so it can be made as it is, too.
    assert.equal(await page.evaluate(() => document.querySelector('#drawer .main').disabled), false);
    await put(page, '#drawer [name=yuru]', false);
    await page.click('#drawer .main');
    await page.until(() => window.kurgu.state.redraw?.share > 0);
    assert.match(await page.evaluate((q) => document.querySelector(q).textContent, MENU), /yenileniyor, %/);
    await page.click('#drawer .foot button');
    await page.until(() => window.kurgu.state.redraw === null && document.querySelector('#drawer .main')?.disabled === false);
    assert.equal(states(dir), 'adam changed');
    assert.equal(knobsNow(openProject(dir), 'adam')[3].now, false);
    page.troubles.splice(0); // the answer that it was stopped
  }));

  test('can be asked for in the talk where there are none, and a drawing is brought to life there', open('add say 0-1', async ({ page, dir }) => {
    await write(dir, 'adam', 'export const film = { seconds: 0.2, size: [100, 100] };\nexport function draw() {}');
    await make(dir, 'adam');
    await page.until((q) => document.querySelector(q), MENU);
    await page.rightClick(MENU);
    await page.click('#filemenu button:nth-child(2)');
    const talk = () => page.evaluate(() => [document.querySelector('#words').value, document.querySelector('#about').textContent, document.activeElement.id]);
    const [words, about, focused] = await talk();
    assert.deepEqual([words, focused], ['Bunu canlandır: ', 'words']);
    assert.match(about, /adam/);
    // What was written already is not lost.
    await page.type('el sallasın');
    await page.rightClick(MENU);
    await page.click('#filemenu button:first-child');
    await page.until(() => /ayar yok/.test(document.querySelector('#drawer').textContent));
    await page.click('#drawer .main');
    assert.equal((await talk())[0], 'Bunu canlandır: el sallasın');
  }));
});
