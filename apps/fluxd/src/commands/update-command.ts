import type {
  Command,
  CommandArgs,
  InboxPlace,
  RefusedCode,
  SessionMark,
  SessionRow,
} from '@flux/protocol';

import type { Draft } from '../log/log-store.ts';
import type { SessionParts } from '../session/session-parts.ts';
import type { SessionRunner } from '../session/session-runner.ts';
import { team } from '../team/team.ts';
import { whyNoPlace } from '../team/why-no-place.ts';
import { whyNotClosed } from '../team/why-not-closed.ts';
import { closeSession } from './close-session.ts';
import type { Outcome } from './outcome.ts';

const asSession = 'session:';

const whyNot = (
  { log }: SessionParts,
  row: SessionRow,
  closed: boolean | undefined,
  runner: SessionRunner | undefined,
): RefusedCode | undefined => {
  if (closed === undefined) return undefined;
  if (!closed) return whyNoPlace(log, row);
  // Something of the last turn may still have to be put right, which no entry says.
  return whyNotClosed(log, row) ?? (runner?.isResting() === false ? 'in_turn' : undefined);
};

// What a manager changes of a session in its team (6-director, 3.4): all of it or nothing, in one go. One that
// is closed already, or open, stays as it is.
export const updateCommand = (
  parts: SessionParts,
  { id, to, by }: Pick<Command, 'id' | 'to' | 'by'>,
  { title, closed: wanted }: CommandArgs['session.update'],
  runnerOf: () => SessionRunner | undefined,
): Outcome => {
  const { log, now } = parts;
  // An app has another way, by which it hears if somebody else was first.
  if (!by.startsWith(asSession)) return { refused: 'not_allowed' };
  const row = team.row(log, to);
  if (!row) return { refused: 'not_possible' };
  const closed = (wanted ?? undefined) === !team.isOpen(row) ? undefined : (wanted ?? undefined);
  const runner = closed === true ? runnerOf() : undefined;
  const isNamed = typeof title === 'string' && team.isOperatorNamed(log, to);
  const refused = isNamed ? 'operator_named' : whyNot(parts, row, closed, runner);
  if (refused !== undefined) return { refused };
  const manager = by.slice(asSession.length);
  const mark = (body: SessionMark): Draft => ({
    kind: 'session.mark',
    session: to,
    body,
  });
  const place = (at: InboxPlace['place']): InboxPlace => ({
    place: at,
    until: null,
    turn: row.state?.turn?.id ?? null,
    at: now(),
    by: manager,
  });
  return {
    entries: [
      ...(typeof title === 'string' ? [mark({ name: 'title', value: title, by: manager })] : []),
      ...(closed === undefined
        ? []
        : [mark({ name: 'place', value: place(closed ? 'settled' : 'normal') })]),
    ],
    answer: { worktree: null },
    ...(closed === true && {
      after: () => void closeSession(parts, { session: to, command: id, runner }),
    }),
  };
};
