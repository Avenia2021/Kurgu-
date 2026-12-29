// What stays while projects come and go: the folders opened lately, the choices of the user, and
// the window that is open.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJsonFile } from '../cache.mjs';
import { fail } from '../errors.mjs';
import { checkLength } from '../inside.mjs';
import { byOf, MODELS, NAMES, namesOf } from '../names.mjs';
import { findAgy } from '../neon.mjs';
import { writeAtomic } from '../project.mjs';
import { choose as keepChoice, chosenIn as choiceIn, letUse, mayUse, setWay, wayOf, WAYS } from '../consent.mjs';
import { postOf, readStudio, rootOf, STUDIO } from '../studio.mjs';
import { findClaude, guideText } from './claude.mjs';
import { guidesOf } from './guides.mjs';
import { findCodex } from './codex.mjs';
import { openCalendar } from './calendar.mjs';
import { openDesk, OWN_FOLDER } from './desk.mjs';
import { filmFacts } from './outputs.mjs';
import { findPanels, readPanel } from './panel.mjs';
import { startServer } from './server.mjs';
import { openStudio } from './studio.mjs';
import { inTurkish } from './turkish.mjs';
import { openSounds } from './sounds.mjs';
import { openSignIn } from './signin.mjs';
import { openVault } from './vault.mjs';

const PAGE = fileURLToPath(new URL('../../app/', import.meta.url));
const same = (a, b) => (process.platform === 'win32' ? resolve(a).toLowerCase() === resolve(b).toLowerCase() : resolve(a) === resolve(b));
const isFolder = (dir) => stat(dir).then((s) => s.isDirectory(), () => false);

