// Instagram and Facebook. Both are of Meta: the same door, the same key of the page, and the film goes to a door of its own.
import { call, Refused, until } from './line.mjs';

export const VERSION = 'v27.0';
export const GRAPH = `https://graph.facebook.com/${VERSION}`;
const VIDEO = `https://graph-video.facebook.com/${VERSION}`;
const auth = ({ creds }) => ({ authorization: `OAuth ${creds.accessToken}` });
const seconds = (ms) => Math.round(ms / 1000);

const pour = (what, account, to, { file, size }, still) => call({ to, method: 'POST', what, headers: { ...auth(account), offset: '0', file_size: String(size), 'content-type': 'application/octet-stream' }, body: [{ file, from: 0, to: size - 1 }], still });

// ---- Instagram

const containerOf = async (account, id) => (await call({ to: `${GRAPH}/${id}?fields=status_code,status`, headers: auth(account), what: 'Instagram' })).data;
const linkOf = (account, id) => call({ to: `${GRAPH}/${id}?fields=permalink`, headers: auth(account), what: 'Instagram' }).then((r) => r.data.permalink, () => undefined);

export const instagram = {
  fits: (film, words, account) => (account && account.creds?.apiHost !== 'graph.facebook.com' ? ['this Instagram account is not connected through Facebook, and only then a film can be sent out of a file'] : []),
  fresh: async () => null,
  async who({ account }) {
    const { data } = await call({ to: `${GRAPH}/${account.remote}?fields=username`, headers: auth(account), what: 'Instagram' });
    return { name: data.username ? `@${data.username}` : account.name };
  },
  async send({ account, film, text, commit, wait, still }) {
    const { data: box } = await call({ to: `${GRAPH}/${account.remote}/media`, method: 'POST', what: 'Instagram', headers: auth(account), form: { media_type: 'REELS', upload_type: 'resumable', caption: text } });
    await pour('Instagram', account, box.uri, film, still);
    const end = await until(async () => { const s = await containerOf(account, box.id); return ['FINISHED', 'ERROR', 'EXPIRED'].includes(s.status_code) ? s : null; }, { wait });
    if (end?.status_code !== 'FINISHED') throw new Refused(end ? `Instagram could not work with this film: ${String(end.status ?? '').slice(0, 200)}` : 'Instagram takes too long to look at this film', { kind: end ? 'no' : 'busy', arrived: false });
    await commit({ container: box.id });
    const { data } = await call({ to: `${GRAPH}/${account.remote}/media_publish`, method: 'POST', what: 'Instagram', headers: auth(account), form: { creation_id: box.id } });
    return { state: 'posted', remote: { container: box.id, post: data.id }, url: await linkOf(account, data.id) };
  },
  async settle({ account, remote }) {
    const { status_code: at } = await containerOf(account, remote.container);
    return { state: at === 'PUBLISHED' ? 'posted' : at === 'IN_PROGRESS' ? 'busy' : 'none' };
  },
  withdraw: async () => false,
};

// ---- Facebook

const asReel = ({ w, h, seconds: s }) => h > w * 1.5 && s >= 3 && s <= 90;
const linkTo = (id, reel) => (reel ? `https://www.facebook.com/reel/${id}` : `https://www.facebook.com/watch/?v=${id}`);

