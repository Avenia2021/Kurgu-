// The studio: ideas, the queue of films and the loop, with a stand-in for Claude.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openDesk } from '../src/app/desk.mjs';
import { startServer } from '../src/app/server.mjs';
import { openStudio, whenOpen } from '../src/app/studio.mjs';
import { UserError } from '../src/errors.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { findBrowser } from '../src/closed.mjs';
import { write } from '../src/drawing.mjs';
import { openFilm, renderFilm } from '../src/film.mjs';
import { setWay } from '../src/consent.mjs';
import { addIdeas, changeStudio, readStudio, STUDIO } from '../src/studio.mjs';
import { fileURLToPath } from 'node:url';
import { isAllowed, wayOf } from '../src/consent.mjs';
import { tempDir } from './helpers.mjs';
import { notes, STAND_IN } from './house.mjs';

process.env.KURGU_AGY = fileURLToPath(new URL('./stand-in-agy.mjs', import.meta.url));
process.env.AGY_LOG = join(tempDir(), 'agy');

const RUN = (...args) => `RUN ${JSON.stringify(args)}`;
const CUT = `${RUN('do', 'canvas 640x360; add say 0-1')}\nSAY Film hazır`;
const MAKES = [['Make this film, from', CUT, true], ['^Look at this film', 'SAY NOTHING', true]];
const idea = (title, more = {}) => ({ title, line: 'x', seconds: 10, shapes: ['16:9'], scenes: [{ at: '0-10', see: 'sayaç' }], ...more });

async function studio(work, { plan = [], ideas = [], files = ['say.mp4'], before = async () => {}, ...options } = {}) {
  const [dir, home] = [tempDir(files), tempDir()];
  for (const f of files) await ingestFile(dir, join(dir, f));
  if (ideas.length) await addIdeas(dir, JSON.stringify(ideas));
  await before(dir);
  const [log, script] = [join(home, 'log.jsonl'), join(home, 'plan.json')];
  const again = (p) => writeFileSync(script, JSON.stringify(p));
  again(plan);
  const server = await startServer({ page: home, post: () => {}, media: () => null, enter: () => () => {} });
  const guides = {};
  const by = { model: 'opus' }; // who is chosen
  for (const role of ['ideas', 'maker', 'critic']) { guides[role] = join(home, `${role}.md`); writeFileSync(guides[role], role); }
  const claude = { program: STAND_IN, programs: Object.fromEntries([['gpt', 'codex'], ['gemini', 'gemini']].map(([who, name]) => [who, [process.execPath, fileURLToPath(new URL(`./stand-in-${name}.mjs`, import.meta.url))]])), tool: server.tool, model: () => by.model, guides, cwd: home, env: { STAND_IN_LOG: log, STAND_IN_PLAN: script } };
  const [awake, waits] = [[], new Set()];
  let state = null;
  const open = () => openStudio(dir, {
    claude, awake: (on) => awake.push(on), minute: 40, patience: 60_000, ...options, // a busy computer needs more than 60 of these minutes to start a process
    tell(p) { state = p; for (const w of [...waits]) w(); },
    openDesk: (at, more) => openDesk(at, { ...more, alone: true, claude: { ...claude, cwd: at, guide: guides.maker, free: () => wayOf((...x) => join(dir, '.kurgu', ...x)) === 'free' } }),
  });
  const until = (check, ms = 60_000) => new Promise((ok, no) => {
    const look = () => { let r; try { r = state && check(state); } catch { r = false; } if (r) { waits.delete(look); clearTimeout(timer); ok(state); } };
    const timer = setTimeout(() => { waits.delete(look); no(new Error(`waited in vain for ${check}; ${JSON.stringify(state).slice(0, 1500)}`)); }, ms);
    waits.add(look);
    look();
  });
  const it = { dir, home, by, again, awake, until, open, s: await open(), sent: () => (existsSync(log) ? notes(log).filter((n) => n.text).map((n) => n.text) : []), started: () => notes(log).filter((n) => n.argv).map((n) => n.argv) };
  try { await work(it); } finally { await it.s.close(); await server.close(); }
}
const states = (dir) => readStudio(dir).ideas.map((i) => `${i.title} ${i.state}`);

