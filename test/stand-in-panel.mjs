// Stands in for the posting panel of the user: built as theirs, with a key made up on the spot and accounts that do not exist.
import { createCipheriv, randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function makePanel(at, { accounts, apps = {} }) {
  const dir = join(at, 'Sosyal Medya ş', 'panel');
  const data = join(dir, 'data');
  mkdirSync(data, { recursive: true });
  const key = randomBytes(32);
  writeFileSync(join(data, 'secret.key'), key.toString('base64'));
  const encrypt = (plain) => { const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', key, iv); const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]); return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), enc.toString('base64')].join('.'); };
  const db = new DatabaseSync(join(data, 'morvan.db'));
  db.exec("PRAGMA journal_mode = WAL; CREATE TABLE accounts (id TEXT PRIMARY KEY, platform TEXT NOT NULL, name TEXT NOT NULL, external_id TEXT, lang TEXT NOT NULL DEFAULT 'tr', credentials TEXT NOT NULL, expires_at INTEGER, meta TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL); CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL); CREATE TABLE drafts (id TEXT, text TEXT)");
  const put = (list) => { for (const [i, a] of list.entries()) db.prepare('INSERT OR REPLACE INTO accounts VALUES (?,?,?,?,?,?,?,?,?,?)').run(a.id ?? `h${i}`, a.platform, a.name, a.remote ?? null, 'tr', encrypt(JSON.stringify(a.creds)), a.expires ?? null, '{}', 1, 1); };
  put(accounts);
  db.prepare('INSERT INTO settings VALUES (?,?)').run('app', JSON.stringify({ passwordHash: 'scrypt.x', geminiApiKey: encrypt('baska-bir-anahtar'), oauthApps: Object.fromEntries(Object.entries(apps).map(([k, v]) => [k, { clientId: v.id, clientSecret: encrypt(v.secret) }])) }));
  return { dir, data, db, put };
}
