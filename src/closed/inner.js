// Reads the code of a film in a frame that belongs to nobody: tells what the code wants, and makes its sound.
import { craft } from './craft.js';
import { kitOf, standStill } from './kit.js';

const tell = parent.postMessage.bind(parent);
let at = 'load';
const wrong = (e) => tell({ error: { message: String(e?.message ?? e), stack: String(e?.stack ?? ''), at } }, '*');
const next = new Promise((done) => { addEventListener('message', ({ source, data }) => { if (source === parent) done(data); }); });
try {
  standStill();
  const code = await import('./film.js');
  const has = (name) => typeof code[name] === 'function';
  tell({ film: JSON.stringify({ film: code.film ?? null, uses: code.uses ?? {}, draw: has('draw'), sound: has('sound') }) }, '*');
  const { plan, pictures, sounds } = await next;
  const uses = { ...pictures };
  for (const [name, data] of Object.entries(sounds)) {
    const v = new Float32Array(data);
    const sound = new AudioBuffer({ numberOfChannels: 2, length: Math.max(1, v.length >> 1), sampleRate: 48000 });
    for (const c of [0, 1]) { const to = sound.getChannelData(c); for (let j = 0; j < v.length >> 1; j++) to[j] = v[j * 2 + c]; }
    uses[name] = sound;
  }
  const context = new OfflineAudioContext(2, Math.round(plan.seconds * 48000), 48000);
  const { kit } = kitOf({ ...plan, uses });
  Object.assign(kit, craft(kit));
  at = 'setup';
  await code.setup?.(kit);
  at = 'sound';
  await code.sound(context, kit);
  // Nothing else would show that it gets on.
  const clock = setInterval(() => tell({ going: context.currentTime / plan.seconds }, '*'), 250);
  const heard = await context.startRendering();
  clearInterval(clock);
  const [l, r] = [heard.getChannelData(0), heard.getChannelData(1)];
  const both = new Float32Array(l.length * 2);
  for (let i = 0; i < l.length; i++) { both[i * 2] = l[i]; both[i * 2 + 1] = r[i]; }
  tell({ sound: both.buffer }, '*', [both.buffer]);
} catch (e) { wrong(e); }