describe('ideas', () => {
  test('come out of the recordings, and one talks about them', () => studio(async (it) => {
    const { dir, s, until, sent, again, open } = it;
    s.think();
    const p = await until((x) => x.ideas.length === 1 && !x.talk.busy);
    assert.deepEqual([p.known.files, p.known.noted, p.known.fresh], [1, 1, []]);
    assert.match(sent()[0], /^\[no idea is open \| way: not chosen yet \| no note yet: say\]\nBütün çekimleri tanı/);
    assert.deepEqual(p.talk.items.map((i) => [i.who, i.text]), [['you', 'Çekimleri tanı ve fikir üret.'], ['claude', 'Bir fikrim var']]);
    assert.deepEqual(p.talk.items[1].added, ['f1']);
    again([['kısalt', `${RUN('idea', 'set', 'f1', '{"seconds":8}')}\n${RUN('do', 'add say 0-1')}\nSAY Kısalttım`]]);
    s.say({ text: 'kısalt bunu', id: 'f1' });
    await until((x) => x.ideas[0].seconds === 8 && x.talk.items.length === 4);
    assert.match(sent()[2], /^\[open: f1 "Sayaç" \(new\) \| way: not chosen yet\]\nkısalt bunu/);
    // It is still there the next time, with the same Claude; the video of the user is as it was.
    await s.close();
    it.s = await open();
    assert.equal(it.s.parts.talk.items.length, 4);
    assert.equal(JSON.parse(readFileSync(join(dir, 'kurgu.json'), 'utf8')).clips?.length ?? 0, 0);
  }, { plan: [['Bütün çekimleri', `${RUN('know', 'say', 'Bir sayaç')}\nSAY Uzun liste`], ['Now be the judge', `${RUN('idea', 'add', JSON.stringify(idea('Sayaç')))}\nSAY Bir fikrim var`]] }));

  test('that were cut short by the end of Kurgu say so, and go on with what was asked', () => studio(async (it) => {
    const { dir, until, open, sent, again } = it;
    again([['Then think up', 'SAY Devam ettim'], ['kısa', 'SAY Kısalttım'], ['', 'SAY Liste']]);
    const file = join(dir, '.kurgu', 'studio', 'talk.json');
    const begin = async (items) => { await it.s.close(); mkdirSync(join(dir, '.kurgu', 'studio'), { recursive: true }); writeFileSync(file, JSON.stringify({ items })); it.s = await open(); return until((x) => x.talk.items.length === items.length + 1); };
    let p = await begin([{ who: 'you', text: 'Post fikirleri üret.', ask: 'post' }]);
    assert.deepEqual([p.talk.items[1].who, p.talk.items[1].cut, p.talk.busy], ['claude', true, false]);
    await it.s.goOn();
    await until((x) => x.talk.busy);
    p = await until((x) => !x.talk.busy);
    assert.match(sent().at(-1), /new posts/);
    assert.deepEqual(p.talk.items.slice(-2).map((i) => [i.who, i.text, i.ask]), [['you', 'Post fikirleri üret.', 'post'], ['claude', 'Devam ettim', undefined]]);
    await assert.rejects(async () => it.s.goOn(), /nothing/);
    await begin([{ who: 'you', text: 'daha kısa yap' }]);
    await it.s.goOn();
    await until((x) => x.talk.items.at(-1).text === 'Kısalttım');
    assert.match(sent().at(-1), /daha kısa yap/);
  }));
  test('that are stopped twice say so twice', () => studio(async ({ s, until }) => {
    s.say({ text: 'uzun düşün' });
    await until((x) => x.talk.busy);
    s.stopTalk();
    await until((x) => !x.talk.busy && x.talk.items.length === 2);
    s.goOn();
    await until((x) => x.talk.busy);
    s.stopTalk();
    const p = await until((x) => !x.talk.busy && x.talk.items.length === 4);
    assert.deepEqual(p.talk.items.map((i) => !!i.stopped), [false, true, false, true]);
  }, { plan: [['uzun', 'WAIT 20000\nSAY Düşündüm', true]] }));
  test('a question for Neon waits for the user', () => studio(async ({ dir, s, until }) => {
    s.say({ text: 'izle' });
    await until((x) => x.talk.asking === 'neon');
    s.neon({ yes: false });
    await until((x) => !x.talk.busy);
    assert.equal(s.parts.talk.asking, null);
    assert.equal(isAllowed((...x) => join(dir, '.kurgu', ...x)), false);
  }, { plan: [['izle', `${RUN('watch', 'say')}\nSAY Tamam`]] }));

  test('and is none in the loop, when nobody is there', () => studio(async ({ s, until, home }) => {
    s.loop({ until: Date.now() + 40_000, count: 1 });
    let asked = false;
    await until((x) => { asked ||= x.talk.asking !== null; return !x.run && x.note; });
    assert.equal(asked, false);
    assert.match(notes(join(home, 'log.jsonl')).filter((n) => n.result).map((n) => n.result.content[0].text).join('\n'), /does not want Neon/);
  }, { plan: [['The loop is on', `${RUN('watch', 'say')}\n${RUN('idea', 'add', JSON.stringify(idea('Kum')))}\nSAY Bir fikir`], ...MAKES] }));
});

