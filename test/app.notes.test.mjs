// Notes on the timeline of the window: put down, read, changed and taken off with the mouse and the keys.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { pages, project, seen, skip } from './page.mjs';

const { open } = pages('say.mp4');
const notes = (dir) => (project(dir).notes ?? []).map((n) => `${n.at} ${n.text}`);
const flags = (page) => page.evaluate(() => [...document.querySelectorAll('.ruler .flag')].map((f) => [f.title, Math.round(f.getBoundingClientRect().left - document.querySelector('.sheet').getBoundingClientRect().left)]));
const box = () => { const m = document.querySelector('#notemenu'); return m.hidden ? null : m.querySelector('textarea').value; };

describe('notes in the window', { concurrency: 2, skip }, () => {
  test('N puts one where the line is, a click opens it, and the film is not made anew', open('add say 0-5', async ({ page, dir, version, scale }) => {
    await seen(page);
    const film = await page.evaluate(() => window.kurgu.state.preview.url);
    await page.evaluate(() => window.kurgu.player.seek(60));
    await page.key('n');
    await page.until(() => !document.querySelector('#notemenu').hidden && document.activeElement?.closest('#notemenu'));
    await page.type("burası uzun, Ayşe'ye sor");
    await page.key('Enter');
    await version(2);
    assert.deepEqual(notes(dir), ["2 burası uzun, Ayşe'ye sor"]);
    const [[title, left]] = await page.until(() => (document.querySelector('.ruler .flag') ? 1 : 0)).then(() => flags(page));
    assert.equal(title, "burası uzun, Ayşe'ye sor");
    assert.ok(Math.abs(left - 60 * await scale()) < 3, `${left}`);
    await seen(page);
    assert.equal(await page.evaluate(() => window.kurgu.state.preview.url), film);

    // It goes along with what it is about.
    await page.evaluate(() => window.kurgu.player.seek(0));
    await page.click('.ruler .flag');
    assert.equal(await page.until(box), "burası uzun, Ayşe'ye sor");
    assert.equal(await page.evaluate(() => window.kurgu.player.frame), 60);
    await page.key('a', { ctrl: true });
    await page.type('kısalt');
    await page.key('Enter');
    await version(3);
    assert.deepEqual(notes(dir), ['2 kısalt']);
    // Looked at and closed again: nothing has changed.
    await page.click('.ruler .flag');
    await page.until(box);
    await page.key('Enter');
    await page.until(() => document.querySelector('#notemenu').hidden);
    await page.click('.ruler .flag');
    await page.until(box);
    await page.click('#notemenu button[data-do="off"]');
    await version(4);
    assert.deepEqual(notes(dir), []);
    await page.until(() => !document.querySelector('.ruler .flag'));
    // Without a word there is no note. The keys are free again at once: whoever types fast must not lose one in the box that is gone.
    await page.key('n');
    await page.until(() => !document.querySelector('#notemenu').hidden);
    assert.equal(await page.evaluate(() => { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); return document.activeElement === document.body; }), true);
    await page.until(() => document.querySelector('#notemenu').hidden);
    await page.key('n');
    await page.until(() => !document.querySelector('#notemenu').hidden);
    await page.type('yarım');
    await page.key('Escape');
    await page.until(() => document.querySelector('#notemenu').hidden);
    assert.equal(project(dir).notes, undefined);
  }));
});
