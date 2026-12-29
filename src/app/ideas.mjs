// The Claude with the ideas: one talk for all of them, which knows what was filmed. It looks at the recordings and writes ideas,
// and leaves the timeline alone.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { readJsonFile } from '../cache.mjs';
import { allow, isAllowed } from '../consent.mjs';
import { UserError } from '../errors.mjs';
import { hasModel } from '../listen.mjs';
import { byOf } from '../names.mjs';
import { findAgy } from '../neon.mjs';
import { openProject, writeAtomic } from '../project.mjs';
import { readStudio, unknown } from '../studio.mjs';
import { doingOf } from './desk.mjs';
import { openMaker, soFar } from './makers.mjs';
import { inTurn, permit, toContent } from './tool.mjs';

const KEPT = 200;
const NO_NEON = 'the user does not want Neon to watch; do not ask for it again, and work with pictures and numbers';
const NO_EAR = 'the model that writes down what is said is not on this computer; the user can have it fetched in the window with the video. Go on without it';

// hands: does the work, in the folder. claude: as for openDesk, with guide and cwd. way(): how films are made. tell(talk): it changed; changed(): the ideas or notes did.
// talk is { items: [{ who, text, about, trouble, stopped, added }], busy, live: { text, doing }, asking }.
// patience: so long it may give no sign of life, in ms.
export function openIdeas(root, { hands, claude: how, way, tell, changed, patience = 3_600_000 }) {
  const at = (...x) => join(root, '.kurgu', ...x);
  const file = at('studio', 'talk.json');
  const kept = readJsonFile(file) ?? {};
  // An answer that never came: Kurgu was closed, or the computer.
  const heard = Array.isArray(kept.items) ? kept.items : [];
  if (heard.length && heard.at(-1).who !== 'claude') heard.push({ who: 'claude', text: '', cut: true });
  const talk = { items: heard, busy: false, live: null, asking: null };
  let session = kept.session;
  let { told } = kept; // whether an answer ever came in it
  let by = kept.by ?? 'claude'; // whose talk that is
  let [it, line, model] = [null, null, null];
  let turn = null; // the answer being given: { about, seen, alone, done, stop, commands, declined }
  let closed = false;
  const set = (change) => { Object.assign(talk, change); if (!closed) tell({ ...talk }); };
  const save = () => { mkdirSync(at('studio'), { recursive: true }); writeAtomic(file, JSON.stringify({ session, told, by, items: talk.items.slice(-KEPT) })); };

  // ---- what Claude has done

  let decide = null;
  function mayWatch(mine) {
    if (isAllowed(at)) return Promise.resolve(true);
    if (mine.alone || mine.declined || mine.stop.signal.aborted) return Promise.resolve(false);
    mine.asked ??= new Promise((done) => {
      const over = (yes) => { mine.stop.signal.removeEventListener('abort', no); decide = null; mine.declined = !yes; set({ asking: null }); done(yes); };
      const no = () => over(false);
      mine.stop.signal.addEventListener('abort', no, { once: true });
      decide = over;
      set({ asking: 'neon' });
    });
    return mine.asked;
  }
  async function perform(args, mine) {
    const refuse = (why) => toContent({ code: 1, lines: [`error: ${why}`] }, root);
    if (!mine || mine.stop.signal.aborted) return refuse('the user stopped this');
    try {
      const plan = permit(args, root, { role: 'ideas' });
      if (plan.name === 'watch' && findAgy() && !await mayWatch(mine)) return refuse(NO_NEON);
      if (plan.name === 'listen' && !hasModel()) return refuse(NO_EAR);
      const result = await hands.ask(plan.lane, 'command', { args: plan.args }, { signal: mine.stop.signal });
      if (['know', 'idea', 'ingest'].includes(plan.name)) changed();
      return toContent(result, root);
    } catch (e) {
      if (e.code === 'STOPPED') return refuse('the user stopped this');
      if (!(e instanceof UserError)) console.error(e);
      return refuse(e.message);
    }
  }
  const command = (args) => { const mine = turn; const job = inTurn((one) => perform(one, mine))(args); mine?.commands.add(job); return job; };

  // ---- the talk

  let timer = null;
  // As long as a question is open, it is the user who takes their time.
  const alive = () => { clearTimeout(timer); if (turn) timer = setTimeout(() => { if (talk.asking) alive(); else if (turn) { turn.silent = true; quit(); } }, patience); };
  const quit = () => { if (turn) { turn.stop.abort(); it.stop(); } };
  function hear(e) {
    if (closed) return;
    alive();
    if (e.type === 'session') { session = e.id; told = false; save(); }
    if (e.type === 'told') { told = true; save(); }
    if (!turn) return;
    if (e.type === 'text' && turn.next) return;
    if (e.type === 'text') set({ live: { text: e.text, doing: null } });
    if (e.type === 'searching') set({ live: { text: talk.live?.text ?? '', doing: 'İnternette arıyor' } });
    if (e.type === 'doing') set({ live: { text: talk.live?.text ?? '', doing: doingOf(e) } });
    if (e.type === 'done') { const mine = turn; Promise.allSettled([...mine.commands]).then(() => { 
      if (turn !== mine || closed) return;
      if (!mine.next || e.trouble || e.stopped || mine.stop.signal.aborted) { over(e); return; }
      const { next } = mine;
      mine.next = null;
      set({ live: { text: '', doing: 'Fikirleri eliyor' } });
      it.say(next, [], soFar(talk.items));
      alive();
    }); }
  }
  function over(said) {
    const { seen, about, done, silent } = turn;
    turn = null;
    clearTimeout(timer);
    const e = silent ? { text: '', trouble: 'server', by } : said;
    const added = readStudio(root).ideas.filter((i) => !seen.has(i.id)).map((i) => i.id);
    set({ busy: false, live: null, asking: null, items: [...talk.items, { who: 'claude', ...(by === 'claude' ? {} : { by }), text: e.text, ...(about ? { about } : {}), ...(added.length ? { added } : {}), ...(e.trouble ? { trouble: e.trouble, ...(e.resets ? { resets: e.resets } : {}) } : {}), ...(e.stopped ? { stopped: true } : {}) }].slice(-KEPT) });
    save();
    changed();
    done({ ...e, added });
  }
  function dismiss() { const old = it; line?.close(); [it, line] = [null, null]; return old?.close(); }
  // What Claude has to know to understand "this".
  function situation(about) {
    const { ideas, notes } = readStudio(root);
    const open = ideas.find((i) => i.id === about);
    const fresh = unknown(openProject(root), notes);
    const list = [open ? `open: ${open.id} "${open.title}" (${open.state})` : 'no idea is open', `way: ${way() ?? 'not chosen yet'}`];
    if (fresh.length) list.push(`no note yet: ${fresh.slice(0, 40).join(', ')}${fresh.length > 40 ? ` and ${fresh.length - 40} more` : ''}`);
    return `[${list.join(' | ')}]`;
  }

  return {
    talk,
    get busy() { return talk.busy; },
    // show: what the talk shows as said, if not the text itself. alone: nobody is there who could answer a question.
    // Is done with the answer: { text, trouble, stopped, added: the ids of new ideas }.
    // first: what has to be answered before it. That answer is not shown. It may be a function that takes a moment: the work has begun all the same,
    // so that it can be stopped then too.
    // ask: what the user pressed, for them who want to go on with it later.
    say({ text, first, about, ask, show = text, alone = false }) {
      if (turn) return Promise.reject(new UserError('Claude is still answering here; wait for that or stop it'));
      if (!it || model !== how.model()) {
        dismiss();
        model = how.model();
        if (byOf(model) !== by) { by = byOf(model); session = told = undefined; }
        line = how.tool(command);
        it = openMaker({ ...how, free: false, url: line.url, key: line.key, model, session, told: session && told, emit: hear });
      }
      const [head, sofar] = [situation(about), soFar(talk.items)];
      return new Promise((done) => {
        turn = { about, alone, done, next: first && `${head}\n${text}`, seen: new Set(readStudio(root).ideas.map((i) => i.id)), stop: new AbortController(), commands: new Set() };
        set({ busy: true, live: { text: '', doing: first ? 'Fikir topluyor' : 'Düşünüyor' }, items: [...talk.items, { who: alone ? 'loop' : 'you', text: show, ...(about ? { about } : {}), ...(ask ? { ask } : {}) }].slice(-KEPT) });
        save();
        alive();
        const mine = turn;
        const send = (words) => { if (turn !== mine || closed) return; if (mine.stop.signal.aborted) over({ text: '', trouble: null, stopped: true, by }); else it.say(`${head}\n${words}`, [], sofar); };
        if (typeof first === 'function') Promise.resolve().then(first).then(send).catch((e) => { console.error(e); if (turn === mine && !closed) over({ text: '', trouble: 'server', by }); });
        else send(first ?? text);
      });
    },
    stop: quit,
    // Nobody answers: that is a no for this once.
    giveUp() { decide?.(false); },
    // A yes counts only for a question that is open.
    neon(yes) { if (!decide) return; allow(at, yes === true); decide(yes === true); },
    newTalk() { if (turn) return; dismiss(); session = told = undefined; set({ items: [] }); save(); },
    async close() {
      if (turn) { turn.stop.abort(); const { done } = turn; turn = null; done({ text: '', trouble: null, stopped: true, added: [] }); }
      closed = true;
      clearTimeout(timer);
      await dismiss();
    },
  };
}
