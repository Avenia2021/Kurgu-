// The little language a transition is written in: for every point of the frame it says which part of which picture is seen
// there. kurgu reads it itself. Of what somebody wrote only numbers get into the function that draws, everything else is
// put together from the pieces below; so a formula can do nothing but calculate, whoever wrote it.
//
//   m = smooth(t); a(x + m, y) * (1 - m) + b(x, y) * m
//
// Numbers and pictures ("colours") are told apart. A colour is kept as ffmpeg has it, light and two parts of colour, but
// counted from black and grey: that way it can be made brighter, mixed and added like a number.
import { fail } from './errors.mjs';

export const VERSION = 1; // the same formula draws something else: the ready pieces are not right any more
const LONGEST = 2000;
const DEEPEST = 60;
const MOST = 80; // pictures that are looked at for one point
// A smear is asked for as it is to be in a large picture. In a small one its way is shorter, and fewer pictures fill it.
const smeared = (many, w, h) => Math.min(many, Math.max(8, Math.round((many * Math.max(w, h)) / 1600)));

const TOKEN = /\s*(?:(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?)|([a-z_]\w*)|(&&|\|\||<=|>=|==|!=|[-+*/%^<>?:(),;=]))/iy;

function tokens(text) {
  const list = [];
  TOKEN.lastIndex = 0;
  for (;;) {
    const at = TOKEN.lastIndex;
    const m = TOKEN.exec(text);
    if (!m) { const rest = text.slice(at).trim(); if (rest) fail(`the formula has something kurgu does not understand "${rest[0]}" in "${rest.slice(0, 24)}"`); break; }
    list.push(m[1] !== undefined ? { kind: 'number', value: Number(m[1]) } : m[2] !== undefined ? { kind: 'name', value: m[2] } : { kind: 'sign', value: m[3] });
  }
  return list;
}

// What stands for a number. How often it changes: 0 once for every picture, 1 with the row, 2 with the point, 3 within a smear.
const GIVEN = { t: 0, pi: 0, ratio: 0, y: 1, x: 2 };
// Functions of numbers: how many they take, and what they are in the function that draws.
const NUMBERS = {
  abs: [1, (a) => `Math.abs(${a})`], floor: [1, (a) => `Math.floor(${a})`], ceil: [1, (a) => `Math.ceil(${a})`], round: [1, (a) => `Math.round(${a})`], fract: [1, (a) => `(${a}-Math.floor(${a}))`],
  sqrt: [1, (a) => `Math.sqrt(${a})`], exp: [1, (a) => `Math.exp(${a})`], log: [1, (a) => `Math.log(${a})`], sign: [1, (a) => `Math.sign(${a})`], pow: [2, (a, b) => `Math.pow(${a},${b})`],
  sin: [1, (a) => `Math.sin(${a})`], cos: [1, (a) => `Math.cos(${a})`], tan: [1, (a) => `Math.tan(${a})`], atan: [2, (a, b) => `Math.atan2(${a},${b})`],
  clamp: [3, (v, a, b) => `Math.min(${b},Math.max(${a},${v}))`], random: [2, (a, b) => `chance(${a},${b})`], noise: [2, (a, b) => `noise(${a},${b})`], seen: [2, (a, b) => `(${a}>=0&&${a}<=1&&${b}>=0&&${b}<=1?1:0)`],
};
const HOW = { a: 'a(x, y)', b: 'b(x, y)', smooth: 'smooth(v) or smooth(from, to, v)', mix: 'mix(one, other, how much of the other)', smear: 'smear(how many, a(x + s * 0.1, y))', split: 'split(red from, green from, blue from)', rgb: 'rgb(red, green, blue), each from 0 to 1', grey: 'grey(a(x, y))', bright: 'bright(a(x, y))', atan: 'atan(dy, dx)', pow: 'pow(v, 2)', clamp: 'clamp(v, from, to)', random: 'random(i, j)', noise: 'noise(x * 5, y * 5)', seen: 'seen(x, y)' };
const TAKEN = new Set([...Object.keys(GIVEN), ...Object.keys(NUMBERS), ...Object.keys(HOW), 'min', 'max', 'white', 'black', 's']);
const SIGNS = { '||': 1, '&&': 2, '<': 3, '>': 3, '<=': 3, '>=': 3, '==': 3, '!=': 3, '+': 4, '-': 4, '*': 5, '/': 5, '%': 5 };

