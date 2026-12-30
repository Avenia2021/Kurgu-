// Makes one film of the studio, or one post,
// from its concept to the finished files, step by step. Each step is written down as it begins, so
// that a film whose work was cut short goes on where it was.
import { spawn } from 'node:child_process';
import { openFilm, clearFilm, giveBack } from '../film.mjs';
import { byOf } from '../names.mjs';
import { changeStudio, findIdea, formatIdea, isPicture, isPost, pictureName, readStudio } from '../studio.mjs';
import { openMaker } from './makers.mjs';
import { doingOf } from './desk.mjs';
import { UserError } from '../errors.mjs';
import { codeOf, drawings } from '../drawing.mjs';
import { metas } from '../ingest.mjs';
import { openProject, originOf } from '../project.mjs';
import { backToBest, bestOf, forgetBest, keepBest } from '../rewind.mjs';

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

const drawnScenes = ({ scenes }) => scenes.filter((x) => /\bdrawn\b/i.test(x.from ?? ''));
// Whoever draws with care writes three to five thousand letters for a scene; a whole film in as many is a sketch.
const [FEW, SKETCH] = [3, 2000];
// So many drawn scenes are drawn by several at once when the film was given this many minutes: whoever makes it draws the first and says
// how the others are to look. It is not faster (55 minutes against 41), but everybody has one scene to care for, and it shows.
const [MANY, HANDS, LONG] = [4, 3, 60];
const sceneName = (n) => `sahne${n + 1}`;
const told = ({ at, see, sound, say }) => `at ${at}\nsee: ${see}${sound ? `\nhear: ${sound}` : ''}${say ? `\nsay: ${say}` : ''}`;
const concept = (root, id) => `The concept (kurgu idea ${id}):\n${formatIdea(root, id).join('\n')}`;
const again = 'The work on this was cut short. Look with "show" and at your files how far it is, and go on from there; do not begin anew.\n';
const others = (shapes) => (shapes.length > 1 ? `The film also goes out as ${shapes.slice(1).join(' and ')}: look at it with look tl --as ${shapes[1]}, and arrange a cut of its own (keep ${shapes[1].replace(':', 'x')} --force) if anything is cut off, too small or empty there. If there is such a cut already, it has to be made anew after every change of the film. What a scene is about has to stand whole in it, also in the last one: look at it once more when you are done.` : `The film goes out as ${shapes[0]} and nothing else: make no other shape of it.`);
const ASKS = {
  begin: ({ idea }) => {
    const all = drawnScenes(idea);
    return `\n\nThis film is drawn by several at once, and you lead them. For now draw only the first drawn scene (${told(all[0]).split('\n')[0]}), as ${sceneName(0)}, with all care, and what comes again in other scenes (a person, a sign, a place) as drawings of their own with knobs, which the scenes take in with uses and k.piece. Put ${sceneName(0)} on the timeline. The scenes ${all.map((x, n) => n + 1).slice(1).join(', ')} are drawn by others, at the same time, who see nothing of this talk: leave them alone.
Your answer is what they get to read. Write in it: the names of the drawings they take in, with their knobs; the colours, the light, the letters and the place of the horizon; and for each of the other scenes with what it begins and with what it ends (what stands where, how many are left, which words are to be seen), so that each goes on where the one before it stopped.`;
  },
  draw: ({ root, id, idea, n }) => `You draw one scene of a film: only scene ${n + 1} of ${drawnScenes(idea).length}. The others are drawn at the same time by others, and the timeline is not yours: nothing but this drawing is asked of you, whatever your guide says about the rest of the film.

${told(drawnScenes(idea)[n])}

Whoever leads the film says:
${idea.work.sheet}

First read the code of ${sceneName(0)} (["draw", "${sceneName(0)}", "code"]) and look at it. Then write this scene as the drawing ${sceneName(n)}, exactly as long as the scene: the same hand must seem to have drawn both. Do not change any drawing of the others. What the scene promises is seen to happen, large; it sounds. Look at five moments of it, mend the weakest things, look again, and make it. Answer in one sentence with what stands in the last picture.

${concept(root, id)}`,
  join: ({ idea }) => `The other scenes are drawn: ${drawnScenes(idea).map((x, n) => `${sceneName(n)} (${x.at})`).slice(1).join(', ')}. In their last pictures stands, as those who drew them say:\n${idea.work.ends}\n\nPut them on the timeline in their order, with whatever scenes are not drawn, so that the film is about ${idea.seconds} seconds long. Look at every cut: what comes again looks and stands the same on both sides, as many are left, the words are the same. Mend in the drawings what does not fit, make them again, and look at the whole film once more.\n${others(idea.shapes)}`,
  make: ({ root, id, idea, free, programs }) => `Make this film, from the beginning to the end. It is to be about ${idea.seconds} seconds long, first in ${idea.shapes[0]}.${idea.shapes.length > 1 ? '' : ` ${others(idea.shapes)}`}\n${free ? `Here are ${programs}.\n` : ''}\n${concept(root, id)}`,
  scenes: ({ idea }) => {
    const [all, n] = [drawnScenes(idea), idea.work.scene];
    const { at, see, sound, say } = all[n];
    return `What there is of the film is a sketch. Now it is drawn properly, one scene after another. This time it is only scene ${n + 1} of ${all.length}; leave the others alone, they have their turn.

at ${at}
see: ${see}${sound ? `\nhear: ${sound}` : ''}${say ? `\nsay: ${say}` : ''}

${n ? 'First look at the last picture of the scene before it: this one begins with the same things, as many of them, the same words on them, the same letters and colours.\n' : ''}Write it as a drawing of its own, from nothing, exactly as long as the scene, and look from where the scene says: what it is about fills half of the height of the picture.
- Every hand is k.hand (with held for what it takes), whoever acts is k.figure, words on a paper or a sign are k.say with a box and stay on it to the end. Never draw a hand or a person with shapes of your own.
- The place is one that a stranger names at first sight: a street has doors, windows, a kerb, a lamp; a bakery has a counter, loaves, an oven with a fire. Every thing in it is made of
  several shapes. Put nothing into the picture that has no name in the scene: no dark shape for its own sake.
- Something moves from the first frame to the last, and what the scene promises is seen to happen: its beginning, the act itself, large, and what comes of it.
- It sounds: k.bed for the place all through, and every act at the second it is seen.
- What comes again from other scenes (a sign, a person, a colour, how many are left) looks and stands as it did there.
Look at five moments of it. Name to yourself the three weakest things in the pictures, mend them with swap, and look again; do that twice. Then make it, and put it on the timeline in place of these seconds: the film stays as long as it was. A sketch no longer shown goes off the timeline.`;
  },
  mend: ({ root, id, idea }) => `Somebody who saw the film for the first time found this:\n\n${idea.work.faults}\n\nLook at every point yourself. Mend what is right; what is wrong or against the concept, leave. A scene that is called weak is made anew, not only shifted or made shorter: find another picture, another size, a movement, a sound or a drawing that tells it at first sight. Compare the old and the new one, and keep the better. Judge drawings by their moments (draw <name> look); make them once, all together, when every point is done, and not after each. A sound alone is made anew in seconds. Then go through the whole film once more.\n${others(idea.shapes)}\n\n${concept(root, id)}`,
  raise: ({ root, id, idea }) => `The film is good enough to go out, and there is time left to make it better. ${idea.work.back ? 'Your last changes did not make it better: they were taken back, and it is again as it was before them. ' : ''}Somebody who sees it with fresh eyes says:\n\n${idea.work.faults}\n\nChoose what would change most for somebody who sees the film once on a phone, and do that thoroughly rather than a little of everything: draw or cut the scene anew, look at it several times, and compare it with what was there. A drawn scene that is weak becomes a drawing of its own, written from nothing: its place, its light, its size in the picture, every thing in it made of many shapes so that one knows it at first sight. Moving or recolouring what is there never made a crude scene good. Leave alone what is good. If what you made is not clearly better than before, go on working at it. The film stays as long as it is and tells what the concept tells.\n${others(idea.shapes)}\n\n${concept(root, id)}`,
  change: ({ root, id, idea }) => `The user has seen the finished film and wants this changed:\n\n${idea.wishes.map((w) => `- ${w}`).join('\n')}\n\nDo that, leave the rest as it is, and look at the whole film once more.\n${others(idea.shapes)}\n\n${concept(root, id)}`,
};
// What the talk of the film says in place of these; the wishes are the user's own words.
const SHOWN = {
  join: () => 'Stüdyo: Öteki sahneler çizildi. Hepsini birleştir, birbirini tutmayanı düzelt.',
  make: () => 'Stüdyo: Bu filmi baştan sona kurgula.',
  scenes: (idea) => `Stüdyo: İlk hali taslak gibi kaldı. Sahneleri tek tek, özenle çiz (${idea.work.scene + 1}/${drawnScenes(idea).length}).`,
  mend: () => 'Stüdyo: Filmi ilk kez izleyen biri kusurlar buldu. Haklı olduklarını düzelt.',
  raise: ({ work }) => `Stüdyo: Film hazır, süre var. Daha iyisini dene (${work.round}. tur).`,
  change: ({ wishes }) => `Stüdyo: Şunları değiştir:\n${wishes.join('\n')}`,
};
// The same for a post: pictures, and no timeline.
const count = ({ scenes }) => `${scenes.length === 1 ? 'one picture' : `${scenes.length} pictures`}: ${scenes.length === 1 ? pictureName(1) : `${pictureName(1)} to ${pictureName(scenes.length)}`}`;
const POST_ASKS = {
  make: ({ root, id, idea }) => `Draw this post, from the beginning to the end, in ${idea.shapes[0]}. It has ${count(idea)}.\n\n${concept(root, id)}`,
  mend: ({ root, id, idea }) => `Somebody who saw the post for the first time, on a phone, found this:\n\n${idea.work.faults}\n\nLook at every point yourself. Mend what is right; what is wrong or against the concept, leave.${idea.work.thrice ? ' Nobody looks after you this time: change only what is needed, and see at the end that every word is whole and lies under nothing.' : ''} A picture that is called weak is drawn anew with another picture idea for the same thought, not only shifted. Compare the old and the new one, and keep the better. Then look at all pictures side by side once more. It has ${count(idea)}.\n\n${concept(root, id)}`,
  change: ({ root, id, idea }) => `The user has seen the finished post and wants this changed:\n\n${idea.wishes.map((w) => `- ${w}`).join('\n')}\n\nDo that and leave the rest as it is. The user may have turned knobs in the meantime: what they set stays. If it takes more or fewer pictures, change the concept first (idea set ${id} '{"scenes":[...]}', all pictures in their order), and then let the drawings follow it. It has ${count(idea)}.\n\n${concept(root, id)}`,
};
// A viewer always finds something, and every round costs as long as the drawing did: what could only be nicer has had its turn.
const ONLY_BAD = 'only FAULTS and at most three: a word that cannot be read whole, a thing a stranger would take for something else, a part that is broken, missing or covered by mistake. What could merely be nicer stays as it is, and nothing is WEAK any more. If there is no such fault, answer with the single word NOTHING.';
const POST_SHOWN = {
  make: () => 'Stüdyo: Bu postu baştan sona çiz.',
  mend: () => 'Stüdyo: Postu ilk kez gören biri kusurlar buldu. Haklı olduklarını düzelt.',
  change: SHOWN.change,
};
const againPost = 'The work on this was cut short. Look with "draw" which pictures are there already, and go on from there; do not begin anew.\n';
// Whoever looked found nothing. What they counted before saying so (SEEN) is no fault; an answer that broke off is no praise.
const beyondSeen = (text) => text.replace(/^\W*SEEN\b[\s\S]*?(?=^\W*(?:FAULTS|WEAK|BOLD|NOTHING)\b|$(?![\s\S]))/m, '');
export function isNothing(text) {
  const said = beyondSeen(text);
  return /\bNOTHING\b/i.test(said) && !said.replace(/\b(?:FAULTS|WEAK|NOTHING)\b|[^\p{L}\p{N}]/giu, '');
}
const NEXT = { make: 'critic', join: 'critic', scenes: 'critic', critic: 'mend', mend: 'render', change: 'render', render: 'done', raise: 'weigh' };
// So often in a row it may come out no better before the time that was given is over.
const MISSES = 3;
const COUNT = 'one short line for every scene, from its last picture: what stands there, how many of what can be counted, which words can be read, every shape you cannot name. A number that grows again and words that are gone or back are faults, unless the film shows how it came about.';
const PROPOSE = `FAULTS: at most three things that really disturb. WEAK: the two weakest places. BOLD: one change after which people would send this film to a friend: another picture for a scene, a turn nobody expects, a better joke. For each say at which second, why, and exactly what one should see or hear instead, so that it can be made here from the recordings or a drawing. Do not leave the concept. If there is nothing that would make it clearly better, write only the word NOTHING there.`;
const pastOf = ({ tried = [] }) => (tried.length ? `\n\nThis was tried already and did not make it better, so propose something else:\n${tried.map((x) => `- ${x}`).join('\n')}` : '');

