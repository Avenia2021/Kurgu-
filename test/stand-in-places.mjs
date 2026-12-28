// Stands in for Instagram, Facebook, YouTube, LinkedIn and TikTok: takes films, posts them at their time, and says so.
// Nothing here goes to the internet.
import { createServer } from 'node:http';

const GRAPH = /^\/v\d+\.\d+/;

// asked: every request, { place, method, path, headers, body, size }. posts: what is out in the world now.
// next(match, answer): the next request whose "METHOD host/path" matches is answered so: { status, body }, 'cut' (the line breaks
// once it has arrived) or 'lose' (it is done, but the answer does not come back).
export async function openPlaces({ now = Date.now } = {}) {
  const asked = [];
  const posts = [];
  const wanted = [];
  const things = new Map(); // containers, videos and uploads by their id
  const dead = new Set(); // tokens that are over
  let n = 1000;
  const made = (kind, more) => { const id = `${kind}${++n}`; const it = { id, kind, got: 0, ...more }; things.set(id, it); return it; };
  const out = (it, more = {}) => { const p = { place: it.place, id: it.id, size: it.got, at: now(), ...more }; posts.push(p); it.posted = p; return p; };
  let version = '202611';
  let slow = 0; // so many times it says that it is not done yet
  let pages = [{ id: '55', name: 'Örnek Sayfa', access_token: 'sayfa-55-anahtari', instagram_business_account: { id: '66', username: 'ornek' } }, { id: '56', name: 'Öteki Sayfa', access_token: 'sayfa-56-anahtari' }];
  let shy = false; // YouTube keeps every film for itself

  const refuse = (status, body) => ({ status, body });
  const meta = (code, message, status = 400) => refuse(status, { error: { message, type: 'OAuthException', code } });
  const tokenOf = (h) => /^(?:Bearer|OAuth) (.+)$/.exec(h.authorization ?? '')?.[1];

  // Signing in: a code is good once, for the address it was asked with and for the program it was given to.
  const used = new Set();
  const codeOf = (f, secret) => (!f.code?.startsWith('kod-') || used.has(f.code) || !f.redirect_uri || secret !== 'uygulama-sirri' ? null : used.add(f.code));
  function facebook({ host, path, method, headers, form, body, query, token }) {
    if (path.replace(GRAPH, '') === '/oauth/access_token') {
      const q = Object.fromEntries(query);
      if (q.client_secret !== 'uygulama-sirri') return meta(1, `Error validating client secret ${q.client_secret}`);
      if (q.grant_type === 'fb_exchange_token') return /^(kisa|hazir)-/.test(q.fb_exchange_token) ? refuse(200, { access_token: `uzun-${++n}`, token_type: 'bearer', expires_in: 5183944 }) : meta(190, 'Invalid OAuth access token');
      return codeOf(q, q.client_secret) ? refuse(200, { access_token: `kisa-${++n}`, token_type: 'bearer' }) : meta(100, 'This authorization code has been used.');
    }
    if (!token || dead.has(token)) return meta(190, `Error validating access token: Session has expired. Malformed access token ${token}`, 400);
    if (host === 'rupload.facebook.com') {
      const it = things.get(path.split('/').at(-1));
      if (!it || Number(headers.file_size) !== body.length || headers.offset !== '0') return refuse(400, { debug_info: { message: 'wrong upload' } });
      it.got = body.length;
      return refuse(200, { success: true });
    }
    if (path.replace(GRAPH, '') === '/me/accounts') return token.startsWith('uzun-') ? refuse(200, { data: pages }) : meta(190, 'not a long one');
    const [, id, what] = /^\/([^/?]+)(?:\/(\w+))?/.exec(path.replace(GRAPH, '')) ?? [];
    if (method === 'POST' && what === 'media') { const it = made('ig', { place: 'instagram', caption: form.caption, type: form.media_type, polls: slow }); return refuse(200, { id: it.id, uri: `https://rupload.facebook.com/ig-api-upload/v27.0/${it.id}` }); }
    if (method === 'POST' && what === 'media_publish') { const it = things.get(form.creation_id); if (!it?.got) return meta(9007, 'The media is not ready to be published'); out(it, { text: it.caption, account: id }); return refuse(200, { id: `post-${it.id}` }); }
    if (method === 'POST' && what === 'video_reels') {
      if (form.upload_phase === 'start') { const it = made('fb', { place: 'facebook', reel: true }); return refuse(200, { video_id: it.id, upload_url: `https://rupload.facebook.com/video-upload/v27.0/${it.id}` }); }
      const it = things.get(form.video_id);
      if (!it?.got) return meta(6000, 'There was a problem uploading your video file');
      return facebookOut(it, id, { state: form.video_state, at: form.scheduled_publish_time, text: form.description, title: form.title });
    }
    if (method === 'POST' && what === 'videos') {
      if (form.upload_phase === 'start') { const it = made('fb', { place: 'facebook', most: Number(form.file_size) }); return refuse(200, { video_id: it.id, upload_session_id: `s-${it.id}`, start_offset: '0', end_offset: String(Math.min(it.most, 40_000)) }); }
      const it = things.get(form.upload_session_id?.slice(2));
      if (!it) return meta(6000, 'no such upload');
      if (form.upload_phase === 'transfer') {
        if (Number(form.start_offset) !== it.got) return meta(1363037, 'wrong offset');
        it.got += form.video_file_chunk.length;
        return refuse(200, { start_offset: String(it.got), end_offset: String(Math.min(it.most, it.got + 40_000)) });
      }
      if (it.got !== it.most) return meta(6000, 'not all of it is here');
      return facebookOut(it, id, { state: form.published === 'false' ? 'SCHEDULED' : 'PUBLISHED', at: form.scheduled_publish_time, text: form.description, title: form.title });
    }
    const it = things.get(id);
    if (method === 'DELETE') { if (!it || it.gone) return meta(100, 'Unsupported delete request'); it.gone = true; return refuse(200, { success: true }); }
    if (/^post-/.test(id)) return refuse(200, { id, permalink: `https://www.instagram.com/reel/${id}/` });
    if (it?.kind === 'ig') return refuse(200, { id, status_code: it.posted ? 'PUBLISHED' : it.bad ? 'ERROR' : it.polls-- > 0 ? 'IN_PROGRESS' : 'FINISHED', status: it.bad ?? 'ok' });
    // Told to post it, and still at work on it.
    if (it?.kind === 'fb' && it.working) return refuse(200, { id, status: { video_status: 'processing', uploading_phase: { status: 'complete' }, processing_phase: { status: 'in_progress' }, publishing_phase: { status: 'not_started' } } });
    if (it?.kind === 'fb') return it.gone ? meta(100, 'Object does not exist') : refuse(200, { id, status: { video_status: 'ready', publishing_phase: it.posted ? { status: 'complete', publish_status: it.posted.due > now() ? 'scheduled' : 'published', publish_time: it.posted.due ? Math.round(it.posted.due / 1000) : undefined } : { status: 'not_started' } } });
    return refuse(200, { id, name: 'Örnek Sayfa', username: 'ornek' });
  }
  function facebookOut(it, account, { state, at, text, title }) {
    const due = state === 'SCHEDULED' ? Number(at) * 1000 : 0;
    if (due && due < now() + 600_000) return meta(100, '(#100) The specified scheduled publish time is invalid.');
    out(it, { account, text, title, ...(due ? { due } : {}) });
    return refuse(200, { success: true });
  }

  function google({ host, path, method, headers, json, body, query, token, form }) {
    if (form.grant_type === 'authorization_code') return codeOf(form, form.client_secret) ? refuse(200, { access_token: `yt-${++n}`, refresh_token: `ytr-${n}`, expires_in: 3599 }) : refuse(400, { error: 'invalid_grant', error_description: 'Bad Request' });
    if (host === 'oauth2.googleapis.com') return dead.has(form.refresh_token) ? refuse(400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }) : refuse(200, { access_token: `fresh-${++n}`, expires_in: 3599 });
    if (path.startsWith('/upload/')) {
      const session = query.get('upload_id');
      if (!session) {
        if (!token || dead.has(token)) return refuse(401, { error: { code: 401, message: 'Request had invalid authentication credentials.' } });
        const it = made('yt', { place: 'youtube', most: Number(headers['x-upload-content-length']), json });
        return { ...refuse(200, ''), headers: { location: `https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=${it.id}` } };
      }
      const it = things.get(session);
      if (!it) return refuse(404, 'gone');
      const from = /^bytes (\d+)-/.exec(headers['content-range'] ?? '')?.[1];
      if (from !== undefined && Number(from) !== it.got) return refuse(400, 'wrong place');
      it.got += body.length;
      if (it.got < it.most) return { ...refuse(308, ''), headers: it.got ? { range: `bytes=0-${it.got - 1}` } : {} };
      if (!it.posted) { const { snippet, status } = it.json; const due = status.publishAt ? Date.parse(status.publishAt) : 0; out(it, { text: snippet.description, title: snippet.title, ...(due ? { due } : {}) }); }
      return refuse(200, { id: it.id, status: { privacyStatus: shy ? 'private' : it.json.status.privacyStatus } });
    }
    if (!token || dead.has(token)) return refuse(401, { error: { code: 401, message: 'Request had invalid authentication credentials.' } });
    if (path.startsWith('/youtube/v3/videos')) { const it = things.get(query.get('id')); return refuse(200, { items: it?.posted ? [{ id: it.id, status: { privacyStatus: shy || it.posted.due > now() ? 'private' : 'public' } }] : [] }); }
    return refuse(200, { items: [{ id: 'kanal', snippet: { title: 'Örnek Kanal' } }] });
  }

  function linkedin({ path, method, headers, json, body, query, token, form }) {
    if (path.startsWith('/dms-uploads/')) { const it = things.get(path.split('/')[2]); it.got += body.length; it.tags.push(`tag-${it.tags.length}`); return { ...refuse(200, ''), headers: { etag: `"${it.tags.at(-1)}"` } }; }
    if (path === '/oauth/v2/accessToken') return codeOf(form, form.client_secret) ? refuse(200, { access_token: `li-${++n}`, expires_in: 5184000 }) : refuse(400, { error: 'invalid_request', error_description: 'Unable to retrieve access token: appid/redirect uri/code verifier does not match authorization code.' });
    if (!token || dead.has(token)) return refuse(401, { status: 401, serviceErrorCode: 65601, code: 'REVOKED_ACCESS_TOKEN', message: 'The token used in the request has been revoked by the user' });
    if (path === '/v2/userinfo') return refuse(200, { sub: 'kisi', name: 'Örnek Kişi' });
    if (headers['linkedin-version'] !== version) return refuse(426, { status: 426, code: 'NONEXISTENT_VERSION', message: `Requested version ${headers['linkedin-version']} is not active` });
    if (path.startsWith('/rest/organizations/')) return refuse(200, { localizedName: 'Örnek Şirket' });
    if (path === '/rest/videos' && query.get('action') === 'initializeUpload') {
      const { fileSizeBytes: size } = json.initializeUploadRequest;
      const it = made('li', { place: 'linkedin', most: size, tags: [], polls: slow });
      const part = 50_000;
      return refuse(200, { value: { video: `urn:li:video:${it.id}`, uploadToken: 'jeton', uploadInstructions: Array.from({ length: Math.ceil(size / part) }, (_, i) => ({ firstByte: i * part, lastByte: Math.min(size, (i + 1) * part) - 1, uploadUrl: `https://www.linkedin.com/dms-uploads/${it.id}/${i}` })) } });
    }
    if (path === '/rest/videos') { const { video, uploadedPartIds: ids } = json.finalizeUploadRequest; const it = things.get(video.split(':').at(-1)); it.whole = ids.join() === it.tags.join() && it.got === it.most; return refuse(it.whole ? 200 : 400, it.whole ? '' : { message: 'parts are missing' }); }
    if (path.startsWith('/rest/videos/')) { const it = things.get(decodeURIComponent(path).split(':').at(-1)); return refuse(200, { status: it.bad ? 'PROCESSING_FAILED' : it.polls-- > 0 ? 'PROCESSING' : 'AVAILABLE' }); }
    if (path === '/rest/posts' && method === 'POST') { const it = things.get(json.content.media.id.split(':').at(-1)); out(it, { account: json.author, text: json.commentary, title: json.content.media.title }); return { ...refuse(201, ''), headers: { 'x-restli-id': `urn:li:share:${it.id}` } }; }
    return refuse(404, { message: 'no such thing' });
  }

  function tiktok({ path, headers, json, body, token, form }) {
    if (form.grant_type === 'authorization_code') return codeOf(form, form.client_secret) ? refuse(200, { access_token: `tt-${++n}`, refresh_token: `ttr-${n}`, open_id: 'acik', expires_in: 86400 }) : refuse(400, { error: 'invalid_grant', error_description: 'Authorization code is expired.' });
    if (path === '/v2/oauth/token/') return dead.has(form.refresh_token) ? refuse(400, { error: 'invalid_grant', error_description: 'Refresh token is invalid or expired.' }) : refuse(200, { access_token: `fresh-${++n}`, refresh_token: `again-${n}`, expires_in: 86400 });
    if (path.startsWith('/upload/')) {
      const it = things.get(path.split('/')[2]);
      const [, a, b, all] = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(headers['content-range']) ?? [];
      if (Number(a) !== it.got || Number(b) - Number(a) + 1 !== body.length || Number(all) !== it.most) return refuse(416, 'wrong part');
      it.got += body.length;
      if (it.got === it.most) out(it, { draft: true });
      return refuse(it.got === it.most ? 201 : 206, '');
    }
    if (!token || dead.has(token)) return refuse(401, { error: { code: 'access_token_invalid', message: 'The access token is invalid or not found in the request.' } });
    if (path === '/v2/post/publish/inbox/video/init/') { const { video_size: size, chunk_size: part, total_chunk_count: parts } = json.source_info; if (Math.floor(size / part) !== parts && !(parts === 1 && part === size)) return refuse(400, { error: { code: 'invalid_params', message: 'The chunk size is invalid' } }); const it = made('tt', { place: 'tiktok', most: size, polls: slow }); return refuse(200, { data: { publish_id: it.id, upload_url: `https://open-upload.tiktokapis.com/upload/${it.id}` }, error: { code: 'ok' } }); }
    if (path === '/v2/post/publish/status/fetch/') { const it = things.get(json.publish_id); return refuse(200, { data: { status: it.bad ? 'FAILED' : it.got < it.most || it.polls-- > 0 ? 'PROCESSING_UPLOAD' : 'SEND_TO_USER_INBOX', ...(it.bad ? { fail_reason: it.bad } : {}) }, error: { code: 'ok' } }); }
    return refuse(200, { data: { user: { open_id: 'acik', display_name: 'Örnek' } }, error: { code: 'ok' } });
  }

  // The parts of a form with files in it.
  function parted(body, type) {
    const mark = Buffer.from(`--${/boundary=(.+)$/.exec(type)[1]}`);
    const form = {};
    for (let at = body.indexOf(mark); at >= 0;) {
      const next = body.indexOf(mark, at + mark.length);
      if (next < 0) break;
      const part = body.subarray(at + mark.length + 2, next - 2);
      const cut = part.indexOf('\r\n\r\n');
      const head = part.subarray(0, cut).toString();
      const data = part.subarray(cut + 4);
      form[/name="([^"]+)"/.exec(head)[1]] = /filename=/.test(head) ? data : data.toString();
      at = next;
    }
    return form;
  }

  const server = createServer(async (req, res) => {
    const parts = [];
    try { for await (const p of req) parts.push(p); } catch { return; }
    const body = Buffer.concat(parts);
    const host = req.headers['x-meant-for'];
    const url = new URL(req.url, `https://${host}`);
    const type = req.headers['content-type'] ?? '';
    const form = /urlencoded/.test(type) ? Object.fromEntries(new URLSearchParams(body.toString())) : /multipart/.test(type) ? parted(body, type) : {};
    let json = null;
    if (/json/.test(type)) json = JSON.parse(body.toString() || 'null');
    const it = { host, path: url.pathname, query: url.searchParams, method: req.method, headers: req.headers, form, json, body, token: tokenOf(req.headers) };
    const name = `${req.method} ${host}${url.pathname}`;
    asked.push({ name, address: `${host}${req.url}`, headers: req.headers, form: Object.fromEntries(Object.entries(form).map(([k, v]) => [k, Buffer.isBuffer(v) ? v.length : v])), json, size: body.length });
    const k = wanted.findIndex((w) => w.match.test(name) && (!w.when || w.when(it)));
    const special = k >= 0 ? wanted.splice(k, 1)[0].answer : null;
    if (special === 'cut') { req.socket.destroy(); return; }
    let answer = special && special !== 'lose' ? special : null;
    if (!answer) {
      try {
        answer = /facebook\.com$/.test(host) ? facebook(it) : /googleapis\.com$/.test(host) ? google(it) : /linkedin\.com$/.test(host) ? linkedin(it) : tiktok(it);
      } catch (e) { answer = refuse(500, { error: { message: `stand-in: ${e.message}` } }); }
    }
    if (special === 'lose') { req.socket.destroy(); return; }
    const text = typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body);
    res.writeHead(answer.status, { ...(typeof answer.body === 'string' ? {} : { 'content-type': 'application/json' }), ...answer.headers }).end(text);
  });
  await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
  return {
    url: `http://127.0.0.1:${server.address().port}`, asked, posts, things,
    next: (match, answer, when) => { wanted.push({ match, answer, when }); },
    end: (token) => { dead.add(token); },
    set version(v) { version = v; }, set slow(v) { slow = v; }, set shy(v) { shy = v; }, set pages(v) { pages = v; },
    names: () => asked.map((a) => a.name),
    clear() { asked.length = 0; posts.length = 0; wanted.length = 0; },
    close: () => new Promise((done) => { server.closeAllConnections(); server.close(done); }),
  };
}
