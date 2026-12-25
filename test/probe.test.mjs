import test from 'node:test';
import assert from 'node:assert/strict';
import { parseProbe } from '../src/probe.mjs';

const v = (extra = {}) => ({ index: 0, codec_type: 'video', codec_name: 'h264', width: 1920, height: 1080, avg_frame_rate: '30/1', r_frame_rate: '30/1', pix_fmt: 'yuv420p', duration: '10.0', color_space: 'bt709', ...extra });
const a = (extra = {}) => ({ index: 1, codec_type: 'audio', codec_name: 'aac', sample_rate: '48000', channels: 2, ...extra });
const file = (streams, format = {}) => parseProbe({ streams, format: { format_name: 'mov,mp4,m4a,3gp,3g2,mj2', duration: '10.0', ...format } }, 'x.mp4');

test('a plain video', () => {
  const p = file([v(), a()]);
  assert.deepEqual([p.kind, p.w, p.h, p.fps, p.dur, p.audio, p.video, p.matrix, p.hdr], ['video', 1920, 1080, 30, 10, 1, 0, null, null]);
});

test('rotation and pixel shape give the size people see', () => {
  const rot = (r) => file([v({ side_data_list: [{ side_data_type: 'Display Matrix', rotation: r }] })]);
  assert.deepEqual([rot(-90).w, rot(-90).h], [1080, 1920]);
  assert.deepEqual([rot(90).w, rot(270).w, rot(180).w], [1080, 1080, 1920]);
  const dvd = file([v({ width: 720, height: 576, sample_aspect_ratio: '64:45' })]);
  assert.deepEqual([dvd.w, dvd.h], [1024, 576]);
  assert.equal(file([v({ sample_aspect_ratio: '0:1' })]).w, 1920);
});

test('untagged colour is guessed from the height, tagged colour is trusted', () => {
  assert.equal(file([v({ color_space: undefined })]).matrix, 'bt709');
  assert.equal(file([v({ color_space: 'unknown', height: 480, width: 640 })]).matrix, 'bt601');
  assert.equal(file([v({ codec_name: 'mjpeg', color_space: 'bt470bg' })]).matrix, null);
  assert.equal(file([v({ pix_fmt: 'rgb24', color_space: 'gbr' })]).matrix, null);
  assert.equal(file([v({ color_transfer: 'arib-std-b67', color_space: 'bt2020nc' })]).hdr, 'hlg');
  assert.equal(file([v({ color_transfer: 'smpte2084', color_space: undefined })]).hdr, 'pq');
  assert.equal(file([v({ color_transfer: 'smpte2084', color_space: undefined })]).matrix, 'bt2020');
});

test('music with cover art is sound, a still is an image', () => {
  const mp3 = parseProbe({ streams: [a({ index: 0, codec_name: 'mp3' }), v({ index: 1, codec_name: 'mjpeg', disposition: { attached_pic: 1 } })], format: { format_name: 'mp3', duration: '200' } }, 'x.mp3');
  assert.deepEqual([mp3.kind, mp3.audio, mp3.dur], ['audio', 0, 200]);
  const png = parseProbe({ streams: [v({ codec_name: 'png', pix_fmt: 'rgba', duration: undefined })], format: { format_name: 'png_pipe' } }, 'x.png');
  assert.deepEqual([png.kind, png.w], ['image', 1920]);
});

test('how a photo was held is written on the picture, not on the stream', () => {
  const photo = (frames, extra = {}) => parseProbe({ streams: [v({ codec_name: 'mjpeg', width: 4032, height: 3024, duration: undefined, ...extra })], format: { format_name: 'image2' }, frames }, 'x.jpg');
  const held = photo([{ side_data_list: [{ rotation: -90 }] }]);
  assert.deepEqual([held.kind, held.w, held.h], ['image', 3024, 4032]);
  assert.equal(photo([{ side_data_list: [{ rotation: 0 }] }]).w, 4032);
  assert.equal(photo([]).w, 4032);
  assert.deepEqual(['rgba', 'pal8', 'yuva420p', 'yuvj420p', 'rgb24'].map((pix_fmt) => photo([], { pix_fmt }).alpha), [true, true, true, false, false]);
});

test('AVIF and HEIC files are photos; one stored in tiles is refused with a way out', () => {
  const read = (format, frame = {}) => parseProbe({ streams: [v({ codec_name: 'av1', nb_frames: '1', duration: undefined, avg_frame_rate: '1/1', ...frame })], format: { format_name: 'mov,mp4,m4a,3gp,3g2,mj2', ...format } }, 'IMG 1.heic');
  for (const major_brand of ['avif', 'heic', 'mif1']) assert.equal(read({ tags: { major_brand } }).kind, 'image', major_brand);
  assert.equal(read({ tags: { major_brand: 'avis' }, duration: '2' }, { nb_frames: '20' }).kind, 'video');
  assert.equal(read({ tags: { major_brand: 'isom' }, duration: '2' }).kind, 'video');
  assert.throws(() => read({ tags: { major_brand: 'heic' }, nb_stream_groups: 1 }), /IMG 1\.heic.*tiles.*save it as JPG/);
});

test('odd rates, missing durations and undecodable tracks', () => {
  assert.equal(Math.round(file([v({ avg_frame_rate: '30000/1001' })]).fps * 1000), 29970);
  assert.equal(file([v({ avg_frame_rate: '0/0', r_frame_rate: '25/1' })]).fps, 25);
  assert.equal(file([v({ duration: undefined })]).dur, 10);
  assert.equal(file([v(), a({ codec_name: undefined }), a({ index: 2 })]).audio, 2);
  assert.throws(() => file([{ index: 0, codec_type: 'subtitle' }]), /no picture or sound/);
});
