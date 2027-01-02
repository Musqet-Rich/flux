import type { Agent } from '../src/agent/agent.ts';
import { type AwakeClock, awakeClock } from '../src/away/awake-clock.ts';
import type { LogStore } from '../src/log/log-store.ts';
import type { UpdateHere } from '../src/update/box-updates.ts';
import { type OpenUpdates, openUpdates } from '../src/update/open-updates.ts';
import type { WentBack } from '../src/update/went-back.ts';
import { BOX } from './box-log.ts';
import { found, notPlaced } from './hand-update.ts';
import type { BoxOptions } from './start-box.ts';
import { twoAgents } from './two-agents.ts';

interface InForce {
  readonly version: string;
  // If the operator went back to it.
  readonly went: WentBack | undefined;
  // The one that it took the place of, if one can go back to it.
  readonly before: string | undefined;
}

interface Living {
  readonly agent: Agent;
  readonly folder: string;
  readonly now: () => number;
  // What the processors of the computer have counted: they count on only while it is awake.
  readonly processors: () => number;
  readonly around: (store: LogStore) => LogStore;
}

interface Version {
  readonly awake: AwakeClock;
  // What its box is started with.
  readonly options: BoxOptions;
  // Once that was started.
  readonly opened: () => OpenUpdates & { readonly store: LogStore };
  // The time went on: an update that waits looks at it, as it does every second.
  readonly look: () => void;
  // Gives back what was wrong with its updates.
  readonly end: () => Promise<unknown[]>;
}

export interface TrialVersions {
  // What starts next.
  readonly inForce: () => InForce;
  // `fluxd update --back`. Gives back whether there was one to go back to.
  readonly goBack: (now: number) => boolean;
  // Whether the fluxd that runs is to end now, as its update is done.
  readonly isEnding: () => boolean;
  // The one in force, as it starts.
  readonly start: (living: Living) => Version;
}

// The same log, of which everybody who watches it can be told that time went on.
const toldOfTime = (store: LogStore): { store: LogStore; look: () => void } => {
  const all = new Set<() => void>();
  const watch: LogStore['watch'] = (heard) => {
    const unwatch = store.watch(heard);
    const look = (): void => {
      heard({} as Parameters<typeof heard>[0]);
    };
    all.add(look);
    return () => {
      all.delete(look);
      unwatch();
    };
  };
  const look = (): void => {
    for (const one of all) one();
  };
  return { store: { ...store, watch }, look };
};

const start = (
  { agent, folder, now, processors, around }: Living,
  { version, went }: InForce,
  here: UpdateHere,
): Version => {
  const awake = awakeClock(folder, now, processors, { version, commit: null }, went);
  const agents = twoAgents(agent);
  const faults: unknown[] = [];
  const fault = (error: unknown): void => void faults.push(error);
  let its: (OpenUpdates & ReturnType<typeof toldOfTime>) | undefined;
  const opened = (): NonNullable<typeof its> => {
    if (its === undefined) throw new TypeError('its box was not started');
    return its;
  };
  return {
    awake,
    opened,
    options: {
      now,
      awake,
      agents,
      isPaused: () => its?.updates.isPaused === true,
      cutsAt: () => its?.updates.cutsAt,
      isUpdated: awake.isUpdated,
      // Before the sessions run, as in `run-box.ts`.
      around: (written) => {
        const log = around(written);
        const told = toldOfTime(log);
        const parts = { self: BOX, store: told.store, now, agents, fault };
        its = { ...told, ...openUpdates(parts, { here, folder, version }), store: log };
        return log;
      },
    },
    look: () => {
      opened().look();
    },
    end: async () => {
      const ending = opened().end();
      opened().look();
      await ending;
      return faults;
    },
  };
};

// The versions of fluxd that a trial has, one newer than the other. All of them are this one, so what is tried
// is the way from one to the next, and not what another one would do with the data.
export const trialVersions = (): TrialVersions => {
  let inForce: InForce = { version: '3.0.0', went: undefined, before: undefined };
  let [newest, isEnding, lives] = [0, false, 0];
  const { release } = found;
  // What one that was killed still had to do is not done any more once the next one runs.
  const hereIn = (life: number): UpdateHere => ({
    isService: true,
    wentBack: () => inForce.went,
    find: () => {
      // After a way back the one that was left is still the newest.
      const version = inForce.went?.from ?? `3.0.${String(newest + 1)}`;
      const manifest = { ...release.manifest, version };
      return Promise.resolve({ ...found, release: { ...release, manifest } });
    },
    place: ({ manifest: { version } }) => {
      const placed: Awaited<ReturnType<UpdateHere['place']>> = {
        ok: true,
        placed: {
          version,
          switchTo: () => {
            if (life !== lives) return Promise.resolve(notPlaced('It was killed.'));
            if (inForce.went === undefined) newest += 1;
            inForce = { version, went: undefined, before: inForce.version };
            return Promise.resolve({ ok: true });
          },
          drop: () => {},
        },
      };
      return Promise.resolve(placed);
    },
    restart: () => {
      if (life === lives) isEnding = true;
    },
  });
  return {
    inForce: () => inForce,
    isEnding: () => isEnding,
    goBack: (now) => {
      const { version, before } = inForce;
      if (before === undefined) return false;
      inForce = { version: before, went: { from: version, since: now }, before: undefined };
      return true;
    },
    start: (living) => {
      isEnding = false;
      lives += 1;
      return start(living, inForce, hereIn(lives));
    },
  };
};
