// LinkedIn: the film in parts, then a post with it. It knows no later time, and cannot be asked whether a post went out.
import { call, Refused, until } from './line.mjs';

const API = 'https://api.linkedin.com';
// Each version is good for a year at least. When this one is over, the one of last month is taken.
let version = '202611';
const lastMonth = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`; };
async function ask(account, way, { json, method = 'GET' } = {}) {
  const go = () => call({ to: `${API}/rest/${way}`, method, json, what: 'LinkedIn', headers: { authorization: `Bearer ${account.creds.accessToken}`, 'linkedin-version': version, 'x-restli-protocol-version': '2.0.0' } });
  try { return await go(); } catch (e) {
    if ((e.status !== 426 && e.code !== 'NONEXISTENT_VERSION') || version === lastMonth()) throw e;
    version = lastMonth();
    return go();
  }
}
const authorOf = ({ creds, remote }) => creds.authorUrn || (/^urn:/.test(remote) ? remote : `urn:li:person:${remote}`);

// Some letters mean something to LinkedIn; a tag is written in a way of its own.
const plain = (s) => s.replace(/[\\|{}@[\]()<>#*_~]/g, (c) => `\\${c}`);
export const littleText = (text) => text.split(/(#[\p{L}\p{N}_]+)/u).map((s, i) => (i % 2 ? `{hashtag|\\#|${plain(s.slice(1))}}` : plain(s))).join('');

export const linkedin = {
  fits: () => [],
  async fresh({ expires, now }) { if (expires && expires <= now) throw new Refused('LinkedIn wants a new sign-in', { kind: 'login', arrived: false }); return null; },
  async who({ account }) {
    const org = /^urn:li:organization:(\d+)$/.exec(authorOf(account))?.[1];
    if (org) return { name: (await ask(account, `organizations/${org}`)).data.localizedName ?? account.name };
    return { name: (await call({ to: `${API}/v2/userinfo`, what: 'LinkedIn', headers: { authorization: `Bearer ${account.creds.accessToken}` } })).data.name ?? account.name };
  },
  async send({ account, film, text, title, commit, wait, still }) {
    const owner = authorOf(account);
    const { data: { value: it } } = await ask(account, 'videos?action=initializeUpload', { method: 'POST', json: { initializeUploadRequest: { owner, fileSizeBytes: film.size, uploadCaptions: false, uploadThumbnail: false } } });
    const tags = [];
    for (const { uploadUrl, firstByte, lastByte } of it.uploadInstructions) {
      const { headers } = await call({ to: uploadUrl, method: 'PUT', what: 'LinkedIn', headers: { 'content-type': 'application/octet-stream' }, body: [{ file: film.file, from: firstByte, to: lastByte }], still });
      tags.push(String(headers.etag ?? '').replace(/^"|"$/g, ''));
    }
    await ask(account, 'videos?action=finalizeUpload', { method: 'POST', json: { finalizeUploadRequest: { video: it.video, uploadToken: it.uploadToken ?? '', uploadedPartIds: tags } } });
    const end = await until(async () => { const { data } = await ask(account, `videos/${encodeURIComponent(it.video)}`); return ['AVAILABLE', 'PROCESSING_FAILED'].includes(data.status) ? data.status : null; }, { wait });
    if (end !== 'AVAILABLE') throw new Refused(end ? 'LinkedIn could not work with this film' : 'LinkedIn takes too long to look at this film', { kind: end ? 'no' : 'busy', arrived: false });
    await commit({ video: it.video });
    const { headers } = await ask(account, 'posts', {
      method: 'POST',
      json: { author: owner, commentary: littleText(text), visibility: 'PUBLIC', distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] }, content: { media: { id: it.video, title } }, lifecycleState: 'PUBLISHED', isReshareDisabledByAuthor: false },
    });
    const post = headers['x-restli-id'];
    return { state: 'posted', remote: { video: it.video, post }, url: post ? `https://www.linkedin.com/feed/update/${post}` : undefined };
  },
  settle: async () => null,
  withdraw: async () => false,
};