async function reel({ account, film, text, title, at, commit, still }) {
  const door = `${GRAPH}/${account.remote}/video_reels`;
  const say = (form) => call({ to: door, method: 'POST', what: 'Facebook', headers: auth(account), form });
  const { data } = await say({ upload_phase: 'start' });
  const video = data.video_id;
  await pour('Facebook', account, data.upload_url, film, still);
  await commit({ video, reel: true });
  await say({ upload_phase: 'finish', video_id: video, description: text, title, ...(at ? { video_state: 'SCHEDULED', scheduled_publish_time: seconds(at) } : { video_state: 'PUBLISHED' }) });
  return video;
}
// What is no Reel goes in parts, as large as Facebook asks for them.
async function whole({ account, film, text, title, at, commit, still }) {
  const door = `${VIDEO}/${account.remote}/videos`;
  const say = (form) => call({ to: door, method: 'POST', what: 'Facebook', headers: auth(account), form });
  const { data } = await say({ upload_phase: 'start', file_size: film.size });
  const { video_id: video, upload_session_id: session } = data;
  const mark = 'kurgu-0123456789abcdef';
  for (let [from, to] = [Number(data.start_offset), Number(data.end_offset)]; from < to;) {
    const field = (name, value) => `--${mark}\r\ncontent-disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
    const head = `${field('upload_phase', 'transfer')}${field('upload_session_id', session)}${field('start_offset', from)}--${mark}\r\ncontent-disposition: form-data; name="video_file_chunk"; filename="film.mp4"\r\ncontent-type: application/octet-stream\r\n\r\n`;
    const { data: next } = await call({ to: door, method: 'POST', what: 'Facebook', headers: { ...auth(account), 'content-type': `multipart/form-data; boundary=${mark}` }, body: [Buffer.from(head), { file: film.file, from, to: to - 1 }, Buffer.from(`\r\n--${mark}--\r\n`)], still });
    if (!(Number(next.start_offset) > from)) throw new Refused('Facebook does not go on with this film', { arrived: false, kind: 'busy' });
    [from, to] = [Number(next.start_offset), Number(next.end_offset)];
  }
  await commit({ video, reel: false });
  await say({ upload_phase: 'finish', upload_session_id: session, title, description: text, ...(at ? { published: false, scheduled_publish_time: seconds(at) } : {}) });
  return video;
}

// Facebook says the same of a film that is gone and of one that this key may not see. After it was told to delete one, and with a key
// that still opens the page, it is gone.
const isGone = async (e, account, remote) => remote.leaving === true && e.kind === 'no' && e.code === 100 && !!await facebook.who({ account });

export const facebook = {
  fits: () => [],
  fresh: async () => null,
  async who({ account }) { return { name: (await call({ to: `${GRAPH}/${account.remote}?fields=name`, headers: auth(account), what: 'Facebook' })).data.name ?? account.name }; },
  async send(job) {
    const isReel = asReel(job.film);
    const video = await (isReel ? reel : whole)(job);
    return { state: job.at ? 'planned' : 'posted', remote: { video, reel: isReel }, url: linkTo(video, isReel) };
  },
  async settle({ account, remote }) {
    const { video, reel: isReel } = remote;
    let status;
    // That it does not show a film does not say that there is none.
    try { ({ data: { status } } = await call({ to: `${GRAPH}/${video}?fields=status`, headers: auth(account), what: 'Facebook' })); } catch (e) { if (await isGone(e, account, remote)) return { state: 'none' }; if (e.kind === 'no') return null; throw e; }
    const { video_status: all, uploading_phase: load, processing_phase: work, publishing_phase: post } = status ?? {};
    const { status: how, publish_status: out } = post ?? {};
    const url = linkTo(video, isReel);
    if (out === 'scheduled') return { state: 'planned', url };
    if (out === 'published' || (!out && /^completed?$/.test(how))) return { state: 'posted', url };
    if (/^(error|upload_failed|expired)$/.test(all) || [load, work, post].some((x) => x?.status === 'error')) return { state: 'none' };
    // It works on the film, so it has been told to post it.
    if (/^(in_progress|completed?)$/.test(work?.status) || how === 'in_progress') return { state: 'busy' };
    return how === 'not_started' ? { state: 'none' } : null;
  },
  // remote.leaving: it was told so before, and the answer did not come.
  async withdraw({ account, remote }) {
    try { await call({ to: `${GRAPH}/${remote.video}`, method: 'DELETE', headers: auth(account), what: 'Facebook' }); } catch (e) { if (!await isGone(e, account, remote)) throw e; }
    return true;
  },
};