describe('films', () => {
  test('are made one after the other as they were approved', () => studio(async ({ dir, s, until, awake }) => {
    await assert.rejects(() => s.approve({ id: 'f3' }), (e) => e instanceof UserError && /no scenes/.test(e.message));
    await s.approve({ id: 'f2' });
    await s.approve({ id: 'f1' });
    await until((x) => x.run?.id === 'f2' && x.run.doing && x.order.join() === 'f2,f1');
    assert.equal(s.working, true);
    assert.equal(s.isMaking(join(dir, STUDIO, 'f2-iki')), true);
    await until((x) => !x.run);
    assert.deepEqual(states(dir), ['Bir done', 'İki done', 'Üç new']);
    // The newest is the first of those that can be watched.
    const { films } = await until((x) => x.films?.length === 2);
    assert.deepEqual(films.map((f) => f.name), ['Bir/Bir_yatay.mp4', 'İki/İki_yatay.mp4']);
    assert.deepEqual(awake, [true, false]);
    // A wish about a finished film goes first.
    await s.wish({ id: 'f1', text: 'müzik kısılsın' });
    await until((x) => x.run?.id === 'f1');
    await until((x) => !x.run);
    assert.equal(readStudio(dir).ideas[0].files.length, 1);
  }, { ideas: [idea('Bir'), idea('İki'), idea('Üç', { scenes: [] })], plan: [...MAKES, ['^The user has seen', 'SAY Kıstım', true]] }));

  test('can be given hours, before and after they are done, and the user can say that it is enough', () => studio(async ({ dir, s, until, again, sent }) => {
    await assert.rejects(async () => s.approve({ id: 'f1', effort: 5000 }), /1 to 720 minutes/);
    await assert.rejects(async () => s.more({ id: 'f1', effort: 60 }), /not done yet/);
    again([['^This film is finished', 'SAY WEAK: 1. Başı'], ['^The film is good enough', 'WAIT 900\nSAY Denedim'], ['^Here are two versions', 'SAY BETTER: SAME\\nWEAK: 1. Sonu'], ['^Make this film', CUT.replace('0-1', '0-4')], ...MAKES]);
    await s.approve({ id: 'f1', effort: 60 });
    await until(() => s.parts.ideas[0].turns?.round === 1 && s.parts.run?.step === 'raise');
    await s.enough({ id: 'f1' });
    await until(() => !s.parts.run);
    const [f] = readStudio(dir).ideas;
    assert.deepEqual([f.state, f.tour, f.effort], ['done', { rounds: 1, kept: 0 }, undefined]);
    again([['^This film is finished', 'SAY NOTHING'], ...MAKES]);
    await s.more({ id: 'f1', effort: 60 });
    await until(() => !s.parts.run && readStudio(dir).ideas[0].state === 'done');
    assert.equal(sent().filter((t) => /^Make this film/.test(t)).length, 1);
  }, { ideas: [idea('Bir', { seconds: 4 })] }));

  test('Stop cuts it at once, and it goes on where it was', () => studio(async ({ dir, s, until, again }) => {
    await s.approve({ id: 'f1' });
    await until((x) => x.run?.doing);
    const at = Date.now();
    await s.stop();
    assert.ok(Date.now() - at < 6000);
    assert.deepEqual([s.parts.run, s.working, states(dir)], [null, false, ['Bir making']]);
    again(MAKES);
    s.start();
    await until((x) => x.ideas[0].state === 'done' && !x.run);
  }, { ideas: [idea('Bir')], plan: [['^Make this film', 'WAIT 60000']] }));

  test('wait for the limit and go on; without Claude everything stands still and says why', async () => {
    await studio(async ({ dir, s, until, again }) => {
      await s.approve({ id: 'f1' });
      const p = await until((x) => x.run?.wait);
      assert.equal(p.run.wait.why, 'limit');
      assert.ok(p.run.wait.until > Date.now());
      again(MAKES);
      await until((x) => !x.run && x.ideas[0].state === 'done');
      assert.deepEqual(states(dir), ['Bir done']);
    }, { ideas: [idea('Bir')], plan: [['^Make this film', 'FAIL limit']] });
    await studio(async ({ dir, s, until }) => {
      await s.approve({ id: 'f1' });
      const p = await until((x) => x.note);
      assert.match(p.note.text, /giriş/);
      assert.deepEqual(states(dir), ['Bir making']);
    }, { ideas: [idea('Bir')], plan: [['^Make this film', 'FAIL login']] });
  });

  test('go on at once with whoever was chosen while the other one could not', async () => {
    // It is not the new one that is not signed in.
    await studio(async ({ dir, s, until, by, again }) => {
      await s.approve({ id: 'f1' });
      await until((x) => x.run?.step === 'make');
      by.model = 'gpt';
      again([['Make this film', CUT, true], ['Look at this film', 'SAY NOTHING', true]]);
      await until((x) => !x.run && x.ideas[0].state === 'done');
      assert.equal(s.parts.note, null);
      assert.deepEqual(states(dir), ['Bir done']);
    }, { ideas: [idea('Bir')], plan: [['^Make this film', 'WAIT 1500\nFAIL login']] });
    // Where nobody else is there, it is the one that failed that is named.
    await studio(async ({ s, until, by }) => {
      by.model = 'gpt';
      await s.approve({ id: 'f1' });
      const p = await until((x) => x.note && !x.run);
      assert.match(p.note.text, /^ChatGPT’ye giriş yapılmamış/);
      assert.equal(p.note.kind, undefined);
    }, { ideas: [idea('Bir')], plan: [['Make this film', 'FAIL login', true]] });
  });

  test('that fail twice are left, and the next one is made; three stop it', () => studio(async ({ dir, s, until, again }) => {
    for (const id of ['f1', 'f2', 'f3', 'f4']) await s.approve({ id });
    const p = await until((x) => x.note && !x.run);
    assert.match(p.note.text, /Üç film/);
    assert.deepEqual(states(dir), ['Bir failed', 'İki failed', 'Üç failed', 'Dört approved']);
    assert.match(readStudio(dir).ideas[0].note, /boş/);
    again(MAKES);
    await s.approve({ id: 'f1' });
    await until((x) => !x.run && x.order.length === 0);
    assert.deepEqual(states(dir), ['Bir done', 'İki failed', 'Üç failed', 'Dört done']);
  }, { ideas: ['Bir', 'İki', 'Üç', 'Dört'].map((t) => idea(t)), plan: [['^Make this film', 'SAY Yapamadım', true]] }));

  test('that lies open on the timeline of the user waits; without room on the disk nothing begins', async () => {
    let open = true;
    await studio(async ({ s, until }) => {
      await s.approve({ id: 'f1' });
      await until((x) => x.run?.wait?.why === 'open');
      open = false;
      await until((x) => !x.run && x.ideas[0].state === 'done');
    }, { ideas: [idea('Bir')], plan: MAKES, isOpen: () => open });
    await studio(async ({ dir, s, until }) => {
      await s.approve({ id: 'f1' });
      assert.match((await until((x) => x.note)).note.text, /Diskte/);
      assert.deepEqual(states(dir), ['Bir approved']);
    }, { ideas: [idea('Bir')], plan: MAKES, room: 1e18 });
  });
});