// Text to a tree of { op, args, colour, level, sees, smears }, in which the same thing stands only once. What goes into
// something has a smaller id than that. sees: a picture is looked up for it.
export function readFormula(text) {
  if (typeof text !== 'string' || !text.trim()) fail('the formula is empty');
  if (text.length > LONGEST) fail(`the formula is too long, ${text.length} letters; ${LONGEST} are allowed`);
  const list = tokens(text);
  const known = new Map();
  const names = new Map();
  let [i, deep] = [0, 0];

  const make = (op, args, more = {}) => {
    const node = { op, args, colour: false, level: Math.max(0, ...args.map((a) => a.level)), sees: op === 'a' || op === 'b' || args.some((a) => a.sees), smears: op === 'smear' || args.some((a) => a.smears), ...more };
    const key = `${op}|${more.value ?? ''}|${args.map((a) => a.id).join(',')}`;
    if (!known.has(key)) known.set(key, Object.assign(node, { id: known.size }));
    return known.get(key);
  };
  const number = (value) => make('number', [], { value });
  const isNow = (sign) => list[i]?.kind === 'sign' && list[i].value === sign;
  const odd = () => fail(i < list.length ? `the formula has something kurgu does not understand "${list[i].value}"${i ? ` after "${list.slice(Math.max(0, i - 3), i).map((x) => x.value).join(' ')}"` : ''}` : 'the formula breaks off; is a ) missing?');
  const need = (sign) => { if (isNow(sign)) i++; else if (i >= list.length) fail(`the formula breaks off, a "${sign}" is missing`); else odd(); };
  const plain = (node, where) => (node.colour ? fail(`${where} needs a number, not a picture; bright(a(x, y)) is one`) : node);

  function sum(op, a, b) {
    if (a.colour && b.colour) return op === '+' || op === '-' ? make(op, [a, b], { colour: true }) : fail(op === '*' ? 'two pictures cannot be multiplied; mix(a(x, y), b(x, y), t) puts them together' : `two pictures cannot be put together with "${op}"`);
    if (a.colour || b.colour) {
      if (op === '*') return make('light', a.colour ? [a, b] : [b, a], { colour: true });
      if (op === '/' && a.colour) return make('light', [a, make('/', [number(1), b])], { colour: true });
      fail(op === '+' || op === '-' ? 'a picture and a number cannot be added; white * 1 is a number as a picture' : `"${op}" needs two numbers`);
    }
    return make(op, [a, b]);
  }
  function call(name) {
    const args = [];
    need('(');
    while (!isNow(')')) { if (args.length) need(','); args.push(choice()); }
    need(')');
    const takes = (...counts) => { if (!counts.includes(args.length)) fail(`${name} takes ${counts.join(' or ')} value${counts.at(-1) === 1 ? '' : 's'}${HOW[name] ? `: ${HOW[name]}` : ''}, not ${args.length}`); };
    const numbers = (some = args) => some.forEach((a) => plain(a, name));
    const pictures = () => { for (const a of args) if (!a.colour) fail(`${name} needs a picture: ${HOW[name]}`); };
    if (Object.hasOwn(NUMBERS, name)) { takes(NUMBERS[name][0]); numbers(); return make(name, args); }
    switch (name) {
      case 'a': case 'b': takes(2); numbers(); return make(name, args, { colour: true, level: Math.max(2, ...args.map((x) => x.level)) });
      case 'min': case 'max': if (args.length < 2) takes(2); numbers(); return make(name, args);
      case 'smooth': {
        takes(1, 3);
        numbers();
        const v = args.length === 1 ? args[0] : make('/', [make('-', [args[2], args[0]]), make('-', [args[1], args[0]])]);
        return make('smooth', [v]);
      }
      case 'mix':
        takes(3);
        plain(args[2], 'how much of the other in mix');
        if (args[0].colour !== args[1].colour) fail('mix needs two pictures or two numbers');
        return make('mix', args, { colour: args[0].colour });
      case 'rgb': takes(3); numbers(); return make('rgb', args, { colour: true });
      case 'split': takes(3); pictures(); return make('split', args, { colour: true });
      case 'grey': takes(1); pictures(); return make('grey', args, { colour: true });
      case 'bright': takes(1); pictures(); return make('bright', args);
      case 'smear': {
        takes(2);
        const [many, what] = args;
        if (many.op !== 'number' || !Number.isInteger(many.value) || many.value < 2 || many.value > 32) fail('a smear takes 2 to 32 pictures, a plain number: smear(16, a(x + s * 0.1, y))');
        if (what.smears) fail('a smear within a smear is too much for every pixel');
        return make('smear', [what], { value: many.value, colour: what.colour, level: 2 });
      }
      default: return fail(`the formula has an unknown name "${name}"`);
    }
  }
  function single() {
    if (++deep > DEEPEST) fail('the formula is too deep: too many brackets within each other');
    try {
      const token = list[i];
      if (!token) odd();
      if (token.kind === 'number') { i++; return number(token.value); }
      if (token.kind === 'name') {
        i++;
        if (isNow('(')) return call(token.value);
        if (names.has(token.value)) return names.get(token.value);
        if (Object.hasOwn(GIVEN, token.value)) return make('given', [], { value: token.value, level: GIVEN[token.value] });
        if (token.value === 's') return make('given', [], { value: 's', level: 3 });
        if (token.value === 'white' || token.value === 'black') { const v = number(token.value === 'white' ? 1 : 0); return make('rgb', [v, v, v], { colour: true }); }
        if (Object.hasOwn(HOW, token.value)) fail(`${token.value} needs its values: ${HOW[token.value]}`);
        return fail(`the formula has an unknown name "${token.value}"`);
      }
      if (isNow('(')) { i++; const inner = choice(); need(')'); return inner; }
      return odd();
    } finally { deep--; }
  }
  function power() {
    const base = single();
    if (!isNow('^')) return base;
    i++;
    return make('pow', [plain(base, '^'), plain(signed(), '^')]);
  }
  function signed() {
    if (++deep > DEEPEST) fail('the formula is too deep: too many signs in a row');
    try {
      if (isNow('+')) { i++; return signed(); }
      if (!isNow('-')) return power();
      i++;
      const v = signed();
      return v.colour ? make('light', [v, number(-1)], { colour: true }) : v.op === 'number' ? number(-v.value) : make('-', [number(0), v]);
    } finally { deep--; }
  }
  function terms(least = 1) {
    let left = signed();
    while (list[i]?.kind === 'sign' && SIGNS[list[i].value] >= least) {
      const op = list[i++].value;
      left = sum(op, left, terms(SIGNS[op] + 1));
    }
    return left;
  }
  function choice() {
    const when = terms();
    if (!isNow('?')) return when;
    i++;
    const yes = choice();
    need(':');
    const no = choice();
    if (yes.colour !== no.colour) fail('both sides of ? : must be pictures, or both numbers');
    return make('?', [plain(when, 'the question before ?'), yes, no], { colour: yes.colour });
  }

  let last = null;
  while (i < list.length) {
    if (last) { need(';'); if (i >= list.length) break; }
    last = null;
    if (list[i].kind === 'name' && list[i + 1]?.kind === 'sign' && list[i + 1].value === '=') {
      const name = list[i].value;
      if (TAKEN.has(name)) fail(`"${name}" is taken; give it another name`);
      i += 2;
      names.set(name, choice());
      last = { named: name };
    } else last = choice();
  }
  if (!last?.colour) fail(`the formula must end with a picture, such as mix(a(x, y), b(x, y), t)${last?.named ? `, not with "${last.named} ="` : ', not with a number'}`);
  if (last.level > 2) fail('the formula uses s outside a smear: s runs from -0.5 to 0.5 within smear(16, a(x + s * 0.1, y))');
  const looks = looksOf(last);
  if (looks > MOST) fail(`the formula is too much for every pixel: it looks at the pictures ${looks} times, ${MOST} is the most; let a smear take fewer`);
  return { tree: last, looks };
}

