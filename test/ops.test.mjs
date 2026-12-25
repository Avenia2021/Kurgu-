import test from 'node:test';
import assert from 'node:assert/strict';
import { parseOps } from '../src/ops.mjs';

const one = (s) => { const r = parseOps(s); assert.equal(r.length, 1); const { raw, ...rest } = r[0]; return rest; };

test('add with ranges and placement', () => {
  assert.deepEqual(one('add cekim 1-3 5+2'), { op: 'add', src: 'cekim', ranges: ['1-3', '5+2'], set: {}, place: { where: 'end' } });
  assert.deepEqual(one('keep cekim 1-3 before c2'), { op: 'add', src: 'cekim', ranges: ['1-3'], set: {}, place: { where: 'before', clip: 'c2' } });
  assert.deepEqual(one('add cekim 1-3 after c2'), { op: 'add', src: 'cekim', ranges: ['1-3'], set: {}, place: { where: 'after', clip: 'c2' } });
  assert.deepEqual(one('add cekim 1-3 at start'), { op: 'add', src: 'cekim', ranges: ['1-3'], set: {}, place: { where: 'start' } });
  assert.deepEqual(one('add cekim'), { op: 'add', src: 'cekim', ranges: [], set: {}, place: { where: 'end' } });
});

test('add nonsilent with options', () => {
  assert.deepEqual(one('add cekim nonsilent pad=0.15 min=0.5 db=-38 range=10-60'),
    { op: 'add', src: 'cekim', nonsilent: { pad: 0.15, min: 0.5, db: -38, range: '10-60' }, set: {}, place: { where: 'end' } });
  assert.deepEqual(one('add cekim nonsilent'), { op: 'add', src: 'cekim', nonsilent: {}, set: {}, place: { where: 'end' } });
});

test('an option that an operation does not know is never swallowed', () => {
  for (const text of ['vol m1 -20 fade=2', 'rm c1 x=1', 'move c1 start x=1', 'mute c1 vol=3', 'split 4 pos=top', 'cut 1-2 pad=1', 'rmtext t1 x=1', 'rmmusic m1 fade=1', 'clear x=1']) {
    assert.throws(() => parseOps(text), /unknown option|takes no arguments/, text);
  }
});

test('added clips can get their framing and level at once', () => {
  assert.deepEqual(one('add cekim 1-3 5-6 fit=contain y=-1 vol=-3 before c2'),
    { op: 'add', src: 'cekim', ranges: ['1-3', '5-6'], set: { fit: 'contain', y: -1, vol: -3 }, place: { where: 'before', clip: 'c2' } });
  assert.deepEqual(one('add cekim nonsilent range=0-24 x=0.6 pad=0.05'),
    { op: 'add', src: 'cekim', nonsilent: { range: '0-24', pad: 0.05 }, set: { x: 0.6 }, place: { where: 'end' } });
  const wanted = { op: 'add', src: 'cekim', ranges: ['2-4'], set: { x: 0.6, vol: -3 }, place: { where: 'before', clip: 'c1' } };
  for (const text of ['add cekim 2-4 before c1 x=0.6 vol=-3', 'add cekim 2-4 x=0.6 before c1 vol=-3', 'add cekim x=0.6 vol=-3 2-4 before c1']) assert.deepEqual(one(text), wanted, text);
  assert.deepEqual(one('add cekim 2-4 at start x=0.6 vol=-3').place, { where: 'start' });
  assert.throws(() => parseOps('add cekim 1-2 x=2'), /x must be between -1 and 1/);
  assert.throws(() => parseOps('add cekim 1-2 pad=1'), /unknown option "pad".*nonsilent/);
});

