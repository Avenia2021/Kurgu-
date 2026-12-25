// What the icon on the desktop starts: start.mjs [folder]. With --serve it is the hidden process
// that runs the app; with --serve-alone nobody waits to hear whether it came up. With --serve-quiet it runs without a window, for what
// waits for its time in the calendar. Windows starts --quiet if the user wants that: this one has a console window, so it only starts the
// other, which has none that somebody could close.
import { begin, launch, serve } from './app.mjs';
import { inTurkish } from './turkish.mjs';
import { tell } from './windows.mjs';

const [first, ...rest] = process.argv.slice(2);
const note = (e) => console.error(new Date().toISOString(), e);
const sorry = (e) => tell(`Kurgu açılamadı.\n\n${inTurkish(e)}`).catch(note);
if (['--serve', '--serve-alone', '--serve-quiet'].includes(first)) {
  let up = false;
  process.on('unhandledRejection', note);
  process.on('uncaughtException', (e) => { note(e); process.exit(1); });
  try { await serve(rest[0], { quiet: first === '--serve-quiet', onUp: () => { up = true; } }); } catch (e) {
    note(e);
    if (!up && first === '--serve-alone') await sorry(e);
    process.exit(1);
  }
} else if (first === '--quiet') {
  try { await begin(['--serve-quiet']); } catch (e) { note(e); process.exit(1); }
} else {
  // There is no console to complain to.
  try { await launch(first, { wait: false }); } catch (e) { await sorry(e); process.exit(1); }
}
process.exit(0);
