// ElevenLabs: spoken text, small sounds and music. Read in its documents on 2026-12-25. Only the words that are to be spoken, or that
// tell what a sound is like, go there; nothing of a recording ever does.
import { fail } from '../errors.mjs';
import { call, Refused } from './line.mjs';

const HOME = 'https://api.elevenlabs.io';
const WHAT = 'ElevenLabs';
// The older ones, which it takes when none is named, end in 2027. Where two of its pages differ the smaller number stands here.
const MODELS = { say: 'eleven_v4', effect: 'eleven_text_to_sound_v3', music: 'music_v2_5' };
export const LIMITS = { letters: 10_000, words: 1000, effect: [0.5, 30], music: [3, 300] };
const SLOW = 10 * 60_000; // music is made as a whole before anything of it comes; to give up early would throw away what was paid

const ask = (key, path, more = {}) => call({ to: `${HOME}${path}`, what: WHAT, ...more, headers: { 'xi-api-key': key } });
function plain(text, most, what) {
  const words = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!words) fail(`${what} needs words`);
  if (words.length > most) fail(`${what} has ${words.length} letters; ${most} at most`);
  return words;
}
function within(seconds, [least, most], what) {
  const n = Number(seconds);
  if (!Number.isFinite(n) || n < least || n > most) fail(`${what} lasts ${least} to ${most} seconds, got ${seconds}`);
  return n;
}
// It costs the user something, and is never sent twice: when the line breaks it may have been made all the same.
async function make(key, path, json, signal) {
  const { data, headers } = await ask(key, path, { method: 'POST', json, raw: true, silent: SLOW, signal });
  if (!data.length) throw new Refused(`${WHAT} sent an empty sound`, { kind: 'no' });
  return { data, cost: Number(headers['character-cost']) || null };
}

// A key has letters and numbers alone. What else is pasted must not get into a header.
export const isKey = (key) => /^[\w-]{20,200}$/.test(key ?? '');
// { plan, used, most }: how much is left of what the user pays for.
export async function account(key, { signal } = {}) {
  const { data } = await ask(key, '/v1/user/subscription', { signal });
  return { plan: String(data.tier ?? ''), used: Number(data.character_count) || 0, most: Number(data.character_limit) || 0 };
}
// Every voice the user has: { id, name, about, sample }.
export async function voices(key, { signal } = {}) {
  const all = [];
  for (let token = ''; all.length < 500;) {
    const { data } = await ask(key, `/v2/voices?page_size=100&include_total_count=false${token && `&next_page_token=${encodeURIComponent(token)}`}`, { signal });
    all.push(...(data.voices ?? []).map((v) => ({ id: v.voice_id, name: v.name, about: Object.values(v.labels ?? {}).filter((x) => typeof x === 'string').join(', '), sample: v.preview_url ?? null })));
    if (!data.has_more || !data.next_page_token || data.next_page_token === token) break;
    token = data.next_page_token;
  }
  return all;
}
// Each is done with { data: the bytes of an mp3, cost: in credits, or null when it did not say }.
export function say(key, { text, voice, signal }) {
  if (!/^[\w-]{5,60}$/.test(voice ?? '')) fail('choose a voice first');
  return make(key, `/v1/text-to-speech/${voice}`, { text: plain(text, LIMITS.letters, 'the text'), model_id: MODELS.say }, signal);
}
export const effect = (key, { text, seconds, signal }) => make(key, '/v1/sound-generation',
  { text: plain(text, LIMITS.words, 'the sound'), model_id: MODELS.effect, ...(seconds === undefined ? {} : { duration_seconds: within(seconds, LIMITS.effect, 'a sound') }) }, signal);
export const music = (key, { text, seconds = 30, song = false, signal }) => make(key, '/v1/music',
  { prompt: plain(text, LIMITS.words, 'the music'), model_id: MODELS.music, music_length_ms: Math.round(within(seconds, LIMITS.music, 'music') * 1000), force_instrumental: !song }, signal);
