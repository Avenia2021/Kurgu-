import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, clipStarts, duration, emptyState, fromJson, isContinuous, toJson } from '../src/timeline.mjs';

const F = 30;
const SOURCES = {
  cekim: { kind: 'video', audio: true, dur: 60 },
  sessiz: { kind: 'video', audio: false, dur: 20 },
  muzik: { kind: 'audio', audio: true, dur: 120 },
};
const ctx = {
  sourceIds: Object.keys(SOURCES),
  source: (id) => SOURCES[id] && { ...SOURCES[id], frames: (fps) => Math.round(SOURCES[id].dur * fps) },
  nonsilent: () => [[30, 90], [150, 240]],
  checkFont: (name) => { if (name === 'yok') throw new Error('unexpected'); },
};
const start = () => ({ ...emptyState(), canvas: { w: 1920, h: 1080, fps: F, fit: 'cover' } });
const run = (ops, state = start()) => applyOps(state, ops, ctx);
const clips = (s) => s.clips.map((c) => `${c.id}:${c.src}:${c.in / F}-${c.out / F}`);

test('add appends, inserts and reports where clips landed', () => {
  const r = run('add cekim 1-3 5-8; add sessiz 0-2 before c2; add cekim 10-11 at start');
  assert.deepEqual(clips(r.state), ['c4:cekim:10-11', 'c1:cekim:1-3', 'c3:sessiz:0-2', 'c2:cekim:5-8']);
  assert.equal(duration(r.state), 8 * F);
  assert.deepEqual(clipStarts(r.state), [0, 1, 3, 5].map((s) => s * F));
  assert.match(r.lines[0], /c1.*c2/);
  assert.deepEqual([...r.touched].sort(), ['c1', 'c2', 'c3', 'c4']);
});

test('add without a range takes the whole source, nonsilent takes the given spans', () => {
  assert.deepEqual(clips(run('add sessiz').state), ['c1:sessiz:0-20']);
  const r = run('add cekim nonsilent');
  assert.deepEqual(clips(r.state), ['c1:cekim:1-3', 'c2:cekim:5-8']);
  assert.match(r.lines[0], /2 clips.*5\.00s/);
});

// Reading in the first video gives the project its shape. After a photo was read in first, or the first
// step was taken back, there is none.
test('without a shape the timeline takes that of the first video', () => {
  const more = { ...SOURCES, dik: { kind: 'video', audio: true, dur: 9, w: 1080, h: 1920, fps: 23.976 }, kare: { kind: 'video', audio: true, dur: 9, w: 720, h: 720, fps: 25 }, foto: { kind: 'image', dur: 5, w: 800, h: 600 }, logo: { kind: 'video', dur: 9, w: 200, h: 200, fps: 25, sticker: true } };
  const there = { ...ctx, sourceIds: Object.keys(more), source: (id) => more[id] && { ...more[id], frames: (fps) => Math.round(more[id].dur * fps) } };
  const shape = (ops, state = emptyState()) => { const { state: { canvas: { w, h, fps }, clips: [c] } } = applyOps(state, ops, there); return [w, h, fps, c?.out]; };
  assert.deepEqual(shape('add dik 0-1; add kare 0-2'), [1080, 1920, 24, 24]);
  assert.deepEqual(shape('add foto 0-1; add dik 0-1'), [1080, 1920, 24, 24]);
  assert.deepEqual(shape('add foto 0-1'), [1920, 1080, 30, 30]);
  assert.deepEqual(shape('add logo 0-1'), [1920, 1080, 30, 30]);
  assert.deepEqual(shape('over dik 0-1 at=0 pos=topright size=20%'), [1920, 1080, 30, undefined]);
  assert.deepEqual(shape('canvas 640x360; add dik 0-1'), [640, 360, 30, 30]);
  assert.deepEqual(shape('add dik 0-1', start()), [1920, 1080, 30, 30]);
});

