import { renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { manual } from './manual.ts';

// The manual on disk (ADR 0063 § 10): the daemon writes its bundled Markdown (manual.ts) to
// `<data dir>/manual.md` at each start, so every session's role card (chain-floor/role-card.ts)
// can name a path that exists on an installed daemon and the agent reads it with its own file
// tool. It ships inside index.mjs rather than as a release file of its own, since an older daemon
// refuses a release with a fourth file (docs/releases.md § Adding a bundle file). Rewritten at
// every start, so the file always matches the running version. A failed write is logged, never
// fatal: the daemon runs without it, and the card's path is then stale or missing.

const path = (dataDir: string): string => join(dataDir, 'manual.md');

// Through a temporary file and a rename, so an agent reading it mid-write never sees half.
const write = (dataDir: string): void => {
  const target = path(dataDir);
  const temp = `${target}.${String(process.pid)}.tmp`;
  try {
    writeFileSync(temp, manual);
    renameSync(temp, target);
  } catch (error) {
    console.error(`flux daemon: manual not written to ${target}: ${String(error)}`);
  }
};

export const manualFile: { path: typeof path; write: typeof write } = { path, write };
