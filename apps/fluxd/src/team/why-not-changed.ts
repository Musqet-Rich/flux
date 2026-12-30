import type { Requests } from '@flux/protocol';
import { teamRole } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { team } from './team.ts';

type Change = Requests['value.set']['params'];

// What a change would do to a session, as far as the team minds.
const doneTo = ({ kind, body }: Change): 'deleted' | 'settled' | 'snoozed' | undefined => {
  if (kind === 'session.deleted') return body['deleted'] === true ? 'deleted' : undefined;
  if (kind !== 'session.mark' || body['name'] !== 'place') return undefined;
  const { value } = body;
  const place = typeof value === 'object' && value !== null && 'place' in value && value.place;
  return place === 'settled' || place === 'snoozed' ? place : undefined;
};

const whyNoDirector = (log: LogStore, session: unknown): string | undefined => {
  // Without one, the Leads wait. Anything else is no name of a session, and is refused as that.
  if (typeof session !== 'string') return undefined;
  const row = team.row(log, session);
  if (!row || !team.isThere(row)) return 'There is no such session.';
  if (typeof row.reportsTo === 'string') {
    return 'This session reports to another one, so it cannot be the Director.';
  }
  return teamRole.mayHold(row.agent, 'director')
    ? undefined
    : 'This kind of agent cannot be the Director yet.';
};

// Why the team does not allow a change that a person asks for, in words for that person
// (6-director, 3.1 and 3.4). A Lead that is only snoozed goes on as before.
export const whyNotChanged = (log: LogStore, change: Change): string | undefined => {
  const { kind, session, body } = change;
  if (kind === 'setting' && body['name'] === 'director') return whyNoDirector(log, body['value']);
  const done = doneTo(change);
  const row = session === undefined ? undefined : team.row(log, session);
  if (done === undefined || !row) return undefined;
  const role = team.roleOf(log, row);
  if (role === 'director') {
    return done === 'deleted'
      ? 'This is the Director. Choose another one before you delete it.'
      : 'The Director cannot be settled or snoozed.';
  }
  if (role !== 'lead' || done === 'snoozed') return undefined;
  const count = team.openUnder(log, row.session).length;
  if (count === 0) return undefined;
  return `This Lead still has ${count === 1 ? 'an open Builder' : `${String(count)} open Builders`}. Settle or delete ${count === 1 ? 'that one' : 'those'} first.`;
};
