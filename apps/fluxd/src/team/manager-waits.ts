import type { SessionRow } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { sessionLog } from '../session/session-log.ts';
import type { SessionParts } from '../session/session-parts.ts';
import { type Known, managerStands } from './manager-stands.ts';
import type { Patience, Waiting } from './patience.ts';
import { stuckLeads } from './stuck-leads.ts';
import { team } from './team.ts';
import { waitingFor } from './waiting-for.ts';

type Parts = Known & Pick<SessionParts, 'box' | 'now'>;

// The first thing that waits for a manager: the session that it is about, and an id of its own.
interface First {
  readonly session: string;
  readonly id: string;
}

// A Lead that gets nothing is something that waits for the Director, as long as that was not told.
const first = (
  log: LogStore,
  row: SessionRow,
  patience: Pick<Patience, 'stuckSince'>,
): First | undefined => {
  const [report] = waitingFor.causes(log, row.session);
  if (report) return { session: report.from.id, id: report.body.id };
  const lead = stuckLeads(log, row, patience).find(({ wakes }) => wakes);
  return lead && { session: lead.of.id, id: `stuck/${lead.of.id}` };
};

// What it leaves waiting, for `Patience` to count.
const now = (log: LogStore, row: SessionRow, patience: Pick<Patience, 'stuckSince'>): Waiting =>
  waitingFor.now(log, row, first(log, row, patience)?.id);

// The same of a manager of this box. Nothing of one that leads nobody by now.
const ours = (parts: Parts, session: string): Waiting | undefined => {
  const { log, patience } = parts;
  const row = team.row(log, session);
  if (!row || !sessionLog(parts, session).isOurs()) return undefined;
  return managerStands(parts, row).leads ? now(log, row, patience) : undefined;
};

export const managerWaits = { first, now, ours };
