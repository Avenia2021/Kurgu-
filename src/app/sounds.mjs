// The service that makes sounds, as the window has it: its key, what is left there, its voices, and the making. The key is locked by Windows
// for this user alone and leaves here only for the service itself; parts is all that the page may know.
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { readJsonFile } from '../cache.mjs';
import { fail } from '../errors.mjs';
import * as eleven from '../post/eleven.mjs';
import { Refused } from '../post/line.mjs';
import { writeAtomic } from '../project.mjs';
import { isVoice, known, make, orderOf } from '../sounds.mjs';

// Another service is another file with the same functions, and stands here.
const [ID, NAME, SERVICE] = ['elevenlabs', 'ElevenLabs', eleven];
const FRESH = 5 * 60_000; // so long the list of voices is not asked for again

// seal, unseal: see windows.mjs. tell(parts) when something of them changed.
export function openSounds({ home, seal, unseal, tell = () => {}, wait = sleep }) {
  const file = join(home, 'sounds.json');
  const kept = readJsonFile(file);
  let sealed = kept?.service === ID && typeof kept.key === 'string' ? kept.key : null;
  let [key, heard] = [null, null]; // heard: { at, list }, the voices
  let parts = { name: NAME, key: sealed !== null, left: null, making: 0, limits: SERVICE.LIMITS };
  const set = (more) => { parts = { ...parts, ...more }; tell(parts); };
  const running = new Set();
  // Putting a key in and taking it away go one after the other.
  let last = Promise.resolve();
  const inTurn = (fn) => { const next = last.then(fn); last = next.catch(() => {}); return next; };

  async function open() {
    if (key) return key;
    if (!sealed) fail(`there is no key of ${NAME} yet; only the user can put it in, in the window under "Ses üret"`);
    const mine = sealed;
    for (const ms of [500, 2000, 0]) try { const found = (await unseal(Buffer.from(mine, 'base64'))).toString('utf8'); if (sealed === mine) key = found; return found; } catch { if (ms) await wait(ms); }
    return fail(`Windows does not open the key of ${NAME} just now`);
  }
  // Some repeat the key they were given, and a short one is not seen as such by the line.
  const bare = (e, secret) => { if (e instanceof Refused && secret) { e.message = e.message.replaceAll(secret, '…'); e.stack = e.message; } return e; };
  async function ask(fn, secret) {
    try { return await fn(secret); } catch (e) { throw e.kind === 'login' ? new Refused(`${NAME} does not take this key`, { status: e.status, kind: 'login' }) : bare(e, secret); }
  }
  const count = async (secret) => { const left = await ask(SERVICE.account, secret); if (secret === key) set({ left }); return left; };

  // What the answer means is told by its number alone; what stands in it is not described anywhere.
  async function why(e, secret, order) {
    if (!(e instanceof Refused)) return e;
    const { status, kind, arrived } = e;
    if (kind === 'net' && arrived) return new Refused(`the line to ${NAME} broke before the sound came; it may have cost something all the same, so it is not sent again by itself`, e);
    if (status >= 500) return new Refused(`${NAME} answered with ${status} and sent no sound; it may have cost something all the same, so it is not sent again by itself`, e);
    if (status === 429) return new Refused(`${NAME} has too many requests just now`, e);
    if ([401, 402, 403].includes(status)) {
      // The same number stands for a bad key and for one that has nothing left.
      const left = await count(secret).catch((x) => x);
      if (left instanceof Error) return left;
      if (left.most - left.used < order.text.length) return new Refused(`too little is left at ${NAME} for this sound`, e);
      return new Refused(`${NAME} does not let this key make that`, e);
    }
    return bare(e, secret);
  }

  const it = {
    get parts() { return parts; },
    get busy() { return running.size > 0; },
    setKey: ({ key: said }) => inTurn(async () => {
      const mine = String(said ?? '').trim();
      if (!SERVICE.isKey(mine)) fail(`this is no key of ${NAME}`);
      const left = await ask(SERVICE.account, mine);
      const locked = (await seal(Buffer.from(mine))).toString('base64');
      writeAtomic(file, JSON.stringify({ service: ID, key: locked }));
      [key, sealed, heard] = [mine, locked, null];
      set({ key: true, left });
    }),
    forget: () => inTurn(() => { rmSync(file, { force: true }); [key, sealed, heard] = [null, null, null]; set({ key: false, left: null }); }),
    async voices() {
      const mine = await open();
      if (!heard || heard.of !== mine || Date.now() - heard.at > FRESH) heard = { of: mine, at: Date.now(), list: (await ask(SERVICE.voices, mine)).map(({ id, name, about }) => ({ id, name: String(name).replace(/\s+/g, ' '), about: about.replace(/\s+/g, ' ') })) };
      return heard.list;
    },
    // For the page when its panel opens.
    async look() { const [, voices] = await Promise.all([open().then(count), it.voices()]); return { voices }; },
    // What was asked for, with the voice it means; fails when it cannot be made.
    async order({ voice, ...what }) {
      const { limits } = parts;
      const early = orderOf({ ...what, voice: voice ? { id: '-', name: '' } : null }, limits); // before anything goes out
      if (early.kind !== 'say') return early;
      const all = await it.voices();
      const exact = all.filter((v) => isVoice(v, voice));
      const hits = exact.length ? exact : all.filter((v) => isVoice({ name: v.name.split(/ [-–] /)[0] }, voice));
      if (!hits.length) fail(`no voice "${voice}"; they are listed by: kurgu audio voices`);
      if (hits.length > 1) fail(`more than one voice is called "${voice}", give its id: ${hits.map((v) => `${v.id} ${v.name}`).join(', ')}`);
      return orderOf({ ...what, voice: hits[0] }, limits);
    },
    known,
    // Only after a click of the user. Once it is sent nothing takes it back: it is paid for.
    make(root, order) {
      const job = make(root, order, NAME, async () => {
        const mine = await open();
        set({ making: parts.making + 1 });
        try { return await SERVICE[order.kind](mine, { text: order.text, voice: order.voice?.id, seconds: order.seconds ?? undefined }); } catch (e) { throw await why(e, mine, order); } finally {
          set({ making: parts.making - 1 });
          count(mine).catch(() => {});
        }
      });
      running.add(job);
      job.finally(() => running.delete(job)).catch(() => {});
      return job;
    },
    // What is on its way is waited for.
    close: () => Promise.allSettled([...running]),
  };
  return it;
}
