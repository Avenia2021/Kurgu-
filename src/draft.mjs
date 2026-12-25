// A first cut of what was filmed, to go on from: the best moments in the order they were filmed, music, a title, captions.
// It is made with the operations everybody has, as one step, and says which.
import { best } from './best.mjs';
import { edit } from './edit.mjs';
import { fail } from './errors.mjs';
import { beatsOf } from './hearing.mjs';
import { ensureSource } from './ingest.mjs';
import { filmed, readProject } from './project.mjs';
import { spoken as heardIn } from './shots.mjs';
import { duration } from './timeline.mjs';
import { fmt } from './timeparse.mjs';

// With this much of the music under what is said, and what was recorded under the music where nobody speaks, in dB.
const [DUCK, UNDER] = [12, -14];
// A title stays as long as it takes to read it, and no longer than a third of the video, unless that is hardly a look.
const reading = (title, seconds) => Math.max(Math.min(seconds / 2, 1.2), Math.min(seconds / 3, Math.max(2, 1 + title.length * 0.07))).toFixed(1);

export async function draft(dir, { seconds, names = [], music, title, captions, canvas } = {}) {
  const p = await readProject(dir);
  if (p.state.clips.length) fail('there is a video on the timeline already; keep it first if it is worth it, kurgu keep <name>, then empty it: kurgu do clear');
  if (title !== undefined && !title.trim()) fail("--title needs words, e.g. --title 'Bir gün'");
  if (music !== undefined) {
    if (!Object.hasOwn(p.sources, music)) fail(`no source "${music}" (sources: ${Object.keys(p.sources).join(', ')})`);
    if (!p.sources[music].audio) fail(`"${music}" has no sound`);
  }
  // The song itself is not a shot, nor is what was filmed with it.
  const files = names.length ? names : filmed(p).filter((id) => id !== music && p.sources[id].kind !== 'audio');
  const found = await best(p, { names: files, seconds, loose: !names.length });
  if (captions && !found.pieces.some(({ src }) => heardIn(p, src).length)) fail('what is said in these videos is not written down yet, so there is nothing to make captions of: kurgu listen all');
  const speaking = new Set(found.pieces.filter((x) => x.talk).map((x) => x.src));
  let beat = false;
  if (music && !speaking.size) { await ensureSource(p, music); beat = (beatsOf(p, music)?.beats.length ?? 0) > 3; }
  const quote = (t) => `'${t.trim().replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;
  const ops = [
    ...(canvas ? [`canvas ${canvas}`] : []),
    found.ops,
    ...(speaking.size > 1 ? ['level all'] : []),
    ...(music ? [`music ${music}${speaking.size ? ` duck=${DUCK}` : ''} fade=2`, ...(speaking.size ? [] : [`vol all ${UNDER}`])] : []),
    ...(beat ? ['beat all'] : []),
    ...(title ? [`text ${quote(title)} 0-${reading(title, found.total)} pos=center fade=0.4`] : []),
    ...(captions ? ['captions on'] : []),
  ].join('; ');
  // Choosing takes a while. What somebody put there meanwhile is not to be mixed with it.
  const done = await edit(dir, ops, { base: p.version }).catch((e) => { if (e.code === 'MOVED') fail('the timeline was changed while the moments were chosen; nothing was put on it: kurgu show'); throw e; });
  const { state } = done.p;
  const { fps } = state.canvas;
  const [song] = state.music;
  const [end, over] = [duration(state), song ? song.at + song.out - song.in : Infinity];
  const notes = found.lines.filter((l) => l.startsWith('note: '));
  return {
    p: done.p, touched: done.touched, picture: found.file,
    lines: [
      `a first draft of ${fmt(end, fps)}s out of ${found.files} file${found.files === 1 ? '' : 's'}, in ${state.clips.length} clip${state.clips.length === 1 ? '' : 's'}; undo takes all of it back`,
      `kurgu do "${ops}"`, ...done.lines.filter((l) => l.startsWith('note: ')), ...notes,
      ...(end - over > fps / 2 ? [`note: ${music} ends at ${fmt(over, fps)} and the video at ${fmt(end, fps)}, so its end has no music; take a longer song, or this one once more: music ${music} at=${fmt(over, fps)}`] : []),
      'it was chosen by how sharp, calm and bright the pictures are, not by what they tell; look at it before you show it: kurgu look tl, then kurgu review',
    ],
  };
}