describe('the loop', () => {
  const NEW = (...titles) => ['The loop is on', `${RUN('idea', 'add', JSON.stringify(titles.map((t) => idea(t))))}\nSAY Üç fikir`];

  test('makes what was approved, then thinks up films by itself, for as many as it was told', () => studio(async ({ dir, s, until, sent }) => {
    await s.approve({ id: 'f1' });
    s.loop({ until: Date.now() + 90_000, count: 3 });
    const p = await until((x) => !x.run && x.note);
    assert.match(p.note.text, /istediğin kadar/);
    assert.equal(p.loop, null);
    // Two of the new ones were made, the third is left for the user. The one nobody approved is not touched.
    assert.deepEqual(states(dir), ['Onaylı done', 'Benimki new', 'Kum done', 'Taş done', 'Su new']);
    assert.deepEqual(readStudio(dir).ideas.map((i) => i.by), ['claude', 'claude', 'loop', 'loop', 'loop']);
    assert.equal(sent().filter((t) => /The loop is on/.test(t)).length, 1);
    assert.equal(p.talk.items[0].who, 'loop');
  }, { ideas: [idea('Onaylı'), idea('Benimki')], plan: [...MAKES, NEW('Kum', 'Taş', 'Su')], minute: 1000 }));

  test('ends at its time with the film it is at, and not in the middle of it', () => studio(async ({ dir, s, until }) => {
    await s.approve({ id: 'f1' });
    s.loop({ until: Date.now() + 2500 });
    const p = await until((x) => !x.run && x.note);
    assert.match(p.note.text, /süresi doldu/);
    assert.deepEqual(states(dir), ['Bir done', 'İki new']);
  }, { ideas: [idea('Bir'), idea('İki')], plan: [['^Make this film', `WAIT 3000\n${CUT}`, true], MAKES[1], NEW('Olmaz')], minute: 1000 }));

  test('does not wait for a limit that lies behind its end, and needs an end', () => studio(async ({ s, until }) => {
    for (const bad of [undefined, Date.now() - 1, Date.now() + 1e9]) assert.throws(() => s.loop({ until: bad }), /24 hours/);
    assert.throws(() => s.loop({ until: Date.now() + 5000, count: 0 }), /at least one/);
    s.loop({ until: Date.now() + 5000 });
    assert.match((await until((x) => x.note)).note.text, /döngünün bitişinden sonra/);
  }, { plan: [['The loop is on', 'FAIL limit', true]], minute: 1000 }));
});

