import assert from 'node:assert/strict';
import { readdir, watch } from 'node:fs/promises';
import { join } from 'node:path';

import type { World } from '../begin.ts';
import { steps } from '../steps.ts';

const weekLater = `--import=${new URL('week-later.ts', import.meta.url).href}`;

// Until this file is gone. Fails if it is still there after a while.
const isGone = async (folder: string, name: string): Promise<void> => {
  const over = new AbortController();
  const signal = AbortSignal.any([over.signal, AbortSignal.timeout(40_000)]);
  const changes = watch(folder, { signal })[Symbol.asyncIterator]();
  const look = async (): Promise<void> => {
    // Asked for ahead of the look, or it could go in between.
    const change = changes.next();
    if ((await readdir(folder)).includes(name)) {
      await change;
      await look();
      return;
    }
    over.abort();
    await Promise.allSettled([change]);
  };
  await look();
};

// Deletes the session that began with this message, and lets the week pass after which V3 erases it
// from the box: also what the agent has kept of it.
export const deleteForGood = async (
  { page, box, restart }: World,
  title: string,
): Promise<void> => {
  const begun = (await box.read()).find(({ text }) => text === title);
  assert.ok(begun, `the agent has kept nothing of "${title}"`);
  await steps.remove(page, title);
  box.env['NODE_OPTIONS'] = `${box.env['NODE_OPTIONS'] ?? ''} ${weekLater}`;
  await restart();
  await isGone(join(box.env['HOME'] ?? '', '.claude/projects/made-up'), `${begun.session}.jsonl`);
};
