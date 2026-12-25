// How the picture would be with what is just being set. Colours are worked out here, on a frame without
// them that the server draws once; for everything else it draws every one.
import { picture } from './tools.js';
import { on, state } from './store.js';
import { player } from './player.js';
import { effectsOf } from '/kurgu/effects.mjs';
import { shader } from '/kurgu/shade.mjs';

const CALM = 130; // milliseconds without a change after which it is done more finely
const SOON = 250; // and those after which one waits for a preview no longer
let bare = null; // the frame without colours: { key, effects, w, h, data, over, own }, or { key, none } where there is none
let coming = null; // the key of the one that was asked for
let wanted = null; // what is being set: { it, tone, ops, made, no }
let [given, seen] = [0, 0]; // the number of the last wish, and of the one that can be seen
let [frame, calm] = [null, null];
let out = null;
const hearers = [];

// One frame is asked for at a time. Of those of a kind that wait only the last one counts.
const waiting = new Map();
let busy = false;
async function ask(kind, body, use) {
  waiting.set(kind, { body, use });
  if (busy) return;
  busy = true;
  while (waiting.size) {
    const [[first, one]] = waiting;
    waiting.delete(first);
    one.use(await picture('still', one.body).catch(() => undefined));
  }
  busy = false;
}

const now = () => ({ frame: player.frame, version: state.board.version });
const where = (it) => (it.what === 'photo' ? { ...now(), photo: it.id } : now());
// The same key, the same frame without colours: it stays as it is while only colours of the piece change.
// What lies over it, and the photo it may be, keep theirs in it.
function keyOf({ what, id }) {
  const { dir, pale, overs, sources } = state.board;
  const others = what === 'photo' ? sources.filter((s) => s.id === id) : [...overs.filter((o) => o.id !== id), ...sources];
  return JSON.stringify([dir, pale, what, id, what === 'photo' ? null : player.frame, others.map((x) => [x.film ? null : x.raw, what === 'photo' ? null : x.tone])]);
}
const effects = (tone) => JSON.stringify(effectsOf(tone));

function paint(steps) {
  const { data, w, h, over, own } = bare;
  if (out?.length !== w * h * 4) out = new Uint8Array(w * h * 4);
  shader(wanted.tone, steps)(data, out, { own, across: w, over });
  seen = wanted.no;
  player.cover({ data: out, w, h }, !wanted.made);
}
// As the preview will have it.
function exactly() {
  const { it, ops, no } = wanted;
  ask('still', { ...where(it), ops }, (got) => {
    if (!got || !wanted || no < seen) return;
    seen = no;
    player.cover(got, !wanted.made);
  });
}
function draw() {
  frame = null;
  if (!wanted) return;
  const { it, tone } = wanted;
  const here = bare?.key === keyOf(it) ? bare : null;
  // A look out of a file is known to the server only.
  if (!tone || /\.cube(:|$)/i.test(tone.look || '') || here?.none) { exactly(); return; }
  if (!here) { draft.ready(it); return; } // then it goes on
  paint(17);
  clearTimeout(calm);
  if (!wanted) return; // the preview has it already
  calm = setTimeout(() => { if (effects(tone) === '{}' && here.effects === '{}') paint(33); else exactly(); }, CALM);
}

export const draft = {
  // Has the frame without the colours of a piece brought, so that it is there when a slider is pulled.
  ready(it) {
    const key = keyOf(it);
    if (bare?.key === key || coming === key) return;
    coming = key;
    const own = effects(it.tone);
    ask('bare', { ...where(it), bare: it.what === 'photo' ? true : it.id }, (got) => {
      if (coming !== key) return;
      coming = null;
      const half = got && got.w * got.h * 4;
      bare = got ? { key, effects: own, ...got, data: got.data.subarray(0, half), over: got.two ? got.data.subarray(half) : null } : { key, none: true };
      if (wanted) draw();
      for (const fn of hearers) fn();
    });
  },
  onReady(fn) { hearers.push(fn); },
  // That frame, if it is there.
  bare: (it) => (bare?.key === keyOf(it) && !bare.none ? bare : null),
  // Shows a piece with a tone, or with ops, where tone is null because they do more than change colours.
  // It stays until the change is made and can be seen in the preview.
  show(it, tone, ops) {
    wanted = { it, tone, ops, made: false, no: ++given };
    frame ??= requestAnimationFrame(draw);
  },
  made() { if (wanted) wanted.made = true; player.release(); },
  // Everything a piece has to show, see still.mjs.
  whole: (it, ops) => picture('still', { ...where(it), ops, whole: it.what === 'photo' ? true : it.id }),
};
// Whatever else changed the timeline, an undo, a button or Claude: until the preview has it, the frame
// one is at is shown as it is now.
let [due, timer] = [null, null];
function catchUp() {
  const place = player.late && !wanted ? `${state.board.n} ${player.frame}` : null;
  if (place === due) return;
  due = place;
  clearTimeout(timer);
  if (place) timer = setTimeout(() => ask('now', now(), (got) => { if (got && place === due && player.late && !wanted) player.cover(got, false); }), SOON);
}
on(['board', 'preview'], catchUp);
player.onFrame(catchUp);

// Somebody went on: what is still on its way comes too late.
player.onClear(() => { wanted = null; seen = given + 1; clearTimeout(calm); });