// What can happen while everybody sleeps.
describe('the night', () => {
  test('a question that was left open does not hold the loop', () => studio(async ({ dir, s, until }) => {
    s.say({ text: 'izle' });
    await until((x) => x.talk.asking === 'neon');
    s.loop({ until: Date.now() + 40_000, count: 1 });
    await until((x) => !x.run && x.note);
    assert.deepEqual(states(dir), ['Kum done'], JSON.stringify([s.parts.note, s.parts.talk.items]));
  }, { plan: [['izle', `${RUN('watch', 'say')}\nSAY Tamam`], ['The loop is on', `${RUN('idea', 'add', JSON.stringify(idea('Kum')))}\nSAY Bir fikir`], ...MAKES] }));

  test('a Claude with ideas that says nothing for too long is not waited for', () => studio(async ({ s, until }) => {
    const end = Date.now() + 4000;
    s.loop({ until: end });
    await until((x) => !x.run && x.note, 25_000);
  }, { plan: [['The loop is on', 'WAIT 600000', true]], patience: 600, minute: 20 }));

  test('an outage while ideas are sought is waited out until the end of the loop', () => studio(async ({ s, until }) => {
    const end = Date.now() + 4000;
    s.loop({ until: end });
    const { note } = await until((x) => !x.run && x.note, 25_000);
    assert.ok(Date.now() >= end);
    assert.match(note.text, /süresi doldu.*ulaşılamadı/s);
    assert.doesNotMatch(note.text, /API/);
  }, { plan: [['The loop is on', 'FAIL server', true]], minute: 5 }));

  test('a limit that ends too late to be waited for says when it does', () => {
    const at = new Date(2026, 11, 29, 23, 5).getTime();
    assert.equal(whenOpen(at), ' Açılacağı zaman: 29 Aralık 23:05.');
    assert.equal(whenOpen(0), '');
  });
  test('a limit of which nobody knows when it ends is not waited for without end', () => studio(async ({ s, until }) => {
    await s.approve({ id: 'f1' });
    const { note } = await until((x) => !x.run && x.note);
    assert.match(note.text, /kullanım sınırı/);
  }, { ideas: [idea('Bir')], plan: [['Make this film', 'FAIL limit', true]], minute: 5, longest: 2 }));

  test('a limit that should be over and is not is asked about more and more seldom', () => studio(async ({ s, until, by, started }) => {
    by.model = 'gpt';
    await s.approve({ id: 'f1' });
    const { note } = await until((x) => !x.run && x.note);
    assert.match(note.text, /^ChatGPT’nin kullanım sınırı/);
    assert.ok(started().length < 7, `${started().length}`);
  }, { ideas: [idea('Bir')], plan: [['Make this film', 'FAIL over', true]], minute: 5, longest: 2 }));

  test('"end the loop" lets the film at hand be finished and begins no other', () => studio(async ({ dir, s, until }) => {
    for (const id of ['f1', 'f2']) await s.approve({ id });
    s.loop({ until: Date.now() + 90_000 });
    await until((x) => x.run?.id === 'f1' && x.run.doing);
    s.endLoop();
    assert.equal(s.parts.loop.ending, true);
    const p = await until((x) => !x.run);
    assert.deepEqual(states(dir), ['Bir done', 'İki approved']);
    assert.equal(p.loop, null);
  }, { ideas: [idea('Bir'), idea('İki')], plan: [['^Make this film', `WAIT 800\n${CUT}`, true], MAKES[1]], minute: 1000 }));

  test('in the morning it still says why it stopped, until something is begun', () => studio(async (it) => {
    await it.s.approve({ id: 'f1' });
    const { note } = await it.until((x) => !x.run && x.note);
    assert.equal(note.kind, 'login');
    assert.ok(Math.abs(Date.parse(note.at) - Date.now()) < 60_000);
    await it.s.close();
    it.s = await it.open();
    assert.deepEqual(it.s.parts.note, note);
    it.again(MAKES);
    it.s.start();
    await it.until((x) => !x.run && x.ideas[0].state === 'done');
    assert.equal(it.s.parts.note, null);
  }, { ideas: [idea('Bir')], plan: [['^Make this film', 'FAIL login']] }));
});

