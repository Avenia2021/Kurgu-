// How one film is made, step by step, with a stand-in for Claude.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDesk } from '../src/app/desk.mjs';
import { guidesOf } from '../src/app/guides.mjs';
import { makeFilm } from '../src/app/maker.mjs';
import { startServer } from '../src/app/server.mjs';
import { findBrowser } from '../src/closed.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { addIdeas, changeStudio, readStudio, STUDIO } from '../src/studio.mjs';
import { tempDir } from './helpers.mjs';
import { notes, STAND_IN } from './house.mjs';

process.env.KURGU_AGY = fileURLToPath(new URL('./stand-in-agy.mjs', import.meta.url));
const RUN = (...args) => `RUN ${JSON.stringify(args)}`;
const CUT = `${RUN('do', 'canvas 640x360; add say 0-4')}\nSAY Film hazır`;

// plan: what Claude does when it reads what; see stand-in-claude.mjs.
async function studio(work, { plan = [], free = false, idea = {}, more = [], patience, desk = (d) => d } = {}) {
  const [dir, home] = [tempDir(['say.mp4']), tempDir()];
  await ingestFile(dir, join(dir, 'say.mp4'));
  await addIdeas(dir, JSON.stringify({ title: 'Kum saati', line: 'Bir kum saati akar', seconds: 4, shapes: ['16:9'], scenes: [{ at: '0-4', see: 'sayaç', from: 'say 0-5' }], ...idea }));
  if (more.length) await addIdeas(dir, JSON.stringify(more));
  const [log, script] = [join(home, 'log.jsonl'), join(home, 'plan.json')];
  const again = (p) => writeFileSync(script, JSON.stringify(p));
  again(plan);
  const server = await startServer({ page: home, post: () => {}, media: () => null, enter: () => () => {} });
  const written = (name, text) => { const file = join(home, name); writeFileSync(file, text); return file; };
  const [guides, maker] = [guidesOf(written), written('maker.md', 'maker')];
  const claude = { program: STAND_IN, tool: server.tool, model: () => 'opus', free: () => free, guides, env: { STAND_IN_LOG: log, STAND_IN_PLAN: script } };
  const told = [];
  const make = (signal = new AbortController().signal) => makeFilm(dir, 'f1', { claude, signal, patience, tell: (x) => { told.push(x); told.on?.(x); }, openDesk: async (at, more) => desk(await openDesk(at, { ...more, alone: true, claude: { ...claude, cwd: at, guide: maker } })) });
  const idea1 = () => readStudio(dir).ideas[0];
  try { await work({ dir, make, told, again, idea: idea1, sent: () => (existsSync(log) ? notes(log).filter((n) => n.text) : []), started: () => notes(log).filter((n) => n.argv), results: () => notes(log).filter((n) => n.result).map((n) => n.result) }); } finally { await server.close(); }
}
const steps = (told) => told.map((t) => t.step).filter((s, i, a) => s !== a[i - 1]);

