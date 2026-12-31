import { join } from 'node:path';

import type { LogStore } from '../src/log/log-store.ts';
import { differsFromFile } from '../src/log/test/differs-from-file.ts';
import { teamsIn } from '../src/team/teams-in.ts';

// The same as `differsFromFile`, of all the sessions and managers of the box whose log is in this folder.
export const differsInTeam = (store: LogStore, folder: string): string[] => {
  const sessions = store.values('session.created').flatMap(({ session }) => session ?? []);
  const { managers } = teamsIn(store);
  return differsFromFile(store, join(folder, 'log.db'), { managers, sessions });
};
