// Whether a video is as the place wants it where it is to be put.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { suits } from '../src/platform.mjs';
import { readProject } from '../src/project.mjs';
import { tempDir } from './helpers.mjs';

const SRT = '1\n00:00:00,200 --> 00:00:02,900\nMerhaba arkadaşlar\n';

describe('check --for', () => {
  async function project(ops) {
    const dir = tempDir(['say.mp4', 'foto.jpg']);
    writeFileSync(join(dir, 'say.srt'), SRT);
    for (const f of ['say.mp4', 'foto.jpg']) await ingestFile(dir, join(dir, f));
    await edit(dir, ops);
    return dir;
  }
  const told = async (dir, where) => (await suits(await readProject(dir), where)).lines.join('\n');

  test('shape and length, each with what to do about it', async () => {
    const dir = await project('canvas 1920x1080; add say 0-6');
    const wide = await told(dir, 'tiktok');
    assert.match(wide, /^tiktok: 1 thing/);
    assert.match(wide, /the picture is 16:9 and would stand small between two bars; canvas 9:16/);
    await edit(dir, 'canvas 9:16');
    assert.match(await told(dir, 'tiktok'), /^tiktok: nothing stands in the way \(1080x1920, 6\.00s\)$/);
    assert.match(await told(dir, 'youtube'), /upright, so YouTube shows it as a Short.*canvas 16:9/);
    assert.match(await told(dir, 'shorts'), /nothing stands in the way/);
    // Half a minute from six seconds.
    await edit(dir, `add ${Array(31).fill('say').join('; add ')}`);
    assert.match(await told(dir, 'shorts'), /it lasts 192\.00s, and a Short 180 at most/);
    assert.match(await told(dir, 'whatsapp'), /a status shows 90 seconds/);
    assert.match(await told(dir, 'x'), /140 seconds/);
    assert.match(await told(dir, 'whatsapp'), /kurgu render --final --max 100/);
    await edit(dir, 'canvas 540x960');
    assert.match(await told(dir, 'instagram'), /540x960 is smaller than the 1080x1920 it is shown at; canvas 1080x1920/);
    await assert.rejects(told(dir, 'myspace'), /--for takes instagram, tiktok, shorts, youtube, whatsapp, x or linkedin, not "myspace"/);
  });

  test('what lies under the buttons and the description of the app', async () => {
    const dir = await project("canvas 1080x1920; add say 0-6; text 'Merhaba' 0-2; text 'Altta' 1-3 pos=50%,95%; text 'Tepede' 1-3 pos=50%,4%");
    const t = await told(dir, 'instagram');
    assert.match(t, /^instagram: 2 things/);
    assert.match(t, /1\.00 t2 "Altta" lies where Instagram writes over the picture at the bottom; settext t2 pos=bottom/);
    assert.match(t, /1\.00 t3 "Tepede" lies where Instagram writes over the picture at the top; settext t3 pos=top/);
    // What it says to do is enough.
    await edit(dir, 'settext t2 pos=bottom; settext t3 pos=top');
    assert.match(await told(dir, 'instagram'), /nothing stands in the way/);
    await edit(dir, 'over foto 0-3 pos=95%,70% size=16%; captions on pos=50%,97%');
    const more = await told(dir, 'instagram');
    assert.match(more, /o1 lies where Instagram has its buttons, at the right; setover o1 pos=/);
    assert.match(more, /the captions lie where Instagram writes over the picture at the bottom; captions pos=bottom/);
    // On YouTube nothing covers a wide video, nor on a computer an upright one of WhatsApp.
    assert.doesNotMatch(await told(dir, 'whatsapp'), /lies? where/);
  });
});
