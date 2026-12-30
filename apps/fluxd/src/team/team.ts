import type { SessionRow, TeamRole } from '@flux/protocol';
import { stamps, teamRole } from '@flux/protocol';

import { sessionRows } from '../answers/session-rows.ts';
import { settledByHand } from '../answers/settled-by-hand.ts';
import type { LogStore } from '../log/log-store.ts';
import { settingOf } from '../session/setting-of.ts';

// Who leads whom (6-director, 2), worked out from the log each time that somebody asks.

const isThere = (row: SessionRow): boolean => typeof row.deleted !== 'number';

// One in a team never settles by itself (4-session-life, 2.3).
const isOpen = (row: SessionRow): boolean => isThere(row) && settledByHand(row) === undefined;

// A deleted one is found as well.
const rowOf = (log: LogStore, session: string): SessionRow | undefined =>
  sessionRows(log, session)[0];

// One of a kind that may not hold a role does not have it, whatever the log says: the setting may be
// from an older version, or from two boxes at once.
const roleOf = (log: LogStore, row: SessionRow): TeamRole => {
  const role = teamRole.of(row, settingOf(log, { sort: 'director' }));
  if (teamRole.mayHold(row.agent, role)) return role;
  return typeof row.reportsTo === 'string' ? 'builder' : 'ordinary';
};

// The same of a session by its id. One that is not there leads nobody.
const roleNow = (log: LogStore, session: string): TeamRole => {
  const row = rowOf(log, session);
  return row ? roleOf(log, row) : 'ordinary';
};

// The Director, if there is one. It cannot be settled, whatever was marked before it became that.
const director = (log: LogStore): SessionRow | undefined => {
  const named = settingOf(log, { sort: 'director' });
  const row = named === null ? undefined : rowOf(log, named);
  return row && isThere(row) && roleOf(log, row) === 'director' ? row : undefined;
};

// Whom a session reports to, if that one can answer it: it is there and open. Without one, what the
// session needs from its manager needs the operator.
const managerOf = (log: LogStore, row: SessionRow): SessionRow | undefined => {
  const role = roleOf(log, row);
  if (role === 'lead') return director(log);
  if (role !== 'builder' || typeof row.reportsTo !== 'string') return undefined;
  const lead = rowOf(log, row.reportsTo);
  return lead && isOpen(lead) && roleOf(log, lead) === 'lead' ? lead : undefined;
};

// The Leads, or the Builders of a Lead, settled or not, in the order in which they were opened.
const under = (log: LogStore, reportsTo: string): SessionRow[] =>
  log
    .values('session.created')
    .filter(({ body }) => body.reportsTo === reportsTo)
    .toSorted(stamps.inSession)
    .flatMap(({ session = '' }) => rowOf(log, session) ?? [])
    .filter((row) => isThere(row));

// Those that count for the limit. Settled ones do not.
const openUnder = (log: LogStore, reportsTo: string): SessionRow[] =>
  under(log, reportsTo).filter((row) => isOpen(row));

// What those name that report to this manager.
const nameFor = (log: LogStore, manager: SessionRow): string =>
  roleOf(log, manager) === 'director' ? 'director' : manager.session;

// The open Builders whose Lead is settled or not there any more, so that no Lead tells of them.
const withoutLead = (log: LogStore): SessionRow[] =>
  log
    .values('session.created')
    .filter(({ body }) => typeof body.reportsTo === 'string' && body.reportsTo !== 'director')
    .toSorted(stamps.inSession)
    .flatMap(({ session = '' }) => rowOf(log, session) ?? [])
    .filter((row) => isOpen(row) && roleOf(log, row) === 'builder' && !managerOf(log, row));

// Whether a session is in the team of this manager: for the Director also the Builders of its Leads.
const leads = (log: LogStore, manager: SessionRow, row: SessionRow): boolean => {
  const role = roleOf(log, row);
  if (role === 'builder' && row.reportsTo === manager.session) return true;
  if (roleOf(log, manager) !== 'director') return false;
  return role === 'lead' || role === 'builder';
};

export const team = {
  row: rowOf,
  isThere,
  isOpen,
  roleOf,
  roleNow,
  director,
  managerOf,
  under,
  openUnder,
  withoutLead,
  nameFor,
  leads,
};
