// TikTok: a program that TikTok has not looked at cannot post for all to see. The film goes to the telephone as a draft, and its
// owner posts it there.
import { call, Refused, until } from './line.mjs';

const API = 'https://open.tiktokapis.com/v2';
const MB = 1024 * 1024;
const auth = ({ creds }) => ({ authorization: `Bearer ${creds.accessToken}` });
const statusOf = async (account, id) => (await call({ to: `${API}/post/publish/status/fetch/`, method: 'POST', what: 'TikTok', headers: auth(account), json: { publish_id: id } })).data.data;
const THERE = { SEND_TO_USER_INBOX: 'draft', PUBLISH_COMPLETE: 'posted' };

export const tiktok = {
  fits: () => [],
  async fresh({ creds, app, expires, now }) {
    if (expires && expires > now + 10 * 60_000) return null;
    if (!creds.refreshToken || !app?.id) { if (expires && expires < now) throw new Refused('TikTok wants a new sign-in', { kind: 'login', arrived: false }); return null; }
    const { data } = await call({ to: `${API}/oauth/token/`, method: 'POST', what: 'TikTok', form: { client_key: app.id, client_secret: app.secret, grant_type: 'refresh_token', refresh_token: creds.refreshToken } });
    return { creds: { ...creds, accessToken: data.access_token, refreshToken: data.refresh_token || creds.refreshToken }, expires: now + data.expires_in * 1000 };
  },
  async who({ account }) { return { name: (await call({ to: `${API}/user/info/?fields=open_id,display_name`, headers: auth(account), what: 'TikTok' })).data.data?.user?.display_name ?? account.name }; },
  async send({ account, film, commit, wait, still }) {
    // In one piece up to 64 MB, else in tens; what is left over goes with the last.
    const part = film.size <= 64 * MB ? film.size : 10 * MB;
    const parts = Math.max(1, Math.floor(film.size / part));
    const { data: { data: { publish_id: id, upload_url: to } } } = await call({ to: `${API}/post/publish/inbox/video/init/`, method: 'POST', what: 'TikTok', headers: auth(account), json: { source_info: { source: 'FILE_UPLOAD', video_size: film.size, chunk_size: part, total_chunk_count: parts } } });
    for (let i = 0; i < parts; i++) {
      const [from, last] = [i * part, i === parts - 1 ? film.size - 1 : (i + 1) * part - 1];
      if (i === parts - 1) await commit({ publish: id });
      await call({ to, method: 'PUT', what: 'TikTok', headers: { 'content-type': 'video/mp4', 'content-range': `bytes ${from}-${last}/${film.size}` }, body: [{ file: film.file, from, to: last }], ...(i < parts - 1 && { still }) });
    }
    // The film is there; that nothing can be heard of it does not change that.
    const end = await until(async () => { const s = await statusOf(account, id); return THERE[s.status] || s.status === 'FAILED' ? s : null; }, { wait }).catch((e) => { throw new Refused(e.message, { kind: 'net' }); });
    if (!end) throw new Refused('TikTok takes too long to look at this film', { kind: 'busy' });
    if (end.status === 'FAILED') throw new Refused(`TikTok could not work with this film: ${end.fail_reason ?? ''}`);
    return { state: THERE[end.status], remote: { publish: id } };
  },
  async settle({ account, remote }) {
    const { status } = await statusOf(account, remote.publish);
    return THERE[status] ? { state: THERE[status] } : status === 'FAILED' ? { state: 'none' } : /^PROCESSING/.test(status) ? { state: 'busy' } : null;
  },
  withdraw: async () => false,
};
