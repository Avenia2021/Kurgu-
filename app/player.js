// The picture in the middle: the preview of the timeline, or one of the files.
import { $, act, clamp, clock, el } from './tools.js';
import { on, state } from './store.js';

const box = $('#stage .picture');
const peek = $('.peek');
const paper = $('.picture .draft');
const sound = $('#sound');
const [track, bar] = [$('#track'), $('#player')];
// Two players for the preview: while one is seen the other loads the next version, so nothing flickers.
let [now, spare] = document.querySelectorAll('video.show');
let frame = 0;
let shown = null; // address of the preview that is seen
let viewing = null; // the source that is looked at instead, and where: { source, frame }
let held = false; // an edge is being pulled, and the frame there is shown
let arrived = null; // address of the preview that is really there
let drawn = null; // a picture that is laid over all this, see cover: { w, h, held }
const [hearers, viewers, clearers] = [[], [], []];

const fps = () => state.board?.canvas.fps ?? 30;
const total = () => state.board?.total ?? 0;
const middle = (f) => (f + 0.5) / fps();
const framesOf = (source) => Math.max(1, Math.round(source.dur * fps()));

// Goes to a time; asked for many in a row it goes to the last one as soon as it can.
function aim(media, time) {
  media.want = time;
  if (!media.seeking) onward(media);
}
function onward(media) {
  if (media.want === undefined || !media.src || media.readyState < 1) return;
  const t = media.want;
  media.want = undefined;
  if (Math.abs(media.currentTime - t) > 1e-4) media.currentTime = t;
}
for (const m of [now, spare, peek]) for (const e of ['seeked', 'loadedmetadata']) m.addEventListener(e, () => onward(m));
for (const e of ['seeked', 'loadeddata']) peek.addEventListener(e, () => settle());

const playingNow = () => (viewing ? !(viewing.source.kind === 'audio' ? sound : peek).paused : !now.paused);

function tell() {
  const f = viewing ? viewing.frame : frame;
  const length = viewing ? viewing.source.frames : total();
  track.max = Math.max(0, length - 1);
  track.value = f;
  $('#now').textContent = clock(f, fps(), true);
  $('#length').textContent = clock(length, fps(), true);
  bar.classList.toggle('playing', playingNow());
  $('#play').setAttribute('aria-label', playingNow() ? 'Durdur' : 'Oynat');
  $('#play').disabled = !length || (viewing?.source.kind === 'image');
  if (!viewing) for (const fn of hearers) fn(frame);
}

// While something plays the time comes from it.
let ticking = false;
function tick() {
  if (!playingNow()) { ticking = false; tell(); return; }
  ticking = true;
  if (viewing) {
    const lead = viewing.source.kind === 'audio' ? sound : peek;
    viewing.frame = clamp(Math.floor(lead.currentTime * fps() + 0.01), 0, viewing.source.frames - 1);
    // The sound of a file lies beside its picture and must not drift away from it.
    if (lead === peek && !sound.paused && Math.abs(sound.currentTime - peek.currentTime) > 0.12) sound.currentTime = peek.currentTime;
  } else frame = clamp(Math.floor(now.currentTime * fps() + 0.01), 0, Math.max(0, total() - 1));
  tell();
  requestAnimationFrame(tick);
}
const begin = () => { if (!ticking) requestAnimationFrame(tick); };
for (const m of [now, spare, peek, sound]) { m.addEventListener('play', begin); m.addEventListener('pause', tell); m.addEventListener('ended', () => { sound.pause(); tell(); }); }

