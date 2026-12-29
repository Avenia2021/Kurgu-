// The studio of a folder: its ideas, the talk about them, and the production, which makes one film after the other, for as long
// as the user lets it.
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { statfs } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { readJsonFile } from '../cache.mjs';
import { setWay, wayOf, WAYS } from '../consent.mjs';
import { fail, UserError } from '../errors.mjs';
import { OWN } from '../film.mjs';
import { inside } from '../inside.mjs';
import { byOf, namesOf } from '../names.mjs';
import { orderOf } from '../orders.mjs';
import { choose, choosePosts, gather, gatherPosts } from '../sparks.mjs';
import { DONE, openProject, writeAtomic } from '../project.mjs';
import { changeStudio, findIdea, isPicture, isPost, readStudio, recorded, STUDIO, unknown } from '../studio.mjs';
import { openHands } from './hands.mjs';
import { openIdeas } from './ideas.mjs';
import { makeFilm, stopped } from './maker.mjs';
import { filmFile } from './outputs.mjs';
import { inTurkish } from './turkish.mjs';
import { writeWords } from './wording.mjs';

const ROOM = 5e9;
// When Claude cannot be reached it is tried again after so many minutes, one after the other.
const AGAIN = [2, 5, 15];
// So long the rules of the calendar leave it alone, once the user has stopped it or it could not go on.
const REST = 2 * 3_600_000;

const KNOW = 'Bütün çekimleri tanı: notu olmayan her dosyaya bak ve gördüğünü hemen not et, birkaç dosyada bir; dinlemeyi hepsinin notu yazılınca, yalnız konuşulanlarda yap.';
const THINK = (n) => `Then think up ${n} new ideas for films out of these recordings and store them with "idea add". They have to differ from each other and from all that are there already, in form and mood, and in length where none was asked for. Begin with the one you believe in most.\n\n${choose(n)}`;

const THINK_POSTS = (n) => `Then think up ${n} new posts and store them with "idea add". They have to differ from each other and from all that are there already.\n\n${choosePosts(n)}`;

