import { realpathSync } from 'node:fs';

import type { OwnService } from '../service/own-service.ts';
import { LeftoversError } from '../session/leftovers-error.ts';
import { processTable } from '../session/process-table.ts';
import { StartError } from '../start-error.ts';
import { runsBeside } from './runs-beside.ts';
import { visible } from './visible.ts';

// Else the program would be gone under a fluxd that runs. What it is can only be told by its command.
export const refuseBeside = async (
  versions: string,
  service: OwnService | undefined,
): Promise<void> => {
  let found: number[];
  try {
    found = await runsBeside(realpathSync.native(versions), service?.state?.pid);
  } catch (error) {
    if (!(error instanceof LeftoversError)) throw error;
    throw new StartError('Which programs run could not be found out. Nothing was changed.');
  }
  if (found.length === 0) return;
  const named = await Promise.all(
    found.map(async (pid) => {
      const program = await processTable.programOf(pid);
      return `process ${String(pid)}${program === undefined ? '' : ` (${visible(program)})`}`;
    }),
  );
  const [what, it] = found.length === 1 ? ['a program uses', 'it'] : ['programs use', 'them'];
  throw new StartError(
    `${what} the folder of this fluxd outside of its service: ${named.join(' and ')}. Nothing was changed. End ${it} first, and then type the same again.`,
  );
};