export const player = {
  get frame() { return frame; },
  get viewing() { return viewing?.source.id ?? null; },
  onFrame(fn) { hearers.push(fn); },
  // fn is called when a file is looked at instead of the timeline, and when it is not any more.
  onView(fn) { viewers.push(fn); },
  // Lays a picture over what is seen: how it would be with what is just being set. While that is held it
  // stays; after that it goes when the same can be seen under it, and at once when the user goes on.
  cover({ data, w, h }, holding = true) {
    if (paper.width !== w || paper.height !== h) { paper.width = w; paper.height = h; }
    paper.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data.buffer, data.byteOffset, w * h * 4), w, h), 0, 0);
    lay(w, h, holding);
  },
  release() { if (drawn) { drawn.held = false; settle(); } },
  clear() {
    for (const fn of clearers) fn();
    if (!drawn) return;
    drawn = null;
    paper.hidden = true;
    arrange();
  },
  // fn is called when a picture that is still to be laid over it would come too late.
  onClear(fn) { clearers.push(fn); },
  // Whether what is seen is how the timeline, or the photo, is now.
  get current() { return same(); },
  // Whether the preview is seen, at rest, with nothing over it, and the timeline is not like that any more.
  get late() { return !viewing && !held && !drawn && now.paused && !same(); },
  seek(f) {
    this.back();
    this.unpeek();
    this.clear();
    frame = clamp(Math.round(f), 0, Math.max(0, total() - 1));
    if (now.src) aim(now, middle(frame));
    tell();
  },
  play() {
    this.clear();
    if (viewing) {
      const { source } = viewing;
      if (source.kind === 'image') return;
      if (viewing.frame >= source.frames - 1) this.scrub(0);
      if (source.audio) { sound.currentTime = viewing.frame / fps(); sound.play().catch(() => {}); }
      if (source.kind !== 'audio') peek.play().catch(() => {});
      return;
    }
    if (!now.src || !total()) return;
    this.unpeek();
    if (frame >= total() - 1 || now.ended) { frame = 0; now.currentTime = 0; }
    now.play().catch(() => {});
  },
  pause() { for (const m of [now, peek, sound]) m.pause(); },
  toggle() { if (playingNow()) this.pause(); else this.play(); },
  step(n) { this.pause(); if (viewing) this.scrub(viewing.frame + n); else this.seek(frame + n); },
  // Moves within what is seen, a file or the preview.
  scrub(f) {
    if (!viewing) { this.seek(f); return; }
    viewing.frame = clamp(Math.round(f), 0, viewing.source.frames - 1);
    if (viewing.source.kind !== 'audio') aim(peek, middle(viewing.frame));
    if (viewing.source.audio) sound.currentTime = viewing.frame / fps();
    tell();
  },
  // Shows a frame of a source over the preview, as where a cut is just being pulled to.
  peek(source, f) {
    if (!source || source.kind === 'audio' || !source.sig) return;
    if (drawn) this.clear();
    held = true;
    load(source);
    peek.classList.add('on');
    aim(peek, middle(clamp(f, 0, framesOf(source) - 1)));
  },
  // The edge is let go; its frame stays until there is a preview of what became of it.
  letGo() { held = false; },
  unpeek() { if (!viewing && !held) peek.classList.remove('on'); },
  view(source) {
    this.pause();
    this.clear();
    viewing = { source: { ...source, frames: framesOf(source) }, frame: 0 };
    if (source.kind !== 'audio') { load(source); peek.classList.add('on'); aim(peek, middle(0)); } else peek.classList.remove('on');
    if (source.audio) sound.src = `/media/sound/${source.id}.wav?v=${source.sig}`;
    $('#viewing b').textContent = source.name;
    $('#retouch').hidden = source.kind !== 'image';
    $('#viewing').hidden = false;
    arrange();
    tell();
    for (const fn of viewers) fn();
  },
  back() {
    if (!viewing) return;
    this.pause();
    this.clear();
    viewing = null;
    peek.classList.remove('on');
    sound.removeAttribute('src');
    $('#viewing').hidden = true;
    arrange();
    tell();
    for (const fn of viewers) fn();
  },
};

function load(source) {
  const url = `/media/proxy/${source.id}.mp4?v=${source.sig}`;
  if (!peek.src.endsWith(url)) peek.src = url;
}

function lay(w, h, holding) {
  drawn = { w, h, held: holding };
  paper.hidden = false;
  arrange();
  if (!holding) settle();
}
const same = () => (viewing ? viewing.source.kind === 'audio' || (peek.readyState >= 2 && !peek.seeking) : !total() || (!state.preview?.busy && state.preview?.version === state.board.version && state.preview.url === arrived));
function settle() { if (drawn && !drawn.held && same()) player.clear(); }

// The file that is looked at has changed, or the settings of the photo. Until it is there anew, what was
// seen last stays.
function renew(source) {
  const { frame: f } = viewing;
  viewing.source = { ...source, frames: framesOf(source) };
  viewing.frame = clamp(f, 0, viewing.source.frames - 1);
  if (source.kind !== 'audio') {
    if (!drawn && peek.readyState >= 2) {
      [paper.width, paper.height] = [peek.videoWidth, peek.videoHeight];
      paper.getContext('2d').drawImage(peek, 0, 0);
      drawn = { w: paper.width, h: paper.height, held: false };
      paper.hidden = false;
    }
    load(source);
    aim(peek, middle(viewing.frame));
  }
  if (source.audio) sound.src = `/media/sound/${source.id}.wav?v=${source.sig}`;
}