test('add validates the source and its length', () => {
  assert.throws(() => run('add yok 1-2'), /no source "yok" \(sources: cekim, sessiz, muzik\)/);
  assert.throws(() => run('add muzik 1-2'), /no picture.*music muzik/);
  assert.throws(() => run('add cekim 50-70'), /cekim is 60\.00s long/);
  assert.deepEqual(clips(run('add cekim 50-60.3').state), ['c1:cekim:50-60']);
});

test('after clear the names begin again, as whoever lays the film out anew counts them', () => {
  assert.deepEqual(run('clear').lines, ['cleared the timeline']);
  const { state, lines } = run("add cekim 1-3 5-8; text 'a' 0-1; clear; add cekim 0-1; text 'b' 0-1; vol c1 -3; settext t1 text='c'");
  assert.deepEqual(lines.map((l) => l.split(' from')[0])[2], 'cleared the timeline; names begin again at c1');
  assert.deepEqual([state.clips.map((c) => c.id), state.texts.map((t) => [t.id, t.text])], [['c1'], [['t1', 'c']]]);
  assert.deepEqual(state.seq, { c: 1, o: 0, t: 1, m: 0 });
});
test('rm removes clips and never reuses their ids', () => {
  const r = run('add cekim 1-3 5-8 10-12; rm c3 c1; add cekim 20-21');
  assert.deepEqual(clips(r.state), ['c2:cekim:5-8', 'c4:cekim:20-21']);
  assert.throws(() => run('add cekim 1-3; rm c9'), /no clip "c9" \(clips: c1\)/);
});

test('trim moves either edge, absolute or relative', () => {
  const s = run('add cekim 10-20').state;
  assert.deepEqual(clips(run('trim c1 in=12 out=18', s).state), ['c1:cekim:12-18']);
  assert.deepEqual(clips(run('trim c1 in+=1 out-=2', s).state), ['c1:cekim:11-18']);
  assert.deepEqual(clips(run('trim c1 in-=1 out+=2', s).state), ['c1:cekim:9-22']);
  assert.throws(() => run('trim c1 in=25', s), /in.*before.*out/);
  assert.throws(() => run('trim c1 out=99', s), /cekim is 60\.00s long/);
  assert.throws(() => run('trim c1 in-=11', s), /before the start/);
});

test('a clip that runs fast is never trimmed to nothing', () => {
  const s = run('add cekim 10-40 speed=16').state;
  for (const ops of ['trim c1 out=305f', 'trim c1 out-=29.9', 'trim c1 in=1199f']) {
    const [c] = run(ops, s).state.clips;
    assert.equal(c.out - c.in, 1, ops);
  }
});

test('a photo grows and shrinks at both ends; what lies on it stays where it was put', () => {
  const photos = { ...ctx, source: (id) => (id === 'foto' ? { kind: 'image', audio: false, frames: (fps) => 10 * fps } : ctx.source(id)) };
  const go = (ops, state = start()) => applyOps(state, ops, photos);
  const s = go("add foto 0-6; split 3; add sessiz 0-1; text 'a' 1-2; text 'b' 3.5-4.5; text 'c' 5-5.5").state;
  const shown = (ops) => { const r = go(ops, s); return [clips(r.state).slice(0, 2), r.state.texts.map((t) => `${t.text} ${t.start / F}-${t.end / F}`), duration(r.state) / F]; };
  assert.deepEqual(shown('trim c2 out-=0.5'), [['c1:foto:0-3', 'c2:foto:3-5.5'], ['a 1-2', 'b 3.5-4.5', 'c 5-5.5'], 6.5]);
  assert.deepEqual(shown('trim c2 out+=6'), [['c1:foto:0-3', 'c2:foto:1-10'], ['a 1-2', 'b 3.5-4.5', 'c 5-5.5'], 13]);
  assert.deepEqual(shown('trim c1 in-=2'), [['c1:foto:0-5', 'c2:foto:3-6'], ['a 3-4', 'b 5.5-6.5', 'c 7-7.5'], 9]);
  assert.deepEqual(shown('trim c1 in+=1.5'), [['c1:foto:1.5-3', 'c2:foto:3-6'], ['a 0-0.5', 'b 2-3', 'c 3.5-4'], 5.5]);
  assert.throws(() => go('trim c1 in-=8', s), /a photo is shown for 10\.00s at most, not 11\.00/);
  assert.throws(() => go('trim c1 out=12', s), /foto is 10\.00s long/);
});

