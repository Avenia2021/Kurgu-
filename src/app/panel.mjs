// The posting panel that was here before: its accounts are taken over when the user asks for that. It is only read, and out of a
// copy, so that it does not even notice when it runs.
import { createDecipheriv } from 'node:crypto';
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fail, UserError } from '../errors.mjs';
import { PLACES } from '../post/places.mjs';
import { removeFolder } from '../project.mjs';

const dataOf = (dir) => {
  const data = join(dir, 'data');
  try { const db = readdirSync(data).find((f) => f.endsWith('.db')); return db && existsSync(join(data, 'secret.key')) ? { data, db } : null; } catch { return null; }
};
const under = (dir) => { try { return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => join(dir, e.name)); } catch { return []; } };
const usedAt = (dir) => { const { data, db } = dataOf(dir); return Math.max(...['', '-wal'].map((end) => join(data, db + end)).filter(existsSync).map((f) => statSync(f).mtimeMs)); };
// The folders of a panel in these places: there, in a folder of it, or in one called panel below that. The one used last comes first.
export const findPanels = (places) => [...new Set(places.flatMap((p) => [p, join(p, 'panel'), ...under(p).flatMap((d) => [d, join(d, 'panel')])]))].filter(dataOf).sort((a, b) => usedAt(b) - usedAt(a));

const NEEDED = ['youtube', 'tiktok']; // whose keys end soon and are renewed with those of the program they were given to
export async function readPanel(dir) {
  const at = dataOf(dir) ?? fail(`there is no panel in ${dir}`);
  const { DatabaseSync } = await import('node:sqlite');
  const own = mkdtempSync(join(tmpdir(), 'kurgu-panel-'));
  let rows, app;
  try {
    // What was written last lies beside it as long as it runs.
    for (const end of ['', '-wal']) if (existsSync(join(at.data, at.db + end))) copyFileSync(join(at.data, at.db + end), join(own, `p.db${end}`));
    const db = new DatabaseSync(join(own, 'p.db'));
    try {
      rows = db.prepare('SELECT platform, name, external_id, credentials, expires_at FROM accounts ORDER BY created_at').all();
      app = db.prepare("SELECT value FROM settings WHERE key = 'app'").get();
    } finally { db.close(); }
  } catch (e) { if (e instanceof UserError) throw e; fail('the panel cannot be read; close it and try again'); } finally { removeFolder(own); }
  try {
    const key = Buffer.from(readFileSync(join(at.data, 'secret.key'), 'utf8').trim(), 'base64');
    const open = (text) => {
      const [, iv, tag, data] = text.split('.').map((x) => Buffer.from(x, 'base64'));
      const d = createDecipheriv('aes-256-gcm', key, iv);
      d.setAuthTag(tag);
      return Buffer.concat([d.update(data), d.final()]).toString('utf8');
    };
    const accounts = rows.filter((r) => Object.hasOwn(PLACES, r.platform)).map((r) => {
      const { accessToken, refreshToken, apiHost, authorUrn } = JSON.parse(open(r.credentials));
      const creds = Object.fromEntries(Object.entries({ accessToken, refreshToken, apiHost, authorUrn }).filter(([, v]) => v));
      return { platform: r.platform, name: r.name, remote: authorUrn || r.external_id, creds, expires: r.expires_at ?? null };
    }).filter((a) => a.creds.accessToken && a.remote);
    const apps = app ? JSON.parse(app.value).oauthApps ?? {} : {};
    return { accounts, apps: Object.fromEntries(NEEDED.filter((p) => apps[p]?.clientSecret).map((p) => [p, { id: apps[p].clientId, secret: open(apps[p].clientSecret) }])) };
  } catch { return fail('the keys of the panel cannot be opened'); }
}
