import type { AwakeClock } from '../away/awake-clock.ts';
import { finishRemovals } from '../session/finish-removals.ts';
import { settingOf } from '../session/setting-of.ts';
import { writeEntries } from '../session/write-entries.ts';
import { interruptedCommands } from './interrupted-commands.ts';
import type { CommandParts } from './may-do.ts';
import type { SessionRunners } from './session-runners.ts';

// What comes first of all, after a start and after a wake.
export const beginning = (
  parts: CommandParts,
  runners: SessionRunners,
  awake: Pick<AwakeClock, 'asks'> | undefined,
): { begin: () => void; woke: () => void; isDone: () => boolean } => {
  let isBegun = false;
  let isUp = false;
  return {
    // Boxes do not connect to each other yet, so there is no wait before it (1-log, 3.2).
    begin: () => {
      if (isUp) return;
      if (!isBegun) {
        // What the last fluxd of this box left behind.
        const left = interruptedCommands(parts);
        if (left.length > 0) writeEntries(parts, left);
        // Before any session runs, as one whose folder is not in its place would get a new one. Never
        // after a wake, when a removal may be under way.
        finishRemovals(parts);
        isBegun = true;
      }
      const away = awake?.asks(settingOf(parts.log, { sort: 'away' }));
      isUp = true;
      runners.takeUp(away);
    },
    woke: () => {
      isUp = false;
    },
    isDone: () => isUp,
  };
};
