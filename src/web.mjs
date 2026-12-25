// Files from the internet: one at a time, by address, and only what can lie in a film. What a page says about
// itself is material; nothing of it is run, and nobody is sent into the network of the house.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lookup } from 'node:dns';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request as plainly } from 'node:http';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import { browsers } from './app/windows.mjs';
import { fail, UserError } from './errors.mjs';
import { ffmpeg } from './ff.mjs';
import { moveInto, removeFolder } from './project.mjs';

export const FETCHED = 'İnternetten'; // the folder they lie in
const LIST = 'nereden.txt'; // which file came from where
const [PAGE, PICTURE, FILE] = [5e6, 60e6, 500e6]; // the most that is taken of each, in bytes
const [SILENT, LONGEST] = [30_000, 15 * 60_000]; // so long nothing comes, or it goes on, before it is given up

// ---- where to

const HOUSE = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) HOUSE.addSubnet(net, bits, 'ipv4');
// Of the newer kind only 2000::/3 is given out, and in it 2002:: holds an older address.
const WORLD = new BlockList();
WORLD.addSubnet('2000::', 3, 'ipv6');
HOUSE.addSubnet('2002::', 16, 'ipv6');
export const isPublic = (ip) => (isIP(ip) === 4 ? !HOUSE.check(ip) : isIP(ip) === 6 && WORLD.check(ip, 'ipv6') && !HOUSE.check(ip, 'ipv6'));

export function addressOf(text) {
  const words = String(text).trim();
  let url;
  try { url = new URL(/^[a-z][a-z\d+.-]*:/i.test(words) && !/^[^/:]+:\d/.test(words) ? words : `https://${words}`); } catch { fail(`"${words}" is no address; give one such as https://example.com/logo.png`); }
  if (url.protocol === 'http:') url.protocol = 'https:';
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (url.protocol !== 'https:' || url.port || url.username || url.password) fail(`${words}: only plain addresses that begin with https:// can be fetched`);
  if (isIP(host) ? !isPublic(host) : !/\.[a-z][a-z\d-]+$/i.test(host) || /\.(local|localhost|internal|home|lan|arpa)$/i.test(host)) fail(`${host} is not in the internet`);
  return url;
}

// The name is looked up once, and the connection goes to the very place that was checked.
function publicly(host, options, done) {
  lookup(host, { ...options, all: true }, (e, found) => {
    if (e) { done(e); return; }
    const good = found.filter((x) => isPublic(x.address));
    if (!good.length) done(new UserError(`${host} is not in the internet`));
    else if (options.all) done(null, good);
    else done(null, good[0].address, good[0].family);
  });
}

