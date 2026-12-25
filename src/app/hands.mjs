// Work for a project folder in processes of its own, so the window never waits: one for each kind of
// work (a lane), started when it is first needed. A lane does its jobs one after the other.
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { UserError } from '../errors.mjs';

const HAND = fileURLToPath(new URL('./hand.mjs', import.meta.url));
const stopped = () => Object.assign(new Error('stopped'), { code: 'STOPPED' });

// What has not ended after so many milliseconds is too busy to hear that nobody waits for it any more.
const PATIENCE = 5000;

export function openHands({ dir, hand = HAND, patience = PATIENCE }) {
  const lanes = new Map(); // name: { child, ready, jobs }, the first of the jobs is the one being done
  const alive = new Set(); // also those that were let go and have not ended yet
  let [closed, count] = [false, 0];

  function open(lane) {
    const child = fork(hand, [], { cwd: dir, windowsHide: true, serialization: 'advanced', stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
    let said = '';
    Object.assign(lane, { child, ready: false });
    alive.add(child);
    child.stderr.on('data', (d) => { said = (said + d).slice(-2000); });
    child.on('message', ({ ready, id, share, value, error }) => {
      if (lane.child !== child) return;
      if (ready) { lane.ready = true; next(lane); return; }
      // Work that failed in one part may still tell how far another part of it is.
      if (lane.jobs[0]?.id !== id) return;
      if (share !== undefined) { lane.jobs[0].onProgress?.(share); return; }
      if (error) over(lane, 'refuse', Object.assign(error.user ? new UserError(error.message) : new Error(error.message), { code: error.code, stack: error.stack }));
      else over(lane, 'done', value);
    });
    const broken = () => {
      if (lane.child !== child) return;
      lane.child = null;
      if (lane.jobs.length) over(lane, 'refuse', Object.assign(new Error(`the work broke off${said ? `: ${said.trim().split('\n').at(-1)}` : ''}`), { code: 'BROKEN' }));
    };
    child.on('exit', () => { alive.delete(child); broken(); });
    child.on('error', () => { if (child.pid === undefined) alive.delete(child); broken(); });
  }
  // A process that still starts gets its job when it is ready. Whatever is taken back before is never begun.
  function next(lane) {
    if (!lane.jobs.length || closed) return;
    if (!lane.child) open(lane);
    if (!lane.ready) return;
    const [{ id, job, args }] = lane.jobs;
    lane.child.send({ id, job, args }, () => {}); // if it is gone, its end tells
  }
  function over(lane, how, result) {
    const job = lane.jobs.shift();
    next(lane);
    job[how](result);
  }
  const end = (child) => (alive.has(child) ? new Promise((r) => { child.once('exit', r); }) : Promise.resolve());
  // Its process ends, and what it was doing with it; the next job gets a new one.
  function letGo(lane) {
    const { child } = lane;
    lane.child = null;
    if (child?.connected) child.disconnect();
    const late = setTimeout(() => { if (alive.has(child)) child.kill(); }, patience);
    return end(child).finally(() => clearTimeout(late));
  }
  function drop(lane, job) {
    const i = lane.jobs.indexOf(job);
    if (i < 0) return;
    if (i || !lane.ready) { lane.jobs.splice(i, 1); job.refuse(stopped()); return; }
    letGo(lane);
    over(lane, 'refuse', stopped());
  }
  function clear(lane) {
    const gone = letGo(lane);
    for (const job of lane.jobs.splice(0)) job.refuse(stopped());
    return gone;
  }

  return {
    // signal takes this job back, however far it is.
    ask(name, job, args, { onProgress, signal } = {}) {
      if (closed || signal?.aborted) return Promise.reject(stopped());
      if (!lanes.has(name)) lanes.set(name, { child: null, ready: false, jobs: [] });
      const lane = lanes.get(name);
      return new Promise((done, refuse) => {
        const it = { id: ++count, job, args, onProgress, done, refuse };
        signal?.addEventListener('abort', () => drop(lane, it), { once: true });
        lane.jobs.push(it);
        if (lane.jobs.length === 1) next(lane);
      });
    },
    pid: (name) => lanes.get(name)?.child?.pid,
    // Ends all that this lane does and has to do. Is done when its process has ended.
    stop: async (name) => { if (lanes.has(name)) await clear(lanes.get(name)); },
    // Is done when all of them have ended.
    close() {
      closed = true;
      for (const lane of lanes.values()) clear(lane);
      return Promise.all([...alive].map(end));
    },
  };
}
