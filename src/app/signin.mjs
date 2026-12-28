// Signing in to the places: the browser of the user is sent there with their own program, and the answer comes back to an address on this
// computer. Where a place does not take such an address, the user pastes what the browser shows in the end.
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { fail, UserError } from '../errors.mjs';
import { DOORS } from '../post/doors.mjs';
import { inTurkish } from './turkish.mjs';

export const BACK = 'http://localhost:47615/baglan/';
const LONG = 15 * 60_000;
const PAGE = (text) => `<!doctype html><html lang="tr"><meta charset="utf-8"><title>Kurgu</title><body style="font:18px system-ui;margin:20vh auto;max-width:32em;padding:0 1em"><p>${text}</p></body></html>`;
const HEAD = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" };

function addressOf(text) {
  let url = null;
  try { url = new URL(String(text).trim()); } catch { /* said below */ }
  if (!url || !/^https?:$/.test(url.protocol) || url.hash || url.username || url.search) fail('the address to come back to cannot be read');
  return url;
}
const numberOf = (text) => { const t = String(text ?? '').trim(); if (!t) return null; return /^(?:urn:li:organization:)?(\d+)$/.exec(t)?.[1] ?? /linkedin\.com\/company\/(\d+)(?:\/|$)/.exec(t)?.[1] ?? fail('the number of the page cannot be read'); };

