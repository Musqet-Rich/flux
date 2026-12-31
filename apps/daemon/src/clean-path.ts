import { delimiter, isAbsolute } from 'node:path';

// PATH as the daemon and all it starts (git, gh, the agents, a typed command) use it. Only absolute
// parts are kept, in their order, so what runs does not depend on the folder it runs in. index.ts
// calls this once, on the daemon's own environment, before anything reads it.

// What a system without PATH searches.
const fallback = ['/usr/bin', '/bin'].join(delimiter);

export const cleanPath = (env: NodeJS.ProcessEnv): void => {
  const path = env['PATH'];
  // Unset, a program is looked for in the system's own folders.
  if (path === undefined) return;
  const kept = path.split(delimiter).filter((part) => isAbsolute(part));
  env['PATH'] = kept.length === 0 ? fallback : kept.join(delimiter);
};
