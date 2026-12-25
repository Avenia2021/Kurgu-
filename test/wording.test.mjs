// Clips by what is said in them, another picture in the place of one, the settings of one for others, and notes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, duration, emptyState, fromJson, toJson } from '../src/timeline.mjs';
import { passages } from '../src/words.mjs';

const F = 30;
const SOURCES = {
  cekim: { kind: 'video', audio: true, dur: 60, w: 1920, h: 1080, fps: 30 },
  drone: { kind: 'video', audio: false, dur: 6, w: 1920, h: 1080, fps: 30 },
  foto: { kind: 'image', dur: 5, w: 1600, h: 1200 },
  muzik: { kind: 'audio', audio: true, dur: 120 },
  logo: { kind: 'image', dur: 5, w: 800, h: 800, alpha: true },
  kisa: { kind: 'video', audio: true, dur: 8, w: 1920, h: 1080, fps: 30 },
};
const line = (from, text) => text.split(' ').map((w, i) => ({ a: from + i * 0.5, b: from + i * 0.5 + 0.4, text: w }));
const WORDS = [...line(1, 'Merhaba, ben Ayşe.'), ...line(4, 'İlk parça bu.'), ...line(8, "Bunu yarın Ankara'ya gönderiyoruz."), ...line(20, 'İlk parça hazır. Teşekkürler!')];
const ctx = {
  sourceIds: Object.keys(SOURCES),
  source: (id) => SOURCES[id] && { ...SOURCES[id], frames: (fps) => Math.round(SOURCES[id].dur * fps) },
  wordsIn: (id) => (id === 'cekim' ? WORDS : id === 'kisa' ? line(6.64, 'hepinize çok teşekkürler') : null),
  // The first clip plays the recording as it is.
  said: (s) => s.clips.flatMap((c) => WORDS.filter((w) => w.a * F >= c.in && w.b * F <= c.out).map((w) => ({ ...w, a: w.a * F - c.in, b: w.b * F - c.in, id: c.id }))),
};
const start = () => ({ ...emptyState(), canvas: { w: 1920, h: 1080, fps: F, fit: 'cover' } });
const run = (ops, state = start()) => applyOps(state, ops, ctx);
const spans = (s) => s.clips.map((c) => `${c.src} ${(c.in / F).toFixed(2)}-${(c.out / F).toFixed(2)}`);

test('a passage is found by its words, or by how it begins and ends', () => {
  const at = (text) => passages(WORDS, text).map(([i, j]) => WORDS.slice(i, j + 1).map((w) => w.text).join(' '));
  assert.deepEqual(at('ben ayşe'), ['ben Ayşe.']);
  assert.deepEqual(at('ilk parça'), ['İlk parça', 'İlk parça']);
  assert.deepEqual(at('ilk parça ... gönderiyoruz'), ["İlk parça bu. Bunu yarın Ankara'ya gönderiyoruz."]);
  assert.deepEqual(at('Bunu …'), ["Bunu yarın Ankara'ya gönderiyoruz."], 'to the end of the sentence');
  assert.deepEqual(at('... hazır'), ['İlk parça hazır.'], 'from its beginning');
  assert.deepEqual(at('hiç yok'), []);
  assert.deepEqual(at('gönderiyoruz ... merhaba'), [], 'what comes before does not end it');
});

test('add takes what is said, with a little air around it', () => {
  const r = run("add cekim saying='bunu ... gönderiyoruz'");
  assert.deepEqual(spans(r.state), ['cekim 7.87-10.17']);
  assert.match(r.lines[0], /added c1 from cekim at 0\.00: "Bunu yarın Ankara'ya gönderiyoruz\."/);
  // It never reaches into the word before or after it.
  assert.deepEqual(spans(run("add cekim saying='yarın'").state), ['cekim 8.47-8.97']);
  // More than once: the first is taken, and which= names another one, all takes every one.
  const twice = run("add cekim saying='ilk parça'");
  assert.equal(twice.state.clips.length, 1);
  assert.match(twice.lines[0], /said 2 times: 1 at 4\.00, 2 at 20\.00; this is the first, which=2 takes the other/);
  assert.match(spans(run("add cekim saying='ilk parça' which=2").state)[0], /^cekim 19\./);
  assert.equal(run("add cekim saying='ilk parça' which=all").state.clips.length, 2);
  assert.match(spans(run("add cekim 10-30 saying='ilk parça' speed=2 vol=-3").state)[0], /^cekim|^cekim 9/);
  assert.deepEqual([run("add cekim 10-30 saying='ilk parça' vol=-3").state.clips[0].vol, run("add cekim saying='yarın' pad=0").state.clips[0].in], [-3, 8.5 * F]);
});

test('a range says where to look, and not which words lie beside it', () => {
  // Yarın is said from 8.50 on, and the word before it ends at 8.40; the one after it begins at 9.00.
  const [c] = run("add cekim 8.45-8.95 saying='yarın' pad=1").state.clips;
  assert.ok(c.in >= 8.4 * F && c.out <= 9 * F, `${c.in / F}-${c.out / F}`);
  const [a, b] = run("add cekim 0-12; cut 8.45-8.95 saying='yarın' pad=1").state.clips;
  assert.ok(a.out >= 8.4 * F && b.in <= 9 * F, `${a.out / F} ${b.in / F}`);
  assert.throws(() => run("add cekim 0-3 saying='ilk parça'"), /nobody says that/);
});

