// The pictures of a post. Each is a drawing of the post's own project (gorsel1, gorsel2, ...), so that it can be changed like any other;
// what goes out is one frame of it as a PNG in Bitenler, beside the finished films.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import { drawings, knobsNow, setMark, still } from './drawing.mjs';
import { fail, UserError } from './errors.mjs';
import { ffmpeg } from './ff.mjs';
import { outOf } from './film.mjs';
import { DONE, moveInto, openProject, recordOutput, withLock } from './project.mjs';
import { changeStudio, findIdea, pictureName, postOf, rootOf } from './studio.mjs';

const PHONE = 390; // so wide a phone shows a picture

const isDrawn = (p, name) => drawings(p).some((d) => d.name === name);
const notDrawn = (n) => `picture ${n} of this post is not drawn yet: its drawing has to have the name ${pictureName(n)}`;

// One frame with nothing see-through left: a PNG would be shown on black by one app and on white by another.
async function frameOf(p, n) {
  const name = pictureName(n);
  if (!isDrawn(p, name)) fail(notDrawn(n));
  const r = await still(p, name) ?? fail(`picture ${n} of this post is only sound; ${name} needs a draw()`);
  if (r.clear) for (let i = 0; i < r.data.length; i += 4) {
    const a = r.data[i + 3] / 255;
    for (let c = 0; c < 3; c++) r.data[i + c] = Math.round(r.data[i + c] * a + 255 * (1 - a));
    r.data[i + 3] = 255;
  }
  return r;
}
// All of them, AT_ONCE side by side: opening the closed area takes longer than drawing one picture. Gives for each { frame } or what is wrong: { error }.
const AT_ONCE = 3;
async function framesOf(p, count, progress = () => {}) {
  const all = [];
  let [next, done] = [1, 0];
  const work = async () => {
    while (next <= count) {
      const n = next++;
      try { all[n - 1] = { frame: await frameOf(p, n) }; } catch (error) { all[n - 1] = { error }; }
      progress(++done / count);
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, count) }, work));
  return all;
}
async function save(p, { w, h, data }, out, how) {
  const raw = `post.${process.pid}.raw`;
  mkdirSync(p.at(), { recursive: true });
  try {
    writeFileSync(p.at(raw), data);
    await ffmpeg(['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${w}x${h}`, '-i', raw, ...how, '-frames:v', '1', '-update', '1', out], { cwd: p.cache, what: 'writing the picture' });
  } finally { rmSync(p.at(raw), { force: true }); }
}

// Makes the pictures of this folder. What is there already as it is now stays; one that was changed gets a file of its own beside the older.
// The files: { n, drawing, shape, name, cut, of, knobs, at }. In the studio the last one of every n is the one that counts.
export const renderPost = (dir, { progress: told } = {}) => withLock(dir, 'post', async () => {
  const progress = (x) => told?.(x); // the command line has nobody to tell
  const rootDir = rootOf(dir);
  const p = openProject(dir);
  const { id, out, shapes: [shape], scenes } = await outOf(rootDir, basename(dir));
  if (!scenes.length) fail('this post has no pictures in its concept yet');
  // All of them are drawn before the first is written: half a post helps nobody.
  const all = await framesOf(p, scenes.length, (x) => progress(0.9 * x));
  const bad = all.find((x) => x.error);
  if (bad) throw bad.error;
  const frames = all.map((x) => x.frame);
  const files = [];
  for (const [i, frame] of frames.entries()) {
    const n = i + 1;
    const drawing = pictureName(n);
    const cut = createHash('sha1').update(frame.data).digest('hex').slice(0, 16);
    const is = { n, drawing, shape, cut, of: setMark(p, drawing), knobs: knobsNow(p, drawing).length > 0 };
    const there = postOf(dir)?.files?.findLast((f) => f.n === n && f.cut === cut && existsSync(join(rootDir, f.name)));
    let file = there && { ...there, ...is };
    if (!file) {
      let target;
      for (let k = 1; !target || existsSync(target); k++) target = join(rootDir, DONE, out, `${out}_${String(n).padStart(2, '0')}${k > 1 ? `-${k}` : ''}.png`);
      const part = `post.${process.pid}.png`;
      try {
        await save(p, frame, part, ['-pix_fmt', 'rgb24']);
        mkdirSync(dirname(target), { recursive: true });
        moveInto(p.at(part), target);
      } finally { rmSync(p.at(part), { force: true }); }
      recordOutput(p, target);
      file = { ...is, name: relative(rootDir, target).split(sep).join('/'), at: new Date().toISOString() };
    }
    await changeStudio(rootDir, (s) => { const idea = findIdea(s, id); idea.files = [...(idea.files ?? []).filter((f) => f.name !== file.name), file]; });
    files.push(file);
    progress(0.9 + (0.1 * n) / frames.length);
  }
  return files;
}, { patience: 600_000 });

// The pictures as a phone shows them, for somebody who sees them for the first time, and what keeps the others from being seen:
// { pictures: [{ n, data }], faults: [text] }, data as JPEG in base64.
export async function phonePictures(dir) {
  const post = postOf(dir) ?? fail(`${dir} is no post of the studio`);
  const p = openProject(dir);
  const [pictures, faults] = [[], []];
  const part = `phone.${process.pid}.jpg`;
  for (const [i, { frame, error }] of (await framesOf(p, post.scenes.length)).entries()) {
    const n = i + 1;
    try {
      if (error) throw error;
      await save(p, frame, part, ['-vf', `scale=${PHONE}:-2:flags=area`, '-q:v', '2']);
      pictures.push({ n, data: readFileSync(p.at(part)).toString('base64') });
    } catch (e) {
      if (!(e instanceof UserError)) throw e;
      faults.push(e.message.startsWith('picture ') ? e.message : `picture ${n} cannot be drawn: ${e.message}`);
    } finally { rmSync(p.at(part), { force: true }); }
  }
  return { pictures, faults };
}
