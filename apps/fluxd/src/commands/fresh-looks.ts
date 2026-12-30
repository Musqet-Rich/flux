import { lookBeforeFresh, type LookedAt } from '../session/look-before-fresh.ts';
import { sessionLog } from '../session/session-log.ts';
import type { SessionParts } from '../session/session-parts.ts';

export interface FreshLooks {
  // What was found for this command, if the look is over. Else one is begun, or goes on.
  readonly of: (command: string, session: string) => LookedAt | undefined;
}

// What was found counts for so long. It is used at once, unless that could not be written, as with a full
// disk: then not every try asks GitHub again.
const holds = 60_000;

// The looks for the orders that clear a context. Only in memory: until one is judged nothing is done, so
// after a crash all is looked at anew. `again`: one is over, and its command can be judged. It never throws.
export const freshLooks = (
  parts: Pick<SessionParts, 'box' | 'log' | 'now' | 'repos' | 'github'>,
  again: () => void,
): FreshLooks => {
  const looks = new Map<string, { at: number; found?: LookedAt }>();
  const look = async (command: string, session: string): Promise<void> => {
    looks.set(command, { at: parts.now() });
    const found = await lookBeforeFresh.look(parts, sessionLog(parts, session));
    looks.set(command, { at: parts.now(), found });
    again();
  };
  // Of commands that are done, too.
  const dropOld = (): void => {
    for (const [command, { at, found }] of looks) {
      if (found && Math.abs(parts.now() - at) >= holds) looks.delete(command);
    }
  };
  return {
    of: (command, session) => {
      dropOld();
      const known = looks.get(command);
      const isUnderWay = known !== undefined && !known.found;
      const isRight = known?.found && lookBeforeFresh.isOf(known.found, sessionLog(parts, session));
      if (!isUnderWay && isRight !== true) void look(command, session);
      return isRight === true ? known?.found : undefined;
    },
  };
};
