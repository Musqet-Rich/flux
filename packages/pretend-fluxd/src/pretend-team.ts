import type {
  CommandArgs,
  KnownEntry,
  RefusedCode,
  Requests,
  SessionRow,
  TeamRole,
} from '@flux/protocol';
import { settings, teamRole } from '@flux/protocol';

import type { PretendLog } from './pretend-log.ts';
import type { PretendSessions } from './pretend-sessions.ts';

type Change = Requests['value.set']['params'];

const isThere = (row: SessionRow): boolean => typeof row.deleted !== 'number';

// Settled by hand, and nothing has happened since that brings it back (4-session-life, 2.3).
const isSettled = ({ place, state }: SessionRow): boolean => {
  if (place?.place !== 'settled') return false;
  const isAsking = state?.run === 'needs_you' && (state.since ?? 0) > (place.at ?? 0);
  return !isAsking && (place.turn ?? undefined) === (state?.turn?.id ?? undefined);
};

const isOpen = (row: SessionRow): boolean => isThere(row) && !isSettled(row);

const placeIn = (body: Change['body']): unknown => {
  const { name, value } = body;
  if (name !== 'place' || typeof value !== 'object' || value === null) return undefined;
  return 'place' in value ? value.place : undefined;
};

// What the team does not allow (6-director, 2, 3.1 and 3.4). A manager does nothing by itself here,
// so everything comes from the operator.
export class PretendTeam {
  readonly #log: PretendLog;
  readonly #sessions: PretendSessions;

  constructor(log: PretendLog, sessions: PretendSessions) {
    this.#log = log;
    this.#sessions = sessions;
  }

  #named(name: string): Extract<KnownEntry, { kind: 'setting' }> | undefined {
    return this.#log.inForce('setting').find(({ body }) => body.name === name);
  }

  #setting(name: string): unknown {
    return this.#named(name)?.body.value;
  }

  #role(row: SessionRow): TeamRole {
    return teamRole.of(row, settings.resolve('director', this.#setting('director'), 'full'));
  }

  // Whether it was settled by hand, and still is.
  isSettled(session: string): boolean {
    return this.#sessions.row(session).some((row) => isSettled(row));
  }

  // Those that count for the limit.
  #openUnder(reportsTo: string): SessionRow[] {
    return this.#sessions.rows().filter((row) => row.reportsTo === reportsTo && isOpen(row));
  }

  #whyNoManager(reportsTo: string): RefusedCode | undefined {
    if (reportsTo === 'director') {
      const isLed = this.#sessions
        .rows()
        .some((row) => isThere(row) && this.#role(row) === 'director');
      return isLed ? undefined : 'no_manager';
    }
    const [lead] = this.#sessions.row(reportsTo);
    if (!lead || !isThere(lead)) return 'no_manager';
    if (this.#role(lead) !== 'lead') return 'not_a_lead';
    return isOpen(lead) ? undefined : 'no_manager';
  }

  whyNotOpened({
    agent,
    reportsTo,
    asDirector,
  }: Pick<CommandArgs['session.open'], 'agent' | 'reportsTo' | 'asDirector'>):
    | RefusedCode
    | undefined {
    if (asDirector) {
      const force = this.#named('director');
      if (force && force.stamp > (asDirector.stamp ?? -1)) return 'newer';
      return teamRole.mayHold(agent, 'director') ? undefined : 'wrong_agent';
    }
    if (typeof reportsTo !== 'string') return undefined;
    const why = this.#whyNoManager(reportsTo);
    if (why !== undefined) return why;
    if (!teamRole.mayHold(agent, reportsTo === 'director' ? 'lead' : 'builder'))
      return 'wrong_agent';
    const limit = settings.resolve('team-limit', this.#setting('team-limit'), 'full');
    return limit !== null && this.#openUnder(reportsTo).length >= limit ? 'team_full' : undefined;
  }

  #whyNoDirector(session: unknown): string | undefined {
    if (typeof session !== 'string') return undefined;
    const [row] = this.#sessions.row(session);
    if (!row || !isThere(row)) return 'There is no such session.';
    if (typeof row.reportsTo === 'string')
      return 'This session reports to another one, so it cannot be the Director.';
    return teamRole.mayHold(row.agent, 'director')
      ? undefined
      : 'This kind of agent cannot be the Director yet.';
  }

  // In words for a person.
  whyNotChanged({ kind, session, body }: Change): string | undefined {
    if (kind === 'setting' && body['name'] === 'director')
      return this.#whyNoDirector(body['value']);
    const isDeleting = kind === 'session.deleted' && body['deleted'] === true;
    const place = kind === 'session.mark' ? placeIn(body) : undefined;
    const isSettling = place === 'settled';
    const [row] = session === undefined ? [] : this.#sessions.row(session);
    if (!row || !(isDeleting || isSettling || place === 'snoozed')) return undefined;
    const role = this.#role(row);
    if (role === 'director') {
      return isDeleting
        ? 'This is the Director. Choose another one before you delete it.'
        : 'The Director cannot be settled or snoozed.';
    }
    const isClosing = isDeleting || isSettling;
    const count = role === 'lead' && isClosing ? this.#openUnder(row.session).length : 0;
    if (count === 0) return undefined;
    return count === 1
      ? 'This Lead still has an open Builder. Settle or delete that one first.'
      : `This Lead still has ${String(count)} open Builders. Settle or delete those first.`;
  }
}
