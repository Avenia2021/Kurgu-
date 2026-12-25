// Where kurgu keeps what belongs to no project. Settings go where Windows keeps them, everything that can be made or fetched
// again beside its other caches.
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export function places(env = process.env) {
  if (env.KURGU_HOME) return { home: join(resolve(env.KURGU_HOME), 'settings'), own: join(resolve(env.KURGU_HOME), 'own') };
  return { home: join(env.APPDATA ?? join(homedir(), '.config'), 'Kurgu'), own: join(env.LOCALAPPDATA ?? join(homedir(), '.cache'), 'Kurgu') };
}
