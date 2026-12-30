import type { SessionCreated } from './session-bodies.ts';

// What a session is in the team (6-director, 2). It stands in no entry: it is worked out at every use
// from whom the session reports to and from the setting `director`, so a Director that was replaced is
// an ordinary session at once.
export type TeamRole =
  // Whose Leads report to it, whoever it is.
  | 'director'
  | 'lead'
  | 'builder'
  // Reports to nobody.
  | 'ordinary';

type InTeam = Pick<SessionCreated, 'reportsTo'> & { session: string };

// `director`: the session that the setting names, if it names one.
const of = ({ session, reportsTo }: InTeam, director: string | null | undefined): TeamRole => {
  // Only the word makes a Lead. By the id of the Director's session, the Builders of a Lead would be Leads
  // themselves as soon as the setting names theirs.
  if (typeof reportsTo === 'string') return reportsTo === 'director' ? 'lead' : 'builder';
  return session === director ? 'director' : 'ordinary';
};

const all: readonly TeamRole[] = ['director', 'lead', 'builder', 'ordinary'];

// The one place that says which kind of agent may hold which role (ADR 0068). One gets more only after
// a trial of its own.
const byAgent: ReadonlyMap<string, readonly TeamRole[]> = new Map([
  ['claude', all],
  ['pi', ['builder', 'ordinary']],
]);

// One that is not in that table leads nobody.
const mayHold = (agent: string, role: TeamRole): boolean =>
  (byAgent.get(agent) ?? ['builder', 'ordinary']).includes(role);

export const teamRole: { of: typeof of; mayHold: typeof mayHold } = { of, mayHold };
