// A drawing in the hands of the user: its knobs, one picture of it with other values, and the making of it with them. No AI is asked for that.
import { drawings, knobsNow, make, picture, setKnobs, setMark, shownIn } from '../drawing.mjs';
import { renderPost } from '../carousel.mjs';
import { openProject } from '../project.mjs';
import { isPicture, postOf } from '../studio.mjs';

export function knobsFor(dir, { id }) {
  const p = openProject(dir);
  // A picture of a post goes out as a picture; no film is made of it.
  const post = isPicture(id) && postOf(dir);
  if (post) return { knobs: knobsNow(p, id), scenes: [], isOld: post.files?.findLast((f) => f.drawing === id)?.of !== setMark(p, id) };
  return { knobs: knobsNow(p, id), scenes: shownIn(p, id).map((d) => d.name), isOld: drawings(p).some((d) => d.name === id && d.state !== 'made') };
}
export const trial = (dir, { id, set }) => picture(dir, id, { set });
// The scenes that show it are made anew, too, or the film would go on showing the old one. progress is told how much of all is done.
export async function redraw(dir, { id, set }, progress = () => {}) {
  if (Object.keys(set ?? {}).length) await setKnobs(dir, id, set);
  if (postOf(dir)) return { made: [id], files: await renderPost(dir, { progress }) };
  const now = () => openProject(dir);
  // Those that are old are found once it is set; what they show is drawn from its code, so they need not wait for its film.
  const all = [id, ...shownIn(now(), id).filter((d) => d.state === 'changed').map((d) => d.name)];
  for (const [i, name] of all.entries()) await make(dir, name, { progress: (part) => progress((i + part) / all.length) });
  return { made: all };
}
