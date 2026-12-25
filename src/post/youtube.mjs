// YouTube: the film goes there ahead of its time and comes out by itself. What broke off goes on where it was.
import { call, Refused } from './line.mjs';

const UPLOAD = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status';
const auth = ({ creds }) => ({ authorization: `Bearer ${creds.accessToken}` });
const linkTo = (id) => `https://youtu.be/${id}`;
const SOON = 5 * 60_000;

// How far the film has come at this address: { video } when it is all there, { from } where it goes on, null when nobody knows of it.
async function reached(session, size) {
  try {
    const r = await call({ to: session, method: 'PUT', what: 'YouTube', good: [308], headers: { 'content-range': `bytes */${size}` } });
    if (r.status !== 308) return { video: r.data };
    const [, last] = /(\d+)$/.exec(r.headers.range ?? '') ?? [];
    return { from: last === undefined ? 0 : Number(last) + 1 };
  } catch (e) { if (e.kind === 'no') return null; throw e; }
}
async function pour(session, { file, size }, wait, still) {
  // sent: all of it may be there, whatever goes wrong afterwards. Only YouTube can say then what came of it.
  let [from, sent] = [0, false];
  const lost = (e) => (sent && e instanceof Refused ? new Refused(e.message, { kind: 'net' }) : e);
  for (let n = 0; ;) {
    try {
      const r = await call({ to: session, method: 'PUT', what: 'YouTube', good: [308], headers: { 'content-type': 'video/mp4', ...(from ? { 'content-range': `bytes ${from}-${size - 1}/${size}` } : {}) }, still, body: [{ file, from, to: size - 1 }] });
      if (r.status !== 308) return r.data;
    } catch (e) { sent = e.arrived !== false; if (!['net', 'busy'].includes(e.kind) || ++n > 5) throw lost(e); }
    for (;;) {
      await wait(2000 * 2 ** n);
      try {
        const at = await reached(session, size);
        if (!at) throw new Refused('YouTube does not know of this upload any more', { status: 404 });
        if (at.video) return at.video;
        // All of it is there, and YouTube has not made a video of it yet.
        if (at.from >= size) throw new Refused('YouTube still works on this film', { kind: 'busy' });
        [from, sent] = [at.from, false];
        still();
        break;
      } catch (e) { if (!['net', 'busy'].includes(e.kind) || ++n > 5) throw lost(e); }
    }
  }
}

// YouTube keeps a film for itself when it does not trust the program that brought it.
const cameOf = ({ id, status }, planned) => ({ state: planned ? 'planned' : status?.privacyStatus === 'private' ? 'draft' : 'posted', remote: { video: id }, url: linkTo(id) });

export const youtube = {
  fits: (film, { title }) => [...(title.trim() ? [] : ['YouTube needs a title']), ...(/[<>]/.test(title) ? ['the title may not have < or > in it on YouTube'] : [])],
  async fresh({ creds, app, expires, now }) {
    if (expires && expires > now + SOON) return null;
    if (!creds.refreshToken || !app?.id) { if (expires && expires < now) throw new Refused('YouTube wants a new sign-in', { kind: 'login', arrived: false }); return null; }
    const { data } = await call({ to: 'https://oauth2.googleapis.com/token', method: 'POST', what: 'YouTube', form: { client_id: app.id, client_secret: app.secret, grant_type: 'refresh_token', refresh_token: creds.refreshToken } });
    return { creds: { ...creds, accessToken: data.access_token }, expires: now + data.expires_in * 1000 };
  },
  async who({ account }) {
    const { data } = await call({ to: 'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', headers: auth(account), what: 'YouTube' });
    return { name: data.items?.[0]?.snippet?.title ?? account.name };
  },
  async send({ account, film, text, title, at, commit, wait, still = () => {} }) {
    const { headers } = await call({
      to: UPLOAD, method: 'POST', what: 'YouTube', headers: { ...auth(account), 'x-upload-content-length': String(film.size), 'x-upload-content-type': 'video/mp4' },
      json: { snippet: { title: title.slice(0, 100), description: text, categoryId: '22' }, status: { privacyStatus: at ? 'private' : 'public', ...(at ? { publishAt: new Date(at).toISOString() } : {}), selfDeclaredMadeForKids: false } },
    });
    const session = headers.location;
    if (!session) throw new Refused('YouTube gave no address for the film', { arrived: false, kind: 'busy' });
    // Half a film is no video, so nothing can come out twice before the last byte, and up to there it can be left off.
    await commit({ session, size: film.size, planned: !!at });
    return cameOf(await pour(session, film, wait, still), at);
  },
  async settle({ account, remote }) {
    if (!remote.video) {
      const at = await reached(remote.session, remote.size);
      // An address nobody knows of may be one that is done with.
      if (!at) return null;
      return at.video ? cameOf(at.video, remote.planned) : { state: at.from >= remote.size ? 'busy' : 'none' };
    }
    const { data } = await call({ to: `https://www.googleapis.com/youtube/v3/videos?part=status&id=${encodeURIComponent(remote.video)}`, headers: auth(account), what: 'YouTube' });
    const [it] = data.items ?? [];
    if (!it) return { state: 'none' };
    return { state: it.status.privacyStatus === 'private' ? 'planned' : 'posted', url: linkTo(remote.video) };
  },
  // What kurgu may do there is to upload; taking away is not part of it.
  withdraw: async () => false,
};
