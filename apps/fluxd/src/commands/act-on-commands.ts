import type { Draft } from '../log/log-store.ts';
import { DiskFullError } from '../log/disk-full-error.ts';
import { EntryRefusedError } from '../log/entry-refused-error.ts';
import type { CommandEntry } from '../session/log-reads.ts';
import { writeEntries } from '../session/write-entries.ts';
import { doCommand } from './do-command.ts';
import type { CommandParts } from './may-do.ts';
import { mayDo } from './may-do.ts';
import type { Outcome } from './outcome.ts';

const withResult = (id: string, outcome: Outcome): Draft[] => {
  const kind = 'command.result';
  return 'refused' in outcome
    ? [{ kind, body: { id, state: 'refused', code: outcome.refused } }]
    : [
        ...outcome.entries,
        { kind, body: { id, state: 'done', code: null, answer: outcome.answer } },
      ];
};

// Gives back the session whose next step may be due now.
const act = (
  parts: CommandParts,
  command: CommandEntry,
  open: readonly CommandEntry[],
): string | undefined => {
  const verdict = mayDo(parts, command);
  if (verdict === 'leave') return undefined;
  const { id } = command.body;
  const outcome = verdict === 'yes' ? doCommand(parts, command.body, open) : { refused: verdict };
  try {
    writeEntries(parts, withResult(id, outcome));
    return 'refused' in outcome ? undefined : outcome.session;
  } catch (error) {
    // Such as a message that just fits in a command, and not beside what else its entry holds.
    if (!(error instanceof EntryRefusedError)) throw error;
    writeEntries(parts, withResult(id, { refused: 'not_possible' }));
    return undefined;
  }
};

const isCancel = ({ body }: CommandEntry): boolean => body.name === 'cancel';

// Does every command that is for this box and has no result yet, each in one go with its result.
// `due` is told the sessions whose next step may be due now.
export const actOnCommands = (parts: CommandParts, due: (session: string) => void): void => {
  const open = parts.reads.openCommands();
  // A cancel goes first, so one that came together with what it withdraws is in time.
  const inOrder = open.toSorted((a, b) => Number(isCancel(b)) - Number(isCancel(a)));
  for (const command of inOrder) {
    try {
      const session = act(parts, command, open);
      if (session !== undefined) due(session);
    } catch (error) {
      // With a full disk the others would fail as well. Anything else is about this one, and must
      // not keep the box from the commands behind it. It has no result, so it is tried again.
      if (error instanceof DiskFullError) throw error;
      parts.trouble(error);
    }
  }
};
