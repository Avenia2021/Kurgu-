import { readFileSync } from 'node:fs';

// The last thing a log says, on one line.
export function tail(file) {
  try {
    const lines = readFileSync(file, 'utf8').trim().split(/\r?\n/).filter((l) => l.trim() && !/^\s+at |^Node\.js v/.test(l));
    return (lines.at(-1) ?? '').trim().slice(0, 300);
  } catch { return ''; }
}