test('split keeps the left id and leaves the picture continuous', () => {
  const r = run('add cekim 10-20; split 3 7');
  assert.deepEqual(clips(r.state), ['c1:cekim:10-13', 'c2:cekim:13-17', 'c3:cekim:17-20']);
  assert.ok(isContinuous(r.state.clips[0], r.state.clips[1]));
  assert.match(run('split 3', r.state).lines[0], /already a cut/);
  assert.throws(() => run('split 10', r.state), /timeline is 10\.00s long/);
});

test('cut reads all its ranges against the state before the statement', () => {
  const r = run('add cekim 0-10; cut 2-4 6-8');
  assert.deepEqual(clips(r.state), ['c1:cekim:0-2', 'c2:cekim:4-6', 'c3:cekim:8-10']);
  assert.deepEqual(clips(run('add cekim 0-10; cut 6-8 2-4 3-5').state), ['c1:cekim:0-2', 'c2:cekim:5-6', 'c3:cekim:8-10']);
  assert.deepEqual(clips(run('add cekim 0-5 10-15; cut 3-7').state), ['c1:cekim:0-3', 'c2:cekim:12-15']);
  assert.deepEqual(clips(run('add cekim 0-5; cut 3-end').state), ['c1:cekim:0-3']);
  assert.deepEqual(clips(run('add cekim 0-5; cut 0-end').state), []);
});

test('move reorders one or more clips', () => {
  const s = run('add cekim 0-1 1-2 2-3 3-4').state;
  const ids = (ops) => run(ops, s).state.clips.map((c) => c.id).join(' ');
  assert.equal(ids('move c4 start'), 'c4 c1 c2 c3');
  assert.equal(ids('move c1 end'), 'c2 c3 c4 c1');
  assert.equal(ids('move c4 c1 after c2'), 'c2 c4 c1 c3');
  assert.throws(() => run('move c1 before c1', s), /itself/);
});

test('level, mute and fit', () => {
  const s = run('add cekim 0-1 1-2; music muzik vol=-20').state;
  let r = run('vol all -6; vol m1 -12; mute c2; fit c1 contain; fit c2 cover x=0.5 y=-1', s).state;
  assert.deepEqual(r.clips.map(({ vol, mute, fit, x, y }) => ({ vol, mute, fit, x, y })), [
    { vol: -6, mute: undefined, fit: 'contain', x: undefined, y: undefined },
    { vol: -6, mute: true, fit: 'cover', x: 0.5, y: -1 },
  ]);
  assert.equal(r.music[0].vol, -12);
  r = run('vol c1 0; unmute all; fit c2 cover', r).state;
  assert.deepEqual(Object.keys(r.clips[0]).sort(), ['fit', 'id', 'in', 'out', 'src']);
  assert.deepEqual(Object.keys(r.clips[1]).sort(), ['fit', 'id', 'in', 'out', 'src', 'vol']);
});

test('texts are added, changed and removed', () => {
  const s = run(`add cekim 0-10; text 'Bir' 1-3 size=80; text 'İki' 4-end pos=top`).state;
  assert.deepEqual(s.texts, [
    { id: 't1', text: 'Bir', start: 30, end: 90, pos: 'bottom', size: 80 },
    { id: 't2', text: 'İki', start: 120, end: 300, pos: 'top' },
  ]);
  const r = run(`settext t1 text='Yeni' range=2-4 box=1 color=yellow; rmtext t2`, s).state;
  assert.deepEqual(r.texts, [{ id: 't1', text: 'Yeni', start: 60, end: 120, pos: 'bottom', size: 80, box: true, color: 'yellow' }]);
  assert.deepEqual(run('rmtext all', s).state.texts, []);
  assert.throws(() => run('settext t9 pos=top', s), /no text "t9" \(texts: t1 t2\)/);
});

