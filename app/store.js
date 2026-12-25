// What the server told last, and the way to change the timeline.
import { $, post, toast } from './tools.js';

export const state = { house: null, board: null, preview: null, reading: [], found: [], final: null, chat: null, live: null, neon: null, ear: null, sound: null, service: null, redraw: null, studio: null, calendar: null };
const hearers = [];

// Calls fn when one of these parts changed.
export const on = (parts, fn) => { hearers.push({ parts, fn }); };
const tell = (parts) => { for (const h of hearers) if (h.parts.some((p) => parts.includes(p))) h.fn(); };

export function listen() {
  const source = new EventSource('/api/events');
  let lost;
  source.onmessage = ({ data }) => {
    const { part, value } = JSON.parse(data);
    if (part === 'bye') { source.close(); close(); $('#gone h1').textContent = 'Kurgu başka pencerede açık'; $('#gone p').textContent = 'Bu pencereyi kapatabilirsin.'; $('#gone').hidden = false; return; }
    if (part === 'all') { for (const k of Object.keys(state)) state[k] = value[k] ?? (Array.isArray(state[k]) ? [] : null); tell(Object.keys(state)); return; }
    state[part] = value;
    tell([part]);
  };
  source.onopen = () => { clearTimeout(lost); $('#gone').hidden = true; };
  source.onerror = () => { clearTimeout(lost); lost = setTimeout(() => { $('#gone').hidden = false; }, 2500); };
}

// The board comes on another line than the answer, maybe after it.
const arrived = (n) => new Promise((done) => {
  const { dir } = state.board;
  const enough = () => state.board?.dir !== dir || state.board.n >= n;
  if (enough()) { done(); return; }
  const h = { parts: ['board'], fn: () => { if (enough()) { hearers.splice(hearers.indexOf(h), 1); done(); } } };
  hearers.push(h);
});

// All that lies on the timeline.
export const pieces = () => { const { clips, overs, texts, music } = state.board; return [...clips, ...overs, ...texts, ...music]; };

// Changes to the timeline go one after the other: the next one waits until this one is seen. Is done
// with what the server said, or null if nothing came of it.
let last = Promise.resolve();
function inTurn(name, body) {
  const dir = state.board?.dir;
  last = last.then(async () => {
    const what = state.board && state.board.dir === dir ? body() : null;
    if (!what) { tell(['board']); return null; } // back to how it is
    try {
      const r = await post(name, what);
      await arrived(r.n);
      return r;
    } catch (e) {
      toast(e.message);
      tell(['board']);
      return null;
    }
  });
  return last;
}
// Is done when all changes that were asked for until now are made.
export const settled = () => last;
// ops may be a function, which is asked when the turn has come. about: the piece it changes; if that
// is gone by then there is nothing to do.
export const edit = (ops, about) => inTurn('edit', () => {
  const what = !about || pieces().some((p) => p.id === about) ? (typeof ops === 'function' ? ops() : ops) : null;
  return what && { ops: what, base: state.board.version };
});
export const undo = () => inTurn('undo', () => state.board.version > 0 && {});
// The last answer of Claude, as long as nothing came after it.
export const takeBack = () => inTurn('takeBack', () => ({}));
export const redo = () => inTurn('redo', () => state.board.version < state.board.last && {});

// Words as the language of kurgu wants them.
export const quoted = (text) => `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, '\\n')}'`;