test('clip operations', () => {
  assert.deepEqual(one('rm c1 c2'), { op: 'rm', ids: ['c1', 'c2'] });
  assert.deepEqual(one('trim c1 in=12.4 out-=0.2'), { op: 'trim', ids: ['c1'], in: { how: '=', t: '12.4' }, out: { how: '-=', t: '0.2' } });
  assert.deepEqual(one('trim c1..c4 c9 out-=0.05'), { op: 'trim', ids: ['c1..c4', 'c9'], out: { how: '-=', t: '0.05' } });
  assert.deepEqual(one('split 4 7.5'), { op: 'split', times: ['4', '7.5'] });
  assert.deepEqual(one('cut 2-4 6-8'), { op: 'cut', ranges: ['2-4', '6-8'] });
  assert.deepEqual(one('move c3 before c1'), { op: 'move', ids: ['c3'], place: { where: 'before', clip: 'c1' } });
  assert.deepEqual(one('move c3 start'), { op: 'move', ids: ['c3'], place: { where: 'start' } });
  assert.deepEqual(one('move c3 c4 at end'), { op: 'move', ids: ['c3', 'c4'], place: { where: 'end' } });
  assert.deepEqual(one('vol c1 -6'), { op: 'vol', ids: ['c1'], db: -6 });
  assert.deepEqual(one('vol all +3dB'), { op: 'vol', ids: ['all'], db: 3 });
  assert.deepEqual(one('mute c1 m1'), { op: 'mute', ids: ['c1', 'm1'] });
  assert.deepEqual(one('unmute all'), { op: 'unmute', ids: ['all'] });
  assert.deepEqual(one('fit all cover x=-0.5'), { op: 'fit', ids: ['all'], fit: 'cover', x: -0.5 });
  assert.deepEqual(one('clear'), { op: 'clear' });
});

test('text, music and canvas', () => {
  assert.deepEqual(one(`text "Merhaba dünya" 0.5-2.5 pos=top size=96 color=#ffcc00 font=impact box=1`),
    { op: 'text', text: 'Merhaba dünya', range: '0.5-2.5', set: { pos: 'top', size: 96, color: '#ffcc00', font: 'impact', box: true } });
  assert.deepEqual(one(`settext t1 text='Yeni' range=1-2 box=0`), { op: 'settext', id: 't1', set: { text: 'Yeni', range: '1-2', box: false } });
  assert.deepEqual(one('rmtext t1 t2'), { op: 'rmtext', ids: ['t1', 't2'] });
  assert.deepEqual(one('music muzik 0-30 at=2 vol=-18 fade=1.5'), { op: 'music', src: 'muzik', range: '0-30', at: '2', vol: -18, fade: 1.5 });
  assert.deepEqual(one('music muzik'), { op: 'music', src: 'muzik' });
  assert.deepEqual(one('music muzik duck=12'), { op: 'music', src: 'muzik', duck: 12 });
  assert.deepEqual(one('duck m1 m2 12'), { op: 'duck', ids: ['m1', 'm2'], db: 12 });
  assert.equal(one('duck m1 -12dB').db, 12);
  assert.throws(() => parseOps('duck m1 50'), /between 0 and 40/);
  assert.throws(() => parseOps('duck m1'), /usage: duck/);
  assert.equal(one('music muzik fadein=1.5').fadein, 1.5);
  assert.deepEqual(one('setmusic m1 0-20 vol=-9 at=3 fade=2 fadein=0.5 duck=8'), { op: 'setmusic', id: 'm1', set: { range: '0-20', vol: -9, at: '3', fade: 2, fadein: 0.5, duck: 8 } });
  assert.throws(() => parseOps('setmusic m1'), /usage: setmusic/);
  assert.throws(() => parseOps('setmusic vol=3'), /usage: setmusic/);
  assert.deepEqual(one('rmmusic all'), { op: 'rmmusic', ids: ['all'] });
  assert.deepEqual(one('canvas 1080x1920 fps=25 fit=contain'), { op: 'canvas', w: 1080, h: 1920, fps: 25, fit: 'contain' });
  assert.deepEqual(one('canvas 9:16'), { op: 'canvas', w: 1080, h: 1920 });
  assert.deepEqual(one('canvas fps=60'), { op: 'canvas', fps: 60 });
});

test('framing: a mode, or only what should change', () => {
  assert.deepEqual(one('fit c1 blur zoom=1.3 y=-0.5'), { op: 'fit', ids: ['c1'], fit: 'blur', zoom: 1.3, y: -0.5 });
  assert.deepEqual(one('fit c1 c2 zoom=1.15'), { op: 'fit', ids: ['c1', 'c2'], zoom: 1.15 });
  assert.deepEqual(one('fit all contain zoom=1.5 x=60%'), { op: 'fit', ids: ['all'], fit: 'contain', zoom: 1.5, x: '60%' });
  assert.throws(() => parseOps('fit c1 blur x=60%'), /shows the whole picture/);
  assert.deepEqual(one('add cekim 1-2 zoom=1.2 fit=blur').set, { zoom: 1.2, fit: 'blur' });
  assert.equal(one('canvas 9:16 fit=blur').fit, 'blur');
});

