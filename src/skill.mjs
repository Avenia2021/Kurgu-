// Copies the instructions for agents to where Claude Code and Antigravity look for them.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { writeAtomic } from './project.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const SOURCE = join(ROOT, 'skill', 'kurgu', 'SKILL.md');

export const places = () => ({
  claude: join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'skills', 'kurgu', 'SKILL.md'),
  antigravity: join(homedir(), '.gemini', 'config', 'skills', 'kurgu', 'SKILL.md'),
});

const instructions = () => readFileSync(SOURCE, 'utf8').replaceAll('<this repository>/bin/kurgu.mjs', join(ROOT, 'bin', 'kurgu.mjs'));

// "missing", "old" when it differs from what this version would write, or "current".
export function state(agent) {
  const file = places()[agent];
  if (!existsSync(file)) return 'missing';
  return readFileSync(file, 'utf8') === instructions() ? 'current' : 'old';
}

export function install(agents) {
  return agents.map((agent) => {
    const file = places()[agent];
    writeAtomic(file, instructions());
    return file;
  });
}
