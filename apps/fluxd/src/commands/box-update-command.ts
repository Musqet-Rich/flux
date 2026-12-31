import { type CommandArgs, ids } from '@flux/protocol';

import type { SessionParts } from '../session/session-parts.ts';
import { writeEntries } from '../session/write-entries.ts';
import type { BoxUpdates } from '../update/box-updates.ts';
import type { CommandEntry } from './command-entry.ts';
import type { Outcome } from './outcome.ts';

// Whoever asked for it saw what ran at that moment. The command itself waits a week for a box that sleeps, and
// then it waits for turns as any other.
const nowCounts = 10 * 60_000;

export type Updating = Pick<BoxUpdates, 'begin' | 'hurry' | 'underWay'>;

// Updates this box. The first result comes at once, and the other when it is over: with a restart right before
// that, so that nobody takes it for a command that was cut off. How it goes is in `box.update`.
export const boxUpdateCommand = (
  parts: Pick<SessionParts, 'log' | 'live' | 'trouble' | 'now'>,
  updates: Updating,
  { log, time, body: { id } }: CommandEntry,
  { look, now }: CommandArgs['box.update'],
): Outcome => {
  const age = parts.now() - parts.log.toOurs(ids.boxOf(log), time);
  const isNow = now === true && age <= nowCounts;
  const { underWay } = updates;
  if (underWay) {
    if (!isNow || look === true || !updates.hurry()) return { refused: 'under_way' };
    return { entries: [], answer: underWay };
  }
  const run = async (): Promise<void> => {
    const last = await updates.begin({ look: look === true, now: isNow });
    const { state, version = null } = last ?? { state: 'failed' };
    const result =
      state === 'failed'
        ? { id, state, code: 'not_updated' }
        : { id, state: 'done', code: null, answer: { version } };
    try {
      writeEntries(parts, [{ kind: 'command.result', body: result }]);
    } catch (error) {
      // The next start says what came of it.
      parts.trouble(error);
    }
  };
  return { entries: [], after: () => void run() };
};
