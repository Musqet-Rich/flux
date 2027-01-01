import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { thrownAwayMac } from '../beside/thrown-away-mac.ts';

// Every message that a scripted agent has read on this Mac.
export const readOnMac = (): string[] => {
  thrownAwayMac();
  const folder = join(homedir(), '.claude/projects/made-up');
  return readdirSync(folder)
    .filter((name) => name.endsWith('.jsonl'))
    .flatMap((name) => readFileSync(join(folder, name), 'utf8').split('\n').filter(Boolean))
    .map((row) => JSON.stringify((JSON.parse(row) as { message: unknown }).message));
};
