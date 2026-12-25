// Makes one film of the studio from its concept to the finished files, step by step. Each step is written down as it begins, so
// that a film whose work was cut short goes on where it was.
import { spawn } from 'node:child_process';
import { openFilm, clearFilm, giveBack } from '../film.mjs';
import { byOf } from '../names.mjs';
import { changeStudio, findIdea, formatIdea, readStudio } from '../studio.mjs';
import { openMaker } from './makers.mjs';
import { doingOf } from './desk.mjs';
import { drawings } from '../drawing.mjs';
import { metas } from '../ingest.mjs';
import { openProject, originOf } from '../project.mjs';

const HOUR = 3_600_000;
export const stopped = () => Object.assign(new Error('stopped'), { code: 'STOPPED' });
// kind: what troubleOf says (claude.mjs), or 'film' when it is the film itself that did not come about.
const trouble = (kind, text, more = {}) => Object.assign(new Error(text || kind), { code: 'TROUBLE', kind, ...more });

// What a program of Claude can count on here. Asked once; it takes a second.
let tools = null;
export const programsHere = () => (tools ??= new Promise((done) => {
  const child = spawn('python', ['-c', "import sys\nfound=[]\nfor m in ('numpy','scipy','PIL','cv2'):\n  try: __import__(m); found.append(m)\n  except Exception: pass\nprint(sys.version.split()[0], *found)"], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.on('error', () => done(''));
  child.on('close', (code) => { const [version, ...found] = out.trim().split(/\s+/); done(code || !version ? '' : `Python ${version}${found.length ? ` with ${found.join(', ')}` : ''}, `); });
}).then((python) => `${python}Node ${process.versions.node}, ffmpeg and ffprobe`));

const concept = (root, id) => `The concept (kurgu idea ${id}):\n${formatIdea(root, id).join('\n')}`;
const again = 'The work on this was cut short. Look with "show" and at your files how far it is, and go on from there; do not begin anew.\n';
const others = (shapes) => (shapes.length > 1 ? `The film also goes out as ${shapes.slice(1).join(' and ')}: look at it with look tl --as ${shapes[1]}, and arrange a cut of its own (keep ${shapes[1].replace(':', 'x')} --force) if anything is cut off, too small or empty there. If there is such a cut already, it has to be made anew after every change of the film. What a scene is about has to stand whole in it, also in the last one: look at it once more when you are done.` : `The film goes out as ${shapes[0]} and nothing else: make no other shape of it.`);
const ASKS = {
  make: ({ root, id, idea, free, programs }) => `Make this film, from the beginning to the end. It is to be about ${idea.seconds} seconds long, first in ${idea.shapes[0]}.${idea.shapes.length > 1 ? '' : ` ${others(idea.shapes)}`}\n${free ? `Here are ${programs}.\n` : ''}\n${concept(root, id)}`,
  mend: ({ root, id, idea }) => `Somebody who saw the film for the first time found this:\n\n${idea.work.faults}\n\nLook at every point yourself. Mend what is right; what is wrong or against the concept, leave. A scene that is called weak is made anew, not only shifted or made shorter: find another picture, another size, a movement, a sound or a drawing that tells it at first sight. Compare the old and the new one, and keep the better. Then go through the whole film once more.\n${others(idea.shapes)}\n\n${concept(root, id)}`,
  change: ({ root, id, idea }) => `The user has seen the finished film and wants this changed:\n\n${idea.wishes.map((w) => `- ${w}`).join('\n')}\n\nDo that, leave the rest as it is, and look at the whole film once more.\n${others(idea.shapes)}\n\n${concept(root, id)}`,
};
// What the talk of the film says in place of these; the wishes are the user's own words.
const SHOWN = {
  make: () => 'Stüdyo: Bu filmi baştan sona kurgula.',
  mend: () => 'Stüdyo: Filmi ilk kez izleyen biri kusurlar buldu. Haklı olduklarını düzelt.',
  change: ({ wishes }) => `Stüdyo: Şunları değiştir:\n${wishes.join('\n')}`,
};
const NEXT = { make: 'critic', critic: 'mend', mend: 'render', change: 'render', render: 'done' };

// openDesk(dir, more) opens the project of the film; claude tells how a Claude is started: { program, tool, model, guides, free, env }.
// tell({ step, doing, text }) says how far it is. Is done with the finished files; fails with { code: 'TROUBLE', kind, by, resets } or
// { code: 'STOPPED' }.
export async function makeFilm(root, id, { openDesk, claude, tell, signal, patience = HOUR }) {
  const check = () => { if (signal.aborted) throw stopped(); };
  const ideaNow = () => findIdea(readStudio(root), id);
  const write = (change) => changeStudio(root, (s) => { const idea = findIdea(s, id); change(idea); return idea; });
  const free = claude.free();
  check();
  const { dir } = await openFilm(root, id);
  await write((i) => { i.state = 'making'; i.work ??= { step: i.wishes?.length ? 'change' : 'make' }; delete i.note; });

  let live = () => {};
  let answered = null;
  const desk = await openDesk(dir, {
    onAnswer: (e) => answered?.(e),
    tell: (part, value) => { if (part === 'live' && value) live(value); },
  });

  // Asks a Claude and waits for the answer, for as long as it gives signs of life.
  function wait(begin, end) {
    return new Promise((done, refuse) => {
      // Stop may have come while the step was being written down.
      if (signal.aborted) { refuse(stopped()); return; }
      let timer;
      const over = (fn) => (x) => { clearTimeout(timer); signal.removeEventListener('abort', stop); live = () => {}; answered = null; fn(x); };
      const [ok, no] = [over(done), over(refuse)];
      const stop = () => { end(); no(stopped()); };
      const by = byOf(claude.model()); // by the time it is given up somebody else may be chosen
      const alive = () => { clearTimeout(timer); timer = setTimeout(() => { end(); no(trouble('other', 'there was no sign of life for a long time', { by })); }, patience); };
      signal.addEventListener('abort', stop, { once: true });
      alive();
      begin({
        alive,
        ended: (e) => { if (e.trouble) no(trouble(e.trouble, e.text, { by: e.by, resets: e.resets })); else if (e.stopped) no(stopped()); else ok(e.text); },
      });
    });
  }
  const ask = (step, text, show) => wait(({ alive, ended }) => {
    live = (x) => { alive(); tell({ step, ...x }); };
    answered = ended;
    desk.say({ text, show });
  }, () => desk.stopClaude());

  // What whoever begins would look up first, so that they need not ask for it piece by piece: { text, pictures }. What cannot be had now
  // they look up themselves.
  async function known(role, commands) {
    const guest = desk.guest(role);
    signal.addEventListener('abort', guest.stop, { once: true });
    const [texts, pictures] = [[], []];
    try {
      for (const c of commands) {
        check();
        const { content, isError } = await guest.run(c);
        if (isError) continue;
        texts.push(`== ${c.join(' ')}\n${content.filter((x) => x.type === 'text').map((x) => x.text).join('\n').slice(0, 12_000)}`);
        pictures.push(...content.filter((x) => x.mimeType === 'image/jpeg').map((x) => x.data));
      }
    } finally { signal.removeEventListener('abort', guest.stop); guest.stop(); }
    check();
    return { text: texts.length ? `\n\nThis was looked up for you already:\n\n${texts.join('\n\n')}` : '', pictures };
  }

  // Someone who has never seen the film, and does not know who made it.
  async function critic() {
    tell({ step: 'critic', doing: 'Karelere bakıyor' });
    const { shapes, work: { twice, faults } } = ideaNow();
    const { text: seen, pictures } = await known('critic', [['show'], ['review'], ['look', 'tl', '-n', '24'], ...shapes.slice(1).map((s) => ['look', 'tl', '--as', s, '-n', '16'])]);
    // Who has seen it the first time knows the film and what was wrong: that one goes on, unless it was begun by another process or program.
    const by = claude.model();
    if (viewer?.by !== by) leave();
    const goesOn = twice && !!viewer;
    viewer ??= newViewer(by);
    try {
      return await wait(({ alive, ended }) => {
        let text = '';
        viewer.hear = (e) => {
          alive();
          if (e.type === 'text') text = e.text;
          if (e.type === 'doing') tell({ step: 'critic', text, doing: doingOf(e) });
          if (e.type === 'done') ended(e);
        };
        viewer.it.say(`${goesOn ? `The film was mended after what you found. How it is now stands below. Look whether each of your points is really better, and whether the mending spoiled something; look closer only at the seconds that were changed. Then answer in the same way with what is still wrong; nothing new that is only small, and nothing for the sake of the list. If nothing is left, answer with the single word NOTHING.` : twice ? `This film was mended after somebody had found this:\n\n${faults}\n\nLook whether each of these points is really better now, and whether the mending spoiled something. Then say what is still wrong, by the same rules; nothing new that is only small.` : 'Look at this film and say what is wrong with it, and which scenes are weak.'}\n\n${goesOn ? '' : concept(root, id)}${seen}${pictures.length ? '\n\nThe pictures of it stand above, in the same order.' : ''}`, pictures);
      }, () => { viewer.guest.stop(); viewer.it.stop(); });
    } catch (e) { leave(); throw e; }
  }
  let viewer = null;
  function newViewer(by) {
    const guest = desk.guest('critic');
    const line = claude.tool(guest.run);
    const v = { by, guest, line, hear: null };
    v.it = openMaker({ ...claude, free: false, guide: claude.guides.critic, model: by, url: line.url, key: line.key, cwd: dir, emit: (e) => v.hear?.(e) });
    return v;
  }
  function leave() {
    if (!viewer) return;
    viewer.guest.stop(); viewer.line.close(); viewer.it.close();
    viewer = null;
  }

  // The finished files. What does not get on at all is broken off, too: nobody is there to do it.
  async function files() {
    const quit = new AbortController();
    let timer;
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => quit.abort(), patience); };
    alive();
    try { await desk.finish((share) => { alive(); tell({ step: 'render', share }); }, AbortSignal.any([signal, quit.signal])); } catch (e) {
      throw quit.signal.aborted && !signal.aborted ? trouble('film', 'Filmin dosyaları hazırlanırken takıldı.') : e;
    } finally { clearTimeout(timer); }
  }

  function wrongLength({ seconds }) {
    const { total, canvas } = desk.parts.board;
    const is = total / canvas.fps;
    return Math.abs(is - seconds) > Math.max(1, seconds * 0.15) ? `The film is ${is.toFixed(1)} seconds long; the concept says ${seconds}. Bring it there without hurrying what has to be read or heard.` : '';
  }
  // A drawing whose code was changed and not made again: the film would show the old one, and nobody would say so.
  function notMade() {
    const p = openProject(dir);
    const shown = new Set([...p.state.clips, ...p.state.overs, ...p.state.music].map((c) => originOf(p, c.src)));
    const old = drawings(p).filter((d) => d.state !== 'made' && shown.has(d.name)).map((d) => d.name);
    return old.length ? `The film still shows an older version of ${old.join(', ')}: the code was changed, but not made since. Look at it, mend it until it runs (write the whole code anew if need be), and then: draw ${old[0]} make.` : '';
  }
  // A concept that tells of sounds, and a film in which nothing can be heard at all.
  function silent({ scenes }) {
    if (!scenes.some((x) => x.sound || x.say)) return '';
    const p = openProject(dir);
    const all = metas(p);
    if (p.state.music.length || [...p.state.clips, ...p.state.overs].some((c) => c.hear || (!c.mute && all(c.src).audio))) return '';
    return 'Nothing at all is heard in this film, but the concept tells of sounds. Take them out of the recordings, or give the drawings a sound() (k.sfx, k.tune), at the seconds at which things are seen.';
  }
  const measured = (idea) => [wrongLength(idea), notMade(), silent(idea)].filter(Boolean).join('\n\n');
  const clips = () => desk.parts.board.clips.length;
  const next = (step, more = {}) => write((i) => { i.work = { ...i.work, ...more, step, begun: false }; });
  try {
    for (;;) {
      check();
      const idea = ideaNow();
      const { step, begun } = idea.work;
      tell({ step, text: '', doing: null });
      if (step === 'done') break;
      await write((i) => { i.work.begun = true; });
      if (step === 'critic') {
        const found = (await critic()).trim();
        // What can be measured is not left to somebody's eye.
        const faults = [/^\W*NOTHING\W*$/i.test(found) ? '' : found, measured(idea)].filter(Boolean).join('\n\n');
        const clean = !faults;
        await next(clean && (idea.shapes.length === 1 || idea.work.twice) ? 'render' : 'mend', { found: !/^\W*NOTHING\W*$/i.test(found), faults: clean ? '(nothing)' : faults.slice(0, 8000) });
      } else if (step === 'render') {
        await files();
        await next('done');
      } else {
        const { text: seen } = step === 'make' && !begun ? await known('maker', [['know'], ['sources']]) : { text: '' };
        const said = await ask(step, `${begun ? again : ''}${ASKS[step]({ root, id, idea, free, programs: await programsHere() })}${seen}`, SHOWN[step](idea));
        if (!clips()) throw trouble('film', 'Çizelge boş kaldı.');
        // What somebody found is looked at once more when it is mended; mending spoils things, too. Once is enough.
        const more = step === 'mend' && idea.work.found && !idea.work.twice;
        // What can be measured is measured again before the film goes out; it gets one more chance.
        const left = step !== 'make' && !more && !idea.work.last ? [notMade(), silent(idea)].filter(Boolean).join('\n\n') : '';
        await next(more ? 'critic' : left ? 'mend' : NEXT[step], { ...(more ? { twice: true } : {}), ...(left ? { last: true, faults: left } : {}), said: said.slice(0, 1500) });
      }
    }
    giveBack(root, dir);
    const { files: made } = await write((i) => { i.state = 'done'; i.said = i.work.said; i.doneAt = new Date().toISOString(); delete i.work; if (i.wishes?.length) i.asked = [...i.asked ?? [], ...i.wishes].slice(-6); delete i.wishes; delete i.tries; });
    return made;
  } finally {
    leave();
    await desk.close();
    if (ideaNow().state === 'done') clearFilm(dir);
  }
}