// vault: as in vault.mjs. openPage(url): shows it in the user's browser. changed(): the parts are others now.
export function openSignIn({ vault, openPage, changed, now = Date.now, long = LONG }) {
  let tried = null; // { door, app, back, org, state, verifier, servers, timer, url, step, error, names }
  const orgNow = () => vault.list().filter((a) => a.platform === 'linkedin').map((a) => /^urn:li:organization:(\d+)$/.exec(vault.get(a.id)?.remote)?.[1]).find(Boolean) ?? '';
  const quiet = (t) => { clearTimeout(t?.timer); for (const s of t?.servers ?? []) { s.close(); s.closeIdleConnections(); } if (t) t.servers = []; };
  const end = (t, more) => { quiet(t); Object.assign(t, more); if (t === tried) changed(); };
  // What a place says may have the secret in it, however short that is.
  const said = (e, secrets) => { if (!(e instanceof UserError)) console.error(e); return secrets.filter(Boolean).reduce((s, x) => s.replaceAll(x, '…'), inTurkish(e)); };
  const appOf = (door, { id, secret }) => {
    const [mine, hidden] = [id, secret].map((x) => String(x ?? '').trim());
    if (!mine && !hidden) return vault.app(door) ?? fail('the number of the program and its secret are missing');
    if (!mine || !hidden) fail('the number of the program and its secret are missing');
    return { id: mine, secret: hidden };
  };
  const doorOf = (door) => (Object.hasOwn(DOORS, door) ? DOORS[door] : fail(`no such place: ${door}`));
  const keep = async (t, accounts) => { await vault.put(accounts, t.app ? { [t.door]: { id: t.app.id, secret: t.app.secret, back: t.back ?? t.app.back } } : {}); return accounts.map((a) => a.name); };

  async function take(t, code) {
    if (t.step !== 'waits') return;
    t.step = 'works';
    clearTimeout(t.timer);
    changed();
    try {
      const names = await keep(t, await DOORS[t.door].brings({ ...t, code, now: now() }));
      end(t, { step: 'done', names });
    } catch (e) { end(t, { step: 'over', error: said(e, [t.app.secret, code]) }); }
  }
  const refused = (t, url) => { const why = url.searchParams.get('error'); if (!why) return false; end(t, { step: 'over', error: /denied|cancel/.test(why) ? 'Giriş sayfasında izin verilmedi.' : said(new UserError(`the page to sign in on says: ${(url.searchParams.get('error_description') ?? why).slice(0, 200)}`), [t.app.secret]) }); return true; };

  async function listen(t, back) {
    const answer = (req, res) => {
      const url = new URL(req.url, back);
      const say = (status, text) => res.writeHead(status, { ...HEAD, connection: 'close' }).end(PAGE(text));
      if (req.method !== 'GET' || url.pathname !== back.pathname) { say(404, 'Burada bir şey yok.'); return; }
      if (url.searchParams.get('state') !== t.state || t.step !== 'waits') { say(400, 'Bu giriş Kurgu’nun beklediği giriş değil. Kurgu’dan yeniden başla.'); return; }
      const code = url.searchParams.get('code');
      if (!code && !url.searchParams.get('error')) { say(400, 'Giriş sayfası bir kod göndermedi. Kurgu’dan yeniden başla.'); return; }
      say(200, 'Tamam. Bu sekmeyi kapatıp Kurgu penceresine dönebilirsin.');
      res.once('finish', () => { if (!refused(t, url)) take(t, code); });
    };
    const on = (host, must) => new Promise((done, no) => {
      const s = createServer(answer);
      s.unref();
      s.once('error', (e) => (must || e.code === 'EADDRINUSE' ? no(e) : done()));
      s.listen(Number(back.port) || 80, host, () => { t.servers.push(s); done(); });
    });
    // A browser may take either of the two for "localhost".
    try { await on('127.0.0.1', true); if (back.hostname === 'localhost') await on('::1', false); } catch (e) {
      quiet(t);
      fail(`another program holds the address to come back to (${e.code})`);
    }
  }

  return {
    get parts() {
      const { door, url, step, error, names } = tried ?? {};
      return {
        signing: tried ? { door, url, step, error: error ?? null, names: names ?? [], listens: tried.own } : null,
        doors: Object.fromEntries(Object.keys(DOORS).map((d) => { const app = vault.app(d); return [d, { has: !!app, back: app?.back ?? BACK, ...(d === 'linkedin' ? { org: orgNow() } : {}) }]; })),
      };
    },
    async connect({ door, id, secret, back, org }) {
      const { shows, check } = doorOf(door);
      const app = appOf(door, { id, secret });
      const home = addressOf(back ?? app.back ?? BACK);
      const verifier = randomBytes(48).toString('base64url');
      const t = { door, app, back: String(back ?? app.back ?? BACK).trim(), org: door === 'linkedin' ? numberOf(org) : null, state: randomBytes(24).toString('base64url'), verifier, servers: [], step: 'waits', own: home.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(home.hostname) };
      quiet(tried);
      tried = null;
      if (t.own) await listen(t, home);
      quiet(tried); // one that was begun meanwhile
      t.url = shows({ ...t, check: check && createHash('sha256').update(verifier).digest(check) });
      t.timer = setTimeout(() => { if (t.step === 'waits') end(t, { step: 'over', error: 'On beş dakikada giriş yapılmadı. Yeniden başla.' }); }, long);
      t.timer.unref();
      tried = t;
      changed();
      await openPage(t.url);
    },
    // The address the browser ended at, or only the code in it.
    async pasted({ text }) {
      const t = tried?.step === 'waits' ? tried : fail('nobody is signing in just now');
      const words = String(text ?? '').trim();
      if (!/^https?:/i.test(words)) {
        const bare = words.replace(/#.*$/, '');
        if (!bare || /\s/.test(bare)) fail('there is no code in this');
        let code = bare;
        try { code = decodeURIComponent(bare); } catch { /* as it is */ }
        return take(t, code);
      }
      const url = URL.canParse(words) ? new URL(words) : fail('there is no code in this');
      if (url.searchParams.get('state') !== t.state) fail('this address is not of this sign-in');
      if (refused(t, url)) return undefined;
      return take(t, url.searchParams.get('code') || fail('there is no code in this'));
    },
    async withKey({ door, key, id, secret, org }) {
      const it = doorOf(door);
      if (!it.withKey) fail('this place gives no keys by hand');
      const mine = String(key ?? '').trim();
      if (!mine || /\s/.test(mine)) fail('there is no key in this');
      const t = { door, app: it.alone ? null : appOf(door, { id, secret }) };
      try { const names = await keep(t, await it.withKey({ app: t.app, key: mine, org: door === 'linkedin' ? numberOf(org) : null, now: now() })); changed(); return { names }; } catch (e) { throw new UserError(said(e, [t.app?.secret, mine])); }
    },
    site: ({ door }) => openPage(doorOf(door).site),
    unconnect() { quiet(tried); tried = null; changed(); },
    close() { quiet(tried); tried = null; },
  };
}