test('the last word is found, though it is written down as ending a little after the file', () => {
  assert.deepEqual(spans(run("add kisa saying='çok teşekkürler'").state), ['kisa 7.10-8.00']);
});

test('what is not said says so, and tells what comes near', () => {
  assert.throws(() => run("add cekim saying='bunu yarın İzmir\\'e gönderiyoruz'"), /nobody says that in cekim; the nearest is at 8\.00: "Bunu yarın Ankara'ya gönderiyoruz\."/);
  assert.throws(() => run("add cekim saying='bambaşka sözler burada'"), /nobody says that in cekim; kurgu words cekim prints what is said/);
  assert.throws(() => run("add drone saying='merhaba'"), /drone has no sound, so nothing is said in it/);
  assert.throws(() => applyOps(start(), "add cekim saying='merhaba'", { ...ctx, wordsIn: () => null }), /the words of cekim are not written down; kurgu listen cekim/);
  assert.throws(() => run("add cekim saying='ilk parça' which=5"), /it is said only 2 times/);
  assert.throws(() => run("add cekim saying=''"), /saying needs the words/);
  assert.throws(() => run('add cekim which=2'), /which= and pad= belong to saying=/);
});

test('cut takes out what is said on the timeline', () => {
  const r = run("add cekim 0-12; cut saying='bunu ... gönderiyoruz'");
  assert.equal(duration(r.state), Math.round((12 - 2.3) * F));
  // Said twice: nothing is cut before it is clear which one.
  assert.throws(() => run("add cekim 0-30; cut saying='ilk parça'"), /said 2 times: 1 at 4\.00, 2 at 20\.00; say which one: which=1, or which=all/);
  assert.equal(run("add cekim 0-30; cut saying='ilk parça' which=all").state.clips.length, 3);
  assert.throws(() => run("add cekim 0-30; cut saying='hiç yok bu'"), /nobody says that on the timeline/);
});

test('replace shows something else, as long as before, and what lies over it stays', () => {
  const base = run("add cekim 0-3 13-16 26-29; text 'Bak' 3.5-5; fade c2 0.5; fit c2 zoom=1.4 x=60%; color c2 light=20; mute c2; over foto 4-5 pos=topright size=20%").state;
  const r = run('replace c2 drone 1.5', base);
  assert.deepEqual(spans(r.state), ['cekim 0.00-3.00', 'drone 1.50-4.50', 'cekim 26.00-29.00']);
  const c = r.state.clips[1];
  assert.deepEqual([c.id, c.fade, c.mute, c.zoom, c.x, c.light], ['c2', 0.5, true, undefined, undefined, undefined]);
  assert.deepEqual([r.state.texts, r.state.overs], [base.texts, base.overs]);
  // How loud it is belongs to the place, what was done to the voice to the recording.
  const loud = run('vol c2 -6; denoise c2 10; eq c2 bass=3; replace c2 cekim 30', base);
  assert.deepEqual([loud.state.clips[1].vol, loud.state.clips[1].denoise, loud.state.clips[1].eq], [-6, undefined, undefined]);
  // Whatever its speed: it stays as long as it is, or it is not done.
  for (const speed of [0.1, 0.5, 1, 1.5]) for (const more of [-2, -1, 0, 1, 2, 9]) {
    const long = Math.floor((6 * F) / speed) + more;
    const s = run(`add cekim 0-${long}f; ${long > 60 * F ? '' : ''}note 0.5 'x'`.replace(/0-(\d+)f/, (m, n) => (n > 60 * F ? '0-60' : m))).state;
    const before = duration(s);
    let after = before;
    try { after = duration(run(`replace c1 drone speed=${speed}`, s).state); } catch (e) { assert.match(e.message, /drone is 6\.00s long/); }
    assert.equal(after, before, `${speed} ${more}`);
  }
  assert.match(r.lines[0], /c2 shows drone 1\.50-4\.50 instead of cekim 13\.00-16\.00/);
  assert.match(r.lines[0], /light=20 x=60% zoom=1\.4 belonged to that picture and went with it/);
  // Not enough left there: it begins earlier. Not enough at all: nothing is done.
  assert.deepEqual(spans(run('replace c2 drone 5', base).state)[1], 'drone 3.00-6.00');
  assert.match(run('replace c2 drone 5', base).lines[0], /from 3\.00 on, as drone ends at 6\.00/);
  assert.throws(() => run('add cekim 0-9; replace c1 drone'), /drone is 6\.00s long and c1 shows 9\.00s; trim c1 first, or play it slower, speed=0\.66/);
  assert.deepEqual(spans(run('add cekim 0-9; replace c1 drone speed=0.66').state)[0].split(' ')[0], 'drone');
  assert.equal(duration(run('add cekim 0-9; replace c1 drone speed=0.66').state), 9 * F);
  assert.deepEqual(spans(run('replace c2 foto fit=blur', base).state)[1], 'foto 0.00-3.00');
  assert.throws(() => run('replace c2 muzik', base), /no picture/);
  assert.throws(() => run('replace c2 drone 1-3', base), /stays as long as it is; say only where it begins: replace c2 drone 1/);
  assert.throws(() => run('replace c2', base), /usage: replace/);
});

