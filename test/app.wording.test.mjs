// The words that go out with a film, and what the studio does for a rule.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openHands } from '../src/app/hands.mjs';
import { parseWords, writeWords } from '../src/app/wording.mjs';
import { readStudio } from '../src/studio.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { addIdeas } from '../src/studio.mjs';
import { startServer } from '../src/app/server.mjs';
import { openStudio } from '../src/app/studio.mjs';
import { openDesk } from '../src/app/desk.mjs';
import { media, tempDir } from './helpers.mjs';
import { notes, STAND_IN } from './house.mjs';

const RUN = (...args) => `RUN ${JSON.stringify(args)}`;
const IDEA = (title, more = {}) => ({ title, line: 'x', seconds: 10, shapes: ['16:9'], scenes: [{ at: '0-10', see: 'sayaç' }], ...more });

test('what Claude answers is a title and a text, whatever it puts around them', () => {
  assert.deepEqual(parseWords('TITLE: Tarla Bekçisi\nTEXT:\nBir satır.\n\nİkinci satır #drone'), { title: 'Tarla Bekçisi', text: 'Bir satır.\n\nİkinci satır #drone' });
  assert.deepEqual(parseWords('Tabii!\n\n**TITLE:** "Tarla"\n**TEXT:** Merhaba'), { title: 'Tarla', text: 'Merhaba' });
  assert.throws(() => parseWords('Bunu yapamam.'), /no words came/);
});

test('a Claude that sees the film and can do nothing writes them', async () => {
  const [dir, home] = [tempDir(['say.mp4']), tempDir()];
  mkdirSync(join(dir, 'Bitenler', 'Sayaç'), { recursive: true });
  copyFileSync(media('say.mp4'), join(dir, 'Bitenler', 'Sayaç', 'Sayaç_dik.mp4'));
  await ingestFile(dir, join(dir, 'say.mp4'));
  await addIdeas(dir, JSON.stringify([IDEA('Sayaç', { line: 'Sayılar yarışıyor' })]));
  const [log, script, guide] = [join(home, 'log.jsonl'), join(home, 'plan.json'), join(home, 'words.md')];
  writeFileSync(guide, 'words');
  writeFileSync(script, JSON.stringify([['TITLE', 'SAY TITLE: Sayaç\\nTEXT: Say bakalım #sayaç']]));
  const hands = openHands({ dir });
  try {
    const claude = { program: STAND_IN, model: () => 'opus', guides: { words: guide }, cwd: home, env: { STAND_IN_LOG: log, STAND_IN_PLAN: script } };
    const ask = () => writeWords(dir, { hands, claude, idea: 'f1', name: 'Sayaç/Sayaç_dik.mp4', platforms: ['instagram', 'youtube'] });
    assert.deepEqual(await ask(), { title: 'Sayaç', text: 'Say bakalım #sayaç' });
    const [{ argv }, said] = notes(log);
    assert.equal(argv[argv.indexOf('--tools') + 1], '');
    assert.equal(argv.includes('--allowedTools'), false);
    assert.deepEqual(JSON.parse(argv[argv.indexOf('--mcp-config') + 1]), { mcpServers: {} });
    assert.match(said.text, /Sayılar yarışıyor/);
    assert.match(said.text, /Instagram, YouTube/);
    assert.equal(said.pictures.length, 1);
    assert.ok(Buffer.from(said.pictures[0].data, 'base64').length > 3000);
    writeFileSync(script, JSON.stringify([['TITLE', 'FAIL limit']]));
    await assert.rejects(ask(), (e) => e.code === 'TROUBLE' && e.kind === 'limit');
  } finally { await hands.close(); }
});

