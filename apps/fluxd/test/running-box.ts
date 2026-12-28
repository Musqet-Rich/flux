import { onTestFinished } from 'vitest';

import type { Agent } from '../src/agent/agent.ts';
import { type BoxOptions, type RunningBox, startBox } from './start-box.ts';
import { tempFolder } from './temp-folder.ts';

// One box for one test, in a temp folder, or in that of a box that ran before.
export const runningBox = async (
  agent: Agent,
  { in: given, ...options }: BoxOptions & { readonly in?: string } = {},
): Promise<RunningBox> => {
  const box = startBox(agent, given ?? (await tempFolder()), options);
  onTestFinished(async () => {
    await box.sessions.close();
    box.store.close();
  });
  return box;
};