test('same gives others the settings of one, all or some of them', () => {
  const base = run('add cekim 0-3 3-6 6-9; fit c1 zoom=1.4 x=60%; color c1 light=20; vol c1 -4; denoise c1 10; speed c1 2; color c2 contrast=30').state;
  const r = run('same c2 c3 as=c1', base);
  for (const c of r.state.clips.slice(1)) assert.deepEqual([c.zoom, c.x, c.light, c.contrast, c.vol, c.denoise, c.speed], [1.4, '60%', 20, undefined, -4, 10, undefined]);
  assert.match(r.lines[0], /c2 c3 same as c1: .*light=20/);
  const some = run('same all as=c1 only=color', base).state.clips;
  assert.deepEqual([some[1].light, some[1].zoom, some[1].vol], [20, undefined, undefined]);
  assert.deepEqual(run('same c2 as=c1 only=sound,frame', base).state.clips[1].light, undefined);
  assert.throws(() => run('same c2 as=c1 only=speed', base), /only= takes color, frame, sound/);
  // Coming close for a moment is a way through the frame, too; it would hide the place that was given.
  const close = run('punch 6.5-7.5 60%,30% 2; same c3 as=c1', base);
  assert.deepEqual([close.state.clips[2].path, close.state.clips[2].zoom], [undefined, 1.4]);
  assert.match(close.lines.at(-1), /c3 has no way of its own any more \(punch, follow\)/);
  assert.ok(run('punch 6.5-7.5 60%,30% 2; same c3 as=c1 only=color', base).state.clips[2].path);
  assert.throws(() => run('same c1 as=c1', base), /like itself/);
  assert.throws(() => run('same c2', base), /usage: same/);
});

test('same works for titles and for pictures over the clips, each among themselves', () => {
  const base = run("add cekim 0-9; text 'Bir' 0-2 size=90 color=gold in=pop pos=top; text 'İki' 3-5 color=red box=1; over foto 0-2 pos=topright size=30% round=20; over drone 3-5 at=0 pos=left size=10%").state;
  const r = run('same t2 as=t1; same o2 as=o1', base);
  assert.deepEqual([r.state.texts[1].size, r.state.texts[1].color, r.state.texts[1].enter, r.state.texts[1].box, r.state.texts[1].pos, r.state.texts[1].text], [90, 'gold', 'pop', undefined, 'top', 'İki']);
  assert.deepEqual([r.state.overs[1].size, r.state.overs[1].round, r.state.overs[1].pos, r.state.overs[1].src], [30, 20, 'topright', 'drone']);
  assert.throws(() => run('same t2 as=o1', base), /t2 is a text, not an overlay/);
  // A logo does not cover what is under it, even where the other one does.
  const logo = run('over logo 0-3 at=0 pos=topright size=30%; over drone 0-2 at=4; same o3 as=o4', base).state.overs.find((o) => o.src === 'logo');
  assert.deepEqual([logo.pos, logo.size], ['center', 100]);
});

test('a note stays with the moment it is about, and is gone when it is taken off', () => {
  let s = run("add cekim 0-3 3-6 6-9; note 4 'burası uzun'; note c3 'müzik burada girsin'").state;
  const notes = (x) => x.notes.map((n) => `${n.id} ${n.start / F} ${n.text}`);
  assert.deepEqual(notes(s), ['n1 4 burası uzun', 'n2 6 müzik burada girsin']);
  s = run('rm c1', s).state;
  assert.deepEqual(notes(s), ['n1 1 burası uzun', 'n2 3 müzik burada girsin']);
  s = run('add cekim 20-22 at start; speed c2 2', s).state;
  assert.deepEqual(notes(s), ['n1 2.5 burası uzun', 'n2 3.5 müzik burada girsin']);
  // What it is about was cut: it stays where that was.
  assert.deepEqual(notes(run('rm c2', s).state), ['n1 2 burası uzun', 'n2 2 müzik burada girsin']);
  assert.deepEqual(notes(fromJson(toJson(s), { ...SOURCES })), notes(s));
  assert.deepEqual(notes(run('canvas 1080x1920 fps=60', s).state).map((n) => n.split(' ')[1]), ['5', '7']);
  assert.deepEqual(notes(run('rmnote n1', s).state), ['n2 3.5 müzik burada girsin']);
  assert.equal(run('rmnote all', s).state.notes, undefined);
  assert.throws(() => run('rmnote n9', s), /no note "n9" \(notes: n1 n2\)/);
  assert.throws(() => run('note 4', s), /usage: note/);
  assert.throws(() => run("note 40 'x'", s), /the timeline is 6\.50s long/);
  assert.throws(() => fromJson({ ...toJson(s), notes: [{ id: 'n1', at: -1, text: 'x' }] }, SOURCES), /note n1/);
});
