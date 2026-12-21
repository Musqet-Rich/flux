import { renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { version } from '../version.ts';
import { manual } from './manual.ts';
import { whatsNew } from './whats-new.ts';
import { whatsNewNotes } from './whats-new-notes.ts';

// The manual on disk (ADR 0063 § 10): the daemon writes its bundled Markdown (manual.ts) to
// `<data dir>/manual.md` at each start, so every session's role card (chain-floor/role-card.ts)
// can name a path that exists on an installed daemon and the agent reads it with its own file
// tool. It ships inside index.mjs rather than as a release file of its own, since an older daemon
// refuses a release with a fourth file (docs/releases.md § Adding a bundle file). Rewritten at
// every start, so the file always matches the running version. A failed write is logged, never
// fatal: the daemon runs without it, and the card's path is then stale or missing.
// It ends with the running version's "What's new" (ADR 0051), the topic `flux help` shows, so an
// agent with no shell, told after an update that there is more, can read it here.

const path = (dataDir: string): string => join(dataDir, 'manual.md');

const text = (): string => {
  const news = whatsNewNotes.topic(version, whatsNew);
  return `${manual}\n## ${news.title}\n\n${news.body}\n`;
};

// Through a temporary file and a rename, so an agent reading it mid-write never sees half.
const write = (dataDir: string): void => {
  const target = path(dataDir);
  const temp = `${target}.${String(process.pid)}.tmp`;
  try {
    writeFileSync(temp, text());
    renameSync(temp, target);
  } catch (error) {
    console.error(`flux daemon: manual not written to ${target}: ${String(error)}`);
  }
};

export const manualFile: { path: typeof path; text: typeof text; write: typeof write } = {
  path,
  text,
  write,
};