test('free code that is taken back ends at once, also in the film that is being made', () => studio(async ({ dir, s, until, started, sent }) => {
  s.way({ way: 'free', sure: true });
  await s.approve({ id: 'f1' });
  await until((x) => x.run?.doing);
  await s.way({ way: 'plain' });
  await until((x) => !x.run && x.ideas[0].state === 'done');
  const makers = started().map((a) => a.join(' ')).filter((a) => /maker\.md/.test(a));
  assert.deepEqual(makers.map((a) => /--tools Bash/.test(a)), [true, false]);
  assert.match(sent().filter((t) => /Make this film/.test(t))[1], /cut short/);
  assert.deepEqual(states(dir), ['Bir done']);
}, { ideas: [idea('Bir')], plan: [['^Make this film', 'WAIT 60000'], ['Make this film', CUT], MAKES[1]] }));

// Without free code Gemini works in another folder, where another gate stands: a talk that was begun with it does not go on there.
test('free code that is taken from Gemini begins a new talk', () => studio(async ({ dir, home, s, by, until }) => {
  by.model = 'gemini';
  s.way({ way: 'free', sure: true });
  await s.approve({ id: 'f1' });
  await until((x) => x.run?.doing === 'Kod çalıştırıyor');
  await s.way({ way: 'plain' });
  await until((x) => !x.run && x.ideas[0].state === 'done');
  const begun = notes(join(home, 'log.jsonl')).filter((n) => n.method);
  assert.deepEqual(begun.map((n) => n.method), begun.map(() => 'session/new'));
  assert.deepEqual(begun.slice(0, 2).map((n) => n.params.cwd === join(home, 'gemini')), [false, true]);
  assert.deepEqual(states(dir), ['Bir done']);
}, { ideas: [idea('Bir')], plan: [['Make this film', 'CODE x\nWAIT 60000'], ['Make this film', CUT], ['Look at this film', 'SAY NOTHING', true]] }));