const MOST_EFFORT = 12 * 60; // minutes
function effortOf(x) {
  const n = x === undefined || x === null ? 0 : Number(x);
  if (!Number.isInteger(n) || n < 0 || n > MOST_EFFORT) fail(`a film can be worked on for 1 to ${MOST_EFFORT} minutes`);
  return n;
}
// claude: { program, tool, model, guides: { ideas, maker, critic }, guide(role), cwd, env }. openDesk(dir, more): the project of a film.
// tell(parts): it changed. isOpen(dir): the user has this film on the timeline just now.
// longest: after so many hours it gives up waiting for a limit.
// awake(on): the computer must not fall asleep while it is on.
export const whenOpen = (ms) => (ms ? ` Açılacağı zaman: ${new Date(ms).toLocaleString('tr', { day: 'numeric', month: 'long' })} ${new Date(ms).toLocaleTimeString('tr', { hour: '2-digit', minute: '2-digit' })}.` : '');
export async function openStudio(root, { claude, openDesk, tell, isOpen = () => false, awake = () => {}, now = Date.now, room = ROOM, minute = 60_000, patience = 60 * minute, longest = 12 }) {
  const HOUR = 60 * minute;
  const at = (...x) => join(root, '.kurgu', ...x);
  const way = () => wayOf(at);
  let closed = false;
  // run: { id, title, step, share, doing, text, since, wait: { why, until } } of the film being made; note: why it stands still
  // loop: { until, left, ending } while it thinks up films by itself; ending: no more after this one.
  // redraw: { id, post, share } of the picture of a post that is made anew with other knobs.
  // note: { text, kind, at }; it outlives the window, for who comes back in the morning.
  const noteFile = at('studio', 'note.json');
  const kept = readJsonFile(noteFile);
  const parts = { root, name: basename(root) || root, known: null, ideas: [], order: [], way: way(), talk: null, run: null, loop: null, note: typeof kept?.text === 'string' ? kept : null, films: null, redraw: null };
  const set = (change) => { Object.assign(parts, change); if (!closed) tell({ ...parts }); };

  const isWaiting = (i) => i.state === 'approved' || i.state === 'making';
  // What was begun goes first, then what the user wants changed, then the rest as it was approved.
  const queue = () => readStudio(root).ideas.filter(isWaiting).sort((a, b) => (b.state === 'making') - (a.state === 'making') || !!b.wishes?.length - !!a.wishes?.length || (a.approvedAt ?? '').localeCompare(b.approvedAt ?? ''));
  function look() {
    if (closed) return;
    const { ideas, notes } = readStudio(root);
    let known = { files: 0, noted: 0, fresh: [] };
    try { const p = openProject(root); const all = recorded(p); const fresh = unknown(p, notes); known = { files: all.length, noted: all.length - fresh.length, fresh }; } catch { /* nothing is read in yet */ }
    set({ ideas: ideas.map(({ work, ...i }) => ({ ...i, ...(work ? { step: work.step } : {}), ...(work?.round ? { turns: { round: work.round, kept: work.kept ?? 0, spent: Math.round((work.spent ?? 0) / 60_000), enough: !!work.enough } } : {}) })), order: queue().map((i) => i.id), known, way: way() });
  }
  const hands = openHands({ dir: root });
  const ideas = openIdeas(root, { hands, claude: { ...claude, guide: claude.guides.ideas }, way, patience, changed: look, tell: (talk) => set({ talk }) });
  parts.talk = ideas.talk;
  // What is drawn by lot is remembered, so that the next time others come.
  const lotsFor = (how, n) => changeStudio(root, (s) => how(n, s.ideas, undefined, s.lots ??= {}));
  const change = async (id, fn) => { await changeStudio(root, (s) => fn(findIdea(s, id), s)); look(); };

  // ---- the finished films

  // Looked for when someone wants to see them, and after every film.
  const films = async () => {
    look();
    // Whoever has gone to another folder by now does not miss them.
    try { set({ films: await hands.ask('films', 'films') }); } catch (e) { if (e.code !== 'STOPPED') throw e; }
  };
  async function media(path, v) {
    const [, kind, name] = /^(made|poster|picture)\/(.+)$/.exec(path) ?? [];
    if (!kind) return null;
    if (kind === 'picture') { try { return { file: pictureFile(name), type: 'image/png', keep: true }; } catch (e) { if (e instanceof UserError) return { gone: true }; throw e; } }
    const film = parts.films?.find((f) => f.name === name);
    if (!film || (v && v !== film.mark)) return { gone: true };
    // It may be taken away while someone looks at the list.
    try {
      if (kind === 'made') return { file: filmFile(root, name), type: /webm$/i.test(name) ? 'video/webm' : 'video/mp4' };
      return { file: await hands.ask('posters', 'poster', { name }), type: 'image/jpeg', keep: true };
    } catch (e) { if (e instanceof UserError) return { gone: true }; throw e; }
  }

  // ---- a post in the hands of the user

  // Only a picture that belongs to a post here, and only while it lies among the finished files: studyo.json may come from somebody else.
  function pictureFile(name) {
    const file = join(root, name);
    const isOne = parts.ideas.some((i) => isPost(i) && i.files?.some((f) => f.name === name));
    return isOne && /\.png$/i.test(name) && inside(join(root, DONE), file) && existsSync(file) ? file : fail(`no such file: ${name}`);
  }
  // Its drawings lie in a project that is not the open one, so they get a process of their own, for the post that was touched last.
  let bench = null; // { id, hands }
  let [trying, redrawing] = [null, null];
  async function benchOf(id, drawing) {
    const i = parts.ideas.find((x) => x.id === id);
    if (!isPost(i) || !OWN.test(i.folder ?? '') || !isPicture(drawing)) fail(`no such file: ${drawing}`);
    if (stop && parts.run?.id === id) fail('this post is being made just now');
    if (bench?.id === id) return bench.hands;
    if (redrawing) fail('a drawing is being made already');
    const old = bench;
    bench = { id, hands: openHands({ dir: join(root, STUDIO, i.folder) }) };
    const { hands: mine } = bench;
    await old?.hands.close();
    return mine;
  }
  const workshop = {
    async knobs(post, { id }) { return (await benchOf(post, id)).ask('edit', 'knobs', { id }); },
    async trial(post, { id, knobs }) {
      const mine = await benchOf(post, id);
      trying?.abort();
      trying = new AbortController();
      return mine.ask('trial', 'trial', { id, set: knobs }, { signal: trying.signal }).catch((e) => { if (e.code === 'STOPPED') return null; throw e; });
    },
    // What was set stays, also when the making is stopped.
    async redraw(post, { id, knobs }) {
      const mine = await benchOf(post, id);
      if (redrawing) fail('a drawing is being made already');
      trying?.abort();
      redrawing = new AbortController();
      set({ redraw: { id, post, share: 0 } });
      const onProgress = (x) => { const share = Math.floor(x * 100) / 100; if (share > parts.redraw?.share) set({ redraw: { id, post, share } }); };
      try { return await mine.ask('edit', 'redraw', { id, set: knobs }, { signal: redrawing.signal, onProgress }); } finally { redrawing = null; set({ redraw: null }); look(); }
    },
    stopRedraw() { redrawing?.abort(); },
  };

  // ---- the production

  let stop = null; // breaks off what is being done
  let job = Promise.resolve();
  let rest = 0; // until when nothing begins here by itself
  let again = false; // whether what was just broken off goes on at once, without the free code that was taken back
  const wait = async (why, ms, signal) => {
    set({ run: { ...parts.run, wait: { why, until: now() + ms }, doing: null } });
    // Whoever is to do the work from now on may be there already.
    const [end, whose] = [now() + ms, byOf(claude.model())];
    for (let left = ms; left > 0 && byOf(claude.model()) === whose; left = end - now()) try { await sleep(Math.min(left, minute / 6), undefined, { signal }); } catch { throw stopped(); }
    set({ run: { ...parts.run, wait: null } });
  };
  const isOver = () => parts.loop && (parts.loop.ending || now() >= parts.loop.until || parts.loop.left <= 0);
  // Ends the production, for a reason that the user can read. kind: what the window can offer them for it.
  const halt = (why, kind) => Object.assign(new Error(why), { code: 'HALT', kind });
  function note(text, kind) {
    const it = { text, ...(kind ? { kind } : {}), at: new Date(now()).toISOString() };
    try { mkdirSync(at('studio'), { recursive: true }); writeAtomic(noteFile, JSON.stringify(it)); } catch (e) { console.error(e); }
    set({ note: it });
  }

  // Why the one who was asked did not do it, in words for the user. Meanwhile somebody else may have been chosen.
  const failedBy = (e) => e.by ?? byOf(claude.model());
  const whyNot = (e) => {
    const { name, of, to } = namesOf(failedBy(e));
    return {
      login: `${to} giriş yapılmamış ya da girişin süresi dolmuş.`, missing: `${of} programı bu bilgisayarda bulunamadı.`, limit: `${of} kullanım sınırı doldu.`,
      refused: `${name} bunu yapmak istemedi.`, broken: `${of} programı bu bilgisayarda çalışmadı.`, loose: `${name} izin verilmeyen bir iş yaptı, bu yüzden durduruldu.`,
    }[e.kind] ?? `${to} ulaşılamadı.`;
  };
  const isTrouble = (e) => e.code === 'TROUBLE' && e.kind !== 'film';
  // An answer that did not come, as an error.
  const troubled = (said) => Object.assign(new Error(said.text || said.trouble), { code: 'TROUBLE', kind: said.trouble, by: said.by, resets: said.resets });
  // Has work done that needs Claude, or who was chosen instead, and waits when there is none to be had just now.
  async function withClaude(work, signal) {
    let blind = 0; // how long it waited for a limit of which nobody knew when it ends
    for (let n = 0; ; n++) {
      try { return await work(); } catch (e) {
        if (!isTrouble(e)) throw e;
        // Whoever is to do it by now has not been asked yet.
        if (failedBy(e) !== byOf(claude.model())) { n = -1; continue; }
        if (['login', 'missing', 'loose'].includes(e.kind)) throw halt(whyNot(e), e.kind === 'login' && failedBy(e) === 'claude' ? 'login' : undefined);
        if (e.kind === 'limit') {
          // One that should be over by now and is not says nothing about when it ends.
          const left = e.resets ? e.resets * 1000 + minute - now() : 0;
          const ms = left > 0 ? Math.max(minute, left) : (blind ? 60 : 30) * minute;
          const most = parts.loop ? parts.loop.until - now() : longest * HOUR;
          if (left <= 0) blind += ms;
          if (ms > most || blind > longest * HOUR) throw halt(`${whyNot(e).slice(0, -1)}, ${parts.loop ? 'döngünün bitişinden sonra' : 'ancak uzun bir süre sonra'} açılıyor.${whenOpen(left > 0 && e.resets * 1000)} Açılınca yeniden başlat.`);
          await wait('limit', ms, signal);
          n = -1; // that is no failure
        } else if (e.kind !== 'refused' && n < AGAIN.length) await wait('server', AGAIN[n] * minute, signal);
        else throw e;
      }
    }
  }
  // Three new ideas, by the one who has them, while nobody is there.
  async function invent(signal) {
    set({ run: { id: null, title: null, step: 'think', text: '', doing: null, since: now(), wait: null } });
    const began = now();
    while (ideas.busy) {
      if (isOver()) return 0;
      if (ideas.talk.asking && now() - began > 5 * minute) ideas.giveUp();
      await wait('talk', minute / 20, signal);
    }
    const quit = () => ideas.stop();
    signal.addEventListener('abort', quit, { once: true });
    try {
      return await withClaude(async () => {
        const wished = () => (parts.loop?.wish ? `\n\nWhat the user wants of all films of this loop:\n${parts.loop.wish}` : '');
        const said = await ideas.say({ alone: true, show: 'Döngü: yeni fikirler düşün.', first: async () => `Nobody is here: ask nothing. If recordings have no note, get to know them first. ${await lotsFor(gather, 3)}${wished()}`, text: `The loop is on and nobody is here: ask nothing. ${THINK(3)}${wished()}` });
        if (said.stopped || signal.aborted) throw stopped();
        if (said.trouble) throw troubled(said);
        await changeStudio(root, (s) => { for (const i of s.ideas) if (said.added.includes(i.id)) i.by = 'loop'; });
        look();
        return readStudio(root).ideas.filter((i) => said.added.includes(i.id) && !isPost(i)).length;
      }, signal);
    } finally { signal.removeEventListener('abort', quit); }
  }

  async function produce(signal) {
    let failed = 0;
    let empty = 0;
    let away = null; // why nobody could be asked for an idea the last time
    for (;;) {
      if (signal.aborted) throw stopped();
      if (isOver()) { note(parts.loop.left <= 0 ? 'Döngü istediğin kadar film yaptı.' : parts.loop.ending ? 'Döngü bitti.' : `Döngünün süresi doldu.${away ? ` Son denemelerde fikir çıkmadı: ${away}` : ''}`); return; }
      const { bavail, bsize } = await statfs(root);
      if (bavail * bsize < room) throw halt('Diskte yer azaldı (5 GB’tan az). Yer açınca yeniden başlat.');
      let next = queue().find((i) => !isOpen(join(root, STUDIO, i.folder ?? '-')));
      if (!next && queue().length) { set({ run: { id: queue()[0].id, title: queue()[0].title, step: null, since: now(), wait: { why: 'open', until: null } } }); await sleep(minute / 20, undefined, { signal }).catch(() => { throw stopped(); }); continue; }
      if (!next && parts.loop) {
        next = readStudio(root).ideas.find((i) => i.state === 'new' && i.by === 'loop' && !isPost(i));
        if (!next) {
          let found = 0;
          try { found = await invent(signal); away = null; } catch (e) {
            if (e.code !== 'TROUBLE') throw e;
            // The night is long; by and by it may be back.
            away = whyNot(e);
            await wait('server', Math.max(1, Math.min(30 * minute, parts.loop.until - now())), signal);
            continue;
          }
          if (!found && !isOver() && ++empty === 3) throw halt('Fikirci üç kez üst üste yeni fikir bulamadı.');
          continue;
        }
        empty = 0;
      }
      if (!next) return;
      const { id, title } = next;
      const since = now();
      set({ run: { id, title, step: next.work?.step ?? null, text: '', doing: null, since, wait: null } });
      try {
        await withClaude(() => makeFilm(root, id, {
          openDesk, signal, claude: { ...claude, free: () => way() === 'free', draws: () => way() !== 'plain' },
          tell(x) { const moved = x.step !== parts.run?.step; set({ run: { id, title, since, wait: null, share: null, doing: null, text: '', ...x } }); if (moved) look(); },
        }), signal);
        failed = 0;
        if (parts.loop) set({ loop: { ...parts.loop, left: parts.loop.left - 1 } });
        look();
        films().catch(() => {});
      } catch (e) {
        if (e.code === 'STOPPED' || e.code === 'HALT') throw e;
        if (!(e instanceof UserError) && e.code !== 'TROUBLE') console.error(e);
        const why = isTrouble(e) ? whyNot(e) : inTurkish(e);
        let given = false;
        await change(id, (i) => { i.tries = (i.tries ?? 0) + 1; if (i.tries >= 2) { given = true; Object.assign(i, { state: 'failed', note: why }); delete i.tries; } });
        if (given && ++failed === 3) throw halt('Üç film üst üste yapılamadı, bu yüzden durdum.');
      }
    }
  }
  function begin() {
    if (stop) return;
    stop = new AbortController();
    const { signal } = stop;
    rest = 0;
    rmSync(noteFile, { force: true });
    set({ note: null, run: { id: null, title: null, step: null, since: now(), wait: null } });
    awake(true);
    job = produce(signal).catch((e) => {
      if (e.code === 'STOPPED') return;
      if (e.code !== 'HALT') console.error(e);
      rest = now() + REST;
      note(e.code === 'HALT' ? e.message : isTrouble(e) ? whyNot(e) : inTurkish(e), e.kind);
    }).finally(() => { stop = null; awake(false); set({ run: null, loop: null }); look(); });
  }

  look();
  return {
    root, parts, look, films, media, pictureFile, workshop,
    filmFile: (name) => filmFile(root, name),
    setAside: async ({ name, on }) => { set({ films: await hands.ask('films', 'aside', { name: String(name), on: on !== false }) }); },
    get working() { return stop !== null || ideas.busy || redrawing !== null; },
    // What runs that must not be cut short without asking, in words for the user.
    get doing() { return [stop && (parts.loop ? 'stüdyoda döngü sürüyor' : 'stüdyo film yapıyor'), !stop && ideas.busy && 'fikirci çalışıyor', redrawing && 'postun bir görseli yenileniyor'].filter(Boolean); },
    isMaking: (dir) => stop !== null && !!parts.run?.id && join(root, STUDIO, readStudio(root).ideas.find((i) => i.id === parts.run.id)?.folder ?? '-').toLowerCase() === dir.toLowerCase(),
    // ---- the ideas
    think({ kind } = {}) {
      if (kind === 'post') {
        if (ideas.busy) fail('Claude is still answering here; wait for that or stop it');
        const fresh = parts.known.fresh.length;
        // A post can be drawn from nothing: not even a recording has to be there.
        return hands.ask('films', 'create').then(() => { ideas.say({ ask: 'post', show: 'Post fikirleri üret.', first: async () => `${fresh ? `${KNOW} ` : ''}${await lotsFor(gatherPosts, 3)}`, text: THINK_POSTS(3) }).catch(() => {}); });
      }
      if (!parts.known.files) fail('nothing is read in here yet; a film needs recordings');
      const fresh = parts.known.fresh.length;
      const n = fresh && !parts.ideas.length ? 6 : 4;
      ideas.say({ ask: 'film', show: fresh ? 'Çekimleri tanı ve fikir üret.' : 'Yeni fikirler üret.', first: async () => `${fresh ? `${KNOW} ` : ''}${await lotsFor(gather, n)}`, text: THINK(n) }).catch(() => {});
      return null;
    },
    say({ text, id }) {
      const words = String(text ?? '').trim();
      if (!words) return;
      const order = orderOf(words, now(), { films: true });
      if (order?.kind === 'end') { if (parts.loop) this.endLoop(); else ideas.stop(); return; }
      if (order) { this.loop({ until: order.until, count: order.turns, wish: order.task }); return; }
      if (ideas.busy) fail('Claude is still answering here; wait for that or stop it');
      ideas.say({ text: words, about: id }).catch(() => {});
    },
    // What was cut short, stopped or refused is asked once more. What was noted or stored until then stays.
    goOn() {
      const [asked, answer] = ideas.talk.items.slice(-2);
      if (ideas.busy) fail('Claude is still answering here; wait for that or stop it');
      if (asked?.who !== 'you' || !(answer?.cut || answer?.stopped || answer?.trouble)) fail('there is nothing to go on with');
      return asked.ask ? this.think({ kind: asked.ask }) : this.say({ text: asked.text, id: asked.about });
    },
    stopTalk: () => ideas.stop(),
    newTalk: () => ideas.newTalk(),
    neon: ({ yes }) => ideas.neon(yes === true),
    // effort: for how many minutes it is made better, all in all; none for once.
    approve: ({ id, effort }) => change(id, (i) => {
      if (['making', 'approved'].includes(i.state)) return;
      if (!i.scenes.length) fail('this idea has no scenes yet; talk about it first');
      if (isPost(i) && way() === 'plain') fail('a post is drawn, and in this folder nothing may be drawn');
      const minutes = isPost(i) ? 0 : effortOf(effort); // a post is made once
      Object.assign(i, { state: 'approved', approvedAt: new Date(now()).toISOString() });
      if (minutes) i.effort = minutes; else delete i.effort;
      delete i.note;
    }).then(begin),
    // A film that is done is made better for so long. It is there all the while as it went out.
    more: ({ id, effort }) => change(id, (i) => {
      const minutes = effortOf(effort);
      if (isPost(i)) fail('a post is made once; say what is to be changed');
      if (i.state !== 'done' || !i.files?.length) fail('this film is not done yet');
      if (!minutes) fail('say for how long');
      Object.assign(i, { state: 'approved', approvedAt: new Date(now()).toISOString(), effort: minutes, work: { step: 'weigh' } });
    }).then(begin),
    // It goes out as the best it has been, when the turn it is in is over.
    enough: ({ id }) => change(id, (i) => { if (i.state === 'making' && i.effort && i.work) i.work.enough = true; }),
    // Back among the ideas. What was made of it so far stays.
    hold: ({ id }) => change(id, (i) => { if (i.state === 'approved') { i.state = i.files?.length ? 'done' : 'new'; delete i.wishes; if (i.files?.length) { delete i.work; delete i.effort; } } }),
    drop: ({ id }) => change(id, (i) => { if (i.state === 'making' && stop) fail('this film is being made; stop it first'); i.state = 'dropped'; delete i.work; }),
    bringBack: ({ id }) => change(id, (i) => { if (i.state === 'dropped') i.state = i.files?.length ? 'done' : 'new'; }),
    wish({ id, text }) {
      const words = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 2000);
      if (!words) return null;
      return change(id, (i) => {
        if (!['done', 'approved'].includes(i.state) || !i.files?.length) fail('this film is not done yet');
        Object.assign(i, { state: 'approved', wishes: [...(i.wishes ?? []), words], approvedAt: new Date(now()).toISOString() });
      }).then(begin);
    },
    // ---- the production
    start: () => { begin(); },
    async stop() { again = false; rest = now() + REST; stop?.abort(); await job; },
    get rest() { return rest; },
    // until: when it ends, as the time a clock has; count: after how many films.
    // wish: what the films are to be like, in the words of the user.
    loop({ until, count, wish }) {
      if (parts.loop) fail('a loop is running already');
      const end = Number(until);
      if (!Number.isFinite(end) || end <= now() || end > now() + 24 * HOUR) fail('the loop has to end within the next 24 hours');
      if (!parts.known.files) fail('nothing is read in here yet; a film needs recordings');
      const left = count === undefined || count === null ? 1000 : Math.round(Number(count));
      if (!(left >= 1)) fail('the loop has to make at least one film');
      set({ loop: { until: end, left, ...(count ? { count: left } : {}), ...(wish ? { wish: String(wish).slice(0, 2000) } : {}) } });
      begin();
    },
    // The film being made is still finished; while it only looks for ideas there is nothing to wait for.
    endLoop() { if (!parts.loop) return; set({ loop: { ...parts.loop, ending: true } }); if (parts.run?.step === 'think') stop?.abort(); },
    // Free code only with a word of the user that says so.
    way({ way: to, sure }) {
      if (!WAYS.includes(to)) fail(`no such way: ${to}`);
      if (to === 'free' && sure !== true) fail('free code needs a clear yes');
      const was = way();
      setWay(at, to);
      look();
      // Free code that is taken back ends at once. The film goes on without it, from where it was.
      if (was !== 'free' || to === 'free' || !stop || !parts.run?.id) return null;
      const { loop } = parts;
      again = true;
      stop.abort();
      return job.then(() => { if (!again) return; again = false; set({ loop }); begin(); });
    },
    // ---- for the rules of the calendar (calendar.mjs)

    // They know only films: a post is never theirs, whatever the file says.
    // One idea for a day, which counts as approved, and is made at once. slot: the day, by which it is found again.
    async commission({ slot, text, show }) {
      if (ideas.busy) throw Object.assign(new UserError('Claude is still answering here; wait for that or stop it'), { code: 'BUSY' });
      const said = await ideas.say({ alone: true, show, first: async () => `Nobody is here: ask nothing. ${parts.known.fresh.length ? 'First get to know the recordings that have no note. ' : ''}What comes in the next message, and has to fit all you gather:\n${text}\n\n${await lotsFor(gather, 1)}`, text: `Nobody is here: ask nothing. ${text}\n\n${choose(1)}` });
      if (said.stopped) throw stopped();
      if (said.trouble) { const e = troubled(said); throw Object.assign(e, { message: whyNot(e), isTurkish: true }); }
      const id = said.added.find((x) => { const i = findIdea(readStudio(root), x); return i.scenes.length && !isPost(i); }) ?? fail(`${namesOf(said.by ?? byOf(claude.model())).name} had no idea this time`);
      await change(id, (i) => Object.assign(i, { slot, by: 'rule', state: 'approved', approvedAt: new Date(now()).toISOString() }));
      begin();
      return id;
    },
    ideaFor: (slot) => readStudio(root).ideas.findLast((i) => i.slot === slot && i.state !== 'dropped' && !isPost(i)) ?? null,
    // It belongs to its day no more. What was made of it stays, and what was not begun is an idea again.
    release: (id) => change(id, (i) => { delete i.slot; if (i.state === 'approved' && !i.work && !i.files?.length) i.state = 'new'; }),
    words: (x) => writeWords(root, { hands, claude, ...x }),
    async close() { again = false; stop?.abort(); await job; await ideas.close(); closed = true; await bench?.hands.close(); await hands.close(); },
  };
}
