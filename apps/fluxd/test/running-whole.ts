import { onTestFinished } from 'vitest';

import type { Agent } from '../src/agent/agent.ts';
import type { LogStore } from '../src/log/log-store.ts';
import type { Github } from '../src/pull-requests/open-github.ts';
import { runBox } from '../src/run-box.ts';
import { besideLog } from './beside-log.ts';
import { hereWith } from './here-with.ts';
import type { SessionsWorld } from './sessions-world.ts';
import { tempFolder } from './temp-folder.ts';

export interface RunningWhole {
  // Starts it, or another one once that has ended. `around`: what is between the log and all that it
  // writes.
  readonly again: (around?: (store: LogStore) => LogStore) => void;
  readonly end: () => Promise<void>;
}

// All that a box does by itself, on this log.
export const runningWhole = async (
  { box, store }: SessionsWorld,
  agent: Agent,
  github: Github,
  clock: { readonly now: number },
): Promise<RunningWhole> => {
  const folder = await tempFolder();
  const now = (): number => clock.now;
  const running: (() => Promise<void>)[] = [];
  const end = async (): Promise<void> => {
    await Promise.all(running.splice(0).map((stop) => stop()));
  };
  onTestFinished(end);
  return {
    end,
    again: (around = (it) => it) => {
      const { end: stop } = runBox({
        self: box.id,
        store: around(store),
        members: box.members,
        ...hereWith(agent),
        reposFolder: folder,
        features: [],
        live: () => {},
        hasApp: () => false,
        ...besideLog(folder, now),
        github,
        now,
        warn: () => {},
        fault: () => {},
      });
      running.push(stop);
    },
  };
};
