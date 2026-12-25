// Small generated media with the frame number burnt in as black and white bars, so a test can
// read back exactly which source frame it is looking at.
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { removeFolder } from '../src/project.mjs';
import { chatter, saveWav, song } from './song.mjs';

export const BITS = 12;
const CACHE = join(tmpdir(), 'kurgu-test-media-3');
mkdirSync(CACHE, { recursive: true });

export function ff(args, opts = {}) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...args], { maxBuffer: 1 << 28, ...opts });
  if (r.status !== 0) throw new Error(`ffmpeg ${args.join(' ')}\n${r.stderr}`);
  return r.stdout;
}
export const probeJson = (file, ...args) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', ...args, file], { maxBuffer: 1 << 28 }));

const bars = (axis) => {
  const [p, size] = axis === 'y' ? ['Y', 'H'] : ['X', 'W'];
  return `geq=lum='if(mod(floor(N/pow(2,floor(${p}*${BITS}/${size}))),2),235,16)':cb=128:cr=128`;
};
// One second of tone, one second of silence, over and over.
const TONE = `aevalsrc='0.3*sin(2*PI*440*t)*lt(mod(t,2),1)':s=48000:c=stereo`;
const X264 = ['-c:v', 'libx264', '-preset', 'ultrafast', '-g', '60', '-pix_fmt', 'yuv420p'];
const video = (o) => ['-f', 'lavfi', '-i', `color=gray:s=${o.size ?? '640x360'}:r=${o.rate ?? 30}:d=${o.dur ?? 6},${bars(o.axis ?? 'x')}`];

