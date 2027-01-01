import type { Draft } from '../log/log-store.ts';
import { DiskFullError } from '../log/disk-full-error.ts';
import { EntryRefusedError } from '../log/entry-refused-error.ts';
import { writeEntries } from '../session/write-entries.ts';
import type { CommandEntry } from './command-entry.ts';
import { doCommand } from './do-command.ts';
import type { CommandParts } from './may-do.ts';
import { mayDo } from './may-do.ts';
import type { Outcome } from './outcome.ts';
import { freshLooks } from './fresh-looks.ts';
import type { SessionRunners } from './session-runners.ts';

const withResult = (id: string, outcome: Exclude<Outcome, { isLooking: true }>): Draft[] => {
  const kind = 'command.result';
  if ('refused' in outcome) {
    return [{ kind, body: { id, state: 'refused', code: outcome.refused } }];
  }
  const { entries, answer, after } = outcome;
  return [
    ...entries,
    { kind, body: { id, state: after ? 'started' : 'done', code: null, answer } },
  ];
};

// What is to come of it once it is written.
type Next = Pick<Extract<Outcome, { entries: unknown }>, 'session' | 'isFreed'>;

// Gives back the session whose next step may be due now, if any.
const act = (
  parts: CommandParts,
  command: CommandEntry,
  its: Parameters<typeof doCommand>[2],
): Next => {
  const verdict = mayDo(parts, command);
  if (verdict === 'leave') return {};
  const { id } = command.body;
  const outcome = verdict === 'yes' ? doCommand(parts, command, its) : { refused: verdict };
  if ('isLooking' in outcome) return {};
  try {
    writeEntries(parts, withResult(id, outcome));
    if ('refused' in outcome) return {};
    outcome.after?.();
    return outcome;
  } catch (error) {
    // Such as a message that just fits in a command, and not beside what else its entry holds.
    if (!(error instanceof EntryRefusedError)) throw error;
    const refused = error.refusal === 'too_long' ? 'too_big' : 'not_possible';
    writeEntries(parts, withResult(id, { refused }));
    return {};
  }
};

const isCancel = ({ body }: CommandEntry): boolean => body.name === 'cancel';

// Does every command that is for this box and has no result yet, each in one go with its result. `again`: one
// that had to look at something first can be done now.
export const actOnCommands = (
  parts: CommandParts,
  runners: Pick<SessionRunners, 'of' | 'made' | 'poke' | 'goOn'>,
  again: () => void,
): (() => void) => {
  const looks = freshLooks(parts, again);
  return () => {
    const open = parts.log.openCommands();
    // A cancel goes first, so one that came together with what it withdraws is in time.
    const inOrder = open.toSorted((a, b) => Number(isCancel(b)) - Number(isCancel(a)));
    for (const command of inOrder) {
      try {
        const { session, isFreed } = act(parts, command, { open, runners, looks });
        if (session === undefined) continue;
        if (isFreed) runners.goOn(session);
        else runners.poke(session);
      } catch (error) {
        // With a full disk the others would fail as well. Anything else is about this one, and must
        // not keep the box from the commands behind it. It has no result, so it is tried again.
        if (error instanceof DiskFullError) throw error;
        parts.trouble(error);
      }
    }
  };
};
