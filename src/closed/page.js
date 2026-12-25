// The page of a job. It runs none of the code that was written: that one is read, and makes its sound, in a frame that belongs to
// nobody (inner.js), and draws in workers (worker.js). Neither can speak to kurgu; this page hands them what they need and passes on
// what they give back.
const post = async (path, body) => { const r = await fetch(path, { method: 'POST', body }); if (!r.ok) throw new Error('it was not taken'); return r.json(); };
const wrong = (e, at) => post('wrong', JSON.stringify({ message: String(e?.message ?? e), stack: String(e?.stack ?? ''), at })).catch(() => {});

const frame = document.createElement('iframe');
frame.sandbox = 'allow-scripts';
frame.src = 'inner';
let heard = () => {};
let far = 0; // how much of the music is done; every sixtieth of it is told, and nothing twice
addEventListener('message', ({ source, data }) => {
  if (source !== frame.contentWindow || !data) return;
  if (data.error) wrong(data.error, data.error.at);
  else if (typeof data.going === 'number') { if (data.going >= far + 1 / 60) { far = data.going; post('going').catch(() => {}); } } else heard(data);
});
const said = (what) => new Promise((done) => { heard = (data) => { if (what in data) done(data[what]); }; });

// One who draws: it is asked for one frame after the other, and draws the next one while the last is handed in.
async function hand(plan, frames, things) {
  const it = new Worker('worker.js', { type: 'module' });
  let settle = () => {};
  let [notes, told] = [0, Promise.resolve()];
  const ask = (what) => new Promise((done) => { settle = done; it.postMessage(what); });
  it.onmessage = ({ data }) => { if (data?.error) wrong(data.error, data.error.at); else if (data?.over) { if (notes++ < 5) told = post('over', JSON.stringify(data.over)); } else settle(data); };
  it.onerror = (e) => { e.preventDefault(); wrong({ message: e.message || 'the drawing broke off' }, 'load'); };
  await ask({ plan, things });
  let before = null;
  for (const f of frames) {
    const data = await ask(f);
    await before;
    await told;
    before = post(`frame/${f}`, data);
    before.catch(() => {});
  }
  await before;
  it.terminate();
}

try {
  const first = said('film');
  document.documentElement.append(frame);
  const plan = await post('film', String(await first));
  const [things, sounds] = [[], []];
  await Promise.all(plan.kinds.map(async (kind, i) => {
    const r = await fetch(`use/${i}`);
    if (kind === 'picture') things[i] = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none' });
    else sounds[i] = await r.arrayBuffer();
  }));
  await Promise.all([
    ...plan.frames.map((frames) => hand(plan, frames, things)),
    plan.sound && (async () => {
      const sound = said('sound');
      frame.contentWindow.postMessage({ plan, things, sounds }, '*');
      await post('sound', await sound);
    })(),
  ]);
} catch (e) { wrong(e, 'load'); }
