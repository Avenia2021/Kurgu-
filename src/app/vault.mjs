// The accounts films are posted with. Their keys are written down encrypted, and what opens them is kept by Windows for this user
// alone. Nothing here is ever shown: list() is what the page may know.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { putAside, readKept } from '../cache.mjs';
import { writeAtomic } from '../project.mjs';

const lock = (key, text) => { const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', key, iv); const data = Buffer.concat([c.update(text, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), data]).toString('base64'); };
const open = (key, text) => { const all = Buffer.from(text, 'base64'); const d = createDecipheriv('aes-256-gcm', key, all.subarray(0, 12)); d.setAuthTag(all.subarray(12, 28)); return Buffer.concat([d.update(all.subarray(28)), d.final()]).toString('utf8'); };
// An account has the same name here whenever it is taken in, and no other one ever has it: films wait for it by that name.
export const idOf = ({ platform, remote }) => `h${createHash('sha256').update(`${platform} ${remote}`).digest('hex').slice(0, 10)}`;
const same = (a, b) => a.platform === b.platform && a.remote === b.remote;

// seal, unseal: what Windows does with a few bytes, see windows.mjs. When it does not open them that may be over in a moment, just after
// the computer was started for one, so it is asked again before the accounts count as lost.
export async function openVault({ home, seal, unseal, wait = sleep }) {
  const file = join(home, 'accounts.json');
  let [key, sealed, lost] = [null, null, false];
  let state = { accounts: [], apps: {} };
  const { value: kept, aside } = readKept(file);
  if (aside) lost = true;
  if (kept) {
    try {
      for (const ms of [1000, 4000, 0]) try { key = await unseal(Buffer.from(kept.key, 'base64')); break; } catch (e) { if (!ms) throw e; await wait(ms); }
      sealed = kept.key;
      state = JSON.parse(open(key, kept.data));
    } catch { [key, sealed, lost] = [null, null, true]; } // another user of Windows, or a file that was copied here
  }
  // One after the other: two that write at once would each forget what the other has.
  let last = Promise.resolve();
  const change = (fn) => {
    const done = last.then(async () => {
      // First of all the lock: when Windows does not give one, nothing has been touched yet.
      if (!key) { const mine = randomBytes(32); sealed = (await seal(mine)).toString('base64'); key = mine; }
      const said = fn();
      // Those that cannot be opened stay beside the new ones.
      if (lost && !aside && existsSync(file)) putAside(file);
      writeAtomic(file, JSON.stringify({ key: sealed, data: lock(key, JSON.stringify(state)) }));
      lost = false;
      return said;
    });
    last = done.catch(() => {});
    return done;
  };
  return {
    // Whether there were accounts that cannot be opened here.
    get lost() { return lost; },
    // ends: when the user has to sign in again; null where the key renews itself or has no end.
    list: () => state.accounts.map(({ id, platform, name, creds, expires, trouble }) => ({ id, platform, name, ends: expires && !creds.refreshToken ? expires : null, trouble: trouble ?? null })),
    get(id) { const a = state.accounts.find((x) => x.id === id); return a ? { ...a, app: a.app ?? state.apps[a.platform] } : null; },
    // The user's own program at a place, by the name of its door (doors.mjs).
    app: (door) => state.apps[door] ?? null,
    // Takes accounts in; one that is here already gets its new keys and stays the one it was.
    put: (accounts, apps = {}) => change(() => {
      let [fresh, renewed] = [0, 0];
      // A key is renewed only with the program it was given to: those that stay behind keep the old one.
      for (const a of state.accounts) {
        const [had, comes] = [a.app ?? state.apps[a.platform], apps[a.platform]];
        if (!had || !comes) continue;
        if (had.id === comes.id) delete a.app; else a.app = had;
      }
      for (const { platform, name, remote, creds, expires } of accounts) {
        const facts = { platform, name, remote, creds, expires: expires ?? null };
        const old = state.accounts.find((x) => same(x, facts));
        if (old) { Object.assign(old, facts); delete old.trouble; if (apps[platform]) delete old.app; renewed++; } else { state.accounts.push({ id: idOf(facts), ...facts }); fresh++; }
      }
      Object.assign(state.apps, apps);
      return { fresh, renewed };
    }),
    change: (id, what) => change(() => { const a = state.accounts.find((x) => x.id === id); if (a) Object.assign(a, what); }),
    forget: (id) => change(() => { state.accounts = state.accounts.filter((x) => x.id !== id); }),
  };
}
