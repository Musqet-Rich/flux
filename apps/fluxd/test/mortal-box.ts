import type { Agent } from '../src/agent/agent.ts';
import { DiskFullError } from '../src/log/disk-full-error.ts';
import { runningBox } from './running-box.ts';
import type { Box, RunningBox } from './start-box.ts';

export interface MortalBox {
  // The one that runs now.
  readonly box: () => RunningBox;
  readonly killAndStart: () => Promise<void>;
}

interface Life {
  readonly box: RunningBox;
  readonly kill: () => Promise<void>;
}

const minute = 60_000;

// A box whose fluxd can be killed. It then writes nothing more, whatever it still tries, and its
// agent goes with it. The next one starts in the same folder, and by then its clock is a minute on, so that
// each session has had its place in the row.
export const mortalBox = async (
  agent: Agent,
  around: (store: Box['store']) => Box['store'],
): Promise<MortalBox> => {
  let time = 1000;
  const live = async (folder?: string): Promise<Life> => {
    let isDead = false;
    const box = await runningBox(agent, {
      ...(folder !== undefined && { in: folder }),
      now: () => time,
      around: (store) => {
        const inner = around(store);
        return {
          ...inner,
          append: (drafts) => {
            if (isDead) throw new DiskFullError(new Error('killed'));
            return inner.append(drafts);
          },
        };
      },
    });
    const kill = async (): Promise<void> => {
      isDead = true;
      await box.sessions.close();
    };
    return { box, kill };
  };
  let last = await live();
  return {
    box: () => last.box,
    killAndStart: async () => {
      await last.kill();
      last = await live(last.box.folder);
      last.box.sessions.look();
      time += minute;
      last.box.sessions.retry();
    },
  };
};
