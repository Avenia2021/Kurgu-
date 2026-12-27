// What is wrong with a sound, told to who cannot hear it: waves whose tops are cut off, because it was recorded or is
// made too loud, and a hum. Both are looked for in the recordings themselves, so nothing that plays along hides them.
import { cleaned, isChanged, isSteady } from './audio.mjs';
import { nameAll } from './framing.mjs';
import { raisedBy } from './hearing.mjs';
import { metas, pcmFile } from './ingest.mjs';
import { wasDrawn } from './project.mjs';
import { cutOff, humOf } from './spectrum.mjs';
import { tapes } from './stretch.mjs';
import { fmt } from './timeparse.mjs';

// The most that denoise takes away, dB, and so many times are told in a line.
const [CLEANEST, TOLD] = [20, 10];

const spent = (spans) => spans.reduce((n, [x, y]) => n + y - x, 0);
const more = (n) => (n > 0 ? ` (+${n} more)` : '');

// sounds: what is heard, as stretches of its source, [{ c, in, out, at }] in frames, in p as paced() gives it. Looked at
// is what lies between a and b; there the mix is cut off at over, [[from, to]] in seconds after a, by up to "most" dB.
export async function faultNotes(p, { sounds, a, b, fps, over, most }) {
  const { clips = [], music = [] } = p.state;
  const metaOf = metas(p);
  const seconds = (spans) => spans.map((s) => s.map((f) => fmt(f, fps)).join('-')).join(' ');
  const names = (list) => [nameAll(clips, clips.flatMap((c, i) => (list.includes(c) ? [i] : []))), ...list.filter((x) => x.id && !clips.includes(x)).map((x) => x.id)].filter(Boolean).join(' ');

  // Each part of a file that is heard, in its seconds, and which frame of the timeline one of them is.
  const part = (v, file, from, rate) => ({ v, file, a: from * rate, b: (from + v.n) * rate, frame: (t) => v.at + t / rate - from });
  const heard = sounds.map(({ c, in: from, out, at }) => {
    const start = Math.max(a, at);
    return { c, at: start, in: from + start - at, n: Math.min(b, at + out - from) - start };
  }).filter(({ c, n }) => n > 0 && metaOf(c.src)?.audio);
  const audio = ({ c }) => metaOf(c.src).audio;
  // A song hums nowhere, and how loud it was made is not for us to say. A narration lies among the music, too.
  const voices = heard.filter((v) => !music.includes(v.c) || (!v.c.duck && !isSteady(audio(v))));
  const recorded = (v) => part(v, pcmFile(p, v.c.src), v.in, (p.sources[v.c.src].speed ?? 1) / fps);

  const distorted = voices.map((v) => { const x = recorded(v); return { v, spans: cutOff(x.file, x).map((s) => s.map(x.frame)) }; }).filter(({ spans }) => spans.length);
  const lines = [];
  if (distorted.length) {
    const share = distorted.reduce((n, { spans }) => n + spent(spans), 0) / (b - a);
    let left = TOLD;
    const told = distorted.flatMap(({ v, spans }) => { const some = spans.slice(0, Math.max(0, left)); left -= spans.length; return some.length ? [[v.c.id, seconds(some)].filter(Boolean).join(' ')] : []; });
    const song = distorted.every(({ v }) => isSteady(audio(v))) ? ', or it is a song that was made that loud' : '';
    lines.push(`distorted${share > 0.2 ? ` for ${Math.min(100, Math.round(100 * share))}% of the time` : ''}, it was recorded too loud (vol does not mend that)${song}: ${told.join(', ')}${more(-left)}`);
  }
  if (over.length) {
    const spans = over.map((s) => s.map((t) => a + t * fps));
    const there = heard.filter((v) => spans.some(([x, y]) => x < v.at + v.n && y > v.at)).map((v) => v.c);
    const raised = Map.groupBy(there.filter((c) => c.vol > 0), (c) => c.vol);
    const which = raised.size ? `lower the level: ${[...raised].map(([vol, list]) => `${names(list)} ${list.length > 1 ? 'have' : 'has'} vol ${vol}`).join(', ')}` : `${names(there)} add up there, lower one of them with vol`;
    lines.push(`too loud here by up to ${Math.ceil(most)} dB, the tops of the waves are cut off: ${seconds(spans.slice(0, TOLD))}${more(spans.length - TOLD)}; ${which}`);
  }

  // What was recorded in one go hums all along, or from some moment on.
  const recordings = voices.filter((v) => !wasDrawn(p, v.c.src)); // a hum in a drawing was written: an oven, a fridge
  const made = await tapes(p, recordings.filter((v) => isChanged(v.c)).map((v) => ({ v, pcm: v.c.src, in: v.in, out: v.in + v.n, ...cleaned(v.c) })));
  const parts = [...recordings.filter((v) => !isChanged(v.c)).map(recorded), ...made.map((t) => part(t.v, t.pcm, t.in, 1 / fps))];
  for (const group of Map.groupBy(parts, ({ v: { c } }) => `${p.sources[c.src].of ?? c.src} ${c.denoise ?? 0} ${c.voice ?? 0} ${c.level ?? 0} ${c.eq ?? ''} ${c.air ?? ''} ${c.pitch ?? 0}`).values()) {
    const { src, level } = group[0].v.c;
    const hum = humOf(group, { loud: audio(group[0].v).speech + raisedBy(p, p.sources[src].of ?? src, level) });
    if (!hum) continue;
    const found = group.map((x, i) => ({ x, spans: hum.spans[i] })).filter(({ spans }) => spans.length);
    const [who, times] = [names(found.map(({ x }) => x.v.c)), found.flatMap(({ x, spans }) => spans.map((s) => s.map(x.frame))).sort((x, y) => x[0] - y[0])];
    const always = spent(times) >= 0.9 * found.reduce((n, { x }) => n + x.v.n, 0);
    const by = group[0].v.c.denoise;
    const after = by ? `, even after denoise${by < CLEANEST ? '' : ` ${by}`}${always ? '' : ','}` : '';
    const help = by >= CLEANEST ? '' : `; ${['denoise', who, by && CLEANEST].filter(Boolean).join(' ')} takes ${by ? 'away more' : 'them down'}`;
    lines.push(`hum${who && ` in ${who}`}${after}${always ? '' : ` at ${seconds(times.slice(0, TOLD))}${more(times.length - TOLD)}`}: ${hum.hz} Hz and its multiples stand out by ${Math.round(hum.db)} dB${help}`);
  }
  return lines;
}