// home: where the settings are kept. windows: what only the system can do, see windows.mjs.
// claude: how to start Claude Code, for tests. onLeave: the last window is gone. isSeen(): there is a window, even if it sleeps.
// every: how often the calendar looks what is due.
export async function openHouse({ home, private: own = home, windows, claude, every, onEnter = () => {}, onLeave = () => {}, isSeen = () => false }) {
  const file = join(home, 'app.json');
  // show: whether the folder of a film opens when the film is done.
  // studioModel: who thinks up and makes films. Nobody waits for that, so it is the better one.
  const settings = { recent: [], model: MODELS[0].id, studioModel: MODELS[1].id, show: true, ...readJsonFile(file) };
  if (!Array.isArray(settings.recent)) settings.recent = [];
  if (!Array.isArray(settings.makers)) settings.makers = []; // whom the user lets work in every folder, beside Claude
  if (!WAYS.includes(settings.way)) delete settings.way; // how films are made in folders that were not asked about yet
  if (!MODELS.some((m) => m.id === settings.model)) settings.model = MODELS[0].id;
  if (!MODELS.some((m) => m.id === settings.studioModel)) settings.studioModel = MODELS[1].id;
  mkdirSync(join(own, 'claude'), { recursive: true });
  const written = (name, text) => { const file = join(own, 'claude', name); writeFileSync(file, text); return file; };
  const [guide, freeGuide] = [written('guide.md', guideText()), written('guide-free.md', guideText('editor', { way: 'free' }))];
  const guides = guidesOf(written);
  const postMaker = written('maker-post.md', guideText('maker', { post: true }));
  const makers = Object.fromEntries(WAYS.map((way) => [way, written(`maker-${way}.md`, guideText('maker', { way }))]));
  // Choices that cannot be kept are no reason to stop.
  const save = () => { try { writeAtomic(file, JSON.stringify(settings, null, 1)); } catch (e) { console.error(`the settings were not kept: ${e.message}`); } };

  let desk = null;
  const sounds = openSounds({ home, seal: windows.seal, unseal: windows.unseal, tell: (parts) => tell('service', parts) });
  // The studio of the folder with the recordings; it stays while one of its films is open on the timeline.
  let studio = null;
  // wish: the folder that was asked for while something runs here, until the user has decided.
  // notice: what went wrong before there was a window to tell it.
  let [wish, notice] = [null, null];
  let opening = Promise.resolve();
  let sends = [];
  const tell = (part, value) => { for (const s of sends) s.send({ part, value }); };
  const nameOf = (dir) => basename(dir) || dir;
  // Which film of the studio lies in this folder.
  const filmOf = (dir) => {
    if (!dir || rootOf(dir) === dir) return null;
    try { const i = readStudio(rootOf(dir)).ideas.find((x) => x.folder === basename(dir)); return i ? { id: i.id, title: i.title } : null; } catch { return null; }
  };
  // Somebody else than Claude works only where the user has said yes to it: with this folder, or with all of them.
  const rootNow = () => (desk ? rootOf(desk.dir) : studio?.root ?? null);
  const isAgreed = (root, by) => by === 'claude' || settings.makers.includes(by) || (root !== null && mayUse((...x) => join(root, '.kurgu', ...x), by));
  // The choice of the folder; where there is none, the one made last that holds everywhere.
  const its = (root) => (...x) => join(root, '.kurgu', ...x);
  const choiceOf = (root, what, other) => [root && choiceIn(its(root))[what], settings[what]].find((m) => MODELS.some((x) => x.id === m) && isAgreed(root, byOf(m))) ?? other;
  const talks = (root) => choiceOf(root, 'model', MODELS[0].id);
  const makes = (root) => choiceOf(root, 'studioModel', MODELS[1].id);
  const chosenIn = (root) => ({ model: talks(root), studioModel: makes(root), asks: Object.keys(NAMES).filter((by) => !isAgreed(root, by)) });
  const house = () => ({
    open: desk?.dir ?? null, film: filmOf(desk?.dir), root: studio?.root ?? null, ...chosenIn(rootNow()), models: MODELS, show: settings.show, wish, notice,
    recent: settings.recent.filter((dir) => dir !== (studio?.root ?? desk?.dir)).map((dir) => ({ dir, name: nameOf(dir), there: !gone.has(dir) })),
  });
  const all = () => ({ part: 'all', value: { house: house(), service: sounds.parts, ...(desk?.parts ?? {}), ...(studio ? { studio: studio.parts } : {}), ...(calendar ? { calendar: calendarParts() } : {}) } });
  const here = () => desk ?? fail('no project is open');

  // The calendar comes a little later than the window: Windows takes a while to unlock the accounts.
  let [calendar, itself, signIn] = [null, null, null];
  const calendarParts = (parts = calendar.parts) => ({ ...parts, itself, ...signIn.parts });

  // Which of the folders are gone. A drive that sleeps answers late, so nobody waits for this.
  const gone = new Set();
  let looking = null;
  const lookForFolders = () => {
    looking ??= (async () => {
      for (const dir of [...settings.recent]) {
        const there = await isFolder(dir);
        if (there !== gone.has(dir)) continue;
        if (there) gone.delete(dir); else gone.add(dir);
        tell('house', house());
      }
    })().finally(() => { looking = null; });
  };

  // One folder at a time; a click on another one while the first opens waits for it.
  const inTurn = (work) => { const next = opening.then(work); opening = next.catch(() => {}); return next; };
  const check = async (dir) => { checkLength(dir); if (!await isFolder(dir)) fail(`no such file: ${dir}`); };
  const program = () => claude?.program ?? findClaude();
  // The one in the ChatGPT app lies somewhere else after each update.
  let codex = null;
  const findGpt = async () => { if (!codex || !existsSync(codex[0])) codex = await findCodex(process.env, async () => windows.codex?.()); return codex; };
  const programs = () => claude?.programs ?? { gpt: findGpt, gemini: () => findAgy() };
  const how = () => ({ ...claude, program: program(), programs: programs(), tool: server.tool });
  // The Claude of a film works in the folder of the film, whoever opened it: that is where its programs lie.
  // A post is only drawn: that needs no free code.
  const forFilm = (dir, way, model, deep = false) => { const post = postOf(dir) !== null; return { ...how(), deep, brisk: deep, cwd: dir, model, free: () => !post && way() === 'free', draws: () => way() !== 'plain', get guide() { return post ? postMaker : makers[way() ?? 'closed']; } }; };
  const wayIn = (root) => () => wayOf((...x) => join(root, '.kurgu', ...x));
  // The one the user talks with beside the timeline. What it writes with free code lies in a folder of its own.
  function forTalk(dir) {
    const free = () => wayIn(dir)() === 'free';
    const home = join(own, 'claude');
    return { ...how(), home, free, model: () => talks(dir), get guide() { return free() ? freeGuide : guide; }, get cwd() { return free() ? join(dir, OWN_FOLDER) : home; } };
  }
  function newStudio(root) {
    // A folder keeps whom it was opened with, also when Claude is chosen in another one.
    const others = Object.fromEntries(['model', 'studioModel'].filter((what) => !choiceIn(its(root))[what] && byOf(settings[what]) !== 'claude' && isAgreed(root, byOf(settings[what]))).map((what) => [what, settings[what]]));
    if (Object.keys(others).length) try { keepChoice(its(root), others); } catch (e) { console.error(e); }
    if (settings.way && !wayIn(root)()) try { setWay((...x) => join(root, '.kurgu', ...x), settings.way); } catch (e) { console.error(e); }
    const mine = {};
    return openStudio(root, {
      claude: { ...how(), deep: true, model: () => makes(root), guides, cwd: join(own, 'claude') },
      openDesk: (dir, more) => openDesk(dir, { ...more, sounds, alone: true, claude: forFilm(dir, wayIn(root), () => makes(root), true) }),
      tell: (value) => { if (studio && studio.parts === mine.parts) tell('studio', value); },
      // Nobody looks at it any more when the window is gone; then it makes room for the one that is waiting.
      isOpen(dir) {
        if (!desk || !same(desk.dir, dir)) return false;
        if (!sends.length && !desk.doing.length) open(root).catch((e) => console.error(e));
        return true;
      },
      awake: (on) => windows.awake?.(on, mine),
    }).then((s) => { mine.parts = s.parts; return s; });
  }
  const open = (dir) => inTurn(async () => {
    if (wish || notice) { [wish, notice] = [null, null]; tell('house', house()); }
    if (desk && same(desk.dir, dir)) return;
    await check(dir);
    const root = rootOf(dir);
    const isFilm = root !== dir;
    if (isFilm && studio?.isMaking(dir)) fail('this film is being made just now');
    // It tells from the first moment on, but the window hears it only once the project stands.
    let next = null;
    const mine = {}; // whoever wants the computer awake
    const finished = async (film) => { try { if (settings.show) await windows.reveal(film); } catch (e) { console.error(e); } };
    next = await openDesk(dir, {
      sounds, finished, tell: (part, value) => { if (next && desk === next) tell(part, value); }, recycle: windows.recycle, awake: (on) => windows.awake?.(on, mine),
      claude: isFilm ? forFilm(dir, wayIn(root), () => talks(root)) : forTalk(dir),
    });
    const old = desk;
    desk = next;
    let before = null;
    if (!studio || !same(studio.root, root)) {
      before = studio;
      studio = null;
      // A studio that cannot be read is no reason not to open the video.
      try { studio = await newStudio(root); } catch (e) { console.error(e); notice = inTurkish(e); }
    }
    gone.delete(root);
    settings.recent = [root, ...settings.recent.filter((d) => !same(d, root))].slice(0, 12);
    save();
    for (const s of sends) s.send(all());
    lookForFolders();
    await old?.close();
    studio?.look();
    await before?.close();
  });
  const leave = () => inTurn(async () => { const [old, away] = [desk, studio]; desk = studio = null; for (const s of sends) s.send(all()); await old?.close(); await away?.close(); });
  // The same as open, but where it would cut something short the user is asked first.
  async function want(dir) {
    await opening;
    const doing = [...(desk && !same(desk.dir, dir) ? desk.doing : []), ...(studio && !same(studio.root, rootOf(dir)) ? studio.doing : [])];
    if (!doing.length) { await open(dir); return; }
    await check(dir);
    wish = { dir, name: filmOf(dir)?.title ?? nameOf(dir), why: doing.join(', ') };
    tell('house', house());
  }

  // The studio of a folder, for a rule. With a window open it is the user who says which folder is open.
  async function studioOf(root, { open: mayOpen = false } = {}) {
    if (studio && same(studio.root, root)) return studio;
    if (!mayOpen || sends.length || isSeen() || desk?.doing.length || studio?.working || calendar?.busy || !await isFolder(root)) return null;
    await open(root);
    return studio && same(studio.root, root) ? studio : null;
  }
  // Another program may hold a file of the calendar just when kurgu comes up. It is tried again until it opens: something may wait in it.
  let [up, closing, again, trying] = [false, false, null, null];
  const bringUp = (n = 1) => {
    trying = openIt().then(() => { up = true; }, (e) => {
      console.error(e);
      if (n === 4) notify('Takvim açılamıyor, bekleyen paylaşımlar duruyor. Kurgu denemeye devam ediyor.');
      if (!closing) { again = setTimeout(() => bringUp(n + 1), every || 20_000); again.unref(); }
    });
    return trying;
  };
  const notify = (text) => { if (!sends.length) Promise.resolve(windows.notify?.(text)).catch((e) => console.error(e)); };
  async function openIt() {
    const vault = await openVault({ home, seal: windows.seal, unseal: windows.unseal });
    signIn = openSignIn({ vault, openPage: windows.openPage, changed: () => calendar?.refresh() });
    calendar = await openCalendar({
      home, vault, studioOf, facts: filmFacts, every, tell: (parts) => tell('calendar', calendarParts(parts)),
      notify,
    });
    // What the calendar does for the window beside its own work.
    calendar.more = {
      async takeAccounts() {
        let [dir] = findPanels([await windows.desktop()]);
        if (!dir) {
          const chosen = await windows.pickFolder(undefined, { title: 'Panelin olduğu klasörü seç', button: 'Buradan al' });
          if (!chosen) return { none: true };
          [dir] = findPanels([chosen]);
          if (!dir) fail(`there is no panel in ${chosen}`);
        }
        const { accounts, apps } = await readPanel(dir);
        const said = await vault.put(accounts, apps);
        calendar.refresh();
        return said;
      },
      site: signIn.site, connect: signIn.connect, pasted: signIn.pasted, withKey: signIn.withKey, unconnect: async () => signIn.unconnect(),
      async forget({ id }) { await vault.forget(String(id)); calendar.refresh(); },
      async words({ root, name, idea, accounts, wish }) {
        const platforms = [...new Set(vault.list().filter((a) => accounts?.includes(a.id)).map((a) => a.platform))];
        try { return await inStudio(root).words({ name: String(name), idea, platforms: platforms.length ? platforms : ['instagram'], wish: String(wish ?? '').trim().slice(0, 1000) }); } catch (e) { return e.code === 'TROUBLE' ? fail(`no words from ${namesOf(e.by ?? byOf(makes(root))).name}: ${e.kind}`) : Promise.reject(e); }
      },
      // The post on the page of the place. The address came from there: only what looks like one of theirs is opened.
      async see({ id, account }) {
        const url = calendar.parts.posts.find((p) => p.id === id)?.sends.find((s) => s.account === account)?.url ?? '';
        if (!/^https:\/\/(www\.)?(?:(?:instagram|facebook|youtube|linkedin|tiktok)\.com|youtu\.be)\/[\w./?=:-]*$/.test(url)) fail('there is no address to show');
        await windows.openPage(url);
      },
      async quiet({ on }) { await windows.startWithWindows(on === true, own); itself = on === true; calendar.refresh(); },
    };
    tell('calendar', calendarParts());
    Promise.resolve(windows.startsItself?.()).then((on) => { itself = on === true; if (calendar) calendar.refresh(); }).catch((e) => console.error(e));
  }
  const calendarUp = bringUp();
  const CALENDAR_DOES = ['check', 'share', 'approve', 'settled', 'gone', 'withdraw', 'rule', 'dropRule', 'another'];
  // For every folder from now on. Who takes free code back in one folder does not want it to come by itself in the next: they are asked there.
  function chosen({ way, always }) {
    if (always === true) settings.way = way; else if (settings.way === 'free' && way !== 'free') settings.way = null; else return;
    save();
  }

  const meant = (dir) => { const desk = here(); return typeof dir === 'string' && same(desk.dir, dir) ? desk : fail('another project is open by now'); };
  // What the studio does for the window. Which folder is meant is said along, as with the project.
  const STUDIO_DOES = ['think', 'goOn', 'say', 'stopTalk', 'newTalk', 'neon', 'approve', 'more', 'enough', 'hold', 'drop', 'bringBack', 'wish', 'start', 'stop', 'loop', 'endLoop', 'way', 'films', 'setAside'];
  const inStudio = (root) => (studio && typeof root === 'string' && same(studio.root, root) ? studio : fail('another project is open by now'));
  // Who works from the next answer on. yes: the user was told where it goes then, and wants that; always: in every folder.
  // of: the folder that was open when they were asked. A yes for one folder is none for another.
  async function choose(what, { model, yes, always, root: of }) {
    if (!MODELS.some((m) => m.id === model)) return {};
    const [root, by] = [rootNow(), byOf(model)];
    const isMeant = root === null ? of === undefined || of === null : typeof of === 'string' && same(rootOf(of), root);
    if (!isAgreed(root, by) && yes !== true) fail(`no yes from the user for ${namesOf(by).name}`);
    if (!isMeant && (of !== undefined || !isAgreed(root, by))) fail('another project is open by now');
    if (!isAgreed(root, by)) {
      if (always === true) settings.makers.push(by);
      if (root) letUse((...x) => join(root, '.kurgu', ...x), by);
    }
    if (root) try { keepChoice(its(root), { [what]: model }); } catch (e) { console.error(e); }
    // What holds for one folder only is not the choice for the next.
    if (!root || by === 'claude' || settings.makers.includes(by)) settings[what] = model;
    save();
    tell('house', house());
    if (by === 'claude') return {};
    const found = programs()[by];
    return await (typeof found === 'function' ? found() : found) ? {} : { missing: by };
  }
  const post = {
    async studio({ root, does, ...body }) { const s = inStudio(root); if (!STUDIO_DOES.includes(does)) fail(`no such thing: ${does}`); const done = s[does](body); if (does === 'way') chosen(body); if (['neon', 'way'].includes(does)) desk?.agreed(); await done; },
    async calendar({ does, ...body }) {
      await calendarUp;
      if (!calendar) fail('the calendar could not be opened');
      if (Object.hasOwn(calendar.more, does)) return await calendar.more[does](body) ?? {};
      if (!CALENDAR_DOES.includes(does)) fail(`no such thing: ${does}`);
      const said = await calendar[does](body);
      calendar.look().catch((e) => console.error(e));
      return said ?? {};
    },
    studioModel: (body) => choose('studioModel', body),
    openFilm({ root, id }) {
      const i = inStudio(root).parts.ideas.find((x) => x.id === id);
      if (!i?.folder || i.kind === 'post') fail('this film is not done yet');
      return want(join(studio.root, STUDIO, i.folder));
    },
    // A picture of a post: in its folder, or as large as it is.
    showPicture({ root, name, large }) { const file = inStudio(root).pictureFile(String(name)); return large ? windows.play(file) : windows.reveal(file); },
    playFilm: ({ root, name }) => windows.play(inStudio(root).filmFile(name)),
    showFilm: ({ root, name }) => windows.reveal(inStudio(root).filmFile(name)),
    open: ({ dir, sure }) => (sure ? open(String(dir)) : want(String(dir))),
    stay() { wish = null; tell('house', house()); },
    leave,
    async pickFolder() { const dir = await windows.pickFolder(settings.recent[0] && dirname(settings.recent[0])); if (dir) await want(dir); return { dir }; },
    async pickFiles() { const desk = here(); const files = await windows.pickFiles(desk.dir); if (files.length) desk.add(files); return { files: files.length }; },
    add({ names }) { const desk = here(); const known = names.filter((n) => desk.parts.found.includes(n)); desk.add(known.map((n) => join(desk.dir, n))); },
    forget: (body) => here().forget(body),
    // Which project the user meant is said along: another one may be open by the time they answer.
    remove: ({ dir, files }) => meant(dir).remove({ files }),
    showFile: ({ dir, ...what }) => windows.reveal(meant(dir).fileOf(what)),
    fonts: () => here().fonts(),
    edit: (body) => here().edit(body),
    undo: () => here().undo(),
    redo: () => here().redo(),
    takeBack: () => here().takeBack(),
    drawAgain: () => here().drawAgain(),
    final: ({ max }) => here().final({ max: Number(max) || undefined }),
    stopFinal: () => here().stopFinal(),
    closeFinal: () => here().closeFinal(),
    // Only the file that was just made can be opened from the window.
    play: () => windows.play(here().parts.final?.file ?? fail('no such file: -')),
    reveal: () => windows.reveal(here().parts.final?.file ?? fail('no such file: -')),
    playMade: ({ dir, name }) => windows.play(meant(dir).madeFile(name)),
    showMade: ({ dir, name }) => windows.reveal(meant(dir).madeFile(name)),
    still: (body) => desk?.still(body) ?? null,
    // The knobs of a drawing, a picture with others, and the making of it. post: of which post of the studio in dir, else it is the open project.
    knobs: ({ dir, post: of, id }) => (of ? inStudio(dir).workshop.knobs(of, { id: String(id) }) : meant(dir).knobs({ id })),
    trial: ({ dir, post: of, ...what }) => (of ? inStudio(dir).workshop.trial(of, what) : meant(dir).trial(what)),
    redraw: ({ dir, post: of, ...what }) => (of ? inStudio(dir).workshop.redraw(of, what) : meant(dir).redraw(what)),
    stopRedraw: ({ dir, post: of }) => (of ? inStudio(dir).workshop.stopRedraw() : meant(dir).stopRedraw()),
    savePhoto: (body) => here().savePhoto(body),
    showPhoto: ({ name }) => windows.reveal(here().savedPhoto(name)),
    say: (body) => here().say(body),
    paste: ({ dir, ...body }) => meant(dir).paste(body),
    stop: () => here().stopClaude(),
    newChat: (body) => here().newChat(body),
    neon: (body) => here().neon(body),
    ear: (body) => here().ear(body),
    sound: (body) => here().sound(body),
    // The service that makes sounds: its key, what is left there, and a sound for the open project.
    async service({ does, dir, ...body }) {
      if (does === 'make') return meant(dir).makeSound(body);
      if (!['setKey', 'forget', 'look'].includes(does)) fail(`no such thing: ${does}`);
      return await sounds[does](body) ?? {};
    },
    model: (body) => choose('model', body),
    showDone({ on }) { settings.show = on !== false; save(); tell('house', house()); },
    login: () => windows.openLogin(claude?.program ?? findClaude()),
  };

  const server = await startServer({
    page: PAGE,
    post: (name, body) => (Object.hasOwn(post, name) ? post[name](body) : fail(`no such thing: ${name}`)),
    media: (path, v) => (/^(made|poster|picture)\//.test(path) ? studio : desk)?.media(path, v) ?? null,
    enter(send, end) {
      // One window at a time: the newest one stays.
      for (const s of sends) { s.send({ part: 'bye' }); s.end(); }
      const me = { send, end };
      sends = [me];
      send(all());
      lookForFolders();
      onEnter();
      return () => { sends = sends.filter((s) => s !== me); if (!sends.length) onLeave(); };
    },
  });
  return {
    ...server, open, leave, want,
    // The folder the app is started with: if something is wrong with it, the window comes all the same.
    async begin(dir) {
      try { await open(dir); } catch (e) {
        notice = `${nameOf(dir)} açılamadı. ${inTurkish(e)}`;
        tell('house', house());
      }
    },
    get desk() { return desk; },
    get working() { return !!desk?.doing.length || !!studio?.working || !!calendar?.busy || sounds.busy; },
    get studio() { return studio; },
    get calendar() { return calendar; },
    // There is something to be done at its time; until the calendar is open nobody knows.
    get waiting() { return up ? !!calendar?.waiting : true; },
    get windows() { return sends.length; },
    // The calendar begins nothing more from here on; what it is in the middle of comes to its end.
    async close() { closing = true; signIn?.close(); clearTimeout(again); await opening; await trying; await Promise.all([calendar?.close(), desk?.close(), studio?.close()]); await sounds.close(); await server.close(); },
  };
}