// Which addresses Claude may go to in the window: those the user wrote, the search found or a page told, and the front
// page of such a place. An address it made up could carry away what it has seen here.
export function addressBook() {
  const [whole, hosts] = [new Set(), new Set()];
  const bare = (host) => host.replace(/^www\./, '');
  const spot = (u) => `${bare(u.host)}${u.pathname}${u.search}`;
  const put = (text) => { try { const u = addressOf(text); whole.add(spot(u)); hosts.add(bare(u.host)); } catch { /* none */ } };
  return {
    add: put,
    learn(text) {
      for (const [m] of String(text).matchAll(/https?:\/\/[^\s"'<>\\|)\]}]+/gi)) put(m.replace(/[.,;:!?…]+$/, ''));
      for (const [m] of String(text).matchAll(/(?<![\w@./-])(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,}(?![\w-])/gi)) put(m);
    },
    knows(text) {
      try { const u = addressOf(text); return whole.has(spot(u)) || (hosts.has(bare(u.host)) && u.pathname === '/' && !u.search); } catch { return false; }
    },
  };
}

// The addresses a search has found, out of what Claude Code writes of it. That repeats the question, and Claude wrote the
// question: what stands in there was not found.
export function linksOf(text, query = '') {
  if (/[\r\n]|Links:/.test(query)) return [];
  return [...String(text).matchAll(/^Links: (\[.*\])\s*$/gm)].flatMap(([, list]) => { try { return JSON.parse(list).map((x) => x.url).filter((u) => typeof u === 'string'); } catch { return []; } });
}

// ---- fetching

const STAND_IN = process.env.KURGU_NET; // a server on this computer that the tests put in the place of the internet
const LOOKS = { 'user-agent': 'Mozilla/5.0 (compatible; VideoEditor/1.0)', accept: '*/*', 'accept-language': 'tr,en;q=0.7', 'accept-encoding': 'gzip, br, deflate' };
// Without an agent of its own it would be given up after five seconds.
const ask = (url, over) => new Promise((done, no) => {
  const req = STAND_IN ? plainly(new URL(url.pathname + url.search, STAND_IN), { headers: { ...LOOKS, 'x-meant-for': url.host } }) : request(url, { headers: LOOKS, lookup: publicly, agent: false });
  req.setTimeout(SILENT, () => req.destroy(new UserError(`${url.host} does not answer`)));
  over.addEventListener('abort', () => req.destroy(over.reason), { once: true });
  req.on('response', done);
  req.on('error', (e) => no(e instanceof UserError ? e : new UserError(`${url.host} cannot be reached (${e.code ?? e.message})`)));
  req.end();
});
const OPENED = { gzip: createGunzip, 'x-gzip': createGunzip, br: createBrotliDecompress, deflate: createInflate };

// What is at an address, wherever it was moved to: { url, type, data }.
export async function fetchFrom(address, { within = LONGEST } = {}) {
  const url = addressOf(address);
  const over = new AbortController();
  const late = setTimeout(() => over.abort(new UserError(`${url.host} takes too long`)), within);
  try { return await follow(url, over.signal); } finally { clearTimeout(late); }
}
async function follow(url, over) {
  const { hash } = url;
  for (let i = 0; i < 6; i++) {
    const res = await ask(url, over);
    const { statusCode: code, headers } = res;
    if (code >= 300 && code < 400 && headers.location) { res.destroy(); url = addressOf(new URL(headers.location, url).href); continue; }
    if (code !== 200) { res.destroy(); fail(`${url.host} answers with ${code}${code === 404 ? ': nothing is at this address' : code === 401 || code === 403 || code === 429 ? ': it does not give this to programs; look for it elsewhere' : ''}`); }
    const type = (headers['content-type'] ?? '').toLowerCase();
    const opened = OPENED[headers['content-encoding']]?.();
    const from = opened ? res.pipe(opened) : res;
    const isPage = /html/.test(type);
    const most = isPage ? PAGE : /^image/.test(type) ? PICTURE : FILE;
    const parts = [];
    let size = 0;
    try {
      res.on('error', (e) => from.destroy(e));
      for await (const part of from) {
        size += part.length;
        if (size > most && isPage) break; // the beginning tells enough
        if (size > most) fail(`${url.href} is larger than ${most / 1e6} MB`);
        parts.push(part);
      }
      if (!isPage && !res.complete) fail(`${url.host} broke off`);
    } catch (e) { throw over.reason ?? (e instanceof UserError ? e : new UserError(`${url.host} broke off (${e.code ?? e.message})`)); } finally { res.destroy(); }
    if (hash) url.hash = hash;
    return { url, type, data: Buffer.concat(parts) };
  }
  return fail(`${url.host} is sent on again and again`);
}

const letters = (d, from, to) => d.toString('latin1', from, to);
const KINDS = [
  ['png', (d) => d.length > 8 && d.readUInt32BE(0) === 0x89504e47], ['jpg', (d) => d.length > 3 && d.readUIntBE(0, 3) === 0xffd8ff],
  ['gif', (d) => /^GIF8[79]a/.test(letters(d, 0, 6))], ['webp', (d) => letters(d, 0, 4) === 'RIFF' && letters(d, 8, 12) === 'WEBP'],
  ['avif', (d) => /^ftypavi[fs]/.test(letters(d, 4, 12))], ['heic', (d) => /^ftyp(hei[cx]|mif1)/.test(letters(d, 4, 12))],
  ['m4a', (d) => /^ftypM4A/.test(letters(d, 4, 12))], ['mov', (d) => /^ftypqt/.test(letters(d, 4, 12))], ['mp4', (d) => letters(d, 4, 8) === 'ftyp'],
  ['webm', (d) => d.length > 4 && d.readUInt32BE(0) === 0x1a45dfa3], ['wav', (d) => letters(d, 0, 4) === 'RIFF' && letters(d, 8, 12) === 'WAVE'],
  ['flac', (d) => letters(d, 0, 4) === 'fLaC'], ['ogg', (d) => letters(d, 0, 4) === 'OggS'],
  ['mp3', (d) => letters(d, 0, 3) === 'ID3' || (d.length > 1 && d[0] === 0xff && (d[1] & 0xe6) === 0xe2)],
  ['svg', isSvg],
];
// A drawing is words; in front of its <svg stand at most remarks and what kind of file it is.
function isSvg(data) {
  const s = data.toString('utf8', 0, 20_000).replace(/^\uFEFF/, '');
  const after = (sign, from) => { const i = s.indexOf(sign, from); return i < 0 ? s.length : i + sign.length; };
  for (let at = 0; at < s.length;) {
    if (/\s/.test(s[at])) { at++; continue; }
    const next = s.slice(at, at + 13).toLowerCase();
    if (/^<svg[\s>]/.test(next)) return true;
    if (next.startsWith('<!--')) at = after('-->', at + 4);
    else if (next.startsWith('<?xml')) at = after('>', at);
    else if (next === '<!doctype svg') { const [end, own] = [after('>', at), after('[', at)]; at = own < end ? after('>', after(']', own)) : end; } else return false;
  }
  return false;
}
// What a file is, it says itself; its name and the server may be wrong.
export const kindOf = (data) => KINDS.find(([, is]) => is(data))?.[0] ?? null;

// ---- pages

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const plain = (s) => s.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, x, n, name) => { try { return x || n ? String.fromCodePoint(x ? parseInt(x, 16) : Number(n)) : NAMED[name.toLowerCase()] ?? all; } catch { return all; } });
const line = (s, most = 80) => plain(s.replace(/<[^<>]*>/g, ' ')).replace(/[\s\p{C}]+/gu, ' ').trim().slice(0, most);
const partsOf = (tag) => Object.fromEntries([...tag.matchAll(/(?<![\w:-])([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)].map(([, k, a, b, c]) => [k.toLowerCase(), plain(a ?? b ?? c)]));
const LOGO = /logo|brand|marka|amblem/i;
const FILMS = /\.(mp4|mov|webm|m4v)$/i;
const SOUNDS = /\.(mp3|wav|m4a|flac|ogg|aac)$/i;
const PICTURES = /\.(png|jpe?g|webp|svg|gif|avif)$/i;

// A page is somebody else's, and may be written to keep a search busy for hours. So each of these goes through it once and
// looks for an end that is not there only once.
function blocksOf(html, ...names) { // from <name to </name>, the outer ones: [{ from, to }]
  const open = new RegExp(`<(${names.join('|')})(?=[\\s>/])`, 'gi');
  const ends = new Map(names.map((n) => [n, new RegExp(`</${n}\\s*>`, 'gi')]));
  const found = [];
  for (let m; (m = open.exec(html));) {
    const end = ends.get(m[1].toLowerCase());
    if (!end) continue;
    end.lastIndex = open.lastIndex;
    if (!end.test(html)) { ends.delete(m[1].toLowerCase()); continue; }
    found.push({ from: m.index, to: end.lastIndex });
    open.lastIndex = end.lastIndex;
  }
  return found;
}
const inside = (html, blocks) => blocks.map(({ from, to }) => html.slice(from, to));
const without = (html, blocks) => [...blocks.map(({ from }, i) => html.slice(blocks[i - 1]?.to ?? 0, from)), html.slice(blocks.at(-1)?.to ?? 0)].join(' ');
function tagsOf(html, ...names) { // from <name to the next >
  const open = new RegExp(`<(?:${names.join('|')})(?=[\\s>/])`, 'gi');
  const found = [];
  for (let m; (m = open.exec(html));) {
    const end = html.indexOf('>', open.lastIndex);
    if (end < 0) break;
    found.push(html.slice(m.index, end + 1));
    open.lastIndex = end + 1;
  }
  return found;
}
function unremarked(html) {
  const parts = [];
  for (let at = 0; ;) {
    const from = html.indexOf('<!--', at);
    const to = from < 0 ? -1 : html.indexOf('-->', from + 4);
    if (to < 0) return [...parts, html.slice(at)].join('');
    parts.push(html.slice(at, from));
    at = to + 3;
  }
}
// What is seen of a page.
const bodyOf = (bare) => without(bare, blocksOf(bare, 'script', 'style', 'noscript', 'template'));
const svgsOf = (html) => inside(html, blocksOf(html, 'svg'));
const titleOf = (html) => inside(html, blocksOf(html, 'title'))[0] ?? '';

function textOf(data, type) {
  const said = /charset=["']?([\w-]+)/i.exec(type)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(data.toString('latin1', 0, 4000))?.[1] ?? 'utf-8';
  try { return new TextDecoder(said).decode(data); } catch { return data.toString('utf8'); }
}

// What a page shows that could be taken from it: { title, things: [{ what, at, name }], more: pages that may have the logo }.
export function thingsOn(html, base) {
  const bare = unremarked(html);
  const title = line(titleOf(bare), 120);
  const all = new Map();
  const put = (what, at, name = '') => {
    if (!at || /^(data|blob|javascript):/i.test(at)) return;
    let url;
    try { url = addressOf(new URL(at, base).href).href; } catch { return; }
    if (!all.has(url) || (what === 'logo' && all.get(url).what !== 'logo')) all.set(url, { what, at: url, name: line(name) });
  };
  const body = bodyOf(bare);
  // What the page itself wants to be shown with comes first.
  for (const tag of tagsOf(bare, 'meta')) { const { property, name, content } = partsOf(tag); if (/^(og:image|twitter:image)(:(secure_)?url|:src)?$/i.test(property ?? name ?? '')) put('picture', content); }
  for (const tag of tagsOf(without(body, blocksOf(body, 'svg')), 'img')) {
    const { src = '', srcset, alt = '', class: cls = '', id = '', ...more } = partsOf(tag);
    // The largest that is offered; what is drawn later stands in a place of its own.
    const wide = (srcset ?? more['data-srcset'] ?? '').split(/,\s+/).map((s) => s.trim().split(/\s+/)).filter(([u]) => u).sort((a, b) => (parseFloat(b[1]) || 1) - (parseFloat(a[1]) || 1))[0]?.[0];
    const at = wide ?? more['data-src'] ?? more['data-lazy-src'] ?? src;
    put(LOGO.test([at, alt, cls, id].join(' ')) ? 'logo' : 'picture', at, alt);
  }
  svgsOf(body).forEach((svg, i) => {
    const { class: cls = '', id = '', 'aria-label': label = '' } = partsOf(tagsOf(svg, 'svg')[0]);
    const name = label || line(titleOf(svg));
    if (LOGO.test([cls, id, name].join(' '))) put('logo', `#svg${i + 1}`, name);
    else if (svg.length > 1500) put('drawing', `#svg${i + 1}`, name); // the small ones are arrows and the like
  });
  for (const [, , at] of bare.matchAll(/"(logo)"\s*:\s*(?:\{[^{}]*?"url"\s*:\s*)?"((?:[^"\\]|\\.){0,2000})"/gi)) try { put('logo', JSON.parse(`"${at}"`)); } catch { /* not an address */ }
  for (const tag of tagsOf(bare, 'link')) { const { rel = '', href, sizes = '' } = partsOf(tag); if (/icon/i.test(rel) && PICTURES.test((href ?? '').split(/[?#]/)[0])) put('icon', href, sizes); }
  for (const tag of tagsOf(body, 'video', 'audio', 'source')) { const { src = '' } = partsOf(tag); const way = src.split(/[?#]/)[0]; put(FILMS.test(way) ? 'film' : SOUNDS.test(way) ? 'sound' : 'picture', src); }
  const more = new Set();
  for (const link of inside(body, blocksOf(body, 'a'))) {
    const [tag] = tagsOf(link, 'a');
    const { href = '' } = partsOf(tag);
    const way = href.split(/[?#]/)[0];
    const name = line(link.slice(tag.length));
    if (FILMS.test(way)) put('film', href, name);
    else if (SOUNDS.test(way)) put('sound', href, name);
    else if (PICTURES.test(way)) put(LOGO.test(href + name) ? 'logo' : 'picture', href, name);
    else if (/logo|bas[ıi]n|press|media.?kit|brand|kurumsal.?kimlik/i.test(`${way} ${name}`)) try { more.add(addressOf(new URL(href, base).href).href); } catch { /* none */ }
  }
  const ORDER = ['logo', 'icon', 'picture', 'drawing', 'film', 'sound'];
  return { title, things: [...all.values()].sort((a, b) => ORDER.indexOf(a.what) - ORDER.indexOf(b.what)), more: [...more].filter((u) => !all.has(u)).slice(0, 8) };
}

// ---- drawings

const sizeOfSvg = (tag) => {
  const { width, height, viewbox } = partsOf(tag);
  const box = (viewbox ?? '').trim().split(/[\s,]+/).map(Number);
  const [w, h] = box.length === 4 && box[2] > 0 && box[3] > 0 ? box.slice(2) : [width, height].map((v) => (/^[\d.]+(px|pt|mm|cm|in)?$/.test(v ?? '') ? parseFloat(v) : NaN));
  return w > 0 && h > 0 ? [w, h] : [300, 150];
};

// ffmpeg cannot draw an SVG; the browser that shows the window can. Inside a picture nothing of it is run or loaded.
export async function drawSvg(svg, file, longest = 2000) {
  const [program] = browsers();
  if (!program) fail('this is an SVG drawing, and there is no browser here that could draw it; look for a PNG');
  const [tag] = tagsOf(svg, 'svg');
  if (!tag) fail('this SVG drawing is broken; look for a PNG');
  const own = /\sxmlns\s*=/.test(tag) ? svg : svg.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"');
  const size = sizeOfSvg(tag);
  const [w, h] = size.map((v) => Math.max(1, Math.round((v * longest) / Math.max(...size))));
  const home = mkdtempSync(join(tmpdir(), 'kurgu-svg-'));
  try {
    const [page, shot] = [join(home, 'sayfa.html'), join(home, 'resim.png')];
    writeFileSync(page, `<!doctype html><meta charset="utf-8"><meta http-equiv="content-security-policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><style>html,body{margin:0;overflow:hidden}img{display:block;width:${w}px;height:${h}px}</style><img src="data:image/svg+xml;base64,${Buffer.from(own).toString('base64')}">`);
    await new Promise((done, no) => {
      const child = spawn(program, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--mute-audio', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--force-device-scale-factor=1', '--default-background-color=00000000',
        `--user-data-dir=${join(home, 'profil')}`, `--window-size=${w + 50},${h + 250}`, `--screenshot=${shot}`, pathToFileURL(page).href], { stdio: 'ignore', windowsHide: true, timeout: 60_000 });
      child.on('error', no);
      child.on('close', done);
    });
    if (!existsSync(shot)) fail('this SVG drawing could not be drawn; look for a PNG');
    await ffmpeg(['-y', '-i', shot, '-vf', `crop=${w}:${h}:0:0`, '-frames:v', '1', '-update', '1', file], { what: 'the drawing' });
  } finally { try { removeFolder(home); } catch { /* the browser is still letting go of it */ } }
}

// ---- keeping

const nameFrom = (url) => {
  let last = '';
  try { last = decodeURIComponent(url.pathname.split('/').at(-1)); } catch { /* not letters */ }
  const said = last.replace(/\.[a-z\d]{1,5}$/i, '');
  return safe(url.hash || !said ? `${url.hostname.replace(/^www\./, '').split('.')[0]} logo` : said);
};
export const safe = (name) => name.replace(/[<>:"/\\|?*\p{C}]+/gu, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '').slice(0, 60).trim().replace(/^(con|prn|aux|nul|com\d|lpt\d)$/i, '$1_') || 'dosya';
export function checkName(name) {
  if (safe(name) !== name.trim()) fail(`--as "${name}": give a plain name, without a folder or an ending`);
  return name.trim();
}
const markOf = (data) => createHash('sha1').update(data).digest('hex');

// Goes to an address. Returns what a page shows, or puts the file that is there into the folder and returns { file }.
export async function take(dir, address, { as } = {}) {
  const name = as === undefined ? undefined : checkName(as);
  const got = await fetchFrom(address);
  let { data } = got;
  let kind = kindOf(data);
  const drawn = /^#svg(\d+)$/.exec(got.url.hash)?.[1];
  if (!kind && (/html/.test(got.type) || /^\s*<(!doctype html|html)\b/i.test(data.toString('latin1', 0, 200)))) {
    const html = textOf(data, got.type);
    if (!drawn) return { page: { url: got.url.href, ...thingsOn(html, got.url.href) } };
    const svg = svgsOf(bodyOf(unremarked(html)))[drawn - 1];
    if (!svg) fail(`there is no #svg${drawn} on this page`);
    [data, kind] = [Buffer.from(svg), 'svg'];
  }
  if (!kind) fail(`there is no picture, film or sound at ${got.url.href}${got.type ? ` (it is ${got.type.split(';')[0]})` : ''}`);
  const folder = join(dir, FETCHED);
  const begun = join(tmpdir(), `kurgu-${process.pid}-${markOf(data).slice(0, 8)}.${kind === 'svg' ? 'png' : kind}`);
  try {
    if (kind === 'svg') await drawSvg(data.toString('utf8').replace(/^\uFEFF/, ''), begun);
    else writeFileSync(begun, data);
    const mark = markOf(readFileSync(begun));
    const end = extname(begun);
    for (let i = 1; ; i++) {
      const file = join(folder, `${name ?? nameFrom(got.url)}${i > 1 ? `-${i}` : ''}${end}`);
      if (existsSync(file)) { if (markOf(readFileSync(file)) === mark) return { file, old: true }; continue; }
      mkdirSync(folder, { recursive: true });
      moveInto(begun, file);
      appendFileSync(join(folder, LIST), `${basename(file)}  ${addressOf(address).href}\n`);
      return { file };
    }
  } finally { rmSync(begun, { force: true }); }
}

// A picture so that it can be judged, whatever it is drawn for: half of it on dark, half on light.
export async function showOn(file, out) {
  mkdirSync(dirname(out), { recursive: true });
  const [w, h, m] = [640, 400, 20];
  await ffmpeg(['-y', '-f', 'lavfi', '-i', `color=0x202020:s=${w}x${h}`, '-f', 'lavfi', '-i', `color=0xe0e0e0:s=${w / 2}x${h}`, '-i', file, '-filter_complex',
    `[0][1]overlay=${w / 2}:0[b];[2]scale=${w - 2 * m}:${h - 2 * m}:force_original_aspect_ratio=decrease:flags=area,format=rgba[p];[b][p]overlay=(W-w)/2:(H-h)/2,format=yuvj420p`, '-frames:v', '1', '-update', '1', '-q:v', '3', out], { what: 'the picture' });
  return out;
}