test('texts follow the picture under them, background music stays', () => {
  const s = run(`add cekim 0-10 20-30; text 'A' 1-2; text 'B' 5-7; text 'C' 12-14; music muzik 0-60; music muzik 3-4 at=15`).state;
  const show = (st) => [...st.texts.map((t) => `${t.id}:${t.start / F}-${t.end / F}`), ...st.music.map((m) => `${m.id}@${m.at / F}`)];
  const cut = run('cut 3-5', s);
  assert.deepEqual(show(cut.state), ['t1:1-2', 't2:3-5', 't3:10-12', 'm1@0', 'm2@13']);
  assert.match(cut.lines.join('\n'), /t2 .*5\.00.*3\.00/);
  assert.deepEqual(show(run('cut 4.5-7.5', s).state), ['t1:1-2', 't3:9-11', 'm1@0', 'm2@12']);
  assert.match(run('cut 4.5-7.5', s).lines.join('\n'), /t2 removed/);
  assert.deepEqual(show(run('cut 6-8', s).state), ['t1:1-2', 't2:5-6', 't3:10-12', 'm1@0', 'm2@13']);
  assert.deepEqual(show(run('add sessiz 0-4 at start', s).state), ['t1:5-6', 't2:9-11', 't3:16-18', 'm1@0', 'm2@19']);
  assert.deepEqual(show(run('add sessiz 0-4 at end', s).state), show(s));
  assert.deepEqual(show(run('trim c1 in=2', s).state), ['t2:3-5', 't3:10-12', 'm1@0', 'm2@13']);
  assert.deepEqual(show(run('move c2 start', s).state), ['t1:11-12', 't2:15-17', 't3:2-4', 'm1@0', 'm2@5']);
  assert.deepEqual(show(run('rm c1', s).state), ['t3:2-4', 'm1@0', 'm2@5']);
});

test('what starts together with a clip still does after the clip gets a longer head', () => {
  const s = run(`add cekim 10-20 30-40; text 'A' 0-2.5; text 'B' 10-12; text 'C' 11-12; music muzik 0-3 at=10`).state;
  const show = (ops) => { const r = run(ops, s).state; return [...r.texts.map((t) => `${t.id}:${t.start / F}-${t.end / F}`), `m1@${r.music[0].at / F}`]; };
  assert.deepEqual(show('trim c1 in-=1'), ['t1:0-2.5', 't2:11-13', 't3:12-13', 'm1@11']);
  assert.deepEqual(show('trim c2 in-=1'), ['t1:0-2.5', 't2:10-12', 't3:12-13', 'm1@10']);
  assert.deepEqual(show('trim c1 in+=1'), ['t1:0-1.5', 't2:9-11', 't3:10-11', 'm1@9']);
});

test('several clips are trimmed by the same amount', () => {
  const s = run(`add cekim 10-12 20-22 30-32; text 'a' 4-5`).state;
  const r = run('trim c1..c3 out-=0.5', s);
  assert.deepEqual(clips(r.state), ['c1:cekim:10-11.5', 'c2:cekim:20-21.5', 'c3:cekim:30-31.5']);
  assert.deepEqual(r.state.texts.map((t) => [t.start / F, t.end / F]), [[3, 4]]);
  assert.match(r.lines[0], /^trimmed c1\.\.c3: the timeline 6\.00s -> 4\.50s$/);
  assert.deepEqual(clips(run('trim c1 c3 in+=0.5 out+=1', s).state), ['c1:cekim:10.5-13', 'c2:cekim:20-22', 'c3:cekim:30.5-33']);
  assert.throws(() => run('trim c1..c3 in=2', s), /in= and out= set one clip; for several use in\+=/);
  assert.throws(() => run('trim c1..c3 out-=3', s), /c1: in \(10\.00\) must be before out/);
});

test('added clips take their framing and level along', () => {
  const s = run('add cekim 0-1 2-3 x=0.6 vol=-3; add cekim nonsilent fit=contain y=0').state;
  assert.deepEqual(s.clips.map(({ fit, x, y, vol }) => ({ fit, x, y, vol })), [
    { fit: undefined, x: 0.6, y: undefined, vol: -3 }, { fit: undefined, x: 0.6, y: undefined, vol: -3 },
    { fit: 'contain', x: undefined, y: undefined, vol: undefined }, { fit: 'contain', x: undefined, y: undefined, vol: undefined },
  ]);
});

