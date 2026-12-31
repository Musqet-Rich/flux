import type { BoxUpdate } from '@flux/protocol';
import { ids } from '@flux/protocol';

import { DiskFullError } from '../log/disk-full-error.ts';
import type { Draft, LogStore } from '../log/log-store.ts';
import { saidUpdate } from './said-update.ts';

export interface ToFinish {
  readonly store: Pick<LogStore, 'append' | 'values' | 'openCommands' | 'results' | 'watch'>;
  readonly box: string;
  // The one that runs here.
  readonly version: string;
  // Something is wrong with fluxd.
  readonly fault: (error: unknown) => void;
}

const underWay = new Set<BoxUpdate['state']>(['looking', 'loading', 'waiting', 'restarting']);

// The commands for it that were begun and have no other result yet.
const begun = ({ store, box }: ToFinish): string[] =>
  store
    .openCommands()
    .filter(({ body }) => body.name === 'box.update' && body.to === box)
    .map(({ body }) => body.id)
    .filter((id) => store.results(id).some(({ log }) => ids.boxOf(log) === box));

// Says how the update went that the last fluxd left under way. It was done if its version is the one that runs
// now, however far that fluxd came with saying so, and whoever put that version in force.
const finish = (its: ToFinish): void => {
  const { store, box, version } = its;
  const last = saidUpdate.last(store, box);
  if (last === undefined) return;
  const isDone = last.version === version;
  if (isDone && last.state !== 'updated') {
    const results = begun(its).map((id): Draft => ({
      kind: 'command.result',
      body: { id, state: 'done', code: null, answer: { version } },
    }));
    const body = { state: 'updated', version, sessions: null, until: null, why: null };
    store.append([{ kind: 'box.update', body }, ...results]);
  } else if (underWay.has(last.state)) {
    const why = `fluxd was ended during the update, and goes on with ${version}. Try again.`;
    saidUpdate.write(store, { state: 'failed', version: last.version, why });
  }
};

// To be called at the start, before the commands are looked at that were left. With a full disk it is done with
// the first write that works. Gives what ends that.
export const finishUpdate = (its: ToFinish): (() => void) => {
  let isOver = false;
  let isDone = false;
  const attempt = (): void => {
    if (isOver || isDone) return;
    try {
      finish(its);
      isDone = true;
    } catch (error) {
      if (error instanceof DiskFullError) return;
      isDone = true;
      its.fault(error);
    }
  };
  attempt();
  const unwatch = isDone
    ? (): void => {}
    : its.store.watch(() => {
        queueMicrotask(attempt);
      });
  return () => {
    isOver = true;
    unwatch();
  };
};
