import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';

export interface CheckFolder {
  readonly path: string;
  // Never rejects. One that stays harms nothing.
  readonly remove: () => Promise<void>;
}

// An empty folder for one check of an agent.
export const checkFolder = async (
  inside: string,
  log: (text: string) => void,
): Promise<CheckFolder> => {
  const path = await mkdtemp(join(inside, 'check-'));
  return {
    path,
    remove: async () => {
      try {
        await rm(path, { recursive: true, force: true });
      } catch {
        log('the folder of a check could not be removed');
      }
    },
  };
};
