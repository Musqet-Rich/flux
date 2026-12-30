import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Box } from '../src/agent/claude/box.ts';

// Where the stand-in for the installed program is.
export const fakeProgram = fileURLToPath(new URL('fake-claude.ts', import.meta.url));

// A folder that comes before the rest of a PATH, so that no test ever starts an agent of whoever runs it.
export const noAgents = fileURLToPath(new URL('no-agents', import.meta.url));

// A made-up box whose managed settings are looked for in this folder, never in the real places.
export const boxOf = (folder = '/nowhere'): Box => ({
  key: Buffer.from('a made-up key'),
  managed: {
    folders: [folder],
    preferences: [join(folder, 'claudecode.plist')],
    plutil: join(folder, 'plutil'),
    withinMs: 10_000,
  },
});