test('c2..c4 means everything from one clip to the other, in the order of the timeline', () => {
  const s = run(`add cekim 0-1 1-2 2-3 3-4 5-6; move c5 before c3; text 'a' 0-1; text 'b' 1-2; text 'c' 2-3; music muzik 0-3`).state;
  const ids = (r) => r.state.clips.map((c) => c.id).join(' ');
  assert.equal(ids(run('rm c2..c3', s)), 'c1 c4');
  assert.equal(ids(run('rm c3..c2 c4', s)), 'c1');
  assert.equal(ids(run('rm c2-c3', s)), 'c1 c4');
  assert.equal(ids(run('move c5..c4 start', s)), 'c5 c3 c4 c1 c2');
  assert.deepEqual(run('fit c1..c5 cover x=0.5', s).state.clips.map((c) => c.x), [0.5, 0.5, 0.5, undefined, undefined]);
  assert.deepEqual(run('vol c5..c4 m1 -6; mute c1..c2', s).state.clips.map((c) => [c.vol, c.mute]), [[undefined, true], [undefined, true], [-6, undefined], [-6, undefined], [-6, undefined]]);
  assert.deepEqual(run('rmtext t1..t2', s).state.texts.map((t) => t.id), ['t3']);
  assert.throws(() => run('rm c2..c9', s), /no clip "c9"/);
  assert.throws(() => run('move c1..c3 after c5', s), /itself/);
});

test('trimming to a different stretch of the source keeps later texts in place', () => {
  const s = run(`add cekim 20-30 40-50; text 'A' 12-14`).state;
  const at = (ops) => { const t = run(ops, s).state; return [duration(t) / F, t.texts[0].start / F]; };
  assert.deepEqual(at('trim c1 in=2 out=5'), [13, 5]);
  assert.deepEqual(at('trim c1 in=50 out=56'), [16, 8]);
  assert.deepEqual(at('trim c1 in=15 out=25'), [20, 12]);
  assert.deepEqual(at('trim c1 in=25 out=36'), [21, 13]);
});

test('music needs sound and remembers its options', () => {
  const s = run('add cekim 0-10; music muzik 5-20 at=2 vol=-18 fade=3').state;
  assert.deepEqual(s.music, [{ id: 'm1', src: 'muzik', in: 150, out: 600, at: 60, vol: -18, fade: 3 }]);
  assert.throws(() => run('music sessiz'), /"sessiz" has no sound/);
  assert.equal(run('duck m1 12', s).state.music[0].duck, 12);
  assert.match(run('duck m1 12', s).lines[0], /^m1 steps back by 12 dB while the clips speak$/);
  const t = run('music muzik duck=9', s).state;
  assert.deepEqual(run('duck all 0', t).state.music.map((m) => m.duck), [undefined, undefined]);
  assert.match(run('duck all 0', t).lines[0], /^all keeps its level while the clips speak$/);
  assert.throws(() => run('duck c1 9', s), /c1 is a clip, not music/);
  const u = run('setmusic m1 0-4 at=1 vol=0 fade=0 fadein=2 duck=6', s);
  assert.deepEqual(u.state.music, [{ id: 'm1', src: 'muzik', in: 0, out: 120, at: 30, duck: 6, fade: 0, fadein: 2 }]);
  assert.match(u.lines[0], /^m1 muzik 0\.00-4\.00 at 1\.00$/);
  assert.deepEqual(run('setmusic m1 vol=-3', s).state.music, [{ ...s.music[0], vol: -3 }], 'the rest stays');
  assert.throws(() => run('setmusic m7 vol=-3', s), /no music "m7"/);
  assert.deepEqual(run('rmmusic m1', s).state.music, []);
});

