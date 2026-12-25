// The calendar: which film is posted where and when, and the rules that have films made for their days. Nothing goes out without the
// yes of the user: for this film, or for all films of a rule. And nothing goes out twice: before the step that cannot be taken back
// it is written down, and after a broken line the place is asked first.
import { statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { readKept } from '../cache.mjs';
import { datesOf, dayOf, sayRule, slotOf } from '../dates.mjs';
import { fail, UserError } from '../errors.mjs';
import { Refused } from '../post/line.mjs';
import { PLACES } from '../post/places.mjs';
import { writeAtomic } from '../project.mjs';
import { filmFile, markOf } from './outputs.mjs';
import { inTurkish } from './turkish.mjs';

const [MIN, HOUR, DAY] = [60_000, 3_600_000, 86_400_000];
const LATE = 2 * HOUR; // after that it is not posted any more without asking
const EARLY = 3 * DAY; // so long before its time a film goes to the places that keep it until then
const CLOSE = 45 * MIN; // and not when its time is nearer than this: they want to have it a while before
const AGAIN = [1, 5, 15]; // minutes until it is tried again, the last of them over and over
const KEPT = 400 * DAY;
const OUT = ['posted', 'draft'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const sayDay = (ms) => { const d = new Date(ms); return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
// The yes was taken back, the film became another one or its hour went by before it was out.
class Halt extends Error { constructor(how) { super(how); this.how = how; } }
const pause = (tries) => AGAIN[Math.min(tries, AGAIN.length) - 1] * MIN;

// vault: the accounts. facts(file): { seconds, w, h } of a film. studioOf(root): the studio of a folder, null while it cannot be
// had; see studio.mjs. notify(text): something that the user should hear of, also when no window is open. every: how often it looks by itself what is due, in milliseconds.
export async function openCalendar({ home, vault, facts, studioOf, tell, notify = () => {}, now = Date.now, wait = (ms) => sleep(ms, undefined, { ref: false }), every = 20_000 }) {
  const file = join(home, 'calendar.json');
  const { value: kept, aside } = readKept(file);
  // A calendar that begins anew must not take up the names of an old one: the studio keeps the films of a rule under them.
  const state = { next: now(), posts: [], rules: [], ...kept };
  if (aside) notify('Takvimin dosyası bozulmuş, boş başlıyor.');
  state.posts = state.posts.filter((p) => (p.at ?? 0) > now() - KEPT);
  const running = new Map(); // what is being done: name -> promise
  const held = new Set(); // posts that the user is changing: nothing of them is begun meanwhile
  let closed = false;

  const find = (id) => state.posts.find((p) => p.id === id) ?? fail(`no such post: ${id}`);
  const ruleOf = (p) => state.rules.find((r) => r.id === p.rule);
  const timeOf = (p, s) => s.at ?? p.at;
  // It is there already, and does not come back by a word from here.
  const isFixed = (s) => s.state === 'planned' && !PLACES[s.platform].gives;
  // Something may still come of it, or has to be decided.
  const isOpen = (s) => ['waiting', 'missed', 'failed', 'sending'].includes(s.state) || (s.state === 'planned' && !s.back);
  const isUntouched = (p) => p.sends.every((s) => ['waiting', 'missed', 'failed'].includes(s.state));

  // ---- what is shown and kept

  function shown() {
    const accounts = vault.list().map((a) => ({ ...a, wide: PLACES[a.platform].wide === true }));
    return {
      accounts, lost: vault.lost, aside: aside ? basename(aside) : null,
      posts: state.posts.map(({ id, slot, root, idea, film, title, text, at, ok, rule, phase, why, late, sends }) => ({
        id, slot: slot ?? null, root, idea: idea ?? null, film, title, text, at, rule: rule ?? null, why: why ?? null, phase: ok ? 'set' : phase, byRule: ok === 'rule', late: late === true,
        sends: sends.map((s) => ({ account: s.account, platform: s.platform, who: accounts.find((a) => a.id === s.account)?.name ?? null, name: s.name, state: s.state, at: s.at ?? null, url: s.url ?? null, why: s.why ?? null, mark: s.mark ?? null, undo: s.state === 'planned' && s.undo === true, back: s.state === 'planned' && s.back === true, fixed: isFixed(s), again: s.state === 'waiting' && s.next > now() ? s.next : null })),
      })),
      rules: state.rules.map((r) => ({ ...r, says: sayRule(r), missing: r.accounts.filter((a) => !vault.get(a)).length, next: r.on ? datesOf(r, now(), now() + 370 * DAY)[0] ?? null : null })),
    };
  }
  function save() {
    writeAtomic(file, JSON.stringify(state, null, 1));
    if (!closed) tell(shown());
  }
  const start = (name, work) => {
    if (running.has(name)) return;
    running.set(name, (async () => { try { await work(); } catch (e) { console.error(e); } finally { running.delete(name); save(); } })());
  };

  // ---- one film to one account

  // The account with a key that is good for a while. One after the other: a key that was renewed is not good a second time.
  const turns = new Map();
  function account(id) {
    const mine = (turns.get(id) ?? Promise.resolve()).then(() => keyFor(id));
    turns.set(id, mine.catch(() => {}));
    return mine;
  }
  async function keyFor(id) {
    const a = vault.get(id);
    if (!a) throw vault.lost ? new Refused('Windows does not open the accounts just now', { arrived: false, kind: 'busy' }) : new Refused('this account is not here any more', { arrived: false });
    const more = await PLACES[a.platform].fresh({ creds: a.creds, app: a.app, expires: a.expires, now: now() });
    if (more) await vault.change(id, more);
    return { ...a, ...more };
  }
  const filmOf = async (p, s) => { const path = filmFile(p.root, s.name); return { file: path, size: statSync(path).size, ...await facts(path) }; };
  const isEarly = (p, s) => PLACES[s.platform].ahead && timeOf(p, s) - now() > CLOSE;

  const titleOf = (p) => `“${p.film || p.title || 'Film'}”`;
  const failed = (s, why) => { const p = state.posts.find((x) => x.sends.includes(s)); if (p) notify(`${titleOf(p)} paylaşılamadı: ${why}`); return Object.assign(s, { state: 'failed', why, next: null, sure: false }); };
  async function refused(s, e) {
    if (e.kind !== 'login') return failed(s, inTurkish(e));
    await vault.change(s.account, { trouble: 'login' });
    return failed(s, `${PLACES[s.platform].name} anahtarı artık geçmiyor. Panelde bu hesabı yeniden bağla, sonra burada “Hesapları panelden al” düğmesine bas.`);
  }
  const later = (s, why) => { s.tries = (s.tries ?? 0) + 1; Object.assign(s, { state: 'waiting', sure: false, remote: null, why, next: now() + pause(s.tries) }); };

  const CHANGED = 'Film sen onayladıktan sonra değişti.';
  // What is wrong with the file by now, if it is not the one the user said yes to.
  const MISSING = 'Filmin dosyası yerinde değil. Bulunduğu disk takılı mı?';
  const strange = (p, s) => { try { return markOf(filmFile(p.root, s.name)) === s.mark ? null : CHANGED; } catch { return MISSING; } };
  const missed = (p, s) => { Object.assign(s, { state: 'missed', next: null, sure: false }); notify(`${titleOf(p)} saatinde paylaşılamadı. Takvim’den şimdi paylaşabilirsin.`); };

  async function deliver(p, s) {
    const no = strange(p, s);
    // A disk may be put in again; a film that became another one was not agreed to.
    if (no) return no === MISSING ? later(s, no) : failed(s, no);
    Object.assign(s, { state: 'sending', sure: false, remote: null, why: null, none: 0, asked: null, word: false });
    save();
    const hour = timeOf(p, s);
    const at = isEarly(p, s) ? hour : null;
    // Much can happen between the start and the step that counts: it takes minutes, or a night with the computer asleep.
    // A film that takes hours on a slow line goes on; one between whose steps hours went by was asleep.
    let last = now();
    const still = () => {
      if (!p.ok || s.away || !state.posts.includes(p) || !p.sends.includes(s)) throw new Halt('gone');
      if (s.moved || timeOf(p, s) !== hour) throw new Halt('moved');
      if (now() - hour > LATE && now() - last > LATE) throw new Halt('late');
      last = now();
      if (strange(p, s)) throw new Halt('strange');
    };
    try {
      const who = await account(s.account);
      still();
      const film = await filmOf(p, s);
      const [no] = PLACES[s.platform].fits(film, p, who);
      if (no) return failed(s, inTurkish({ message: no }));
      const got = await PLACES[s.platform].send({ account: who, film, title: p.title, text: p.text, at, wait, still, commit: async (remote) => { still(); Object.assign(s, { sure: true, remote }); save(); } });
      came(p, s, got);
    } catch (e) {
      if (e instanceof Halt) {
        waitsAgain(s);
        return e.how === 'late' ? missed(p, s) : e.how === 'strange' ? strange(p, s) === MISSING ? later(s, MISSING) : failed(s, CHANGED) : null;
      }
      if (!(e instanceof Refused)) { if (!(e instanceof UserError)) console.error(e); if (s.sure) return ask(p, s); return failed(s, inTurkish(e)); }
      if (e.kind === 'login' || e.kind === 'no') return refused(s, e);
      // Nothing can have come of it: once more, in a while.
      if (!s.sure || !e.arrived || e.status === 429) return later(s, inTurkish(e));
      return ask(p, s);
    }
    return null;
  }
  // Nothing came of it. moved: the rule had got another hour meanwhile, and it is that one now.
  const waitsAgain = (s) => { if (s.moved) { delete s.moved; s.at = null; } return Object.assign(s, { state: 'waiting', sure: false, remote: null, why: null, next: null }); };
  // What a place says that has become of it. Should the yes have been taken back while it went, what waits there comes back, too.
  function came(p, s, said) {
    Object.assign(s, { state: said.state, remote: said.remote ?? s.remote, url: said.url ?? s.url, sure: false, why: null, next: null, tries: 0, asked: null, doneAt: now() });
    if (s.state === 'draft' && s.platform === 'youtube') s.why = 'YouTube bu videoyu gizli tuttu. YouTube Studio’dan herkese açık yap.';
    if (s.state === 'planned' && (!p.ok || s.away)) s.undo = true;
    if (s.moved) { delete s.moved; if (s.state === 'planned') otherHour(p, s); }
  }
  // It waits there for an hour that is not the right one any more. One place gives it back and gets it again; the other keeps it.
  const otherHour = (p, s) => Object.assign(s, { at: s.at ?? p.at }, PLACES[s.platform].gives ? { undo: true, next: null, tries: 0 } : { why: `${PLACES[s.platform].name} bunu geri vermiyor, eski saatinde yayınlanır.` });
  // The line broke at the step that counts, or kurgu itself did. The place knows what came of it, and what it does not know of twice,
  // some minutes apart, did not go out.
  async function ask(p, s) {
    const unclear = (reason) => {
      const why = `${reason}${now() < timeOf(p, s) - MIN ? ' Saati gelmediği için planlanmış gönderilerinde duruyor olabilir, oraya da bak.' : ''}`;
      notify(`${titleOf(p)} gitti mi, belli değil. ${why}`); 
      return Object.assign(s, { state: 'unclear', why, next: null, asked: null });
    };
    s.asked ??= now();
    try {
      const said = await PLACES[s.platform].settle({ account: await account(s.account), remote: s.remote });
      if (!said) return unclear(`${PLACES[s.platform].name} gidip gitmediğini söylemiyor. Sayfana bak.`);
      if (said.state === 'busy') {
        if (now() - s.asked > LATE) return unclear(`${PLACES[s.platform].name} hâlâ bu video üzerinde çalışıyor görünüyor. Sayfana bak.`);
        s.next = now() + 2 * MIN;
        return null;
      }
      if (said.state !== 'none') return came(p, s, said);
      s.none = (s.none ?? 0) + 1;
      if (s.none >= 2) return Object.assign(waitsAgain(s), { tries: 0, asked: null });
      s.next = now() + 2 * MIN;
    } catch (e) {
      if (['login', 'no'].includes(e.kind) || !(e instanceof Refused) || now() - s.asked > LATE) return unclear(`Gidip gitmediği öğrenilemedi: ${inTurkish(e)}`);
      s.tries = (s.tries ?? 0) + 1;
      s.next = now() + pause(s.tries);
    }
    return null;
  }
  // Whether what waited there for its time is out now.
  async function followUp(p, s) {
    s.next = now() + 30 * MIN;
    let [why, patient] = [null, DAY];
    try {
      const said = await PLACES[s.platform].settle({ account: await account(s.account), remote: s.remote });
      // The user is changing it just now, and looks for themselves.
      if (held.has(p) || s.state !== 'planned') { s.next = null; return; }
      if (said?.state === 'posted') Object.assign(s, { state: 'posted', url: said.url ?? s.url, why: null, next: null, undo: false, doneAt: now() });
      else if (said?.state === 'none' && (s.undo || s.remote?.leaving) && !s.away) isBack(s);
      else if (said?.state === 'none' && (s.back || s.undo)) p.sends = p.sends.filter((x) => x !== s);
      else if (said?.state === 'planned' && now() < timeOf(p, s)) { delete s.remote.leaving; s.next = null; } // it never heard that it was to delete it
      else if (!said && s.word) Object.assign(s, { state: 'posted', next: null, doneAt: now() });
      else if (said?.state === 'none') failed(s, `${PLACES[s.platform].name} bu videoyu yayınlamadı ya da video orada silindi.`);
      else why = `${PLACES[s.platform].name} bunu hâlâ yayınlamamış görünüyor. Sayfana bak.`;
      drop(p);
    } catch (e) {
      if (e.kind === 'login' && vault.get(s.account)) await vault.change(s.account, { trouble: 'login' });
      if (['login', 'no'].includes(e.kind)) patient = HOUR;
      why = `Yayınlandı mı, öğrenilemedi: ${inTurkish(e)}`;
    }
    if (why && now() - timeOf(p, s) > patient) { Object.assign(s, { state: 'unclear', next: null, why, undo: false }); notify(`${titleOf(p)} yayınlandı mı, belli değil. ${why}`); }
  }
  const stays = (s) => Object.assign(s, { back: true, undo: false, why: `${PLACES[s.platform].name} bunu geri vermiyor. ${s.platform === 'youtube' ? 'YouTube Studio’dan' : 'Kendi sayfandan'} sil, yoksa saatinde yayınlanır.` });
  const isBack = (s) => Object.assign(s, { state: 'waiting', at: null, undo: false, remote: null, url: null, next: null, tries: 0, sure: false, why: null });
  // Tells the place to delete it. That it was told is written down before: when the answer is lost, the place says next time that there is
  // no such film, and that is good news then.
  async function withdrawn(s) {
    const [was, who] = [s.remote, await account(s.account)];
    s.remote = { ...was, leaving: true };
    save();
    try { const gone = await PLACES[s.platform].withdraw({ account: who, remote: was }); if (!gone) s.remote = was; return gone; } catch (e) {
      if (e instanceof Refused && (!e.arrived || ['login', 'no'].includes(e.kind))) s.remote = was;
      throw e;
    }
  }
  // Takes back what waits in a place for its time and has no yes any more.
  async function callBack(p, s) {
    s.tries = (s.tries ?? 0) + 1;
    s.next = now() + pause(s.tries);
    try {
      const gone = await withdrawn(s);
      if (!gone) stays(s); else if (s.away) p.sends = p.sends.filter((x) => x !== s); else { isBack(s); if (!p.ok && p.phase === 'set') p.phase = 'asks'; }
      drop(p);
    } catch (e) { if (e.kind === 'login' && vault.get(s.account)) await vault.change(s.account, { trouble: 'login' }); s.why = `Oradan geri alınamadı: ${inTurkish(e)}`; }
  }
  // What a rule had said yes to needs the user from now on, unless all of it is out.
  function unsay(p, why = null) {
    if (!p.sends.some((s) => isOpen(s) || s.state === 'unclear')) return;
    Object.assign(p, { ok: false, phase: 'asks', why });
    for (const s of p.sends) if (s.state === 'planned') Object.assign(s, { undo: true, next: null, tries: 0 });
    isOver(p);
  }
  // A post nothing is left of goes; one of a rule stays, or the rule would have another film made for that day.
  const drop = (p) => { if (p.sends.length) return; if (p.rule) { p.ok = false; p.phase = 'skipped'; } else state.posts = state.posts.filter((x) => x !== p); };

  // Nothing is left of it that the user could say yes to.
  function isOver(p) {
    if (p.phase !== 'asks' || p.ok || !p.sends.length || p.sends.some(isOpen)) return false;
    Object.assign(p, { phase: 'set', why: null, late: false });
    return true;
  }

  // The film of a day that is not wanted any more belongs to that day no longer. Where the studio cannot be had, nothing is made either.
  async function letGo(p) {
    try { const studio = await studioOf(p.root); const idea = studio?.ideaFor(p.slot); if (idea) await studio.release(idea.id); } catch (e) { console.error(e); }
  }

  function lookAt(p) {
    if (held.has(p)) return false;
    // An account that the rule has no longer, and nothing went there.
    if (p.sends.some((s) => s.away && s.state === 'waiting')) { p.sends = p.sends.filter((s) => !s.away || s.state !== 'waiting'); drop(p); return true; }
    if (p.ok && isUntouched(p) && p.sends.some((s) => s.state === 'waiting')) {
      // What the user said yes to is this film and no other.
      const why = p.sends.map((s) => strange(p, s)).find((x) => x === CHANGED);
      if (why) { Object.assign(p, { ok: false, phase: 'asks', why }); notify(`${titleOf(p)} yeniden onayını bekliyor. ${why}`); return true; }
    }
    let moved = isOver(p);
    if (!p.ok && p.phase === 'asks' && p.at < now() && !p.late) { p.late = true; moved = true; }
    for (const s of p.sends) {
      const busy = running.has(s.account);
      const due = (s.next ?? 0) <= now();
      if (busy) continue;
      if (s.state === 'planned') {
        // Shortly before its time it may be out already, and then it is no longer to be taken away.
        if (s.undo && now() < timeOf(p, s) - MIN) { if (due) start(s.account, () => callBack(p, s)); } else if ((now() > timeOf(p, s) + 5 * MIN || s.remote?.leaving) && due) start(s.account, () => followUp(p, s));
        continue;
      }
      if (s.state === 'sending') {
        if (!s.sure) { s.state = 'waiting'; moved = true; } else if (due) { start(s.account, () => ask(p, s)); continue; } else continue;
      }
      if (s.state !== 'waiting' || !p.ok) continue;
      const at = timeOf(p, s);
      if (now() - at > LATE) { missed(p, s); moved = true; } else if (due && (now() >= at || (isEarly(p, s) && at - now() <= EARLY))) start(s.account, () => deliver(p, s));
    }
    return moved;
  }

  // ---- the films of the rules

  const orderFor = (r, p) => {
    const before = state.posts.filter((x) => x.rule === r.id && x !== p && x.film).slice(-12).map((x) => `"${x.film}"`);
    return `The user has set a rule: ${sayRule(r)} a film goes out. The one for ${sayDay(p.at)} is to be made now. What kind of film they want: ${r.like}\nThink up exactly one idea for it and store it with "idea add". ${before.length ? `The films of this rule so far: ${before.join(', ')}. It must be another idea than all of these, and told in another way than the last one.` : 'It is the first film of this rule.'} It must also differ from every idea stored here. If the day itself means something to those who will watch it, use that.`;
  };
  // Which file an account gets: upright or lying, whatever suits the place, if there is one of it.
  const fileFor = (platform, files) => {
    const is = (test) => files.find((f) => { const [w, h] = f.shape.split(':').map(Number); return test(w / h); });
    return (PLACES[platform].wide ? is((x) => x > 1) ?? is((x) => x === 1) : is((x) => x < 1) ?? is((x) => x === 1)) ?? files[0];
  };
  const NOBODY = 'Kuralın hesapları artık burada değil.';
  const sendFor = (p, a) => { const { name } = fileFor(a.platform, p.files); return { account: a.id, platform: a.platform, name, mark: markOf(filmFile(p.root, name)), state: 'waiting' }; };
  async function ready(p, r, idea, studio) {
    const name = (f) => f.name.replace(/^Bitenler\//, '');
    const accountsOf = () => vault.list().filter((a) => (r?.accounts ?? []).includes(a.id));
    p.film = idea.title;
    if (!p.text) {
      try {
        const { title, text } = await studio.words({ idea: idea.id, name: name(fileFor('instagram', idea.files)), platforms: accountsOf().map((a) => a.platform) });
        if (isGone(p, idea.id)) return;
        Object.assign(p, { title, text });
      } catch (e) {
        if (!(e instanceof UserError) && !e.code) console.error(e);
        if (isGone(p, idea.id)) return;
        p.wordless = (p.wordless ?? 0) + 1;
        if (p.wordless < 3) { p.next = now() + pause(p.wordless); return; }
        Object.assign(p, { title: p.title || idea.title, text: '' });
      }
    }
    // Which accounts the rule has now: it may have been changed while the text was written.
    p.files = idea.files.map((f) => ({ shape: f.shape, name: name(f) }));
    let [sends, why] = [[], null];
    do {
      sends = accountsOf().map((a) => sendFor(p, a));
      why = !p.text ? 'Metni yazılamadı. Metni sen yaz.' : !sends.length ? NOBODY : null;
      for (const s of sends) if (!why) { const [no] = PLACES[s.platform].fits(await filmOf(p, s), p, vault.get(s.account)); if (no) why = inTurkish({ message: no }); }
      if (isGone(p, idea.id)) return;
      // Looking at the films takes a while, too.
    } while (accountsOf().map((a) => a.id).join() !== sends.map((s) => s.account).join());
    // While this was written the rule may have been switched off, and the hour may have passed.
    const own = r && state.rules.includes(r) && r.on && r.self && !why && now() < p.at;
    Object.assign(p, { idea: idea.id, sends, why, phase: 'asks', ok: own ? 'rule' : false, wordless: 0, next: null });
    if (!own) notify(`${titleOf(p)} hazır, onayını bekliyor.`);
  }
  // The user may have left this day out, or asked for another film, while something was waited for.
  const isGone = (p, idea) => !state.posts.includes(p) || p.phase !== 'making' || (idea !== undefined && p.idea !== idea);
  // What goes wrong here is not tried again every few seconds, and the user can read what it was.
  async function make(p, studio) {
    try { await filmFor(p, studio); } catch (e) {
      if (!(e instanceof UserError) && !e.code) console.error(e);
      Object.assign(p, { why: inTurkish(e), next: now() + 15 * MIN });
    }
  }
  const OFF = { phase: 'skipped', why: 'Kural kapatıldı.', off: true };
  async function filmFor(p, studio) {
    const r = ruleOf(p);
    const idea = studio.ideaFor(p.slot);
    if (idea) p.idea = idea.id;
    if (idea?.state === 'done') return ready(p, r, idea, studio);
    if (idea?.state === 'new') { p.why = 'Bu fikri Stüdyo’da sıradan çıkardın. Orada onaylarsan film yapılır.'; return null; }
    if (idea && idea.state !== 'failed') { p.why = null; if (!studio.working && studio.rest <= now()) studio.start(); return null; }
    if (!r?.on) { Object.assign(p, OFF); return null; }
    if (idea) {
      p.fails = (p.fails ?? 0) + 1;
      if (p.fails >= 2) { Object.assign(p, { phase: 'nofilm', why: idea.note ?? null }); return null; }
      await studio.release(idea.id);
      p.idea = null;
    }
    p.why = null;
    try {
      const id = await studio.commission({ slot: p.slot, text: orderFor(r, p), show: `Kural: ${sayRule(r)}. ${dayOf(p.at).split('-').reverse().join('.')} için bir film düşün.` });
      if (isGone(p) || !state.rules.includes(r) || !r.on) {
        await studio.release(id);
        if (!isGone(p)) Object.assign(p, OFF);
        return null;
      }
      Object.assign(p, { idea: id, blank: 0 });
    } catch (e) {
      if (isGone(p)) return null;
      if (e.code === 'STOPPED') { p.next = now() + 15 * MIN; return null; }
      // The one with the ideas talks with the user; that does not take long.
      if (e.code === 'BUSY') { Object.assign(p, { why: 'Fikirci seninle konuşuyor, bitince başlayacak.', next: now() + MIN }); return null; }
      p.why = `Fikir bulunamadı: ${e.isTurkish ? e.message : inTurkish(e)}`;
      p.next = Math.max(now() + 15 * MIN, e.resets ? e.resets * 1000 + MIN : 0);
      // That nobody can be asked just now goes by. One who was asked and has no idea is not asked for ever, and one that did what it may
      // not do is not let in again while nobody is there.
      if (!['limit', 'login', 'server', 'missing'].includes(e.kind) && (p.blank = (p.blank ?? 0) + (e.kind === 'loose' ? 4 : 1)) >= 4) Object.assign(p, { phase: 'nofilm', next: null });
    }
    return null;
  }
  async function lookAtRules() {
    let moved = false;
    for (const r of state.rules) {
      if (!r.on) continue;
      // Not for a day that is so near that no film could be ready for it.
      for (const at of datesOf(r, now() + HOUR, now() + r.ahead * DAY)) {
        const slot = slotOf(r, at);
        if (state.posts.some((p) => p.slot === slot)) continue;
        state.posts.push({ id: `p${state.next++}`, root: r.root, rule: r.id, slot, film: null, title: '', text: '', at, ok: false, phase: 'making', sends: [] });
        moved = true;
      }
    }
    for (const p of [...state.posts]) {
      if (!p.slot || p.phase !== 'making' || held.has(p) || running.has(p.id) || (p.next ?? 0) > now()) continue;
      try { moved = await toMake(p) || moved; } catch (e) {
        // One folder that cannot be opened must not keep the others waiting.
        if (!(e instanceof UserError)) console.error(e);
        Object.assign(p, { why: inTurkish(e), next: now() + 5 * MIN });
        moved = true;
      }
      if (closed) return moved;
    }
    return moved;
  }
  // Has the film for this day made, as far as that can be done now. Says whether something is different from before.
  async function toMake(p) {
    if (!p.idea && p.at < now()) { Object.assign(p, { phase: 'skipped', why: 'O gün Kurgu kapalıydı, film yapılmadı.' }); return true; }
    const studio = await studioOf(p.root, { open: true });
    if (closed || isGone(p) || held.has(p)) return false;
    if (!studio) {
      const why = 'Bu kuralın klasörü açılınca başlayacak.';
      const moved = p.why !== why;
      p.why = why;
      return moved;
    }
    const idea = studio.ideaFor(p.slot);
    if (p.at < now() && idea?.state === 'new') { Object.assign(p, { phase: 'skipped', why: 'Fikri sıradan çıkarmıştın, film yapılmadı.' }); return true; }
    if (!(studio.rest > now()) || idea?.state === 'done') start(p.id, () => make(p, studio));
    return false;
  }
  // A film the user wants changed is made once more, as long as it is nowhere yet. Only where the studio is open can that have been said.
  async function rethink(p) {
    if (!(p.phase === 'asks' && p.slot && p.idea && p.sends.length && isUntouched(p) && p.at > now() - 14 * DAY) || held.has(p)) return false;
    const studio = await studioOf(p.root, { open: false });
    if (held.has(p) || !isUntouched(p) || !['approved', 'making'].includes(studio?.ideaFor(p.slot)?.state)) return false;
    Object.assign(p, { ok: false, phase: 'making', why: null, sends: [] });
    return true;
  }

  let looking = null;
  const look = () => {
    looking ??= (async () => {
      if (closed) return;
      let moved = false;
      // What is due comes first, whatever is the matter with a folder or a rule.
      for (const p of [...state.posts]) try { moved = await rethink(p) || moved; } catch (e) { console.error(e); }
      if (closed) return;
      for (const p of [...state.posts]) try { moved = lookAt(p) || moved; } catch (e) { console.error(e); }
      if (moved) save();
      if (await lookAtRules()) save();
    })().finally(() => { looking = null; });
    return looking;
  };
  const timer = every ? setInterval(() => { look().catch((e) => console.error(e)); }, every) : null;
  timer?.unref();

  // ---- what the user does

  // Films for accounts, looked at from all sides before anything is written down.
  // marks: how each file was when the user looked at it.
  async function sendsFrom({ root, sends, title, text, marks }) {
    const list = Object.entries(sends ?? {});
    if (!list.length) fail('choose at least one account');
    const found = [];
    const wrong = {};
    for (const [id, name] of list) {
      const a = vault.get(id) ?? fail(`no such account: ${id}`);
      const s = { account: id, platform: a.platform, name: String(name), state: 'waiting' };
      s.mark = markOf(filmFile(root, s.name));
      if (marks?.[s.name] && marks[s.name] !== s.mark) fail('this film has changed meanwhile; look at it again');
      const no = PLACES[a.platform].fits(await filmOf({ root }, s), { title, text }, a);
      if (no.length) wrong[id] = no;
      found.push(s);
    }
    return { found, wrong };
  }
  const words = ({ title, text }) => ({ title: String(title ?? '').replace(/\s+/g, ' ').trim().slice(0, 100), text: String(text ?? '').trim() });
  const timeFrom = (at) => {
    if (at === null || at === undefined) return now();
    if (!Number.isFinite(Number(at)) || Number(at) > now() + 365 * DAY) fail('that time cannot be read');
    if (Number(at) < now() - 2 * MIN) fail('that time is over');
    return Number(at);
  };
  const notNow = (p) => { if (p.sends.some((s) => s.state === 'sending')) fail('this film is being sent just now'); };
  // While the user changes a post nothing of it is begun: what is taken back at one place must not go out at another.
  async function holding(p, work) {
    notNow(p);
    if (held.has(p)) fail('this film is being changed just now');
    held.add(p);
    try { return await work(); } finally { held.delete(p); }
  }
  const settleOf = async (s) => PLACES[s.platform].settle({ account: await account(s.account), remote: s.remote });
  // What waits in a place for its time. When that has come it may be out already, and what is out is not taken away.
  async function waitsThere(p) {
    for (const s of p.sends.filter((x) => x.state === 'planned' && now() >= timeOf(p, x) - MIN)) {
      const said = await settleOf(s);
      if (said?.state !== 'posted') fail('this film is coming out just now; look again in a few minutes');
      Object.assign(s, { state: 'posted', url: said.url ?? s.url, why: null, next: null, undo: false, doneAt: now() });
    }
    return p.sends.filter((s) => s.state === 'planned' && !s.back);
  }
  // Takes it back there. What a place does not give back stays.
  async function takeBack(sends) {
    for (const s of sends) {
      // Should the user leave it at that when the answer does not come, the place is asked in a while whether the film is there still.
      try { if (await withdrawn(s)) isBack(s); else stays(s); } catch (e) { if (s.remote?.leaving) s.next = now() + 10 * MIN; throw e; }
    }
  }
  const set = (p, x) => holding(p, () => become(p, x));
  async function become(p, { sends, at, marks, ...more }) {
    const { title, text } = words(more);
    const { found, wrong } = await sendsFrom({ root: p.root, sends, title, text, marks });
    const [no] = Object.values(wrong).flat();
    if (no) fail(no);
    const time = timeFrom(at);
    const there = await waitsThere(p);
    // What a place does not give back stays there as it is, whatever is changed here.
    const fixed = p.sends.filter(isFixed);
    const tied = fixed.find((s) => found.some((f) => f.account === s.account));
    if (tied) fail(`${PLACES[tied.platform].name} has this film already; take it back there first`);
    const out = p.sends.filter((s) => [...OUT, 'unclear'].includes(s.state));
    if (!found.some((f) => !out.some((s) => s.account === f.account))) fail('this film is out already');
    await takeBack(there.filter((s) => !fixed.includes(s)));
    for (const s of p.sends) if (fixed.includes(s) || s.state === 'unclear') s.at = timeOf(p, s);
    out.push(...fixed);
    Object.assign(p, { title, text, at: time, ok: 'user', phase: 'set', why: null, late: false, next: null, sends: [...out, ...found.filter((f) => !out.some((s) => s.account === f.account))] });
    return p;
  }

  tell(shown());
  return {
    look,
    async idle() { while (running.size) await Promise.allSettled([...running.values()]); },
    get parts() { return shown(); },
    refresh: () => tell(shown()),
    // Whether something is to be done without anybody there.
    get waiting() { return state.rules.some((r) => r.on) || state.posts.some((p) => p.sends.some((s) => (p.ok && s.state === 'waiting') || s.state === 'sending' || (s.state === 'planned' && s.undo))); },
    // Something runs that must not be cut short.
    get busy() { return running.size > 0; },
    get sending() { return state.posts.some((p) => p.sends.some((s) => s.state === 'sending' && running.has(s.account))); },
    // What the places say to a post, before it is one: { account: [why not] }.
    async check(x) { const { wrong } = await sendsFrom({ ...x, ...words(x) }); return Object.fromEntries(Object.entries(wrong).map(([k, list]) => [k, list.map((message) => inTurkish({ message }))])); },
    // sends: { account: file }. at: null for now. id: a post that is there already and becomes this.
    async share({ id, root, idea, film, ...x }) {
      const p = id ? find(id) : { id: null, root, idea: idea ?? null, film: film ?? String(Object.values(x.sends ?? {})[0] ?? '').split('/')[0], sends: [] };
      await set(p, x);
      const isNew = !p.id;
      if (isNew) { p.id = `p${state.next++}`; state.posts.push(p); }
      // Where it cannot be written down the user hears so, and presses once more: this one must not go out beside that.
      try { save(); } catch (e) { if (isNew) state.posts = state.posts.filter((x) => x !== p); throw e; }
      return { id: p.id };
    },
    // The yes to a film that waits for it. One whose time is over goes at once.
    async approve({ id, ...x }) {
      const p = find(id);
      if (p.phase !== 'asks' || p.ok) fail('this post does not wait for a yes');
      await set(p, { title: p.title, text: p.text, sends: Object.fromEntries(p.sends.filter((s) => !isFixed(s)).map((s) => [s.account, s.name])), at: p.at < now() ? null : p.at, ...x });
      save();
    },
    // The user looked and saw whether it went out.
    settled({ id, account: who, went }) {
      if (running.has(who)) fail('this film is being sent just now');
      const p = find(id);
      const s = p.sends.find((x) => x.account === who && x.state === 'unclear') ?? fail('nothing is unclear there');
      const isAhead = () => now() < timeOf(p, s) - MIN;
      // Before its time it can only wait there. word: the user has seen it, whatever the place says or does not say.
      if (went === true) { came(p, s, { state: PLACES[s.platform].ahead && isAhead() ? 'planned' : 'posted' }); s.word = true; } else {
        delete s.away;
        Object.assign(waitsAgain(s), { tries: 0, none: 0 });
        if (!isAhead()) s.at = now();
        if (!p.ok && p.phase === 'set') p.ok = 'user';
      }
      save();
    },
    // The user took it away there. The place is asked: it would come out otherwise, and here nobody would know. Of one that is there only by
    // the word of the user it may know nothing, and then that word holds for this, too.
    async gone({ id, account: who }) {
      const p = find(id);
      await holding(p, async () => {
        const s = p.sends.find((x) => x.account === who && x.state === 'planned') ?? fail('nothing waits there');
        const said = await settleOf(s);
        if (said ? said.state !== 'none' : !s.word) fail(`${PLACES[s.platform].name} still has this film`);
        p.sends = p.sends.filter((x) => x !== s);
        drop(p);
        save();
      });
    },
    // Not at all, then. What is out stays on the list, and what a place does not give back, too: these are named, in stays.
    async withdraw({ id }) {
      const p = find(id);
      return holding(p, async () => {
        // It must not go out elsewhere because one place cannot be reached; that one is asked again.
        try { await takeBack(await waitsThere(p)); } catch (e) { unsay(p); save(); throw e; }
        p.sends = p.sends.filter((s) => s.back || [...OUT, 'unclear'].includes(s.state));
        // Should it turn out to be there, it is called back.
        for (const s of p.sends) if (s.state === 'unclear') { s.away = true; p.ok = false; }
        const wasMade = p.phase === 'making';
        drop(p);
        isOver(p);
        save();
        if (p.rule && wasMade) await letGo(p);
        return { stays: p.sends.filter((s) => s.state === 'planned').map((s) => PLACES[s.platform].name) };
      });
    },
    // ---- the rules
    // A rule that is changed or gone says yes to nothing any more that it does not say now.
    async rule({ id, ...x }) {
      const old = id ? state.rules.find((r) => r.id === id) ?? fail(`no such rule: ${id}`) : null;
      const r = { days: [], dates: [], every: 1, self: false, ahead: 3, on: true, from: dayOf(now()), ...old, ...x };
      const whole = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;
      if (r.dates.some((d) => !whole(d, 1, 31))) fail('the days of a month are 1 to 31');
      if (r.days.some((d) => !whole(d, 1, 7)) || !(r.days.length || r.dates.length)) fail('choose at least one day');
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time)) fail('give a time like 19:00');
      if (!whole(r.every, 1, 12)) fail('every is 1 to 12 weeks');
      if (!whole(r.ahead, 1, 14)) fail('ahead is 1 to 14 days');
      r.like = String(r.like ?? '').trim().slice(0, 2000);
      if (!r.like) fail('say what kind of film it is to be');
      if (!r.accounts?.length) fail('choose at least one account');
      // One that is not here any more must not keep the user from switching the rule off.
      if (x.accounts || !old) for (const a of r.accounts) if (!vault.get(a)) fail(`no such account: ${a}`);
      if (typeof r.root !== 'string' || !r.root) fail('a rule needs a folder');
      const { days, dates, time, every: weeks, like, accounts, self, ahead, on, from, root } = r;
      const it = { id: old?.id ?? `r${state.next++}`, root, days, dates, time, every: weeks, like, accounts, self: self === true, ahead, on: on !== false, from };
      if (!old) { state.rules.push(it); save(); return { id: it.id }; }
      const others = old.accounts.join() !== it.accounts.join();
      const hour = old.time !== it.time;
      const mine = state.posts.filter((q) => q.rule === old.id && q.ok !== 'user' && ['making', 'asks'].includes(q.phase));
      if (mine.some((p) => held.has(p))) fail('this film is being changed just now');
      // The days that were left out only because it was off are to have their films again.
      if (it.on && !old.on) state.posts = state.posts.filter((p) => !(p.rule === old.id && p.off && p.phase === 'skipped' && p.at > now()));
      Object.assign(old, it);
      const [gone, added] = [[], []];
      for (const p of mine) {
        const [y, m, d] = p.slot.split(':')[1].split('-').map(Number);
        const fits = datesOf(it, new Date(y, m - 1, d).getTime() - 1, new Date(y, m - 1, d + 1).getTime()).some((at) => slotOf(it, at) === p.slot);
        if (p.phase === 'making' && !fits) { state.posts = state.posts.filter((q) => q !== p); gone.push(p); continue; }
        // What the rule had said yes to in the name of the user needs a rule that still says so.
        if (p.ok === 'rule' && !(it.on && it.self)) unsay(p);
        else if (p.ok === 'rule' && !fits) unsay(p, 'Kuralın günü değişti. Bu film eski gününe hazırlanmıştı.');
        if (fits && hour) {
          const [h, min] = it.time.split(':').map(Number);
          const at = new Date(y, m - 1, d, h, min).getTime();
          if (at > now()) {
            // What is past the step that counts goes there for the old hour, and is looked at once it is there.
            for (const s of p.sends) if (s.state === 'planned') otherHour(p, s); else if ((s.state === 'sending' && s.sure) || s.state === 'unclear') Object.assign(s, { at: s.at ?? p.at, moved: true });
            p.at = at;
          }
        }
        if (!others || !p.files || p.phase === 'making') continue;
        // Its text could not be written: that is tried again, for the places it is for now.
        if (!p.text && isUntouched(p)) Object.assign(p, { ok: false, phase: 'making', sends: [], next: null }); else {
          // What is on its way and has not come to the step that counts does not take it.
          p.sends = p.sends.filter((s) => it.accounts.includes(s.account) || !(['waiting', 'failed', 'missed'].includes(s.state) || (s.state === 'sending' && !s.sure)));
          for (const s of p.sends) if (it.accounts.includes(s.account)) delete s.away; else { s.away = true; if (s.state === 'planned') Object.assign(s, { undo: true, next: null, tries: 0 }); }
          // Who is new gets what the others have already. Once the hour is over that is only asked, and only when the film went nowhere.
          const [isPast, nowhere] = [p.ok === 'rule' && p.at <= now(), !p.sends.length];
          if (!isPast || nowhere) for (const id of it.accounts) { const a = vault.get(id); if (a && !p.sends.some((s) => s.account === id)) try { p.sends.push(sendFor(p, a)); added.push([p, p.sends.at(-1)]); } catch (e) { p.why = inTurkish(e); } }
          if (p.why === NOBODY && p.sends.length) p.why = null;
          if (isPast && nowhere && p.sends.length) { Object.assign(p, { ok: false, why: null }); notify(`${titleOf(p)} hazır, onayını bekliyor.`); }
          drop(p);
        }
      }
      save();
      for (const p of gone) await letGo(p);
      // An account that does not take this film is named now, not when its hour has come.
      for (const [p, s] of added) try {
        const [no] = PLACES[s.platform].fits(await filmOf(p, s), p, vault.get(s.account) ?? {});
        if (no && p.ok && s.state === 'waiting' && p.sends.includes(s)) { failed(s, inTurkish({ message: no })); save(); }
      } catch (e) { console.error(e); }
      return { id: old.id };
    },
    async dropRule({ id }) {
      const r = state.rules.find((x) => x.id === id) ?? fail(`no such rule: ${id}`);
      const mine = state.posts.filter((q) => q.rule === id);
      if (mine.some((p) => held.has(p))) fail('this film is being changed just now');
      state.rules = state.rules.filter((x) => x !== r);
      const gone = mine.filter((p) => p.phase === 'making');
      state.posts = state.posts.filter((q) => !gone.includes(q));
      for (const p of mine) if (p.ok === 'rule') unsay(p, 'Kuralını sildin.');
      save();
      for (const p of gone) await letGo(p);
    },
    // Another film for the same day. The one that is there stays in the studio.
    async another({ id }) {
      const p = find(id);
      if (!p.slot || !ruleOf(p)) fail('only a film of a rule is made anew');
      await holding(p, async () => {
        if (!isUntouched(p) || (p.phase === 'making' && !p.idea)) fail('this film is on its way already');
        const studio = await studioOf(p.root) ?? fail('the folder of this rule is not open');
        Object.assign(p, { phase: 'making', ok: false, idea: null, film: null, title: '', text: '', sends: [], why: null, late: false, fails: 0, wordless: 0, blank: 0, next: null });
        const idea = studio.ideaFor(p.slot);
        if (idea) await studio.release(idea.id);
        save();
      });
    },
    async close() { closed = true; clearInterval(timer); await looking?.catch(() => {}); while (running.size) await Promise.allSettled([...running.values()]); },
  };
}
