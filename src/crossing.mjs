// Draws the way from one clip to the next. ffmpeg does it by itself where it knows one; where there is a formula it only
// brings the two pictures of every frame, the one between them is worked out here, on several cores.
import { rmSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { mix, pick, sides } from './draw.mjs';
import { fail } from './errors.mjs';
import { through } from './ff.mjs';
import { painter, readFormula } from './formula.mjs';
import { whole } from './layers.mjs';
import { TAGS } from './picture.mjs';

// So many looks at the pictures are done before a second thread has even begun.
const WORTH = 2e8;

if (!isMainThread && workerData?.job === 'cross') {
  const { formula, w, h, pair, out, from, to } = workerData;
  const draw = painter(readFormula(formula), w, h);
  const [P, D] = [new Uint8Array(pair), new Uint8Array(out)];
  parentPort.on('message', (t) => { draw(P, D, t, from, to); parentPort.postMessage(t); });
}

// Several threads that each draw a band of the same picture.
function crew(formula, w, h, many) {
  const [pair, out] = [new SharedArrayBuffer(w * h * 3), new SharedArrayBuffer((w * h * 3) / 2)];
  const edge = (i) => 2 * Math.round((i * h) / (2 * many));
  const threads = Array.from({ length: many }, (_, i) => new Worker(new URL(import.meta.url), { workerData: { job: 'cross', formula, w, h, pair, out, from: edge(i), to: edge(i + 1) } }));
  const [P, D] = [Buffer.from(pair), Buffer.from(out)];
  return {
    async draw(both, t) {
      both.copy(P);
      await Promise.all(threads.map((x) => new Promise((resolve, reject) => {
        const stop = (e) => { x.off('message', done); x.off('exit', gone); reject(e); };
        const gone = () => stop(new Error('drawing a transition stopped'));
        const done = () => { x.off('error', stop); x.off('exit', gone); resolve(); };
        x.once('message', done);
        x.once('error', stop);
        x.once('exit', gone);
        x.postMessage(t);
      })));
      return D;
    },
    end() { for (const x of threads) { x.removeAllListeners('exit'); x.terminate(); } },
  };
}

async function cross(p, seg, { inputs, brings, w, h, fps, out }) {
  const { formula, of } = seg.mix;
  const read = readFormula(formula);
  const n = seg.out - seg.in;
  const many = w * h * read.looks * n < WORTH ? 1 : Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)));
  let own;
  if (many === 1) { const [draw, D] = [painter(read, w, h), Buffer.alloc((w * h * 3) / 2)]; own = { draw: (both, t) => { draw(both, D, t, 0, h); return D; }, end() {} }; } else own = crew(formula, w, h, many);
  try {
    const got = await through(
      [...inputs, '-filter_complex', `${sides(fps, brings)};[m0][m1]vstack=shortest=1[v]`, '-map', '[v]', '-frames:v', String(n)],
      ['-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-video_size', `${w}x${h}`, '-framerate', String(fps), '-i', '-', ...whole(fps), out],
      // No frame is all the one or all the other, as the pictures before and behind are that.
      { size: w * h * 3, cwd: p.cache, what: 'drawing a transition', each: (both, k) => own.draw(both, (seg.in + 1 + k) / (of + 1)) },
    );
    if (got !== n) fail(`drawing a transition gave ${got} frames instead of ${n}`);
  } finally { own.end(); }
}

// Calls work with the inputs and the beginning of the filter that make one picture out of both sides. brings holds what
// makes each of them ready, if that is still to do. What comes from the file says again which colours it holds: without
// that whatever is drawn upon it, like a title, gets others than elsewhere.
export async function between(p, seg, { inputs, brings = [], w, h, file }, work) {
  const { fps } = p.state.canvas;
  if (!seg.mix.formula) return work(inputs, mix(seg, fps, brings));
  const out = `${file}.${process.pid}.way.mp4`;
  try {
    await cross(p, seg, { inputs, brings, w, h, fps, out });
    return await work(['-i', out], `[0:v]${pick(fps)},setsar=1,format=yuv420p,${TAGS}`);
  } finally { rmSync(p.at(out), { force: true }); }
}