describe('the studio, for a rule', () => {
  async function studio(work, plan) {
    const [dir, home] = [tempDir(['say.mp4']), tempDir()];
    await ingestFile(dir, join(dir, 'say.mp4'));
    const [log, script] = [join(home, 'log.jsonl'), join(home, 'plan.json')];
    const again = (p) => writeFileSync(script, JSON.stringify(p));
    again(plan);
    const server = await startServer({ page: home, post: () => {}, media: () => null, enter: () => () => {} });
    const guides = {};
    for (const role of ['ideas', 'maker', 'critic', 'words']) { guides[role] = join(home, `${role}.md`); writeFileSync(guides[role], role); }
    const claude = { program: STAND_IN, tool: server.tool, model: () => 'opus', guides, cwd: home, env: { STAND_IN_LOG: log, STAND_IN_PLAN: script } };
    const s = await openStudio(dir, { claude, minute: 40, patience: 60_000, tell: () => {}, openDesk: (at, more) => openDesk(at, { ...more, alone: true, claude: { ...claude, cwd: at, guide: guides.maker, free: () => false } }) });
    const until = async (check) => { for (let i = 0; i < 600; i++) { if (check()) return; await new Promise((r) => { setTimeout(r, 50); }); } throw new Error(`waited in vain for ${check}`); };
    try { await work({ dir, s, again, until, sent: () => (existsSync(log) ? notes(log).filter((n) => n.text).map((n) => n.text) : []) }); } finally { await s.close(); await server.close(); }
  }
  const PLAN = [['for the rule', `${RUN('idea', 'add', JSON.stringify(IDEA('Kural filmi')))}\nSAY Buldum`], ['Make this film, from', `${RUN('do', 'canvas 320x180; add say 0-1')}\nSAY Hazır`, true], ['^Look at this film', 'SAY NOTHING', true]];

  test('has one idea and makes it at once', () => studio(async ({ s, until, sent, dir }) => {
    const id = await s.commission({ slot: 'r1:2026-12-29', text: 'One idea for the rule', show: 'Kural: Her salı' });
    assert.equal(id, 'f1');
    assert.match(sent()[0], /no note yet: say[\s\S]*know the recordings[\s\S]*One idea for the rule/);
    assert.equal(s.parts.talk.items[0].text, 'Kural: Her salı');
    assert.deepEqual([s.ideaFor('r1:2026-12-29').id, s.ideaFor('r1:2027-01-05')], ['f1', null]);
    await until(() => s.ideaFor('r1:2026-12-29').state === 'done');
    assert.deepEqual(s.ideaFor('r1:2026-12-29').files.map((f) => f.name), ['Bitenler/Kural filmi/Kural filmi_yatay.mp4']);
    // It belongs to that day no more.
    await s.release('f1');
    assert.equal(s.ideaFor('r1:2026-12-29'), null);
    assert.equal(readStudio(dir).ideas[0].state, 'done');
  }, PLAN));

  test('says in Turkish why nobody could be asked', () => studio(async ({ s }) => {
    for (const [kind, text] of [['login', /^Claude’a giriş yapılmamış/], ['limit', /^Claude’un kullanım sınırı doldu/], ['server', /^Claude’a ulaşılamadı/]]) {
      await assert.rejects(() => s.commission({ slot: 'r1:2026-12-29', text: `rule ${kind}`, show: 'x' }), (e) => e.code === 'TROUBLE' && e.kind === kind && text.test(e.message));
    }
  }, ['login', 'limit', 'server'].map((k) => [`rule ${k}`, `FAIL ${k}`])));

  test('rests for a while once the user has stopped it, until they start it again', () => studio(async ({ s, until, dir, sent }) => {
    assert.equal(s.rest, 0);
    await s.commission({ slot: 'r1:2026-12-29', text: 'One idea for the rule', show: 'x' });
    await until(() => sent().some((t) => /Make this film, from/.test(t)));
    await s.stop();
    assert.ok(s.rest > Date.now() + 3_600_000);
    assert.match(readStudio(dir).ideas[0].state, /making|approved/);
    s.start();
    assert.equal(s.rest, 0);
    await until(() => s.ideaFor('r1:2026-12-29').state === 'done');
  }, [PLAN[0], ['Make this film, from', 'WAIT 60000'], ...PLAN.slice(1), ['cut short', `${RUN('do', 'canvas 320x180; add say 0-1')}\nSAY Hazır`, true]]));

  test('says so when there is no idea or no Claude', () => studio(async ({ s, again }) => {
    await assert.rejects(s.commission({ slot: 'x', text: 'nothing', show: 'x' }), /had no idea this time/);
    again([['anything', 'FAIL login']]);
    await assert.rejects(s.commission({ slot: 'x', text: 'anything', show: 'x' }), (e) => e.code === 'TROUBLE' && e.kind === 'login');
  }, [['nothing', 'SAY Bir şey bulamadım']]));
});
