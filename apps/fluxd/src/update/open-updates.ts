import { lastAwake } from '../away/last-awake.ts';
import type { LogStore } from '../log/log-store.ts';
import type { SessionParts } from '../session/session-parts.ts';
import { BoxUpdates, type UpdateHere } from './box-updates.ts';
import { finishUpdate } from './finish-update.ts';
import { whatRuns } from './what-runs.ts';

export interface UpdatesOptions {
  readonly here: UpdateHere;
  // The data folder.
  readonly folder: string;
  // Of this fluxd.
  readonly version: string;
}

interface Parts extends Pick<SessionParts, 'now' | 'agents'> {
  // This box.
  readonly self: string;
  readonly store: LogStore;
  // Something is wrong with fluxd.
  readonly fault: (error: unknown) => void;
}

export interface OpenUpdates {
  readonly updates: BoxUpdates;
  // To be called before the log is closed.
  readonly end: () => Promise<void>;
}

// Says how the last update went, and takes the next one. To be called before the sessions run.
export const openUpdates = (
  { self: box, store, now, agents, fault }: Parts,
  { here, folder, version }: UpdatesOptions,
): OpenUpdates => {
  const endFinishing = finishUpdate({
    store,
    box,
    version,
    went: here.wentBack(),
    fault,
  });
  const updates = new BoxUpdates({
    ...here,
    box,
    store,
    mark: lastAwake(folder),
    runs: () => whatRuns({ box, log: store, now, agents }),
    now,
    fault,
  });
  return {
    updates,
    end: () => {
      endFinishing();
      return updates.close();
    },
  };
};
