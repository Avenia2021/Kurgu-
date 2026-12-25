// Whether a video is as the place wants it where it is to be put: its shape, how long it is, and what the app draws over it.
// Looked up in December 2026; the places change this now and then.
import { fail } from './errors.mjs';
import { isFullScreen, spot } from './over.mjs';
import { requireClips } from './render.mjs';
import { captionsOf } from './speech.mjs';
import { prepareText } from './text.mjs';
import { fmt } from './timeparse.mjs';

const PLACES = {
  instagram: { name: 'Instagram', tall: true, covers: true, most: 180, long: 'in the app a Reel lasts 180 seconds at most, longer ones can only be uploaded' },
  tiktok: { name: 'TikTok', tall: true, covers: true, most: 600, long: 'the app takes 10 minutes at most, longer ones are uploaded in a browser' },
  shorts: { name: 'YouTube', short: true, covers: true, most: 180, long: 'a Short 180 at most; longer it is a usual video' },
  youtube: { name: 'YouTube', wide: true, most: 900, long: 'an account without a confirmed telephone number takes 15 minutes at most' },
  whatsapp: { name: 'WhatsApp', most: 90, long: 'a status shows 90 seconds; longer ones can only be sent in a chat', bytes: 100 },
  x: { name: 'X', most: 140, long: 'X takes 140 seconds without a paid account' },
  linkedin: { name: 'LinkedIn', most: 900, long: 'LinkedIn takes 15 minutes at most' },
};
// Where the apps write over an upright video and have their buttons, in shares of the frame. A title that stands at the
// top or the bottom by its name is clear of it.
const OVER = { top: 0.13, bottom: 0.83, right: 0.87, buttons: [0.45, 0.85] };
// Kilobits a second of a Full HD video that moves as much as most do.
const USUAL = 8000;

const NAMES = { '16:9': 16 / 9, '9:16': 9 / 16, '1:1': 1, '4:5': 4 / 5, '4:3': 4 / 3 };
const shapeOf = ({ w, h }) => Object.entries(NAMES).find(([, r]) => Math.abs(w / h / r - 1) < 0.01)?.[0] ?? `${w}x${h}`;

// Which side of the frame hides something that takes up this much of it.
const hidden = ([, y0, , y1]) => (y0 < OVER.top ? 'top' : y1 > OVER.bottom ? 'bottom' : null);

export async function suits(p, where) {
  const place = PLACES[where.toLowerCase()];
  if (!place) { const all = Object.keys(PLACES); fail(`--for takes ${all.slice(0, -1).join(', ')} or ${all.at(-1)}, not "${where}"`); }
  const { canvas } = p.state;
  const seconds = requireClips(p) / canvas.fps;
  const { w, h } = canvas;
  const long = `${seconds.toFixed(2)}s`;
  const things = [];
  if (place.tall && !isFullScreen(canvas)) things.push(`the picture is ${shapeOf(canvas)} and would stand small between two bars; canvas 9:16`);
  if (place.short && w > h) things.push(`the picture is ${shapeOf(canvas)}; only what is square or upright becomes a Short; canvas 9:16`);
  if (place.wide && w <= h) things.push(seconds <= 180 ? `the picture is ${w === h ? 'square' : 'upright'}, so YouTube shows it as a Short; for the usual player: canvas 16:9` : `the picture is ${shapeOf(canvas)} and stands small between two bars; canvas 16:9`);
  if ((place.tall || place.short) && isFullScreen(canvas) && w < 1080) things.push(`${w}x${h} is smaller than the 1080x1920 it is shown at; canvas 1080x1920`);
  if (place.wide && w > h && h < 1080) things.push(`${w}x${h} is less than Full HD, where YouTube shows more detail; canvas 1920x1080`);
  if (seconds > place.most) things.push(`it lasts ${long}, and ${place.long}`);
  const megabytes = (USUAL * ((w * h) / (1920 * 1080)) * seconds) / 8000;
  if (place.bytes && megabytes > place.bytes) things.push(`it may weigh more than the ${place.bytes} MB that ${place.name} takes; make it with: kurgu render --final --max ${place.bytes}`);

  if (place.covers && isFullScreen(canvas)) {
    const at = (f) => fmt(f, canvas.fps);
    const over = (side) => `where ${place.name} writes over the picture at the ${side}`;
    for (const t of p.state.texts) {
      const side = hidden(prepareText(p, t).area);
      if (side) things.push(`${at(t.start)} ${t.id} "${t.text.replace(/\s+/g, ' ').slice(0, 24)}" lies ${over(side)}; settext ${t.id} pos=${side}`);
    }
    const side = captionsOf(p).slice(0, 60).map((c) => hidden(prepareText(p, c).area)).find(Boolean);
    if (side) things.push(`the captions lie ${over(side)}; captions pos=${side}`);
    for (const o of p.state.overs) {
      const s = p.sources[o.src];
      if (!o.pos || s.made?.how === 'mark') continue;
      const box = spot({ sw: s.w, sh: s.h, W: w, H: h }, o);
      const area = [box.x / w, box.y / h, (box.x + box.w) / w, (box.y + box.h) / h];
      const side = hidden(area);
      const middle = (area[1] + area[3]) / 2;
      if (side) things.push(`${at(o.start)} ${o.id} lies ${over(side)}; setover ${o.id} pos=${side}`);
      else if (area[2] > OVER.right && middle > OVER.buttons[0] && middle < OVER.buttons[1]) things.push(`${at(o.start)} ${o.id} lies where ${place.name} has its buttons, at the right; setover ${o.id} pos=topright`);
    }
  }
  const key = where.toLowerCase();
  return { things, lines: things.length ? [`${key}: ${things.length} thing${things.length === 1 ? '' : 's'}`, ...things] : [`${key}: nothing stands in the way (${w}x${h}, ${long})`] };
}