test('a new frame rate leaves titles and later music on their clips', () => {
  // Clips of odd lengths, each with a title that lasts as long as the clip and one in its middle.
  const add = Array.from({ length: 40 }, (_, i) => `${(i % 20) / 2 + 0.0333 * (i % 7)}+${(0.4 + 0.0333 * (i % 11)).toFixed(4)}`);
  let s = run(`add cekim ${add.join(' ')}`).state;
  const at = clipStarts(s);
  s = { ...s, seq: { ...s.seq, t: 80 }, texts: s.clips.flatMap((c, i) => [[at[i], at[i] + c.out - c.in], [at[i] + 5, at[i] + 10]].map(([start, end], k) => ({ id: `t${2 * i + k + 1}`, text: 'x', pos: 'bottom', start, end }))) };
  s = run(`music muzik 0-1 at=${at[30] / 30}`, s).state;
  for (const fps of [25, 24, 60]) {
    const r = run(`canvas fps=${fps}`, s).state;
    const now = clipStarts(r);
    r.clips.forEach((c, i) => {
      const [whole, part] = [r.texts[2 * i], r.texts[2 * i + 1]];
      assert.deepEqual([whole.start, whole.end], [now[i], now[i] + c.out - c.in], `${fps}: clip ${i + 1}`);
      assert.ok(Math.abs(part.start - now[i] - (5 * fps) / 30) <= 0.5, `${fps}: ${part.start - now[i]}`);
    });
    assert.equal(r.music[0].at, now[30]);
  }
});

test('framing: a mode starts afresh, single options change only themselves', () => {
  const c1 = (ops) => { const { fit, x, y, zoom } = run(`add cekim 0-2; ${ops}`).state.clips[0]; return { fit, x, y, zoom }; };
  assert.deepEqual(c1('fit c1 contain; fit c1 zoom=1.3'), { fit: 'contain', x: undefined, y: undefined, zoom: 1.3 });
  assert.deepEqual(c1('fit c1 cover x=0.5 zoom=1.2; fit c1 x=70%'), { fit: 'cover', x: '70%', y: undefined, zoom: 1.2 });
  assert.deepEqual(c1('fit c1 cover x=0.5 zoom=1.2; fit c1 cover'), { fit: 'cover', x: undefined, y: undefined, zoom: undefined });
  assert.deepEqual(c1('fit c1 cover x=0.5 zoom=1.2; fit c1 zoom=1'), { fit: 'cover', x: 0.5, y: undefined, zoom: undefined });
  assert.equal(run('add cekim 0-2 zoom=1.4').state.clips[0].zoom, 1.4);
  const r = run('add cekim 0-2; fit c1 blur zoom=1.25');
  assert.match(r.lines[1], /^fit c1 blur zoom=1\.25$/);
  const json = JSON.parse(JSON.stringify(toJson(r.state)));
  assert.deepEqual(fromJson(json, SOURCES).clips, r.state.clips);
  for (const zoom of [0.5, 9, 'x']) assert.throws(() => fromJson({ ...json, clips: [{ ...json.clips[0], zoom }] }, SOURCES), /clip c1: zoom must be between 1 and 5/);
});

test('canvas changes keep times in seconds', () => {
  const s = run(`add cekim 1-3 5-8; text 'A' 1-2; music muzik 0-10 at=1`).state;
  const r = run('canvas 1080x1920 fps=25 fit=contain', s).state;
  assert.deepEqual(r.canvas, { w: 1080, h: 1920, fps: 25, fit: 'contain' });
  assert.deepEqual(r.clips.map((c) => [c.in, c.out]), [[25, 75], [125, 200]]);
  assert.deepEqual([r.texts[0].start, r.texts[0].end, r.music[0].at], [25, 50, 25]);
});

test('one bad operation leaves everything untouched', () => {
  const s = run('add cekim 0-10').state;
  const before = JSON.stringify(s);
  assert.throws(() => run('cut 2-4; vol c1 -3; rm c7', s), /op 3 "rm c7"/);
  assert.equal(JSON.stringify(s), before);
});

