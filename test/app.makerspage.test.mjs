// Choosing who does the work, as it is seen and used, in a real browser.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mayUse } from '../src/consent.mjs';
import { tempDir } from './helpers.mjs';
import { pages, skip } from './page.mjs';

const standIn = (name) => [process.execPath, fileURLToPath(new URL(`./stand-in-${name}.mjs`, import.meta.url))];
const { open } = pages('say.mp4');
const with_ = (programs) => ({ options: { claude: { programs } } });
const at = (dir) => (...x) => join(dir, '.kurgu', ...x);
const has = (page, query, words) => page.until((q, w) => { const e = document.querySelector(q); return e && !e.closest('[hidden]') && e.innerText.includes(w); }, query, words);
const pick = (page, box, value) => page.evaluate((q, v) => { const e = document.querySelector(q); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }, box, value);
const value = (page, box) => page.evaluate((q) => document.querySelector(q).value, box);
const isOpen = (page) => page.evaluate(() => document.querySelector('#firm').open);
const say = async (page, text) => { await page.evaluate((t) => { const w = document.querySelector('#words'); w.value = t; w.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#ask').requestSubmit(); }, text); };
const shot = async (page, name) => { if (process.env.SHOTS) await page.shot(join(process.env.SHOTS, `${name}.png`)); };

describe('who does the work', { concurrency: 2, skip }, () => {
  test('another one is asked about first, and a no leaves everything as it was', open('add say 0-3', async ({ page, dir }) => {
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#model option')].map((o) => o.textContent)), ['Claude, hızlı', 'Claude, güçlü', 'ChatGPT', 'Gemini']);
    await pick(page, '#model', 'gpt');
    await has(page, '#firm', 'ChatGPT çalışsın mı?');
    await has(page, '#firm', 'OpenAI’a gider. Videoların kendisi ChatGPT’ye verilmez');
    await shot(page, 'sor-chatgpt');
    await page.click('#nofirm');
    await page.until(() => !document.querySelector('#firm').open);
    await page.until(() => document.querySelector('#model').value === 'sonnet');
    assert.equal(mayUse(at(dir), 'gpt'), false);
    // Escape is a no, too.
    await pick(page, '#model', 'gemini');
    await has(page, '#firm', 'Serbest kod kapalıyken bilgisayarındaki dosyaları ne okuyabilir ne değiştirebilir');
    await shot(page, 'sor-gemini');
    await page.key('Escape');
    await page.until(() => !document.querySelector('#firm').open && document.querySelector('#model').value === 'sonnet');
    // One that is always there needs no question.
    await pick(page, '#model', 'opus');
    await page.until(() => window.kurgu.state.house.model === 'opus');
    assert.equal(await isOpen(page), false);
  }, with_({ gpt: standIn('codex'), gemini: standIn('gemini') })));

  test('with a yes it answers under its own name, and is not asked about again', open('add say 0-3', async ({ page, dir }) => {
    await say(page, 'SAY Bir');
    await has(page, '#talk', 'Bir');
    await page.until(() => !window.kurgu.state.chat.busy);
    await pick(page, '#model', 'gpt');
    await has(page, '#firm', 'ChatGPT çalışsın');
    await page.click('#usefirm');
    await page.until(() => window.kurgu.state.house.model === 'gpt' && !document.querySelector('#firm').open);
    assert.equal(mayUse(at(dir), 'gpt'), true);
    assert.equal(await value(page, '#model'), 'gpt');
    await has(page, '#chat-tab', 'ChatGPT');
    await say(page, 'SAY İki');
    await page.until(() => !window.kurgu.state.chat.busy && window.kurgu.state.chat.items.at(-1).by === 'gpt');
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#talk .claude')].map((e) => e.querySelector('.by')?.textContent ?? null)), [null, 'ChatGPT']);
    await shot(page, 'sohbet-chatgpt');
    await pick(page, '#model', 'sonnet');
    await page.until(() => window.kurgu.state.house.model === 'sonnet');
    await has(page, '#chat-tab', 'Claude');
    await pick(page, '#model', 'gpt');
    await page.until(() => window.kurgu.state.house.model === 'gpt');
    assert.equal(await isOpen(page), false);
  }, with_({ gpt: standIn('codex') })));

  test('the question goes away with the folder it was asked for', open('add say 0-3', async ({ page, dir }) => {
    const next = tempDir(['sessiz.mp4']);
    await pick(page, '#model', 'gpt');
    await has(page, '#firm', 'ChatGPT çalışsın mı?');
    await page.evaluate((d) => fetch('/api/open', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ dir: d }) }).then((r) => r.status), next);
    await page.until((d) => window.kurgu.state.house.open === d && !document.querySelector('#firm').open, next);
    assert.deepEqual([mayUse(at(dir), 'gpt'), mayUse(at(next), 'gpt'), await value(page, '#model')], [false, false, 'sonnet']);
  }, with_({ gpt: standIn('codex') })));

  test('what it does not want to do, and what it was stopped for, is said', open('add say 0-3', async ({ page }) => {
    await pick(page, '#model', 'gemini');
    await has(page, '#firm', 'Gemini');
    await page.click('#usefirm');
    await page.until(() => window.kurgu.state.house.model === 'gemini');
    await say(page, 'REFUSE');
    await has(page, '#talk .trouble', 'Gemini bunu yapmak istemedi');
    await say(page, 'LOOSE a.txt');
    await has(page, '#talk .trouble:last-child', 'izin verilmeyen bir iş yaptı');
  }, with_({ gemini: standIn('gemini') })));

  test('for all folders from now on, also in the studio; what is missing is said', open('add say 0-3', async ({ page, home, dir }) => {
    await page.click('#views [data-view="studio"]');
    await pick(page, '#ideamodel', 'gemini');
    await has(page, '#firm', 'Gemini çalışsın mı?');
    await page.click('#everywhere-too');
    await page.click('#usefirm');
    await has(page, '#toast', 'Google’ın programı (agy) bu bilgisayarda bulunamadı');
    await page.until(() => window.kurgu.state.house.studioModel === 'gemini' && !window.kurgu.state.house.asks.includes('gemini'));
    assert.equal(mayUse(at(dir), 'gemini'), true);
    // The talk beside the timeline stays with whom it was.
    assert.equal(await value(page, '#model'), 'sonnet');
    await page.evaluate(() => { const w = document.querySelector('#ideawords'); w.value = 'SAY x'; w.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#ideaask').requestSubmit(); });
    await has(page, '#ideatalk .trouble', 'Gemini cevap veremez');
    assert.ok(home);
  }, with_({ gemini: null })));
});