const once = (media, event) => new Promise((done, refuse) => {
  const off = () => { media.removeEventListener(event, yes); media.removeEventListener('error', no); };
  const yes = () => { off(); done(); };
  const no = () => { off(); refuse(new Error('cannot play')); };
  media.addEventListener(event, yes);
  media.addEventListener('error', no);
});
const empty = (video) => { video.pause(); video.classList.remove('on'); video.want = undefined; video.removeAttribute('src'); video.load(); };

let turn = 0;
async function change(url) {
  const mine = ++turn;
  const next = spare;
  next.want = undefined;
  next.src = url;
  try {
    await once(next, 'loadeddata');
    if (mine !== turn) return;
    const seen = once(next, 'seeked');
    next.currentTime = middle(clamp(frame, 0, Math.max(0, total() - 1)));
    await seen;
  } catch { if (mine === turn) note('Önizleme oynatılamadı.', true); return; }
  if (mine !== turn) return;
  if (!viewing && !now.paused) { next.currentTime = now.currentTime; next.play().catch(() => {}); }
  const old = now;
  [now, spare] = [next, old];
  arrived = url;
  next.classList.add('on');
  empty(old);
  player.unpeek();
  settle();
  // The user may have gone on in the meantime.
  if (now.paused) aim(now, middle(frame));
  tell();
}

function note(text, bad = false) {
  const n = $('#stage .note');
  n.replaceChildren(text ?? '', bad ? el('button', { type: 'button', onclick: (e) => { e.stopPropagation(); act('drawAgain'); } }, 'Yeniden dene') : '');
  n.classList.toggle('bad', bad);
  noted();
}
// It is about the preview, so nobody needs it while a file is looked at.
const noted = () => { const n = $('#stage .note'); n.hidden = !n.textContent || !!viewing; };

// How far the next preview is; most are there before anybody has to know.
let [slow, long] = [null, false];
const far = () => { const { share } = state.preview; note(`Önizleme hazırlanıyor${share ? `: %${Math.round(share * 100)}` : ''}`); };
on(['preview'], () => {
  const { url = null, busy = false, error = null } = state.preview ?? {};
  if (!busy) { clearTimeout(slow); [slow, long] = [null, false]; note(error, !!error); }
  else if (long) far();
  else slow ??= setTimeout(() => { long = true; far(); }, 500);
  if (!busy) setTimeout(() => player.unpeek(), 400);
  if (url === shown) { settle(); return; }
  shown = url;
  if (url) change(url);
  else { turn++; arrived = null; empty(now); empty(spare); }
});

// The picture is as large as the place allows, in the shape of the video, or of what is laid over it.
function arrange() {
  const { clientWidth: W, clientHeight: H } = $('#stage');
  const own = viewing && viewing.source.w ? viewing.source : state.board?.canvas ?? { w: 16, h: 9 };
  const { w, h } = drawn && Math.abs((drawn.w * own.h) / (drawn.h * own.w) - 1) > 0.01 ? drawn : own;
  const k = Math.min(W / w, H / h);
  box.style.width = `${Math.floor(w * k)}px`;
  box.style.height = `${Math.floor(h * k)}px`;
  const hint = $('#stage .hint');
  const { sources = [] } = state.board ?? {};
  const say = viewing ? (viewing.source.kind === 'audio' ? `♪ ${viewing.source.name}` : null) : total() ? null
    : sources.length ? 'Bir dosyayı aşağıya sürükle\nya da sağdan ne istediğini yaz.' : state.reading.length ? 'Dosyalar okunuyor.' : 'Soldan dosyalarını ekle.';
  hint.textContent = say ?? '';
  hint.hidden = !say;
  // Without anything to see, no black box behind the hint.
  box.style.visibility = say ? 'hidden' : 'visible';
  noted();
}
new ResizeObserver(arrange).observe($('#stage'));

let folder = null;
on(['board', 'house', 'reading'], () => {
  if (state.house?.open !== folder) { folder = state.house?.open ?? null; player.back(); frame = 0; }
  const own = viewing && state.board?.sources.find((s) => s.id === viewing.source.id);
  if (viewing && !own) player.back();
  else if (own?.sig && own.sig !== viewing.source.sig) renew(own);
  frame = clamp(frame, 0, Math.max(0, total() - 1));
  arrange();
  tell();
});

$('#play').onclick = () => player.toggle();
track.oninput = () => { player.pause(); player.scrub(Number(track.value)); };
$('#back').onclick = () => player.back();
box.onclick = () => player.toggle();
