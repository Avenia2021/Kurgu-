// The settings that a drawing names in its code: export const knobs = { ten: '#e8a04c', boy: [0.45, 0.2, 0.9], yuru: true, ad: 'Pofuduk' }.
// They are read here without running anything: only plain values are understood, and what is no plain value is refused in words. The closed
// area compares what the code really exports with what was read here (closed.mjs, closed/pieces.js).
import { fail } from './errors.mjs';

const [MOST, LONGEST] = [24, 200];
const COLOUR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const long = (colour) => (colour.length === 4 ? `#${[...colour.slice(1)].map((c) => c + c).join('')}` : colour).toLowerCase();
const ESCAPES = { n: '\n', t: '\t', r: '', '\n': '', '\r': '' };

// Reads one value from place i on. Gives [value, the place behind it], objects as a list of [name, value]; throws a word about what is no plain value.
function read(code, start) {
  let i = start;
  const odd = (what) => { throw new SyntaxError(what); };
  const skip = () => { for (let m; (m = /^(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)/.exec(code.slice(i, i + 5000))); i += m[0].length); };
  const take = (what) => { const m = what.exec(code.slice(i, i + 5000)); if (m) i += m[0].length; return m?.[0]; };
  const text = () => {
    const quote = code[i++];
    let out = '';
    for (; code[i] !== quote; i++) {
      if (i >= code.length || (code[i] === '\n' && quote !== '`')) odd('a text that does not end');
      if (quote === '`' && code[i] === '$' && code[i + 1] === '{') odd('${...}');
      if (code[i] !== '\\') { out += code[i]; continue; }
      const hex = /^(?:u([0-9a-f]{4})|x([0-9a-f]{2})|u\{([0-9a-f]{1,5})\})/i.exec(code.slice(i + 1, i + 10));
      if (hex) { out += String.fromCodePoint(parseInt(hex[1] ?? hex[2] ?? hex[3], 16)); i += hex[0].length; } else { i++; out += ESCAPES[code[i]] ?? code[i]; }
    }
    i++;
    return out;
  };
  // What stands between two brackets, with commas between.
  const list = (end, one) => {
    const out = [];
    for (i++, skip(); code[i] !== end; skip()) {
      out.push(one());
      skip();
      if (code[i] === ',') i++; else if (code[i] !== end) odd(code.slice(i, i + 20).split('\n')[0] || 'the end of the code');
    }
    i++;
    return out;
  };
  const value = (deep) => {
    skip();
    if (deep > 3) odd('one thing in another');
    if (code[i] === '{') return list('}', () => {
      const name = /['"]/.test(code[i]) ? text() : take(/^[\p{L}_$][\p{L}\p{N}_$]*/u) ?? odd(code.slice(i, i + 20).split('\n')[0]);
      skip();
      if (code[i] !== ':') odd(name);
      i++;
      return [name, value(deep + 1)];
    });
    if (code[i] === '[') return { list: list(']', () => value(deep + 1)) };
    if (/['"`]/.test(code[i] ?? '')) return text();
    const word = take(/^[^\s,;:{}[\]()'"`/]+/) ?? odd(code.slice(i, i + 20).split('\n')[0] || 'the end of the code');
    if (word === 'true' || word === 'false') return word === 'true';
    return /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(word) ? Number(word) : odd(word);
  };
  return [value(0), i];
}

// What the code exports under this name as a list of [name, value], or undefined if there is nothing of it. how: what it should look like.
export function exported(code, name, how) {
  const at = new RegExp(`(?:^|[;}])[ \\t]*export\\s+(?:const|let|var)\\s+${name}\\s*=\\s*`, 'm').exec(code);
  if (!at) return undefined;
  const wrong = (why) => fail(`${name} has to be written out in plain values, ${how}; not with ${why}`);
  let got;
  try { [got] = read(code, at.index + at[0].length); } catch (e) { if (e instanceof SyntaxError) wrong(`"${e.message.trim().slice(0, 40)}"`); throw e; }
  if (!Array.isArray(got)) wrong('anything but { name: value }');
  return got;
}

const HOW = "e.g. export const knobs = { skin: '#e8a04c', tall: [0.45, 0.2, 0.9], walks: true, name: 'Pofuduk' }";
// The settings of a code: [{ name, kind: 'colour' | 'number' | 'switch' | 'text', value, min, max }]. A number can say between what it may be.
export function knobsOf(code) {
  const all = exported(code, 'knobs', HOW) ?? [];
  if (all.length > MOST) fail(`knobs names ${all.length} settings; at most ${MOST}`);
  return all.map(([name, given], i) => {
    if (!/^[\p{L}_][\p{L}\p{N}_]{0,23}$/u.test(name) || name in {}) fail(`"${name}" is no name for a knob: at most 24 letters, digits and _, a letter first`);
    if (all.findIndex(([n]) => n === name) !== i) fail(`knobs names "${name}" twice`);
    const plain = given?.list ?? given;
    if (Array.isArray(plain)) {
      const [value, min, max] = plain;
      if (!given.list || plain.length !== 3 || plain.some((v) => typeof v !== 'number') || !(min < max) || value < min || value > max) fail(`knobs.${name} cannot be understood; a number with its limits is [value, least, most], ${HOW}`);
      return { name, kind: 'number', value, min, max };
    }
    if (typeof plain === 'string') return COLOUR.test(plain) ? { name, kind: 'colour', value: long(plain) } : { name, kind: 'text', value: plain.slice(0, LONGEST) };
    return { name, kind: typeof plain === 'number' ? 'number' : 'switch', value: plain };
  });
}

// A new value for a knob as it is kept, or a word about why it cannot be that. given: a value, or how it was written.
export function fitted(knob, given) {
  const { name, kind, min, max } = knob;
  const text = String(given).trim();
  if (kind === 'colour') return COLOUR.test(text) ? long(text) : fail(`${name} is a colour, e.g. ${name}=${knob.value}, not "${text.slice(0, 40)}"`);
  if (kind === 'text') return String(given).length <= LONGEST ? String(given) : fail(`${name} has at most ${LONGEST} letters`);
  if (kind === 'switch') {
    const said = /^(?:(true|yes|on|1|evet)|false|no|off|0|hay[ıi]r)$/i.exec(text) ?? fail(`${name} is on or off: ${name}=true or ${name}=false`);
    return !!said[1];
  }
  const n = text === '' ? NaN : Number(text.replace(',', '.'));
  if (!Number.isFinite(n)) fail(`${name} is a number, e.g. ${name}=${knob.value}, not "${text.slice(0, 40)}"`);
  if (n < (min ?? n) || n > (max ?? n)) fail(`${name} goes from ${min} to ${max}, not ${n}`);
  return n;
}
const find = (knobs, name) => knobs.find((k) => k.name === name) ?? fail(knobs.length ? `there is no knob "${name}" (knobs: ${knobs.map((k) => k.name).join(', ')})` : `this drawing has no knobs; its code names them, ${HOW}`);

// The knobs with what was changed laid over them (now). What no longer fits, because the code is another by now, is let go.
export const turned = (knobs, changed = {}) => knobs.map((k) => {
  let now = k.value;
  if (Object.hasOwn(changed, k.name)) try { now = fitted(k, changed[k.name]); } catch { /* it was meant for a knob that is not there any more */ }
  return { ...k, now };
});
// What is changed when these are set, too: only what differs from the code is kept.
export function withSet(knobs, changed, set) {
  const next = Object.fromEntries(Object.entries(set).map(([name, v]) => [name, fitted(find(knobs, name), v)]));
  return Object.fromEntries(turned(knobs, { ...changed, ...next }).filter((k) => k.now !== k.value).map((k) => [k.name, k.now]));
}
// What is still changed after the code was written anew: who gives a knob another value in the code, wants to see that one.
export function keptAfter(changed, before, after) {
  const read = (code) => { try { return knobsOf(code); } catch { return []; } };
  const [was, is] = [read(before), read(after)];
  const of = (knobs, name) => knobs.find((k) => k.name === name);
  return Object.fromEntries(Object.entries(changed).filter(([name]) => of(is, name) && of(is, name).value === of(was, name)?.value));
}
// ['ten=#ff0000', 'boy=0.6'] as { ten, boy }.
export function parseSet(words) {
  if (!words.length) fail('say what to set, e.g. skin=#ff0000 tall=0.6');
  return Object.fromEntries(words.map((w) => { const m = /^\s*([^\s=]+)\s*=([\s\S]*)$/.exec(w) ?? fail(`"${w}" cannot be understood; e.g. skin=#ff0000 tall=0.6`); return [m[1], m[2].replace(/^(['"])([\s\S]*)\1$/, '$2')]; }));
}
export const valuesOf = (knobs) => Object.fromEntries(knobs.map((k) => [k.name, k.now ?? k.value]));
const shown = (v) => (typeof v === 'string' && /[\s"']|^$/.test(v) ? JSON.stringify(v) : String(v));
// One line, as they are set.
export const formatKnobs = (knobs) => knobs.map((k) => `${k.name}=${shown(k.now)}${k.min === undefined ? '' : ` (${k.min} to ${k.max})`}${k.now === k.value ? '' : ` [the code says ${shown(k.value)}]`}`).join('  ');