// openDesk(dir, more) opens the project of the film; claude tells how a Claude is started: { program, tool, model, guides, free, env }.
// tell({ step, doing, text }) says how far it is. Is done with the finished files; fails with { code: 'TROUBLE', kind, by, resets } or
// { code: 'STOPPED' }.
export async function makeFilm(root, id, { openDesk, claude, tell, signal, patience = HOUR }) {
  const check = () => { if (signal.aborted) throw stopped(); };
  const ideaNow = () => findIdea(readStudio(root), id);
  const write = (change) => changeStudio(root, (s) => { const idea = findIdea(s, id); change(idea); return idea; });
  const post = isPost(ideaNow());
  const free = claude.free();
  check();
  if (post && claude.draws?.() === false) throw trouble('film', 'Post çizilerek yapılır, ama bu klasörde “Çizimsiz” seçili. Aşağıdan yolu değiştirip yeniden dene.');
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

  // The same for a post, which has nothing to look up: its pictures, as a phone shows them. seen: { pictures, faults }.
  async function sees(seen) {
    const { work: { twice, faults } } = ideaNow();
    const by = claude.model();
    if (viewer?.by !== by) leave();
    const goesOn = twice && !!viewer;
    viewer ??= newViewer(by);
    const missing = seen.faults.length ? `\n\nNot to be seen yet, which is known already: ${seen.faults.join('; ')}` : '';
    return looks(`${goesOn ? `The post was mended after what you found. How it is now stands above. Look whether each of your points is really better, and whether the mending spoiled something. Then answer in the same way, but ${ONLY_BAD}` : twice ? `This post was mended after somebody had found this:\n\n${faults}\n\nLook whether each of these points is really better now, and whether the mending spoiled something. Then say what is still wrong, but ${ONLY_BAD}` : 'Look at this post as somebody who scrolls past it on a phone, and say what is wrong with it.'}\n\nThe pictures stand above, in this order: ${seen.pictures.map((x) => x.n).join(', ') || 'none'}. Each is as large as on a phone.${missing}${goesOn ? '' : `\n\nRead this only after you have said to yourself what you see. ${concept(root, id)}`}`, seen.pictures.map((x) => x.data));
  }

  // Someone who has never seen the film, and does not know who made it.
  async function critic(seenPost) {
    if (post) return sees(seenPost);
    const { shapes, work: { twice, faults } } = ideaNow();
    const { text: seen, pictures } = await known('critic', [['show'], ['review'], ['look', 'tl', '-n', '24'], ...shapes.slice(1).map((s) => ['look', 'tl', '--as', s, '-n', '16'])]);
    // Who has seen it the first time knows the film and what was wrong: that one goes on, unless it was begun by another process or program.
    const by = claude.model();
    if (viewer?.by !== by) leave();
    const goesOn = twice && !!viewer;
    viewer ??= newViewer(by);
    return looks(`${goesOn ? `The film was mended after what you found. How it is now stands below. Look whether each of your points is really better, and whether the mending spoiled something; look closer only at the seconds that were changed. Then answer in the same way with what is still wrong; nothing new that is only small, and nothing for the sake of the list. If nothing is left, answer with the single word NOTHING.` : twice ? `This film was mended after somebody had found this:\n\n${faults}\n\nLook whether each of these points is really better now, and whether the mending spoiled something. Then say what is still wrong, by the same rules; nothing new that is only small.` : 'Look at this film and say what is wrong with it, and which scenes are weak.'}\n\n${goesOn ? '' : concept(root, id)}${seen}${pictures.length ? '\n\nThe pictures of it stand above, in the same order.' : ''}`, pictures);
  }
  async function looks(message, pictures) {
    try {
      return await wait(({ alive, ended }) => {
        let text = '';
        const step = ideaNow().work.step;
        viewer.hear = (e) => {
          alive();
          if (e.type === 'text') text = e.text;
          if (e.type === 'doing') tell({ step, text, doing: doingOf(e) });
          if (e.type === 'done') ended(e);
        };
        viewer.it.say(message, pictures);
      }, () => { viewer.guest.stop(); viewer.it.stop(); });
    } catch (e) { leave(); throw e; }
  }
  // Fresh eyes on the film as it is now and on the best it has been, without knowing which is which. What is not better is taken back.
  // Is done with what is to be written down about it.
  async function weigh() {
    tell({ step: 'weigh', doing: 'Karelere bakıyor' });
    const { work } = ideaNow();
    const best = await bestOf(dir);
    const { round = 0, tried = [] } = work;
    const lost = async () => {
      await backToBest(dir);
      return { round: round + 1, misses: (work.misses ?? 0) + 1, back: true, tried: [...tried, ...(work.chosen ? [work.chosen] : [])].slice(-6) };
    };
    const spoiled = best && round ? (clips() ? measured(ideaNow()) : 'Nothing was left on the timeline.') : '';
    if (spoiled) return { ...(await lost()), faults: `${work.faults}\n\nThe last attempt was thrown away for this reason: ${spoiled}`.slice(0, 8000) };
    const now = await known('critic', [['show'], ['review'], ['look', 'tl', '-n', '24']]);
    leave();
    viewer = newViewer(claude.model());
    try {
      if (!best || !round) {
        await keepBest(dir, now);
        const said = await looks(`This film is finished, and there is time to make it better. Say what would. First SEEN, ${COUNT} Then: ${PROPOSE}${pastOf(work)}\n\n${concept(root, id)}${now.text}`, now.pictures);
        return { round: 1, misses: 0, back: false, faults: beyondSeen(said).trim() || said };
      }
      const second = round % 2 === 1; // the new one is not always the same letter
      const [a, b] = second ? [best, now] : [now, best];
      const said = await looks(`Here are two versions of the same film, A and B. The first ${a.pictures.length} pictures are A, the other ${b.pictures.length} are B. Nobody tells you which one is older. The tool shows only ${second ? 'B' : 'A'}.\n\nWhich one would you rather have made? Judge like somebody who sees each of them once, on a phone: which one holds, which one is understood, which one looks better made. Begin with SEEN A and then SEEN B, for each ${COUNT} Then a line that is exactly BETTER: A or BETTER: B, or BETTER: SAME if you would have to search for the difference. After it, about the better one alone: ${PROPOSE}${pastOf(work)}\n\n${concept(root, id)}\n\n=== A ===${a.text}\n\n=== B ===${b.text}`, [...a.pictures, ...b.pictures]);
      const [, which] = /^\W*BETTER:\W*(A|B|SAME)\b/im.exec(said) ?? [];
      const faults = beyondSeen(said.replace(/^[\s\S]*?^\W*BETTER:[^\n]*\n?/im, '')).trim(); // what was counted before it is for the choice alone
      if (which?.toUpperCase() !== (second ? 'B' : 'A')) return { ...(await lost()), faults };
      await keepBest(dir, now);
      return { round: round + 1, misses: 0, back: false, kept: (work.kept ?? 0) + 1, faults, said: work.claims };
    } finally { leave(); }
  }
  let viewer = null;
  function newViewer(by) {
    const guest = desk.guest('critic');
    const line = claude.tool(guest.run);
    const v = { by, guest, line, hear: null };
    v.it = openMaker({ ...claude, free: false, guide: post ? claude.guides.postCritic : claude.guides.critic, model: by, url: line.url, key: line.key, cwd: dir, emit: (e) => v.hear?.(e) });
    return v;
  }
  function leave() {
    if (!viewer) return;
    viewer.guest.stop(); viewer.line.close(); viewer.it.close();
    viewer = null;
  }

  // The scenes after the first, some of them at the same time, each by someone of its own. One that was made already is not drawn again.
  async function drawAll(idea) {
    const isMade = (n) => drawings(openProject(dir)).some((d) => d.name === sceneName(n) && d.state === 'made');
    const left = drawnScenes(idea).map((x, n) => n).slice(1).filter((n) => !isMade(n));
    const all = drawnScenes(idea).length - 1;
    let done = all - left.length;
    const quit = new AbortController();
    const off = AbortSignal.any([signal, quit.signal]);
    const say = () => tell({ step: 'draw', text: '', doing: `${done}/${all} sahne çizildi` });
    say();
    const one = async (n) => {
      const by = claude.model();
      const guest = desk.guest('drawer');
      const line = claude.tool(guest.run);
      let hear = () => {};
      const it = openMaker({ ...claude, free: false, guide: claude.guides.drawer, model: by, url: line.url, key: line.key, cwd: dir, emit: (e) => hear(e) });
      let timer;
      try {
        const text = await new Promise((ok, no) => {
          const end = (e) => { guest.stop(); it.stop(); no(e); };
          const alive = () => { clearTimeout(timer); timer = setTimeout(() => end(trouble('other', 'there was no sign of life for a long time', { by })), patience); };
          if (off.aborted) { no(stopped()); return; }
          off.addEventListener('abort', () => end(stopped()), { once: true });
          alive();
          hear = (e) => {
            alive();
            if (e.type !== 'done') return;
            if (e.trouble) no(trouble(e.trouble, e.text, { by: e.by, resets: e.resets })); else if (e.stopped) no(stopped()); else ok(e.text);
          };
          it.say(ASKS.draw({ root, id, idea, n }));
        });
        await write((i) => { i.work.ends = `${i.work.ends ?? ''}- ${sceneName(n)}: ${text.replace(/\s+/g, ' ').trim().slice(0, 400)}\n`; });
        done++;
        say();
      } finally { clearTimeout(timer); guest.stop(); line.close(); it.close(); }
    };
    let failed;
    await Promise.all(Array.from({ length: HANDS }, async () => {
      while (left.length && !failed) try { await one(left.shift()); } catch (e) { failed ??= e; quit.abort(); }
    }));
    if (failed) throw signal.aborted ? stopped() : failed;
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
    return Math.abs(is - seconds) > Math.max(0.5, seconds * 0.05) ? `The film is ${is.toFixed(1)} seconds long; the concept says ${seconds}. Bring it there without hurrying what has to be read or heard.` : '';
  }
  // A drawing whose code was changed and not made again: the film would show the old one, and nobody would say so.
  function olds() {
    const p = openProject(dir);
    const shown = new Set([...p.state.clips, ...p.state.overs, ...p.state.music].map((c) => originOf(p, c.src)));
    return drawings(p).filter((d) => d.state !== 'made' && shown.has(d.name)).map((d) => d.name);
  }
  // It takes no thinking to make it, so nobody is asked to. What cannot be made is told to whoever draws (notMade).
  async function makeOlds(step) {
    const tried = new Set();
    for (let name; (name = olds().find((n) => !tried.has(n)));) {
      check();
      tried.add(name);
      const quit = new AbortController();
      let timer;
      const alive = () => { clearTimeout(timer); timer = setTimeout(() => quit.abort(), patience); };
      alive();
      tell({ step, text: '', doing: 'Sahne çiziyor' });
      try {
        await desk.makeAnew(name, (share) => { alive(); tell({ step, doing: `Sahne çiziyor, %${Math.floor(share * 100)}` }); }, AbortSignal.any([signal, quit.signal]));
      } catch { check(); } finally { clearTimeout(timer); }
    }
  }
  function notMade() {
    const old = olds();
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
  const isShared = (idea) => !post && idea.effort >= LONG && claude.draws?.() !== false && drawnScenes(idea).length >= MANY;
  const drawnClips = (p) => {
    const own = new Set(drawings(p).map((d) => d.name));
    return [...p.state.clips, ...p.state.overs].filter((c) => own.has(originOf(p, c.src)));
  };
  // Many drawn scenes, and hardly any code for them. Being told so changed nothing: the scenes are asked for one by one.
  function sketched(idea) {
    const asked = drawnScenes(idea).length;
    if (asked < FEW) return false;
    const p = openProject(dir);
    if (!drawnClips(p).length) return false;
    return drawings(p).reduce((n, d) => n + codeOf(p, d.name).length, 0) < SKETCH * asked;
  }
  // A concept that leads through many drawn scenes, and a film that stays at one spot. Only whoever looks at the film is told:
  // a version that is better in everything else is not thrown away for it.
  function oneSpot(idea) {
    const asked = drawnScenes(idea).length;
    if (asked < 4) return '';
    const p = openProject(dir);
    const shown = drawnClips(p);
    const names = [...new Set(shown.map((c) => originOf(p, c.src)))];
    const views = new Set(shown.map((c) => JSON.stringify([originOf(p, c.src), c.zoom, c.x, c.y, c.path]))).size;
    if (!names.length || views * 2 > asked || names.some((n) => /\bk\.camera\s*\(/.test(codeOf(p, n)))) return '';
    return `The concept has ${asked} drawn scenes, each seen from a place of its own; the film shows only ${names.length} drawing${names.length > 1 ? 's' : ''} (${names.join(', ')}), and never from nearer or from elsewhere. Lead through the scenes with k.camera, or draw those that happen elsewhere on their own; what a scene is about fills the picture.`;
  }
  // What can be seen of a post, and what keeps the rest from being seen.
  async function pictures() {
    const quit = new AbortController();
    const timer = setTimeout(() => quit.abort(), patience);
    try { return await desk.pictures(AbortSignal.any([signal, quit.signal])); } catch (e) {
      throw quit.signal.aborted && !signal.aborted ? trouble('film', 'Postun görselleri çizilirken takıldı.') : e;
    } finally { clearTimeout(timer); }
  }
  const measured = (idea) => [wrongLength(idea), notMade(), silent(idea)].filter(Boolean).join('\n\n');
  const drawn = () => drawings(openProject(dir)).some((d) => isPicture(d.name));
  const clips = () => openProject(dir).state.clips.length;
  // Time in which nobody could work is not counted: a step that could not be done never comes here.
  let since = performance.now();
  const next = (step, more = {}) => write((i) => {
    const spent = (i.work.spent ?? 0) + performance.now() - since;
    since = performance.now();
    // Whoever gave the film hours gets them: it goes out only when they are over.
    i.work = { ...i.work, ...more, spent, step: step === 'render' && goesOn(i, spent, i.work) ? 'weigh' : step, begun: false };
  });
  const goesOn = (i, spent, { over, enough, step }) => !!i.effort && !over && !enough && step !== 'weigh' && spent < i.effort * 60_000;
  try {
    for (;;) {
      check();
      const idea = ideaNow();
      const { step, begun } = idea.work;
      tell({ step, text: '', doing: null });
      if (step === 'done') break;
      await write((i) => { i.work.begun = true; });
      if (step === 'critic') {
        tell({ step, doing: 'Karelere bakıyor' });
        const seen = post ? await pictures() : null;
        const found = seen && !seen.pictures.length ? 'NOTHING' : (await critic(seen)).trim();
        // What can be measured is not left to somebody's eye.
        const none = isNothing(found);
        const faults = [none ? '' : found, post ? seen.faults.join('\n') : [measured(idea), oneSpot(idea)].filter(Boolean).join('\n\n')].filter(Boolean).join('\n\n');
        const clean = !faults;
        await next(clean && (idea.shapes.length === 1 || idea.work.twice) ? 'render' : 'mend', { found: !none || !!(seen && !seen.pictures.length), faults: clean ? '(nothing)' : faults.slice(0, 8000) });
      } else if (step === 'draw') {
        await drawAll(idea);
        await next('join');
      } else if (step === 'weigh') {
        const found = await weigh();
        // Said first in every turn until it is mended; whoever compares two versions is not asked about it.
        found.faults = [oneSpot(idea), found.faults].filter(Boolean).join('\n\n');
        const nothing = !found.faults.replace(/\b(FAULTS|WEAK|BOLD|NOTHING)\b|[\W_]/g, '');
        const { effort, work: { spent = 0, enough } } = ideaNow();
        const over = nothing || enough || found.misses >= MISSES || spent + performance.now() - since >= effort * 60_000;
        const faults = found.faults.slice(0, 8000);
        await next(over ? 'render' : 'raise', { ...found, faults, over: !!over });
      } else if (step === 'render') {
        try { await files(); } catch (e) {
          // A picture that cannot be drawn is mended first when it is tried again.
          if (post && e instanceof UserError) await write((i) => { Object.assign(i.work, { step: 'mend', faults: e.message, begun: false }); });
          throw e;
        }
        await forgetBest(dir);
        await next('done');
      } else {
        const { text: seen } = step === 'make' && !begun ? await known('maker', [['know'], ['sources']]) : { text: '' };
        const said = await ask(step, `${begun ? (post ? againPost : again) : ''}${post ? POST_ASKS[step]({ root, id, idea }) : ASKS[step]({ root, id, idea, free, programs: await programsHere() })}${step === 'make' && isShared(idea) ? ASKS.begin({ idea }) : ''}${seen}`, (post ? POST_SHOWN : SHOWN)[step](idea));
        if (!post) await makeOlds(step);
        if (step === 'raise') { await next('weigh', { claims: said.slice(0, 1500), chosen: said.replace(/\s+/g, ' ').trim().slice(0, 300) }); continue; }
        if (post ? !drawn() : !clips()) throw trouble('film', post ? 'Hiç görsel çizilmedi.' : 'Çizelge boş kaldı.');
        if (step === 'make' && isShared(idea)) { await next('draw', { sheet: said.slice(0, 6000) }); continue; }
        if (step === 'make' && !post && sketched(idea)) { await next('scenes', { scene: 0 }); continue; }
        if (step === 'scenes' && idea.work.scene + 1 < drawnScenes(idea).length) { await next('scenes', { scene: idea.work.scene + 1 }); continue; }
        // What somebody found is looked at once more when it is mended; mending spoils things, too. Once is enough for a film, a post is seen in a moment.
        const { found, twice, thrice } = idea.work;
        const more = step === 'mend' && found && (!twice || (post && !thrice));
        // What can be measured is measured again before the film goes out; it gets one more chance.
        const left = !['make', 'scenes', 'join'].includes(step) && !more && !idea.work.last ? (post ? (await pictures()).faults : [notMade(), silent(idea)].filter(Boolean)).join('\n\n') : '';
        await next(more ? 'critic' : left ? 'mend' : NEXT[step], { ...(more ? { twice: true, ...(twice ? { thrice: true } : {}) } : {}), ...(left ? { last: true, faults: left } : {}), said: said.slice(0, 1500) });
      }
    }
    giveBack(root, dir);
    const { files: made } = await write((i) => { i.state = 'done'; i.said = i.work.said; if (i.work.round) i.tour = { rounds: i.work.round - 1, kept: i.work.kept ?? 0 }; delete i.effort; i.doneAt = new Date().toISOString(); delete i.work; if (i.wishes?.length) i.asked = [...i.asked ?? [], ...i.wishes].slice(-6); delete i.wishes; delete i.tries; });
    return made;
  } finally {
    leave();
    await desk.close();
    if (ideaNow().state === 'done') clearFilm(dir);
  }
}