// How often pictures are looked at for one point. What changes within a smear is looked at anew for each step of each smear
// it is in, everything else once.
function looksOf(tree) {
  const once = new Set();
  const count = (node, within, times) => {
    const done = node.level > 2 ? within : once;
    if (done.has(node)) return 0;
    done.add(node);
    const own = node.op === 'a' || node.op === 'b' ? (node.level > 2 ? times : 1) : 0;
    const [set, many] = node.op === 'smear' ? [new Set(), node.value] : [within, times];
    return node.args.reduce((n, a) => n + count(a, set, many), own);
  };
  return count(tree, once, 1);
}

// ---- drawing

// A picture at a place between its points. Outside it goes on as in a mirror. This and what follows runs for every point:
// nothing in it may make a list or an object.
function tap(P, off, w, h, u, v) {
  if (!(u > -1e6 && u < 1e6 && v > -1e6 && v < 1e6)) return 0;
  if (u < 0 || u > 1) { u -= 2 * Math.floor(u / 2); if (u > 1) u = 2 - u; }
  if (v < 0 || v > 1) { v -= 2 * Math.floor(v / 2); if (v > 1) v = 2 - v; }
  let px = u * w - 0.5;
  let py = v * h - 0.5;
  if (px < 0) px = 0; else if (px > w - 1) px = w - 1;
  if (py < 0) py = 0; else if (py > h - 1) py = h - 1;
  const x = px | 0;
  const y = py | 0;
  const at = (off + y * w + x) | 0;
  const under = y < h - 1 ? (at + w) | 0 : at;
  const right = x < w - 1 ? 1 : 0;
  const fx = px - x;
  const one = P[at];
  const two = P[under];
  const top = one + (P[at + right] - one) * fx;
  return top + (two + (P[under + right] - two) * fx - top) * (py - y);
}
// The point that is nearest. Within a smear many of them make one, so nobody sees that they were not taken between points.
function near(P, off, w, h, u, v) {
  if (!(u >= 0 && u < 1)) { if (!(u > -1e6 && u < 1e6)) return 0; u -= 2 * Math.floor(u / 2); if (u > 1) u = 2 - u; if (u === 1) u = 0.99999; }
  if (!(v >= 0 && v < 1)) { if (!(v > -1e6 && v < 1e6)) return 0; v -= 2 * Math.floor(v / 2); if (v > 1) v = 2 - v; if (v === 1) v = 0.99999; }
  return P[(off + Math.imul((v * h) | 0, w) + ((u * w) | 0)) | 0];
}
// The same chance for the same two whole numbers, on every computer.
function chance(i, j) {
  let n = (Math.imul(Math.floor(i) | 0, 374761393) + Math.imul(Math.floor(j) | 0, 668265263)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
function noise(x, y) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  let u = x - i;
  let v = y - j;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  const top = chance(i, j) + (chance(i + 1, j) - chance(i, j)) * u;
  return top + (chance(i, j + 1) + (chance(i + 1, j + 1) - chance(i, j + 1)) * u - top) * v;
}

// Red, green and blue out of light and colour as a video has them, and back.
const RGB = { r: (Y, U, V) => `(${Y}/219+${V}*${1.5748 / 224})`, g: (Y, U, V) => `(${Y}/219-${U}*${0.187324 / 224}-${V}*${0.468124 / 224})`, b: (Y, U) => `(${Y}/219+${U}*${1.8556 / 224})` };
const LIGHT = (r, g, b) => `(0.2126*${r}+0.7152*${g}+0.0722*${b})`;
const BACK = { Y: (r, g, b) => `219*${LIGHT(r, g, b)}`, U: (r, g, b) => `${224 / 1.8556}*(${b}-${LIGHT(r, g, b)})`, V: (r, g, b) => `${224 / 1.5748}*(${r}-${LIGHT(r, g, b)})` };

// What has to be known for one part of a colour ('Y', 'U', 'V', or '' for a number): [node, part, which of the args].
function wants({ op, args }, part) {
  if (op === 'grey' && part !== 'Y') return [];
  if (op === 'split') return args.flatMap((a, k) => [[a, 'Y', k], ...(k > 0 ? [[a, 'U', k]] : []), ...(k < 2 ? [[a, 'V', k]] : [])]);
  return args.map((a, k) => [a, a.colour ? (op === 'bright' ? 'Y' : part) : '', k]);
}
// Mostly only one side of these is seen; the other is not worked out then.
const isSide = ({ op, args }, k) => (op === '?' ? k > 0 : op === 'mix' && k < 2 && args[0].colour && args[0].sees && args[1].sees);
const keyOf = (node, part) => `${node.id}${part}`;
// Where each thing is worked out: once, in front of all that need it. What only one side needs stays in that side. Without
// this a formula in many steps would be written out again and again, twice as long with every step.
function homesOf(tree, parts) {
  const homes = new Map(); // key: { up, deep }
  const all = new Map();
  const gather = (node, part) => { if (all.has(keyOf(node, part))) return; all.set(keyOf(node, part), [node, part]); for (const [a, p] of wants(node, part)) gather(a, p); };
  for (const part of parts) { gather(tree, part); homes.set(keyOf(tree, part), OUTSIDE); }
  // Whoever needs a thing has a larger id, so its place is known before.
  for (const [node, part] of [...all.values()].sort(([x], [y]) => y.id - x.id)) {
    const here = homes.get(keyOf(node, part));
    const sides = new Map();
    for (const [a, p, k] of wants(node, part)) {
      if (!sides.has(k)) sides.set(k, isSide(node, k) || node.op === 'smear' ? { up: here, deep: here.deep + 1 } : here);
      let [one, other] = [sides.get(k), homes.get(keyOf(a, p)) ?? sides.get(k)];
      while (one !== other) if (one.deep >= other.deep) one = one.up; else other = other.up;
      homes.set(keyOf(a, p), one);
    }
  }
  return homes;
}
const OUTSIDE = { up: null, deep: 0 };

// Writes what works out some parts of the colour of every point of one row. Whatever does not change from point to point is
// worked out only once. It is a function for a row, not for the picture: one that is called often is made fast by node, one
// that runs long is stopped and begun anew again and again.
function rowOf(tree, parts, { wide, high, put, smears }) {
  let count = 0;
  const homes = homesOf(tree, parts);
  const block = (level, parent, deep = 0) => ({ level, parent, deep, lines: [], memo: new Map() });
  const frame = block(0, null);
  const row = block(1, frame);
  const point = block(2, row);

  const word = (node, part, now) => {
    if (node.op === 'number') return node.value < 0 ? `(${node.value})` : String(node.value);
    if (node.op === 'given') return node.value === 'pi' ? String(Math.PI) : node.value;
    let where = now;
    const key = keyOf(node, part);
    // Out of the sides that are not its own, but never out of a smear if it changes within.
    while (where.deep > homes.get(key).deep && !(where.level > 2 && where.parent.level < 3 && node.level > 2)) where = where.parent;
    while (where.level > node.level) where = where.parent;
    for (let b = where; b; b = b.parent) if (b.memo.has(key)) return b.memo.get(key);
    const name = `v${count++}`;
    const code = write(node, part, where, name);
    if (code !== null) where.lines.push(`const ${name}=${code};`);
    where.memo.set(key, name);
    return name;
  };
  const write = (node, part, now, name) => {
    const { op, args, colour } = node;
    const get = (k, p = args[k].colour ? part : '') => word(args[k], p, now);
    switch (op) {
      case '+': case '-': return `${get(0)}${op}${get(1)}`;
      case '*': case '/': return `${get(0)}${op}${get(1)}`;
      case '%': return `(${get(0)}-${get(1)}*Math.floor(${get(0)}/${get(1)}))`;
      case '<': case '>': case '<=': case '>=': return `(${get(0)}${op}${get(1)}?1:0)`;
      case '==': case '!=': return `(${get(0)}${op}=${get(1)}?1:0)`;
      case '&&': case '||': return `(${get(0)}!==0${op}${get(1)}!==0?1:0)`;
      case 'min': case 'max': return `Math.${op}(${args.map((_, k) => get(k)).join(',')})`;
      case 'smooth': { const v = `${name}_`; now.lines.push(`const ${v}=Math.min(1,Math.max(0,${get(0)}));`); return `${v}*${v}*(3-2*${v})`; }
      case 'mix': {
        if (!isSide(node, 0)) return `${get(0)}+(${get(1)}-${get(0)})*${get(2)}`;
        // For most of the way and in most places only one of the two is seen.
        const much = get(2);
        const sides = [1, 0].map((unseen, k) => { const b = block(now.level, now, now.deep + 1); const v = word(args[k], part, b); return `if(${much}!==${unseen}){${b.lines.join('')}${name}${'ab'[k]}=${v};}`; });
        now.lines.push(`let ${name}a=0,${name}b=0;${sides.join('')}`);
        return `${name}a+(${name}b-${name}a)*${much}`;
      }
      case 'light': return `${get(0)}*${get(1, '')}`;
      case 'a': case 'b': return `${node.level > 2 ? 'near' : 'tap'}(P,${part}${op},${part === 'Y' ? 'w,h' : 'cw,ch'},${get(0)},${get(1)})-${part === 'Y' ? 16 : 128}`;
      case 'rgb': return BACK[part](get(0), get(1), get(2));
      case 'grey': return part === 'Y' ? get(0, 'Y') : '0';
      case 'bright': return `${word(args[0], 'Y', now)}/219`;
      case 'split': return BACK[part](...['r', 'g', 'b'].map((c, k) => { const v = `${name}${c}`; now.lines.push(`const ${v}=${RGB[c](get(k, 'Y'), c === 'r' ? '' : get(k, 'U'), c === 'b' ? '' : get(k, 'V'))};`); return v; }));
      case '?': {
        const [yes, no] = [1, 2].map((k) => { const b = block(now.level, now, now.deep + 1); const v = word(args[k], colour ? part : '', b); return `{${b.lines.join('')}${name}=${v};}`; });
        const when = get(0);
        now.lines.push(`let ${name};if(${when}!==0)${yes}else${no}`);
        return null;
      }
      case 'smear': {
        const inner = block(3, now, now.deep + 1);
        const v = word(args[0], colour ? part : '', inner);
        const many = smears(node.value);
        now.lines.push(`let ${name}=0;for(let k=0;k<${many};k++){const s=(k+grain)/${many}-0.5;${inner.lines.join('')}${name}+=${v};}${name}/=${many};`);
        return null;
      }
      default: return NUMBERS[op][1](...args.map((_, k) => get(k)));
    }
  };
  const last = parts.map((part) => put(part, word(tree, part, point)));
  return `(P,D,t,turn,j)=>{${frame.lines.join('')}const y=(j+0.5)/${high};${row.lines.join('')}for(let i=0;i<${wide};i++){const x=(i+0.5)/${wide};const grain=chance(i+turn,j);${point.lines.join('')}${last.join('')}}}`;
}

// The function that draws rows from up to to (even numbers) of a picture of w to h: (pair, out, t, from, to). pair holds the
// two pictures one under the other (yuv420p), out is the one that is made.
export function painter({ tree }, w, h) {
  const clip = (at, from) => (part, v) => `{const c=${v}+${from}.5;D[${at[part]}]=c>0?c<255?c:255:0;}`;
  const [cw, ch] = [w / 2, h / 2];
  const smears = (many) => smeared(many, w, h);
  const luma = rowOf(tree, ['Y'], { smears, wide: 'w', high: 'h', put: clip({ Y: 'j*w+i' }, 16) });
  const chroma = rowOf(tree, ['U', 'V'], { smears, wide: 'cw', high: 'ch', put: clip({ U: 'Du+j*cw+i', V: 'Dv+j*cw+i' }, 128) });
  const where = { w, h, cw, ch, Ya: 0, Yb: w * h, Ua: 2 * w * h, Ub: 2 * w * h + cw * ch, Va: 2 * w * h + 2 * cw * ch, Vb: 2 * w * h + 3 * cw * ch, Du: w * h, Dv: w * h + cw * ch };
  const code = `"use strict";const ${Object.entries(where).map(([k, v]) => `${k}=${v}`).join(',')},ratio=w/h;const luma=${luma};const chroma=${chroma};return(P,D,t,from,to)=>{const turn=Math.floor(t*9973);for(let j=from;j<to;j++)luma(P,D,t,turn,j);for(let j=from>>1;j<to>>1;j++)chroma(P,D,t,turn,j);};`;
  return new Function('tap', 'near', 'chance', 'noise', code)(tap, near, chance, noise);
}

// ---- whether it fits between two clips

// Two pictures with something everywhere, small ones.
const [TW, TH] = [48, 28];
let tries = null;
function trial() {
  if (tries) return tries;
  const [q, all] = [(TW * TH) / 4, Buffer.alloc(TW * TH * 3)];
  for (let i = 0; i < 2 * TW * TH; i++) all[i] = 40 + 170 * noise((i % TW) / 3 + (i < TW * TH ? 0 : 90), Math.floor(i / TW) / 3);
  for (let i = 0; i < 4 * q; i++) all[2 * TW * TH + i] = 80 + 96 * noise((i % (TW / 2)) / 3 + 40 * Math.floor(i / q), Math.floor(i / (TW / 2)) / 3);
  tries = all;
  return all;
}
// How many percent of the frame are not as in the first (0) or the second (1) picture, at a moment t.
function trier(formula) {
  const pair = trial();
  const draw = painter(formula, TW, TH);
  const out = Buffer.alloc((TW * TH * 3) / 2);
  return (t, k) => {
    draw(pair, out, t, 0, TH);
    let far = 0;
    for (let i = 0; i < TW * TH; i++) if (Math.abs(out[i] - pair[i + k * TW * TH]) > 12) far++;
    return Math.round((100 * far) / (TW * TH));
  };
}
// The clips before and behind show the pictures as they are: what does not begin and end there jumps.
export function checkEnds(formula) {
  const unlike = trier(formula);
  for (const t of [0, 1]) {
    const part = unlike(t, t);
    if (part > 3) fail(`at t = ${t} a transition must show ${t ? 'b(x, y)' : 'a(x, y)'} as it is, or the video jumps there; with this formula ${part}% of the frame is something else`);
  }
}
// What is wrong with the time a transition takes for what it does, or null: long before the end all of it is over, or
// nothing is seen of it for a long while.
export function lingers(formula) {
  const unlike = trier(formula);
  const STEPS = 25;
  const [moments, percent] = [Array.from({ length: STEPS + 1 }, (_, k) => k / STEPS), (t) => `${Math.round(100 * t)}%`];
  const over = moments.findLast((t) => unlike(t, 1) > 3) ?? 0;
  if (over < 0.6) return `it is over after ${percent(over)} of its time; let t run slower in it, or it looks like a cut that comes too early`;
  const begun = moments.find((t) => unlike(t, 0) > 3) ?? 1;
  return begun > 0.35 ? `nothing is seen of it before ${percent(begun)} of its time; let it begin earlier` : null;
}