for (const [name, leave] of [['Stop', (s) => s.stop()], ['the window that closes', (s) => s.close()]]) {
  test(`${name} right after free code was taken back is not undone by it`, () => studio(async ({ dir, s, until, sent }) => {
    s.way({ way: 'free', sure: true });
    await s.approve({ id: 'f1' });
    await until((x) => x.run?.doing);
    await Promise.all([s.way({ way: 'plain' }), leave(s)]);
    await new Promise((r) => { setTimeout(r, 1500); });
    assert.equal(s.parts.run, null);
    assert.deepEqual(states(dir), ['Bir making']);
    assert.equal(sent().filter((t) => /Make this film/.test(t)).length, 1);
  }, { ideas: [idea('Bir')], plan: [['Make this film', 'WAIT 60000']] }));
}

test('a folder that is left while its films are being listed is no trouble', () => studio(async ({ s }) => {
  const list = s.films();
  await s.close();
  await list;
}));

test('free code needs a clear yes', () => studio(async ({ s, until }) => {
  assert.equal(s.parts.way, null);
  assert.throws(() => s.way({ way: 'free' }), /clear yes/);
  s.way({ way: 'free', sure: true });
  await until((x) => x.way === 'free');
  s.way({ way: 'plain' });
  assert.equal(s.parts.way, 'plain');
  assert.throws(() => s.way({ way: 'root', sure: true }), /no such way/);
}));

test('a loop that is begun in the talk, with a wish, and ended there', () => studio(async ({ s, until, sent, dir }) => {
  s.say({ text: '/döngü 2 film hepsi komik olsun' });
  assert.throws(() => s.say({ text: '/döngü 1 film' }), /running already/);
  const p = await until((x) => !x.run && x.note);
  assert.equal(p.note.text, 'Döngü istediğin kadar film yaptı.');
  assert.match(sent().find((t) => /The loop is on/.test(t)), /hepsi komik olsun$/);
  assert.equal(readStudio(dir).ideas.filter((i) => i.state === 'done').length, 2);
}, { plan: [['The loop is on', `${RUN('idea', 'add', JSON.stringify([idea('Bir'), idea('İki')]))}\nSAY Buldum`], ...MAKES], minute: 60_000 }));
test('a loop that only looks for ideas is ended at once with "/dur"', () => studio(async ({ s, until }) => {
  s.say({ text: '/döngü 1 saat' });
  await until((x) => x.run?.step === 'think');
  s.say({ text: '/dur' });
  await until((x) => !x.run && !x.loop);
}, { plan: [['The loop is on', 'WAIT 60000']], minute: 60_000 }));
test('what is stopped while the lots are still drawn is never asked', () => studio(async ({ s, until, sent, dir }) => {
  s.think();
  assert.equal(s.working, true, 'it is at work from the first moment');
  s.stopTalk();
  await until((x) => !x.talk.busy);
  await new Promise((r) => setTimeout(r, 1500));
  assert.deepEqual([sent().length, s.working, readStudio(dir).ideas.length], [0, false, 0]);
}, { plan: [['only gather', 'WAIT 60000']] }));
test('ideas are gathered first and chosen from in a second answer, and only that one is shown', () => studio(async ({ s, until, sent, dir }) => {
  s.think();
  const p = await until((x) => x.ideas.length === 1 && !x.talk.busy);
  assert.deepEqual(sent().map((t) => /only gather/.test(t)), [true, false]);
  assert.deepEqual(p.talk.items.map((i) => i.text), ['Çekimleri tanı ve fikir üret.', 'Seçtim']);
  assert.equal(readStudio(dir).ideas.length, 1);
}, { plan: [['only gather', 'SAY Uzun liste'], ['Now be the judge', `${RUN('idea', 'add', JSON.stringify(idea('Tek')))}\nSAY Seçtim`]] }));