const DRAWN = 'export const film = { seconds: 4 };\nexport function draw(x, t, k) { x.fillStyle = "red"; x.fillRect(0, 0, k.w, k.h); }';
describe('a film', () => {
  test('is made, looked at by somebody else, mended and finished', () => studio(async ({ dir, make, told, sent, started, idea, results }) => {
    const files = await make();
    assert.deepEqual(files.map((f) => f.name), ['Bitenler/Kum saati/Kum saati_yatay.mp4']);
    assert.ok(existsSync(join(dir, files[0].name)));
    assert.deepEqual(steps(told), ['make', 'critic', 'mend', 'critic', 'render', 'done']);
    const [make1, critic, mend] = sent().map((n) => n.text);
    assert.match(make1, /about 4 seconds.*16:9[\s\S]*f1 {2}making {2}Kum saati[\s\S]*say 0-5/);
    assert.doesNotMatch(make1, /^\[window/);
    assert.match(make1, /as 16:9 and nothing else/); // a cut nobody asked for cost six minutes
    assert.match(mend, /The first two seconds are empty/);
    // The one who looks is another one, sees none of the talk, and cannot change the film.
    const [maker, other] = started().map((n) => n.argv);
    assert.equal(started().length, 2);
    assert.match(maker[maker.indexOf('--system-prompt-file') + 1], /maker\.md$/);
    assert.match(other[other.indexOf('--system-prompt-file') + 1], /critic\.md$/);
    assert.ok(!other.includes('--resume'));
    assert.doesNotMatch(critic, /Film hazır/);
    // Both begin with what they would look up first; the one who looks has seen the film already.
    assert.match(make1, /== know\n[\s\S]*say[\s\S]*== sources\n[\s\S]*say/);
    assert.match(critic, /== show\n[\s\S]*c1[\s\S]*== review\n[\s\S]*== look tl/);
    assert.ok(sent()[1].pictures.length >= 1);
    assert.equal(sent()[0].pictures, undefined);
    assert.match(results().map((r) => r.content[0].text).join('\n'), /do is not open here/);
    const i = idea();
    assert.deepEqual([i.state, i.said, i.work, i.files.length], ['done', 'Düzelttim', undefined, 1]);
    // The timeline of the user was never touched, and what can be drawn again is gone.
    assert.equal(JSON.parse(readFileSync(join(dir, 'kurgu.json'), 'utf8')).clips?.length ?? 0, 0);
    assert.equal(existsSync(join(dir, STUDIO, i.folder, '.kurgu', 'seg')), false);
  }, { plan: [['^Make this film', CUT], ['^Look at this film', `${RUN('do', 'rm c1')}\nSAY 1. The first two seconds are empty`], ['^Somebody who saw', `${RUN('do', 'trim c1 out=3.5')}\nSAY Düzelttim`], ['^Th(e|is) film was mended', 'SAY NOTHING']] }));

  test('that was mended is looked at once more, by somebody who knows what was wrong, and not without end', () => studio(async ({ make, told, sent, idea }) => {
    await make();
    assert.deepEqual(steps(told), ['make', 'critic', 'mend', 'critic', 'mend', 'render', 'done']);
    const again = sent().map((n) => n.text).find((t) => /^Th(e|is) film was mended/.test(t));
    assert.match(again, /what you found[\s\S]*== show/);
    assert.equal(idea().said, 'İki');
  }, { plan: [['^Make this film', CUT], ['^Look at this film', 'SAY 1. The first scene is weak'], ['^Somebody who saw', 'SAY Bir'], ['^Th(e|is) film was mended', 'SAY 1. Now it is too dark'], ['^Somebody who saw', 'SAY İki']] }));

  test('is looked at the second time by the one who knows it already', () => studio(async ({ make, sent, started }) => {
    await make();
    const again = sent().map((n) => n.text).find((t) => /^The film was mended/.test(t));
    assert.match(again, /what you found[\s\S]*c1/);
    assert.ok(!again.includes('The first scene is weak'), 'it knows what it said');
    assert.equal(started().length, 2, 'one who makes, one who looks');
  }, { plan: [['^Make this film', CUT], ['^Look at this film', 'SAY 1. The first scene is weak'], ['^Somebody who saw', 'SAY Bir'], ['^The film was mended', 'SAY NOTHING']] }));

  // The code was changed and not made since: that takes no thinking, so nobody is asked to do it.
  test('that shows an old drawing gets the new one without anybody being asked', { skip: !findBrowser() && 'no Edge or Chrome' }, () => studio(async ({ make, told }) => {
    await make();
    assert.deepEqual(steps(told), ['make', 'critic', 'render', 'done']);
    assert.ok(told.some((x) => /Sahne çiziyor/.test(x.doing ?? '')), 'the user sees what goes on');
  }, { plan: [['^Make this film', `${RUN('do', 'canvas 320x180')}\n${RUN('draw', 'kum', DRAWN)}\n${RUN('draw', 'kum', 'make')}\n${RUN('do', 'add kum 0-4')}\n${RUN('draw', 'kum', 'swap', 'red', 'blue')}\nSAY Film`],
    ['^Look at this film', 'SAY NOTHING']] }));

  test('that shows an old drawing which cannot be made, or is silent although its concept is not, does not go out like that', { skip: !findBrowser() && 'no Edge or Chrome' }, () => studio(async ({ make, told, sent }) => {
    await make();
    assert.deepEqual(steps(told), ['make', 'critic', 'mend', 'render', 'done']);
    const mend = sent().map((n) => n.text).find((t) => /^Somebody who saw/.test(t));
    assert.match(mend, /older version of kum[\s\S]*draw kum make[\s\S]*Nothing at all is heard/);
  }, { idea: { scenes: [{ at: '0-4', see: 'kum', sound: 'hışırtı' }] }, plan: [
    ['^Make this film', `${RUN('do', 'canvas 320x180')}\n${RUN('draw', 'kum', DRAWN)}\n${RUN('draw', 'kum', 'make')}\n${RUN('do', 'add kum 0-4')}\n${RUN('draw', 'kum', 'swap', 'export function draw(x, t, k) {', 'export function draw(x, t, k) { if (t > 0.3 && t < 0.4) throw new Error("no");')}\nSAY Film`],
    ['^Look at this film', 'SAY NOTHING'],
    ['^Somebody who saw', `${RUN('draw', 'kum', 'swap', 'if (t > 0.3 && t < 0.4) throw new Error("no");', '')}\n${RUN('draw', 'kum', 'swap', 'export function draw', 'export function sound(a, k) { k.sfx(a, "thud", 1); }\nexport function draw')}\n${RUN('draw', 'kum', 'make')}\nSAY Oldu`]] }));

  // Some draw one plain picture and leave it there for the whole film.
  const FIVE = { scenes: ['0-1', '1-2', '2-3', '3-4'].map((at, k) => ({ at, see: `yer ${k}`, from: 'drawn' })) };
  const ONE = `${RUN('do', 'canvas 320x180')}\n${RUN('draw', 'kum', DRAWN)}\n${RUN('draw', 'kum', 'make')}\n${RUN('do', 'add kum 0-4')}\nSAY Film`;
  const CAMERA = `${RUN('draw', 'kum', 'swap', 'export function draw(x, t, k) {', 'export function draw(x, t, k) { k.camera(x, t, [[0, [0.5, 0.5], 1], [1, [0.3, 0.5], 2], [2, [0.7, 0.5], 3]], () => {});')}\n${RUN('draw', 'kum', 'make')}`;
  // All of it drawn at one go, in a few lines: that one does it again is not enough said, so it is asked for scene by scene.
  test('that is only sketched is drawn once more, one scene after another', { skip: !findBrowser() && 'no Edge or Chrome' }, () => studio(async ({ make, told, sent, idea }) => {
    const at = [];
    told.on = (x) => { if (x.step === 'scenes') at.push(idea().work.scene); };
    await make();
    assert.deepEqual(steps(told), ['make', 'scenes', 'critic', 'mend', 'render', 'done']);
    assert.deepEqual([...new Set(at)], [0, 1, 2, 3]);
    const asked = sent().map((n) => n.text).filter((t) => /^What there is of the film is a sketch/.test(t));
    assert.equal(asked.length, 4);
    asked.forEach((t, k) => { assert.match(t, new RegExp(`only scene ${k + 1} of 4[\\s\\S]*yer ${k}`)); assert.doesNotMatch(t, new RegExp(`yer ${(k + 1) % 4}`)); assert.match(t, /k\.hand/); assert.equal(/scene before/.test(t), k > 0); });
  }, { idea: FIVE, plan: [['^Make this film', ONE], ['^Look at this film', 'SAY NOTHING']] }));
  test('that was drawn with care, or has few drawn scenes, is not', { skip: !findBrowser() && 'no Edge or Chrome' }, async () => {
    const long = ONE.replace('export const film', `// ${'özenle '.repeat(1200)}\\nexport const film`);
    for (const [idea, plan] of [[FIVE, long], [{ scenes: FIVE.scenes.map((x, k) => (k < 2 ? x : { ...x, from: 'say 0-1' })) }, ONE]]) {
      await studio(async ({ make, told }) => { await make(); assert.ok(!steps(told).includes('scenes'), steps(told).join()); }, { idea, plan: [['^Make this film', plan], ['^Look at this film', 'SAY NOTHING']] });
    }
  });
  // The first scene sets the look; the others are drawn at the same time, and whoever began puts them together.
  const SCENE = (n) => `${RUN('draw', `sahne${n}`, DRAWN)}\n${RUN('draw', `sahne${n}`, 'make')}`;
  test('of many drawn scenes that is given an hour is drawn by several at once', { skip: !findBrowser() && 'no Edge or Chrome' }, () => studio(async ({ dir, make, told, sent, started }) => {
    await changeStudio(dir, (s) => { s.ideas[0].effort = 60; });
    const quit = new AbortController();
    told.on = (x) => { if (x.step === 'critic') quit.abort(); }; // the rest is as in every film
    await assert.rejects(make(quit.signal), { code: 'STOPPED' });
    assert.deepEqual(steps(told), ['make', 'draw', 'join', 'critic']);
    const texts = sent().map((n) => n.text);
    assert.match(texts[0], /only the first drawn scene[\s\S]*sahne1/);
    const asked = texts.filter((t) => /^You draw one scene/.test(t));
    assert.deepEqual(asked.map((t) => /only scene (\d)/.exec(t)[1]).sort(), ['2', '3', '4']);
    asked.forEach((t) => assert.match(t, /Devir notu: mavi kapı/));
    assert.match(texts.find((t) => /^The other scenes are drawn/.test(t)), /sahne2[\s\S]*sahne4/);
    const drew = started().map((n) => n.argv[n.argv.indexOf('--system-prompt-file') + 1]).filter((x) => /drawer\.md$/.test(x));
    assert.equal(drew.length, 3);
  }, { idea: FIVE, plan: [['^Make this film', `${ONE.replace(/\nSAY [\s\S]*$/, '')}\nSAY Devir notu: mavi kapı`],
    ...[2, 3, 4].map((n) => [`only scene ${n} of`, `${SCENE(n)}\nSAY Çizildi`]), ['^The other scenes are drawn', 'SAY Oldu'], ['^Look at this film', 'SAY NOTHING']] }));
  test('that looks at one spot although its concept leads through four is not taken for done', { skip: !findBrowser() && 'no Edge or Chrome' }, () => studio(async ({ make, told, sent }) => {
    await make();
    assert.deepEqual(steps(told), ['make', 'scenes', 'critic', 'mend', 'render', 'done']);
    assert.match(sent().map((n) => n.text).find((t) => /^Somebody who saw/.test(t)), /4 drawn scenes[\s\S]*only 1 drawing[\s\S]*k\.camera/);
  }, { idea: FIVE, plan: [['^Make this film', ONE], ['^Look at this film', 'SAY NOTHING'],
    ['^Somebody who saw', `${CAMERA}\nSAY Oldu`]] }));

  // Two versions are compared; what is not better is as if it had never been.
  const LONG = (...plan) => [['^Make this film', CUT], ['^Look at this film', 'SAY NOTHING'], ...plan];
  test('that was given hours is tried again and again, and only what is better stays', () => studio(async ({ dir, make, told, sent, started, idea }) => {
    await changeStudio(dir, (s) => { s.ideas[0].effort = 60; });
    const [file] = await make();
    assert.deepEqual(steps(told), ['make', 'critic', 'weigh', 'raise', 'weigh', 'raise', 'weigh', 'render', 'done']);
    const texts = sent().map((n) => n.text);
    const compared = texts.filter((t) => /^Here are two versions/.test(t));
    // Both are counted through before one is chosen; what was counted is no fault for whoever goes on.
    compared.forEach((t) => assert.match(t, /SEEN A[\s\S]*SEEN B[\s\S]*BETTER: A or BETTER: B/));
    const asks = texts.filter((t) => /^The film is good enough/.test(t));
    assert.match(asks[1], /Daha büyük olsun/);
    asks.forEach((t) => assert.doesNotMatch(t, /şerit|SEEN|BETTER/));
    assert.match(compared[0], /The tool shows only B[\s\S]*=== A ===[\s\S]*=== B ===/);
    assert.match(compared[1], /The tool shows only A[\s\S]*tried already[\s\S]*=== A ===/);
    const raises = texts.filter((t) => /^The film is good enough/.test(t));
    assert.doesNotMatch(raises[0], /taken back/);
    assert.match(raises[1], /taken back[\s\S]*Daha büyük olsun/);
    assert.equal(idea().said, 'Azıcık');
    assert.equal(file.seconds, 3.8); // 3.5 was not better, 3.8 was
    assert.deepEqual([idea().tour, idea().effort, idea().work], [{ rounds: 2, kept: 1 }, undefined, undefined]);
    assert.equal(started().length, 5, 'one who makes, one who looks first, and somebody new for every turn');
    assert.equal(existsSync(join(dir, STUDIO, idea().folder, '.kurgu', 'best')), false);
  }, { plan: LONG(['^This film is finished', 'SAY WEAK: 1. Başı zayıf'], ['^The film is good enough', `${RUN('do', 'trim c1 out=3.5')}\nSAY Kısalttım`],
    ['^Here are two versions', 'SAY SEEN A\\n- 0-4: üç şerit, B hali daha dolu\\nSEEN B\\n- 0-4: beş şerit\\nBETTER: A\\nWEAK: 1. Daha büyük olsun'], ['^The film is good enough', `${RUN('do', 'trim c1 out=3.8')}\nSAY Azıcık`], ['^Here are two versions', 'SAY BETTER: A\\nNOTHING']) }));

  test('that still looks at one spot is told so in every turn, and a turn that is better stays all the same', { skip: !findBrowser() && 'no Edge or Chrome' }, () => studio(async ({ dir, make, sent, idea }) => {
    await changeStudio(dir, (s) => { s.ideas[0].effort = 60; });
    await make();
    const raises = sent().map((n) => n.text).filter((t) => /^The film is good enough/.test(t));
    assert.equal(raises.length, 2);
    for (const t of raises) assert.match(t, /only 1 drawing[\s\S]*a drawing of its own/);
    assert.deepEqual(idea().tour, { rounds: 2, kept: 2 });
  }, { idea: FIVE, plan: [['^Make this film', ONE], ['^Look at this film', 'SAY NOTHING'], ['^Somebody who saw', 'SAY Baktım'], ['^This film is finished', 'SAY NOTHING'],
    ['^The film is good enough', `${RUN('do', 'trim c1 out=3.9')}\nSAY Bir`], ['^Here are two versions', 'SAY BETTER: B\\nNOTHING'],
    ['^The film is good enough', `${CAMERA}\nSAY İki`], ['^Here are two versions', 'SAY BETTER: A\\nNOTHING']] }));

  test('that was given hours goes out before they are over when nothing gets better any more', () => studio(async ({ dir, make, told, idea }) => {
    await changeStudio(dir, (s) => { s.ideas[0].effort = 60; });
    const [file] = await make();
    assert.equal(steps(told).filter((s) => s === 'raise').length, 3);
    assert.deepEqual([file.seconds, idea().tour], [4, { rounds: 3, kept: 0 }]);
    assert.equal(idea().said, 'Film hazır'); // not what was said about an attempt that was thrown away
  }, { plan: LONG(['^This film is finished', 'SAY WEAK: 1. Başı zayıf'], ['^The film is good enough', `${RUN('do', 'rm c1')}\nSAY Sildim`, true]) }));

  test('that nothing is wrong with is finished at once', () => studio(async ({ make, told, idea }) => {
    await make();
    assert.deepEqual(steps(told), ['make', 'critic', 'render', 'done']);
    assert.equal(idea().said, 'Film hazır');
  }, { plan: [['^Make this film', CUT], ['^Look at this film', 'SAY NOTHING.']] }));

  test('that is much longer or shorter than was agreed is not finished like that', () => studio(async ({ make, told, sent }) => {
    await make();
    assert.deepEqual(steps(told), ['make', 'critic', 'mend', 'render', 'done']);
    assert.match(sent()[2].text, /The film is 4\.0 seconds long; the concept says 6/);
  }, { idea: { seconds: 6 }, plan: [['^Make this film', CUT], ['^Look at this film', 'SAY NOTHING'], ['^Somebody who saw', `${RUN('do', 'trim c1 out=5.9')}\nSAY Uzattım`]] }));

  test('that is a second too short is told so, too', () => studio(async ({ make, sent }) => {
    await make();
    assert.match(sent()[2].text, /The film is 4\.0 seconds long; the concept says 5/);
  }, { idea: { seconds: 5 }, plan: [['^Make this film', CUT], ['^Look at this film', 'SAY NOTHING'], ['^Somebody who saw', `${RUN('do', 'trim c1 out=4.9')}\nSAY Uzattım`]] }));

  test('for which there is no Claude just now goes on where it was, with the same talk', () => studio(async ({ make, told, again, sent, started, idea }) => {
    await assert.rejects(make, (e) => e.code === 'TROUBLE' && e.kind === 'limit');
    assert.deepEqual([idea().state, idea().work.step, idea().work.begun], ['making', 'mend', true]);
    told.length = 0;
    again([['^Somebody who saw', 'SAY Bitti'], ['^Th(e|is) film was mended', 'SAY NOTHING']]);
    await make();
    assert.deepEqual(steps(told), ['mend', 'critic', 'render', 'done']);
    assert.match(sent().at(-2).text, /cut short[\s\S]*go on from there/);
    // Whoever looks now has not seen it before, and is told everything.
    assert.match(sent().at(-1).text, /^This film was mended[\s\S]*Too long[\s\S]*The concept[\s\S]*== show/);
    const { argv } = started().at(-2); // the last one looks at it once more
    assert.ok(argv.includes('--resume'));
  }, { plan: [['^Make this film', CUT], ['^Look at this film', 'SAY 1. Too long'], ['^Somebody who saw', 'FAIL limit']] }));

  test('with an empty timeline is none', () => studio(async ({ make, idea }) => {
    await assert.rejects(make, (e) => e.code === 'TROUBLE' && e.kind === 'film' && /boş/.test(e.message));
    assert.equal(idea().state, 'making');
  }, { plan: [['^Make this film', 'SAY Bir şey yapmadım']] }));

  test('is broken off at once, and a Claude that says nothing for too long is not waited for', async () => {
    await studio(async ({ make, told }) => {
      const stop = new AbortController();
      const job = make(stop.signal);
      while (!told.some((t) => t.doing)) await new Promise((r) => { setTimeout(r, 30); });
      stop.abort();
      await assert.rejects(job, { code: 'STOPPED' });
    }, { plan: [['^Make this film', 'WAIT 60000']] });
    await studio(async ({ make }) => { await assert.rejects(make, (e) => e.kind === 'other' && e.by === 'claude' && /sign of life/.test(e.message)); }, { plan: [['^Make this film', 'WAIT 60000']], patience: 700 });
  });

  // Between the word that a step begins and the words to Claude lies some time.
  test('is broken off also when Stop comes before Claude was asked', () => studio(async ({ make, told, sent }) => {
    const stop = new AbortController();
    told.on = (x) => { if (x.step === 'make') stop.abort(); };
    await assert.rejects(make(stop.signal), { code: 'STOPPED' });
    assert.deepEqual(sent(), []);
  }, { plan: [['^Make this film', 'WAIT 60000']] }));

  test('whose files do not get on is given up', () => studio(async ({ make }) => {
    await assert.rejects(make, (e) => e.code === 'TROUBLE' && e.kind === 'film' && /dosyaları/i.test(e.message));
  }, { patience: 1500, plan: [['^Make this film', CUT], ['^Look at this film', 'SAY NOTHING']], desk: (d) => ({ ...d, finish: (tell, signal) => new Promise((_, no) => { signal.addEventListener('abort', () => no(Object.assign(new Error('stopped'), { code: 'STOPPED' }))); }) }) }));

  test('that the user wants changed is changed and nothing else is done to it', () => studio(async ({ dir, make, told, again, sent, idea }) => {
    await make();
    again([['^The user has seen', `${RUN('do', 'trim c1 out=2')}\nSAY Uzattım`]]);
    await changeStudio(dir, (s) => { Object.assign(s.ideas[0], { state: 'approved', wishes: ['sonu uzasın'] }); });
    told.length = 0;
    const files = await make();
    assert.deepEqual(steps(told), ['change', 'render', 'done']);
    assert.match(sent().at(-1).text, /- sonu uzasın/);
    assert.deepEqual(files.map((f) => f.name), ['Bitenler/Kum saati/Kum saati_yatay.mp4', 'Bitenler/Kum saati/Kum saati_yatay-2.mp4']);
    assert.equal(idea().wishes, undefined);
    assert.deepEqual(idea().asked, ['sonu uzasın']); // who has the next ideas learns from it
    // Who opens the film later reads in its talk what was asked, in their own language.
    const talk = JSON.parse(readFileSync(join(dir, STUDIO, idea().folder, '.kurgu', 'app', 'chat.json'), 'utf8')).items.filter((i) => i.who === 'you').map((i) => i.text);
    assert.deepEqual(talk, ['Stüdyo: Bu filmi baştan sona kurgula.', 'Stüdyo: Şunları değiştir:\nsonu uzasın']);
  }, { plan: [['^Make this film', CUT], ['^Look at this film', 'SAY NOTHING']] }));
});

test('nobody is asked anything while a film is made', () => studio(async ({ dir, make, results }) => {
  mkdirSync(join(dir, '.kurgu', 'neon'), { recursive: true });
  await make();
  assert.match(results().map((r) => r.content[0].text).join('\n'), /does not want Neon/);
}, { plan: [['^Make this film', `${RUN('watch', 'say')}\n${CUT}`], ['^Look at this film', 'SAY NOTHING']] }));

test('free code and the plain way', async () => {
  const plan = [['^Make this film', CUT], ['^Look at this film', 'SAY NOTHING']];
  for (const free of [true, false]) await studio(async ({ dir, make, started, sent, idea }) => {
    await make();
    const [maker, critic] = started().map((n) => n.argv.join(' '));
    assert.equal(/--tools Bash,/.test(maker), free);
    // The one who only looks never gets a shell.
    assert.ok(!/Bash/.test(critic));
    assert.equal(/Node \d+/.test(sent()[0].text), free);
    assert.ok(existsSync(join(dir, STUDIO, idea().folder, 'kurgu.json')));
  }, { plan, free });
});

const FLAT = (colour) => `export const film = { seconds: 1 };\nexport const knobs = { renk: '${colour}' };\nexport function draw(x, t, k) { x.fillStyle = k.knobs.renk; x.fillRect(0, 0, k.w, k.h); }`;
const POST = { kind: 'post', title: 'Tohum', seconds: undefined, shapes: ['1:1'], scenes: [{ see: 'gölge', say: 'Şimdilik tohum.' }, { see: 'ağaç' }] };
describe('a post', { skip: !findBrowser() && 'no Edge or Chrome' }, () => {
  test('is drawn, seen on a phone by somebody else, mended once and goes out as pictures', () => studio(async ({ dir, make, told, sent, started, idea }) => {
    const files = await make();
    assert.deepEqual(files.map((f) => f.name), ['Bitenler/Tohum/Tohum_01.png', 'Bitenler/Tohum/Tohum_02.png']);
    assert.ok(files.every((f) => existsSync(join(dir, f.name))));
    assert.deepEqual(steps(told), ['make', 'critic', 'mend', 'critic', 'render', 'done']);
    const [first, critic, mend, again] = sent();
    assert.match(first.text, /^Draw this post[\s\S]*1:1[\s\S]*2 pictures: gorsel1 to gorsel2[\s\S]*words on it: Şimdilik tohum\./);
    assert.match(critic.text, /^Look at this post[\s\S]*in this order: 1, 2\. Each is as large as on a phone/);
    assert.deepEqual([critic.pictures.length, first.pictures, again.pictures.length], [2, undefined, 2]);
    assert.match(mend.text, /Nothing holds the thumb/);
    const guides = started().map(({ argv }) => argv[argv.indexOf('--system-prompt-file') + 1]);
    assert.match(guides[1], /critic-post\.md$/);
    assert.deepEqual([idea().state, idea().said, idea().work], ['done', 'Büyüttüm', undefined]);
  }, { idea: POST, plan: [['^Draw this post', `${RUN('draw', 'gorsel1', FLAT('#ff0000'))}\n${RUN('draw', 'gorsel2', FLAT('#0000ff'))}\nSAY Çizdim`], ['^Look at this post', 'SAY 1. Picture 1: Nothing holds the thumb'],
    ['^Somebody who saw the post', `${RUN('draw', 'gorsel1', 'swap', '#ff0000', '#00ff00')}\nSAY Büyüttüm`], ['^The post was mended', 'SAY NOTHING']] }));

  // What is mended last can spoil a picture as well, and with pictures a third look costs little.
  test('that is mended a second time is looked at once more, and goes out whatever is found then', () => studio(async ({ make, told, sent }) => {
    assert.equal((await make()).length, 2);
    assert.deepEqual(steps(told), ['make', 'critic', 'mend', 'critic', 'mend', 'critic', 'mend', 'render', 'done']);
    const mends = sent().map((n) => n.text).filter((t) => /^Somebody who saw the post/.test(t));
    assert.deepEqual(mends.map((t) => /Nobody looks after you/.test(t)), [false, false, true]);
    // Later looks name only what is broken, or there would be no end to it.
    assert.deepEqual(sent().map((n) => n.text).filter((t) => /pictures stand above/.test(t)).map((t) => /at most three/.test(t)), [false, true, true]);
  }, { idea: POST, plan: [['^Draw this post', `${RUN('draw', 'gorsel1', FLAT('#ff0000'))}\n${RUN('draw', 'gorsel2', FLAT('#0000ff'))}\nSAY Çizdim`], ['^Look at this post', 'SAY 1. Picture 1: too small'],
    ['^Somebody who saw the post', 'SAY Düzelttim', true], ['^The post was mended', 'SAY 1. Picture 1: the word is covered', true]] }));

  test('with a picture that is missing does not go out', () => studio(async ({ make, told, sent }) => {
    assert.equal((await make()).length, 2);
    assert.deepEqual(steps(told), ['make', 'critic', 'mend', 'render', 'done']);
    assert.match(sent().map((n) => n.text).find((t) => /^Somebody who saw/.test(t)), /picture 2 of this post is not drawn yet/);
  }, { idea: POST, plan: [['^Draw this post', `${RUN('draw', 'gorsel1', FLAT('#ff0000'))}\nSAY Çizdim`], ['^Look at this post', 'SAY NOTHING'],
    ['^Somebody who saw the post', `${RUN('draw', 'gorsel2', FLAT('#0000ff'))}\nSAY Tamam`]] }));

  test('gets another number of pictures when the user wishes it, and touches no concept but its own', () => studio(async ({ dir, make, told, idea, results }) => {
    await changeStudio(dir, (s) => { Object.assign(s.ideas[0], { state: 'approved', wishes: ['Bir görsel yeter'] }); });
    await make();
    assert.deepEqual(steps(told), ['change', 'render', 'done']);
    assert.match(results().map((r) => r.content.at(-1).text).join('\n'), /not open here/);
    assert.deepEqual([idea().scenes.length, idea().asked, idea().files.map((x) => x.name)], [1, ['Bir görsel yeter'], ['Bitenler/Tohum/Tohum_01.png']]);
    assert.deepEqual([idea().title, readStudio(dir).ideas[1].title], ['Tohum', 'Film']);
  }, { idea: POST, more: [{ title: 'Film', line: 'x', seconds: 5 }], plan: [['^The user has seen the finished post',
    [['idea', 'set', 'f1', '{"scenes":[{"see":"tek"}]}'], ['idea', 'set', 'f1', '{"title":"Benim"}'], ['idea', 'set', 'f2', '{"title":"Benim"}'], ['draw', 'gorsel1', FLAT('#ff0000')]].map((c) => RUN(...c)).join('\n') + '\nSAY Tek kaldı']] }));
});