test('clear empties the timeline but not the canvas', () => {
  const r = run(`add cekim 0-10; text 'A' 1-2; music muzik; clear; add cekim 0-1`).state;
  assert.deepEqual([clips(r), r.texts, r.music, r.canvas.w], [['c1:cekim:0-1'], [], [], 1920]);
});

test('a project without a canvas gets the default one', () => {
  assert.deepEqual(applyOps(emptyState(), 'add cekim 0-1', ctx).state.canvas, { w: 1920, h: 1080, fps: 30, fit: 'cover' });
});

test('json round trip keeps the state; bad files are explained', () => {
  const s = run(`add cekim 0.2333-10; text 'A' 1-2; music muzik 0-10 at=1 vol=-3`).state;
  const json = JSON.parse(JSON.stringify(toJson(s)));
  assert.equal(json.clips[0].in, 0.2333);
  assert.deepEqual(fromJson(json, SOURCES), s);
  const bad = (edit, re) => { const j = structuredClone(json); edit(j); assert.throws(() => fromJson(j, SOURCES), re); };
  bad((j) => { j.clips[0].in = 20; }, /clip c1: "in" must be before "out"/);
  bad((j) => { j.clips[0].src = 'yok'; }, /clip c1: no source "yok"/);
  bad((j) => { j.clips.push({ ...j.clips[0] }); }, /clip c1: duplicate id/);
  bad((j) => { j.clips[0].out = 'on'; }, /clip c1: "out" must be a number/);
  bad((j) => { j.canvas.fps = 29.97; }, /canvas: fps/);
  bad((j) => { j.clips = {}; }, /"clips" must be a list/);
  bad((j) => { j.clips[0].src = 'muzik'; }, /clip c1: "muzik" has no picture/);
  bad((j) => { j.music[0].src = 'sessiz'; }, /music m1: "sessiz" has no sound/);
  bad((j) => { j.music[0].duck = 'çok'; }, /music m1: "duck" must be a number of dB from 0 to 40/);
  bad((j) => { j.clips[0].x = '140%'; }, /clip c1: x must be between -1 and 1, or a percentage/);
  bad((j) => { j.clips[0].y = 2; }, /clip c1: y must be between -1 and 1, or a percentage/);
  // A source replaced by a shorter file must not lock the project; rendering names the clip instead.
  const past = structuredClone(json); past.clips[0].in = 70; past.clips[0].out = 72;
  assert.equal(fromJson(past, SOURCES).clips[0].in, 70 * F);
  const j = structuredClone(json); j.clips[0].id = 'c9';
  assert.equal(fromJson(j, SOURCES).seq.c, 9);
  const text = (set) => () => fromJson({ ...json, texts: [{ id: 't1', text: 'x', start: 0, end: 1, ...set }] }, SOURCES);
  for (const size of ['96px', 0, -4, null, NaN]) assert.throws(text({ size }), /kurgu\.json: text t1: .*size/);
  assert.throws(text({ color: 'gökkuşağı' }), /text t1: bad color/);
  assert.equal(text({ size: '96' })().texts[0].size, 96);
});