test('quoting: separators, apostrophes, escapes and newlines inside text', () => {
  assert.equal(one(`text 'a; b: %100 #1' 0-1`).text, 'a; b: %100 #1');
  assert.equal(one(`text 'Ankara\\'da' 0-1`).text, "Ankara'da");
  assert.equal(one(`text 'Ankara'da bir gün' 0-1`).text, "Ankara'da bir gün");
  assert.equal(one(`text "O \\"olay\\" dedi" 0-1`).text, 'O "olay" dedi');
  assert.equal(one(`text 'bir\\niki' 0-1`).text, 'bir\niki');
  assert.equal(one(`text 'ters \\\\ bölü' 0-1`).text, 'ters \\ bölü');
  assert.equal(one(`text “akıllı tırnak” 0-1`).text, 'akıllı tırnak');
  assert.equal(one(`text Merhaba 0-1`).text, 'Merhaba');
  assert.equal(one(`text 'x' 0-1 font='C:\\Windows\\Fonts\\new.ttf'`).set.font, 'C:\\Windows\\Fonts\\new.ttf');
});

test('statements split on ; and newlines, comments and blanks are skipped', () => {
  const r = parseOps(`# başlık\nadd cekim 1-2; rm c1\n\n  split 3 ;\n# son`);
  assert.deepEqual(r.map((o) => o.op), ['add', 'rm', 'split']);
  assert.equal(r[1].raw, 'rm c1');
});

test('errors name the operation and say what is allowed', () => {
  assert.throws(() => parseOps('add cekim 1-2; blur c1'), /op 2 "blur c1": unknown operation "blur".*add/);
  assert.throws(() => parseOps('text "a" 0-1 colour=red'), /op 1 .*unknown option "colour".*color/);
  assert.throws(() => parseOps(`text 'açık 0-1`), /unclosed quote/);
  assert.throws(() => parseOps('trim c1'), /in=.*out=/);
  assert.throws(() => parseOps('vol c1 loud'), /dB/);
  assert.throws(() => parseOps('vol c1 90'), /-60.*24/);
  assert.throws(() => parseOps('fit c1 stretch'), /cover.*contain/);
  assert.throws(() => parseOps('fit c1 cover x=3'), /-1.*1/);
  assert.throws(() => parseOps('fit c1 zoom=7'), /zoom must be between 1 and 5/);
  assert.throws(() => parseOps('fit cover'), /usage: fit/);
  assert.throws(() => parseOps('fit c1'), /usage: fit/);
  assert.throws(() => parseOps('canvas 1080'), /1080x1920/);
  assert.throws(() => parseOps('canvas 1080x1920 fps=29'), /24.*25.*30.*50.*60/);
  assert.throws(() => parseOps('text "a" 0-1 pos=left'), /top.*center.*bottom/);
  assert.throws(() => parseOps('add cekim nonsilent 3-5'), /range=3-5/);
  assert.throws(() => parseOps('add cekim 5'), /bad range "5"/);
  assert.throws(() => parseOps('add cekim 12,5-14'), /use a dot/);
  assert.throws(() => parseOps('  '), /no operations/);
});

test('a place in the source picture is given in percent', () => {
  assert.deepEqual(one('fit c1 cover x=60% y=0%'), { op: 'fit', ids: ['c1'], fit: 'cover', x: '60%', y: '0%' });
  assert.equal(one('add cekim 1-2 y=35.5%').set.y, '35.5%');
  assert.throws(() => parseOps('fit c1 cover x=160%'), /x must be between 0% and 100%/);
  assert.throws(() => parseOps('fit c1 cover x=60'), /x must be between -1 and 1, or a percentage/);
  assert.throws(() => parseOps('fit c1 contain x=60%'), /contain shows the whole picture/);
});
