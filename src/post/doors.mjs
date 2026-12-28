// Where the user signs in, and what comes back from there: accounts, as the vault takes them. Each place is asked with the program the
// user has registered there (app: { id, secret }). Looked up on the 28th of December 2026.
import { fail } from '../errors.mjs';
import { call } from './line.mjs';
import { GRAPH, VERSION } from './meta.mjs';
import { PLACES } from './places.mjs';

const DAY = 86_400_000;
const query = (to, more) => { const url = new URL(to); for (const [k, v] of Object.entries(more)) if (v !== undefined) url.searchParams.set(k, v); return url.href; };
const nameOf = async (account) => ({ ...account, name: (await PLACES[account.platform].who({ account }).catch(() => ({}))).name ?? account.name });

async function pagesWith(app, key) {
  const token = (more) => call({ to: query(`${GRAPH}/oauth/access_token`, { client_id: app.id, client_secret: app.secret, ...more }), what: 'Facebook' }).then((r) => r.data.access_token);
  // Only the keys that a long one brings have no end.
  const long = await token({ grant_type: 'fb_exchange_token', fb_exchange_token: key.token ?? await token({ redirect_uri: key.back, code: key.code }) });
  const { data } = (await call({ to: query(`${GRAPH}/me/accounts`, { fields: 'id,name,access_token,instagram_business_account{id,username}', limit: 100 }), headers: { authorization: `OAuth ${long}` }, what: 'Facebook' })).data;
  const pages = data.filter((p) => p.access_token);
  if (!pages.length) fail('there is no page of Facebook in this account that kurgu may post to');
  return pages.flatMap(({ id, name, access_token: accessToken, instagram_business_account: ig }) => [
    { platform: 'facebook', name, remote: id, creds: { accessToken } },
    ...(ig ? [{ platform: 'instagram', name: ig.username ? `@${ig.username}` : `Instagram (${name})`, remote: ig.id, creds: { accessToken, apiHost: 'graph.facebook.com' } }] : []),
  ]);
}

// The page of a firm is posted to with the key of who runs it.
async function membersOf(accessToken, expires, org) {
  const { sub, name } = (await call({ to: 'https://api.linkedin.com/v2/userinfo', headers: { authorization: `Bearer ${accessToken}` }, what: 'LinkedIn' })).data;
  const one = (urn, called) => ({ platform: 'linkedin', name: called, remote: urn, creds: { accessToken, authorUrn: urn }, expires });
  return [one(`urn:li:person:${sub}`, name ?? 'LinkedIn'), ...(org ? [await nameOf(one(`urn:li:organization:${org}`, 'LinkedIn şirket sayfası'))] : [])];
}

const token = (to, what, form) => call({ to, method: 'POST', what, form: { grant_type: 'authorization_code', ...form } }).then((r) => r.data);

// site: where the user's programs there are made. shows: the page to sign in on. brings: the accounts, for the code that came back. withKey: the same for a key the user has from the place.
// check: how the place wants to hear that who brings the code is who asked for it; none where it does not know such a thing.
export const DOORS = {
  meta: {
    site: 'https://developers.facebook.com/apps',
    shows: ({ app, back, state }) => query(`https://www.facebook.com/${VERSION}/dialog/oauth`, { client_id: app.id, redirect_uri: back, state, response_type: 'code', scope: 'pages_show_list,pages_read_engagement,pages_manage_posts,business_management,instagram_basic,instagram_content_publish' }),
    brings: ({ app, back, code }) => pagesWith(app, { back, code }),
    withKey: ({ app, key }) => pagesWith(app, { token: key }),
  },
  youtube: {
    site: 'https://console.cloud.google.com/apis/credentials',
    check: 'base64url',
    shows: ({ app, back, state, check }) => query('https://accounts.google.com/o/oauth2/v2/auth', { client_id: app.id, redirect_uri: back, response_type: 'code', scope: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly', access_type: 'offline', prompt: 'consent', state, code_challenge: check, code_challenge_method: 'S256' }),
    async brings({ app, back, code, verifier, now }) {
      const t = await token('https://oauth2.googleapis.com/token', 'YouTube', { client_id: app.id, client_secret: app.secret, code, redirect_uri: back, code_verifier: verifier });
      const { items: [channel] = [] } = (await call({ to: 'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', headers: { authorization: `Bearer ${t.access_token}` }, what: 'YouTube' })).data;
      if (!channel) fail('there is no channel in this Google account');
      return [{ platform: 'youtube', name: channel.snippet?.title ?? 'YouTube', remote: channel.id, creds: { accessToken: t.access_token, refreshToken: t.refresh_token }, expires: now + t.expires_in * 1000 }];
    },
  },
  linkedin: {
    site: 'https://www.linkedin.com/developers/apps',
    shows: ({ app, back, state, org }) => query('https://www.linkedin.com/oauth/v2/authorization', { response_type: 'code', client_id: app.id, redirect_uri: back, state, scope: `openid profile w_member_social${org ? ' w_organization_social r_organization_social' : ''}` }),
    async brings({ app, back, code, org, now }) {
      const t = await token('https://www.linkedin.com/oauth/v2/accessToken', 'LinkedIn', { client_id: app.id, client_secret: app.secret, code, redirect_uri: back });
      return membersOf(t.access_token, now + t.expires_in * 1000, org);
    },
    // How long such a key is good is not said with it; LinkedIn gives all of them sixty days.
    alone: true,
    withKey: ({ key, org, now }) => membersOf(key, now + 60 * DAY, org),
  },
  tiktok: {
    site: 'https://developers.tiktok.com/apps',
    check: 'hex',
    shows: ({ app, back, state, check }) => query('https://www.tiktok.com/v2/auth/authorize/', { client_key: app.id, response_type: 'code', scope: 'user.info.basic,video.upload', redirect_uri: back, state, code_challenge: check, code_challenge_method: 'S256' }),
    async brings({ app, back, code, verifier, now }) {
      const t = await token('https://open.tiktokapis.com/v2/oauth/token/', 'TikTok', { client_key: app.id, client_secret: app.secret, code, redirect_uri: back, code_verifier: verifier });
      // TikTok says no with a 200 as well.
      if (!t.access_token) fail(`TikTok refused this (400): ${String(t.error_description ?? t.error ?? 'no reason given').slice(0, 200)}`);
      return [await nameOf({ platform: 'tiktok', name: 'TikTok', remote: t.open_id, creds: { accessToken: t.access_token, refreshToken: t.refresh_token }, expires: now + t.expires_in * 1000 })];
    },
  },
};
