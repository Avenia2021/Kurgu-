// Is this computer ready, and what is kurgu using on it?
import { existsSync, globSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { UserError } from './errors.mjs';
import { ffmpeg, run } from './ff.mjs';
import { findFont } from './fonts.mjs';
import { profile } from './look.mjs';
import { places, state as skillState } from './skill.mjs';

const NEEDED = { filters: ['drawtext', 'loudnorm', 'showwavespic', 'tile', 'tpad', 'setparams', 'premultiply'], encoders: ['libx264', 'aac', 'mjpeg'], bsfs: ['setts'] };

export async function examine(projectDir) {
  const lines = [];
  let healthy = true;
  const row = (state, text) => { lines.push(`${state.padEnd(5)}${text}`); if (state === 'FAIL') healthy = false; };
  const attempt = async (what, fn) => {
    try { row('ok', await fn()); } catch (e) { if (!(e instanceof UserError)) throw e; row('FAIL', `${what}: ${e.message}`); }
  };

  const major = Number(process.versions.node.split('.')[0]);
  row(major >= 22 ? 'ok' : 'FAIL', `node ${process.versions.node}${major >= 22 ? '' : ' (22 or newer is needed)'}`);
  await attempt('ffmpeg', async () => {
    const { stdout } = await run('ffmpeg', ['-version']);
    const missing = [];
    for (const [list, names] of Object.entries(NEEDED)) {
      const all = (await run('ffmpeg', ['-hide_banner', `-${list}`])).stdout.toString();
      missing.push(...names.filter((n) => !new RegExp(`(^|\\s)${n}(\\s|$)`, 'm').test(all)));
    }
    if (missing.length) throw new UserError(`this build lacks ${missing.join(', ')}; install the full one: winget install Gyan.FFmpeg`);
    return `ffmpeg ${/version (\S+)/.exec(stdout)?.[1] ?? '?'}`;
  });
  await attempt('ffprobe', async () => `ffprobe ${/version (\S+)/.exec((await run('ffprobe', ['-version'])).stdout)?.[1] ?? '?'}`);
  await attempt('font', async () => `font ${findFont()}`);
  try {
    await ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=30', '-vf', 'format=nv12', '-frames:v', '8', '-c:v', 'h264_qsv', '-global_quality', '20', '-f', 'null', '-']);
    row('ok', 'final encoder: qsv (Intel graphics, fast)');
  } catch { row('info', 'final encoder: x264; Intel graphics encoding does not work here, so finals take longer'); }
  await attempt('KURGU_PROFILE', async () => { const { maxW } = profile(); return `profile ${process.env.KURGU_PROFILE || 'claude'}: pictures up to ${maxW} px wide`; });
  for (const [agent, file] of Object.entries(places())) {
    const command = `kurgu install-skill --${agent}`;
    const now = { missing: `not installed (${command})`, old: `${file} is from another version; renew it: ${command}`, current: file };
    row('info', `skill for ${agent}: ${now[skillState(agent)]}`);
  }
  if (projectDir) {
    const cache = join(projectDir, '.kurgu');
    const size = existsSync(cache) ? globSync('**/*', { cwd: cache }).reduce((n, f) => { try { return n + statSync(join(cache, f)).size; } catch { return n; } }, 0) : 0;
    let state = '';
    try { state = `${Object.keys(JSON.parse(readFileSync(join(projectDir, 'kurgu.json'), 'utf8').replace(/^\ufeff/, '')).sources ?? {}).length} sources`; } catch { state = 'kurgu.json cannot be read'; }
    row('info', `project ${projectDir}: ${state}, cache ${Math.round(size / 1e6)} MB (.kurgu can be deleted and is made again, but the steps for undo go with it)`);
  }
  return { lines, healthy };
}
