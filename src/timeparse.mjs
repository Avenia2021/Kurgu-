// Times are seconds outside the program and whole canvas frames inside it.
import { fail } from './errors.mjs';

const CLOCK = /^(\d+:){0,2}(\d+(\.\d*)?|\.\d+)$/;

export const toFrames = (sec, fps) => Math.round(sec * fps);
export const toSec = (frame, fps) => Math.round((frame / fps) * 1e4) / 1e4;
export const fmt = (frame, fps) => (frame / fps).toFixed(2);

export function isTime(word) {
  return /^\d+f$/i.test(word) || CLOCK.test(word.replace(/s$/i, ''));
}

const splitRange = (word) => /^([^-+]+)([-+])([^-+]+)$/.exec(word);

export function isRange(word) {
  const m = splitRange(word);
  return !!m && isTime(m[1]) && (isTime(m[3]) || (m[3] === 'end' && m[2] === '-'));
}

export function parseTime(word, fps) {
  const s = String(word).trim();
  if (/^\d+f$/i.test(s)) return parseInt(s, 10);
  const plain = s.replace(/s$/i, '');
  if (/^(\d+:){0,2}\d+,\d+$/.test(plain)) fail(`bad time "${s}": use a dot for decimals (${plain.replace(',', '.')})`);
  if (!CLOCK.test(plain)) fail(`bad time "${s}" (use 12.4, 1:02.5 or 375f)`);
  return toFrames(plain.split(':').reduce((acc, part) => acc * 60 + Number(part), 0), fps);
}

// Checks the shape only, so a typo is reported before anything runs.
export function checkRange(word) {
  if (isRange(word)) return word;
  if (/\d,\d/.test(word)) fail(`bad range "${word}": use a dot for decimals (${word.replace(/(\d),(\d)/g, '$1.$2')})`);
  return fail(`bad range "${word}" (use 12.4-18.9, 12.4+6.5 or 12.4-end)`);
}

export function parseRange(word, { fps, end }) {
  checkRange(word);
  const [, from, op, to] = splitRange(word);
  const a = parseTime(from, fps);
  const b = to === 'end' ? end : op === '+' ? a + parseTime(to, fps) : parseTime(to, fps);
  if (a === b) fail(`empty range "${word}"`);
  if (b < a) fail(to === 'end' ? `"${word}" starts past the end (${fmt(end, fps)}s)` : `range "${word}" ends before it starts`);
  return { a, b };
}

// Agents read a rounded duration, so a slight overshoot is pulled back instead of refused.
export function fitRange({ a, b }, end, name, fps) {
  if (a >= end || b - end > fps / 2) {
    fail(`${name} is ${fmt(end, fps)}s long; ${fmt(a >= end ? a : b, fps)} is past its end`);
  }
  return { a, b: Math.min(b, end), clamped: b > end };
}