const post = (title, more = {}) => ({ kind: 'post', title, line: 'x', shapes: ['1:1'], scenes: [{ see: 'gölge' }], ...more });
describe('posts', () => {
  test('are thought up on their own, also where nothing was filmed', () => studio(async ({ dir, s, until, sent }) => {
    assert.throws(() => s.think(), /needs recordings/);
    await s.think({ kind: 'post' });
    const p = await until((x) => x.ideas.length === 1 && !x.talk.busy);
    assert.deepEqual([p.ideas[0].kind, p.talk.items[0].text], ['post', 'Post fikirleri üret.']);
    assert.match(sent()[0], /POSTS[\s\S]*only gather/);
    assert.match(sent()[1], /"kind":"post"/);
    // Where the user wants nothing drawn there is no post, and hours of work are not offered for one.
    setWay((...x) => join(dir, '.kurgu', ...x), 'plain');
    await assert.rejects(() => s.approve({ id: 'f1' }), /nothing may be drawn/);
    await assert.rejects(() => s.more({ id: 'f1', effort: 60 }), /made once/);
    assert.deepEqual(states(dir), ['Tohum new']);
  }, { files: [], plan: [['only gather', 'SAY Liste'], ['Now be the judge', `${RUN('idea', 'add', JSON.stringify(post('Tohum')))}\nSAY Buldum`]] }));

  test('are never what the loop or a rule of the calendar takes for a film', () => studio(async ({ dir, s, until }) => {
    await changeStudio(dir, (x) => { Object.assign(x.ideas[0], { by: 'loop', slot: 'k1/2027-01-05', files: [{ n: 1, name: 'Bitenler/x.png' }] }); });
    s.look();
    assert.equal(s.ideaFor('k1/2027-01-05'), null);
    await assert.rejects(() => s.commission({ slot: 'k1/2027-01-12', text: 'Salı filmi', show: 'Kural' }), /had no idea/);
    s.loop({ until: Date.now() + 3_600_000, count: 1 });
    await until((x) => !x.run && x.note);
    assert.deepEqual(states(dir), ['Tohum new', 'Kural new', 'Döngü new', 'Film done']);
  }, { ideas: [post('Tohum')], minute: 60_000, plan: [['only gather', 'SAY Liste'], ['Salı filmi', `${RUN('idea', 'add', JSON.stringify(post('Kural')))}\nSAY Buldum`],
    ['The loop is on', `${RUN('idea', 'add', JSON.stringify([post('Döngü'), idea('Film')]))}\nSAY Buldum`], ['only gather', 'SAY Liste'], ...MAKES] }));

  test('that are done are turned by hand: the picture is made anew beside the old one', { skip: !findBrowser() && 'no Edge or Chrome' }, () => studio(async ({ dir, s, until }) => {
    s.look();
    const { knobs } = await s.workshop.knobs('f1', { id: 'gorsel1' });
    assert.deepEqual(knobs.map((k) => [k.name, k.now]), [['renk', '#ff0000']]);
    const small = await s.workshop.trial('f1', { id: 'gorsel1', knobs: { renk: '#0000ff' } });
    assert.deepEqual([small.w, small.h], [540, 540]);
    await s.workshop.redraw('f1', { id: 'gorsel1', knobs: { renk: '#00ff00' } });
    const { ideas: [i], redraw } = await until((x) => x.ideas[0].files.length === 2);
    assert.deepEqual([i.files.map((f) => f.name), redraw], [['Bitenler/Tohum/Tohum_01.png', 'Bitenler/Tohum/Tohum_01-2.png'], null]);
    const { file, type } = await s.media(`picture/${i.files[1].name}`);
    assert.deepEqual([existsSync(file), type], [true, 'image/png']);
    // Nothing else of the disk comes out of there, whatever the file says.
    for (const name of ['kurgu.json', '../x.png', 'Bitenler/../foto.png', 'say.mp4']) {
      await changeStudio(dir, (x) => { x.ideas[0].files.push({ n: 1, name }); });
      s.look();
      assert.deepEqual(await s.media(`picture/${name}`), { gone: true }, name);
    }
    await assert.rejects(() => s.workshop.knobs('f1', { id: '../x' }), UserError);
    await assert.rejects(() => s.workshop.knobs('f2', { id: 'gorsel1' }), UserError);
  }, { ideas: [post('Tohum'), idea('Film')], before: async (dir) => {
    const { dir: at } = await openFilm(dir, 'f1');
    await write(at, 'gorsel1', "export const film = { seconds: 1 };\nexport const knobs = { renk: '#ff0000' };\nexport function draw(x, t, k) { x.fillStyle = k.knobs.renk; x.fillRect(0, 0, k.w, k.h); }");
    await renderFilm(at);
    await changeStudio(dir, (x) => { x.ideas[0].state = 'done'; });
  } }));
});