const RECIPES = {
  'susan.wav': (o) => ff(['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo:d=4', o]),
  'say.mp4': (o) => ff([...video({}), '-f', 'lavfi', '-i', `${TONE}:d=6`, ...X264, '-c:a', 'aac', o]),
  'dikine.mp4': (o) => ff([...video({ axis: 'y' }), '-f', 'lavfi', '-i', `${TONE}:d=6`, ...X264, '-c:a', 'aac', o]),
  'sessiz.mp4': (o) => ff([...video({ dur: 3 }), ...X264, o]),
  // Even noise from start to end, like wind or traffic.
  'ugultu.mp4': (o) => ff([...video({ dur: 3 }), '-f', 'lavfi', '-i', 'anoisesrc=c=pink:a=0.05:r=48000:d=3', ...X264, '-c:a', 'aac', o]),
  // Someone speaks every other second while a fan and the mains hum on. The voice is a tone with
  // overtones that swells like syllables.
  'fan.mp4': (o) => ff([...video({ dur: 8 }), '-f', 'lavfi', '-i', "aevalsrc='0.22*lt(mod(t,2),1)*abs(sin(2*PI*2.5*t))*(sin(2*PI*220*t)+0.6*sin(2*PI*440*t)+0.4*sin(2*PI*1100*t)+0.2*sin(2*PI*2640*t))+0.006*sin(2*PI*100*t)':s=48000:d=8",
    '-f', 'lavfi', '-i', 'anoisesrc=c=pink:a=0.05:r=48000:d=8:s=3', '-filter_complex', '[1:a][2:a]amix=inputs=2:normalize=0,aformat=channel_layouts=stereo[a]', '-map', '0:v', '-map', '[a]', ...X264, '-c:a', 'aac', '-b:a', '192k', o]),
  'r60.mp4': (o) => ff([...video({ rate: 60, dur: 5 }), ...X264, o]),
  'r23976.mp4': (o) => ff([...video({ rate: '24000/1001', dur: 5 }), ...X264, o]),
  // Uneven frame times with a two-second hold, like a screen recording or a phone in low light.
  'degisken.mkv': (o) => ff([...video({ dur: 6 }), '-vf', "select='not(between(n,60,119))*(lt(n,40)+not(mod(n,3)))'", '-fps_mode', 'vfr', ...X264, o]),
  // A camcorder: a stream without an index, half-second groups that lean on their neighbours.
  'kamera.mts': (o) => ff([...video({ rate: 25 }), '-f', 'lavfi', '-i', `${TONE}:d=6`, '-c:v', 'libx264', '-preset', 'veryfast', '-bf', '2', '-g', '12', '-keyint_min', '12', '-sc_threshold', '0', '-x264-params', 'open-gop=1:aud=1', '-pix_fmt', 'yuv420p', '-c:a', 'ac3', '-f', 'mpegts', '-mpegts_m2ts_mode', '1', o]),
  // A third of a second of movement, then slides that stand for 1.4 s each, stored out of order.
  'slayt.mp4': (o) => ff([...video({ dur: 12 }), '-vf', "select='lt(n,10)+not(mod(n,42))'", '-fps_mode', 'vfr', '-c:v', 'libx264', '-preset', 'veryfast', '-bf', '3', '-b_strategy', '0', '-g', '4', '-sc_threshold', '0', '-pix_fmt', 'yuv420p', o]),
  'dik.mp4': (o) => ff(['-display_rotation', '90', '-i', media('say.mp4'), '-c', 'copy', o]),
  'uzunses.mp4': (o) => ff([...video({ dur: 2 }), '-f', 'lavfi', '-i', `${TONE}:d=5`, ...X264, '-c:a', 'aac', o]),
  'muzik.mp3': (o) => ff(['-f', 'lavfi', '-i', "aevalsrc='0.2*sin(2*PI*220*t)':s=44100:c=stereo:d=8", '-i', media('foto.jpg'), '-map', '0', '-map', '1', '-disposition:v', 'attached_pic', '-c:a', 'libmp3lame', '-c:v', 'mjpeg', o]),
  // One unchanging picture: no scene change to find.
  'duragan.mp4': (o) => ff(['-f', 'lavfi', '-i', 'color=0x406080:s=640x360:r=30:d=2', '-f', 'lavfi', '-i', `${TONE}:d=2`, ...X264, '-c:a', 'aac', o]),
  // A pattern that stands still, filmed by a hand that trembles.
  'titrek.mp4': (o) => ff(['-f', 'lavfi', '-i', 'color=gray:s=800x450:r=30:d=0.04', '-vf', "noise=alls=100:allf=u:all_seed=7,gblur=sigma=3,eq=contrast=4,loop=loop=59:size=1,setpts=N/30/TB,crop=640:360:x='80+7*sin(2*PI*3.1*n/30)+4*sin(2*PI*5.3*n/30)':y='45+5*sin(2*PI*4.3*n/30+1)'", ...X264, o]),
  // Red, then blue from 1.0 s on.
  'sahne.mp4': (o) => ff(['-f', 'lavfi', '-i', 'color=red:s=640x360:r=30:d=1', '-f', 'lavfi', '-i', 'color=blue:s=640x360:r=30:d=1', '-filter_complex', '[0][1]concat=n=2:v=1:a=0', ...X264, o]),
  // A hand over the lens for a second, two seconds of sky, a second in a pocket.
  'karanlik.mp4': (o) => ff([...[['0x050505', 1], ['0x8FB8D8', 2], ['0x3B2F22', 1]].flatMap(([c, d]) => ['-f', 'lavfi', '-i', `color=${c}:s=640x360:r=30:d=${d}`]), '-filter_complex', '[0][1][2]concat=n=3:v=1:a=0', ...X264, o]),
  // Dim from start to end, as filmed at night.
  'gece.mp4': (o) => ff(['-f', 'lavfi', '-i', 'color=0x2A2A35:s=640x360:r=30:d=2', ...X264, o]),
  // Wide-screen stored in narrow pixels, as DVDs and some camcorders do: shown at 640x360.
  'genis.mp4': (o) => ff([...video({ size: '480x360', dur: 2 }), '-vf', 'setsar=4/3', ...X264, o]),
  // Restless pictures, hard to make small, under the bars.
  'zor.mp4': (o) => ff(['-f', 'lavfi', '-i', `color=gray:s=640x360:r=30:d=4,geq=lum='if(lt(Y,180),if(mod(floor(N/pow(2,floor(X*${BITS}/W))),2),235,16),128+60*sin(X*0.9+N)*sin(Y*0.7+N*2))':cb=128:cr=128`, '-f', 'lavfi', '-i', "aevalsrc='0.2*sin(2*PI*440*t)':s=48000:c=stereo:d=4", '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '8', '-c:a', 'aac', o]),
  // Music with a beat every 0.6 seconds from 0.5 on, and someone who talks.
  'sarki.wav': (o) => saveWav(song({ bpm: 100 }).x, o),
  'konusma.wav': (o) => saveWav(chatter(), o),
  // A minute without a cut.
  'uzun.mp4': (o) => ff([...video({ dur: 60, size: '320x180' }), ...X264, o]),
  'foto.jpg': (o) => ff(['-f', 'lavfi', '-i', 'color=0x3060C0:s=800x600:d=0.04', '-frames:v', '1', o]),
  // A soft white disc on black, its middle at 1100,500 of 1600x1200: tells to a fraction of a pixel
  // where a view is.
  'nokta.png': (o) => ff(['-f', 'lavfi', '-i', "color=black:s=1600x1200:d=0.04,format=gray,geq=lum='255*exp(-((X-1100)*(X-1100)+(Y-500)*(Y-500))/1800)',format=rgb24", '-frames:v', '1', o]),
  // Such a disc on its way to the right, six pixels a frame.
  'top.mp4': (o) => ff(['-f', 'lavfi', '-i', "color=black:s=640x360:r=30:d=2,format=gray,geq=lum='255*exp(-((X-100-6*N)*(X-100-6*N)+(Y-180)*(Y-180))/300)'", ...X264, o]),
  // Stored lying on its side with a tag that says how it was held, as phones do. Upright it is
  // 600x800, red in the top quarter and blue below.
  'yan.jpg': (o) => {
    ff(['-f', 'lavfi', '-i', 'color=0x3060C0:s=800x600:d=0.04', '-vf', 'drawbox=x=0:y=0:w=200:h=600:color=red:t=fill', '-frames:v', '1', o]);
    const jpg = readFileSync(o);
    const exif = Buffer.from('ffe1002245786966000049492a0008000000010012010300010000000600000000000000', 'hex');
    writeFileSync(o, Buffer.concat([jpg.subarray(0, 2), exif, jpg.subarray(2)]));
  },
  // A red band that grows from the left by eight pixels a frame, see-through beside it.
  'bant.mov': (o) => ff(['-f', 'lavfi', '-i', "color=black:s=320x80:r=30:d=1.5,format=rgba,geq=r=255:g=0:b=0:a='255*lt(X,8*N)'", '-c:v', 'qtrle', o]),
  // White on the left half, see-through on the right with green hidden under it.
  'saydam.png': (o) => ff(['-f', 'lavfi', '-i', "color=black:s=400x400:d=0.04,format=rgba,geq=r='255*lt(X,200)':g=255:b='255*lt(X,200)':a='255*lt(X,200)'", '-frames:v', '1', o]),
};

export function media(name) {
  const file = join(CACHE, name);
  if (!existsSync(file)) {
    const tmp = join(CACHE, `${process.pid}-${name}`);
    RECIPES[name](tmp);
    try { renameSync(tmp, file); } catch { rmSync(tmp, { force: true }); }
  }
  return file;
}

// The source frame number shown by every frame of a video.
export function frameIds(file, { axis = 'x', pre = [], vf = '' } = {}) {
  const size = axis === 'y' ? `1:${BITS}` : `${BITS}:1`;
  const raw = ff([...pre, '-i', file, '-map', '0:v:0', '-vf', `${vf ? `${vf},` : ''}scale=${size}:flags=area,format=gray`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-']);
  const ids = [];
  for (let i = 0; i + BITS <= raw.length; i += BITS) {
    let v = 0;
    for (let b = 0; b < BITS; b++) if (raw[i + b] > 125) v |= 1 << b;
    ids.push(v);
  }
  return ids;
}
// The colours of the first frame as a coarse grid of [r, g, b], row by row.
export function colours(file, w, h, vf = '') {
  const matrix = /\.(jpe?g|webp)$/i.test(file) ? 'bt601' : 'bt709'; // photos have one of their own
  const raw = ff(['-i', file, '-map', '0:v:0', '-vf', `${vf ? `${vf},` : ''}scale=${w}:${h}:flags=area+accurate_rnd+full_chroma_int+full_chroma_inp:in_color_matrix=${matrix},format=rgb24`, '-frames:v', '1', '-f', 'rawvideo', '-']);
  return Array.from({ length: w * h }, (_, i) => [...raw.subarray(i * 3, i * 3 + 3)]);
}
// The first file decides on the frame rate of the canvas, so it has to be in before the others come.
export async function ingestAll(dir, [first, ...others], ingest) {
  if (first) await ingest(dir, join(dir, first));
  await Promise.all(others.map((f) => ingest(dir, join(dir, f))));
}

// The bars change so much from frame to frame that some of them look like a new scene, where a fade
// would stand still.
export function oneScene(dir, ...ids) {
  for (const id of ids) {
    const file = join(dir, '.kurgu', 'src', id, 'meta.json');
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), scenes: [] }));
  }
}

export const seq = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);

// A temporary project folder whose name has a space and a Turkish letter, removed afterwards.
export function tempDir(files = []) {
  const dir = mkdtempSync(join(tmpdir(), 'kurgu ş '));
  for (const f of files) copyFileSync(media(f), join(dir, f));
  test.after(() => removeFolder(dir, { tries: 40 }));
  return dir;
}