// kurgu tells an edit by hand from its own work by the text of the file, so what it wrote has to read
// back as the very same text, whatever was done before and in whatever order.
test('what is written reads back as the same text', () => {
  const sources = { ...SOURCES, cekim: { ...SOURCES.cekim, w: 1920, h: 1080 }, sessiz: { ...SOURCES.sessiz, w: 1280, h: 720 }, gol: { kind: 'image', audio: false, dur: 10, w: 4000, h: 3000 }, ev: { kind: 'image', audio: false, dur: 10, w: 3000, h: 3000 } };
  const all = {
    ...ctx, sourceIds: Object.keys(sources), source: (id) => sources[id] && { ...sources[id], frames: (fps) => Math.round(sources[id].dur * fps) }, checkLook() {},
    pixels: () => Array.from({ length: 200 }, (_, i) => [0.3 + i / 900, 0.25 + i / 800, 0.2 + i / 900]), spot: () => [0.5, 0.45, 0.4], follow: () => ({ path: [[1, 10, 50, 1], [2, 30, 50, 1.2]], lost: [] }), followOn: (clip, { path }, [from, to]) => ({ path: [...(from < path[0][0] ? [[Math.max(0, from), 5, 50, 1]] : []), ...path, ...(to > path.at(-1)[0] ? [[Math.round(to * 1000) / 1000, 40, 50, 1.1]] : [])], lost: [] }),
  };
  const DOINGS = `
    add cekim 1-3 5-8 | add sessiz 0-2 before c1 | add gol 0-2 fit=blur | add cekim nonsilent | add ev 0-3 zoom=1..1.2 | rm c1 | rm c2 | trim c1 in+=0.4 | trim c2 out-=0.5 | split 1 2.5 | cut 0.5-1 | move c2 end
    speed c1 2 | speed c2 0.5 | speed all *1.1 | speed c1 1 | vol c1 -6 | vol all 3 | vol c1 0 | denoise c1 | denoise c1 off | mute c1 c2 | unmute c1
    fit c1 zoom=1.2 | fit c2 contain | fit c2 zoom=1..1.3 x=20% y=80% | fit c1 turn=90 flip=h straighten=3 crop=10%,10%,80%,80% | fit c1 turn=0 crop=off | fit all cover zoom=1
    color c1 light=10 | color c2 blue.light=-20 look=film:50 curve=25:20,75:82 | color c1 shadowtint=teal:20 grain=10 | color c2 same=c1 | color c1 off | color all warmth=5 | color c1 light=0 | color all auto | color c1 grey=40%,30%
    area c1 25%,50% 10%,20% blur=60 | area c1 50%,50% 20%,20% box outside soft=0 light=-30 | area c1#1 pixels=40 blur=0 | area c1#1 30%,30% | area c2 20%,50% 10%,20% follow blur=50 | area c1#1 soft=30 | area c1 off
    over sessiz 0-2 at=1 | over gol at=0 pos=topright size=12% opacity=80% | over cekim 3-5 at=2 zoom=1.1 fade=0.3 | setover o1 at=0.5 | setover o2 size=20% | color o1 light=5 | rmover o1
    text 'Merhaba' 0-1 pos=top size=90 color=yellow fade=0.3 | text "İki\\nsatır" 1-2 | settext t1 range=0.5-2 text='Selam' | settext t1 pos=center fade=0 | rmtext t1
    music muzik | music muzik 10-20 at=1 duck=12 vol=-6 fade=2 | setmusic m1 at=2 | setmusic m1 duck=6 fadein=1 | vol m1 -3 | rmmusic m1
    fade all 0.5 | fade c2 0.4 wipeleft | fade start 0.5 | fade end 1 white | fade all 0 | fade start 0
    photo gol turn=90 light=10 | photo gol frame=5:white look=bw | photo ev same=gol | photo gol light=0 | area gol 50%,50% 20%,20% light=20 | area gol#1 light=30 soft=5 | photo gol off | photo all auto
    canvas 1080x1920 | canvas 1920x1080 fps=25 | canvas 1920x1080 fps=30 | canvas 1280x720 fit=blur`.split(/[|\n]/).map((x) => x.trim()).filter(Boolean);
  const done = new Set();
  const why = new Map();
  let seed = 7;
  const next = () => { seed = (seed * 48271) % 2147483647; return seed; };
  for (let turn = 0; turn < 40; turn++) {
    let state = { ...emptyState(), canvas: { w: 1920, h: 1080, fps: 30, fit: 'cover' } };
    const way = [];
    for (let i = 0; i < 40; i++) {
      const ops = DOINGS[next() % DOINGS.length];
      try { ({ state } = applyOps(state, ops, all)); } catch (e) { if (e.constructor.name !== 'UserError') throw e; why.set(ops, e.message); continue; }
      way.push(ops);
      done.add(ops);
      const text = JSON.stringify(toJson(state));
      assert.equal(JSON.stringify(toJson(fromJson(JSON.parse(text), sources))), text, way.join('; '));
    }
  }
  assert.deepEqual(DOINGS.filter((d) => !done.has(d)).map((d) => `${d}: ${why.get(d)}`), []);
});
