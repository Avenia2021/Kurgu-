// The talk that works on by itself, with a stand-in for whoever does the work.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { notes, open, readIn } from './house.mjs';
import { tempDir } from './helpers.mjs';

process.env.KURGU_AGY = fileURLToPath(new URL('./stand-in-agy.mjs', import.meta.url));
const RUN = (...args) => `RUN ${JSON.stringify(args)}`;
const said = (s) => s.chat.items.map((i) => `${i.who}: ${i.text}`);
const over = (s) => !s.chat.loop && !s.chat.busy && s.chat.items.at(-1)?.who === 'loop';
const loops = (plan, work, minute = 60_000) => {
  const script = join(tempDir(), 'plan.json');
  writeFileSync(script, JSON.stringify(plan));
  return open(['say.mp4'], work, { before: readIn('say.mp4'), options: { claude: { minute }, env: { STAND_IN_PLAN: script } } });
};

describe('an answer that says done when nothing was', { concurrency: 2 }, () => {
  test('is asked once more, with the reason, when its last change was refused', loops([['^\\[window[\\s\\S]*\\nsil', `${RUN('do', 'rm c9')}\nSAY Sildim.`], ['did not happen', `${RUN('do', 'add say 0-1')}\nSAY Şimdi oldu.`]], async ({ log, post, until, state }) => {
    await post('say', { text: 'sil' });
    await until((s) => !s.chat.busy && s.chat.items.length === 4);
    assert.deepEqual(said(state), ['you: sil', 'claude: Sildim.', 'you: Film değişmedi, bir daha dene.', 'claude: Şimdi oldu.']);
    assert.match(notes(log).filter((n) => n.text).at(-1).text, /did not happen[\s\S]*c9/);
  }));
  test('is not asked to find a way around what is not allowed', loops([['\\nal', `${RUN('do', 'text a 0-1 font=C:/Windows/Fonts/arial.ttf')}\nSAY Oraya ulaşamıyorum.`]], async ({ post, until, state }) => {
    await post('say', { text: 'al' });
    await until((s) => !s.chat.busy && s.chat.items.length >= 2);
    assert.deepEqual(said(state), ['you: al', 'claude: Oraya ulaşamıyorum.']);
  }));
  test('is not asked without end, and not when something changed after all', loops([['^\\[window[\\s\\S]*\\nsil', `${RUN('do', 'rm c9')}\nSAY Sildim.`], ['did not happen', `${RUN('do', 'rm c8')}\nSAY Olmuyor.`], ['\\nekle', `${RUN('do', 'add yok')}\n${RUN('do', 'add say 0-1')}\nSAY Ekledim.`]], async ({ post, until, state }) => {
    await post('say', { text: 'sil' });
    await until((s) => !s.chat.busy && s.chat.items.length === 4);
    await post('say', { text: 'ekle' });
    await until((s) => !s.chat.busy && s.chat.items.length === 6);
    assert.deepEqual(said(state).slice(3), ['claude: Olmuyor.', 'you: ekle', 'claude: Ekledim.']);
  }));
});
describe('a loop in the talk', { concurrency: 2 }, () => {
  test('goes on turn by turn until all are done', loops([['turn 1 of 2', `${RUN('do', 'add say 0-2')}\nSAY Bir`], ['turn 2 of 2', `${RUN('do', 'trim c1 out=1')}\nSAY İki`]], async ({ log, post, until, state }) => {
    await post('say', { text: '/döngü 2 tur videoyu kısalt' });
    await until(over);
    assert.deepEqual(said(state), ['you: /döngü 2 tur videoyu kısalt', 'claude: Bir', 'you: Döngü, 2. tur', 'claude: İki', 'loop: Döngü bitti: 2 tur yapıldı.']);
    const sent = notes(log).filter((n) => n.text).map((n) => n.text);
    assert.equal(sent.length, 2);
    for (const t of sent) assert.match(t, /^\[window[\s\S]*\nvideoyu kısalt\n/);
    assert.equal(state.board.total, 30);
  }));

  test('ends when nothing is left to do, also at a second look, without the word for it in the talk', loops([['turn 1', 'SAY Hepsi iyi.\\nLOOP DONE'], ['turn 2;[^]*Do not take its word', 'SAY Biri zayıftı.'], ['turn 3', 'SAY Bitti.\\nLOOP DONE'], ['turn 4;[^]*Do not take its word', 'SAY Gerçekten bitti.\\nLOOP DONE']], async ({ post, until, state }) => {
    await post('say', { text: '/döngü 1 saat bak' });
    await until(over);
    assert.deepEqual(said(state).filter((t) => !t.startsWith('you')), ['claude: Hepsi iyi.', 'claude: Biri zayıftı.', 'claude: Bitti.', 'claude: Gerçekten bitti.', 'loop: Döngü bitti: yapılacak bir şey kalmadı.']);
  }));

  test('what the user says meanwhile comes first, and "/dur" lets the turn at hand end', loops([['turn 1', 'WAIT 1500\nSAY Bir'], ['Merhaba', 'SAY Selam'], ['turn 2', 'WAIT 1500\nSAY İki']], async ({ house, post, until, state }) => {
    await post('say', { text: '/döngü 1 saat bak' });
    await post('say', { text: 'Merhaba' });
    assert.deepEqual(house.desk.doing, ['sohbette döngü sürüyor']);
    assert.equal((await post('say', { text: '/döngü başka' })).body.error, 'Bir döngü zaten sürüyor. Önce onu bitir: /dur');
    await until((s) => s.chat.loop?.turn === 2);
    await post('say', { text: '/dur' });
    await until(over);
    assert.deepEqual(said(state).slice(1), ['claude: Bir', 'you: Merhaba', 'claude: Selam', 'you: Döngü, 2. tur', 'claude: İki', 'loop: Döngü bitti.']);
    assert.deepEqual(house.desk.doing, []);
  }));

  test('the button ends it at once', loops([['turn 1', 'WAIT 60000']], async ({ post, until, state }) => {
    await post('say', { text: '/döngü bak' });
    await until((s) => s.chat.busy);
    await post('stop');
    await until(over);
    assert.equal(said(state).at(-1), 'loop: Döngü durduruldu.');
  }));

  test('waits until there is somebody again, and does not wait for ever', loops([['turn 1', 'FAIL server'], ['turn 1', 'SAY Bir'], ['turn 2', 'FAIL login']], async ({ post, until, state }) => {
    await post('say', { text: '/döngü bak' });
    await until((s) => s.chat.loop?.wait);
    await until(over);
    assert.deepEqual(state.chat.items.map((i) => i.trouble ?? i.text).slice(1), ['server', 'Döngü, 1. tur', 'Bir', 'Döngü, 2. tur', 'login', 'Döngü durdu.']);
  }, 1000));

  test('a question that nobody answers does not hold it up', loops([['turn 1', `${RUN('watch', 'say')}\nSAY Bir`], ['turn 2', 'SAY İki\\nLOOP DONE'], ['turn 3', 'SAY Üç\\nLOOP DONE']], async ({ log, post, until }) => {
    await post('say', { text: '/döngü bak' });
    await until((s) => s.neon.asking);
    await until(over);
    assert.match(JSON.stringify(notes(log).filter((n) => n.result)), /does not want Neon/);
  }, 200));
});
