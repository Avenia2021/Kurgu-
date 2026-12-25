// Takes a recording, photo or sound out of the project: its pieces leave the timeline in one step, with all that was made
// of it, and it is no source any more. What happens to the file itself is not decided here.
import { existsSync, rmSync } from 'node:fs';
import { edit } from './edit.mjs';
import { readHear } from './pace.mjs';
import { openProject, originOf, putAside, removed, saveProject, sourcePath, withLock } from './project.mjs';

const allOf = (p, id) => Object.keys(p.sources).filter((k) => originOf(p, k) === id);
const using = (p, ids, list) => p.state[list].filter((x) => ids.includes(x.src)).map((x) => x.id);

// id: one source, or a list of them.
export async function removeSource(dir, id) {
  const p = openProject(dir);
  const wanted = [id].flat();
  const ids = wanted.flatMap((k) => allOf(p, k));
  // The clips last: what lies on one goes with it, and could not be named after that any more.
  const ops = [['rmover', 'overs'], ['rmmusic', 'music'], ['rm', 'clips']].map(([op, list]) => [op, using(p, ids, list)]).filter(([, pieces]) => pieces.length).map(([op, pieces]) => `${op} ${pieces.join(' ')}`);
  // Clips of other files that take their sound from it get their own back.
  const deaf = p.state.clips.filter((c) => ids.includes(readHear(c.hear)?.src) && !ids.includes(c.src)).map((c) => c.id);
  if (deaf.length) ops.unshift(`hear ${deaf.join(' ')} off`);
  for (const k of wanted) if (p.state.photos[k]) ops.push(`photo ${k} off`);
  if (ops.length) await edit(dir, ops.join('; '));
  return withLock(dir, 'project', () => {
    const now = openProject(dir, { locked: true });
    // Somebody may have put one on the timeline again in the meantime.
    const gone = wanted.map((k) => allOf(now, k)).filter((all, i) => !now.state.photos[wanted[i]] && !['clips', 'overs', 'music'].some((list) => using(now, all, list).length) && !now.state.clips.some((c) => all.includes(readHear(c.hear)?.src))).flat();
    if (!gone.length) return now;
    putAside(now, gone);
    saveProject(now);
    return now;
  });
}

// Its small copy stays as long as the window is open, so that a step back shows it again. After that it only takes room.
export function clearOut(dir) {
  const p = openProject(dir);
  const aside = removed(p);
  for (const [id, source] of Object.entries(aside)) {
    if (Object.hasOwn(p.sources, id) || source.made || !/^[a-z][a-z0-9_]*$/.test(id)) continue;
    if (!existsSync(sourcePath({ ...p, sources: aside }, id))) try { rmSync(p.at('src', id), { recursive: true, force: true }); } catch { /* in use */ }
  }
}
