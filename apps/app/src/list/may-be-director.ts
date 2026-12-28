import type { SessionRow } from '@flux/protocol';

import type { Judge } from './standing.ts';

// Whether a session is the Director, or could be as long as nobody has said who is. Its Leads
// report to `director` (6-director, 2), so while there are such it may be any that reports to
// nobody.
export const mayBeDirector = (
  { session, reportsTo }: Pick<SessionRow, 'session' | 'reportsTo'>,
  { director, leads }: Pick<Judge, 'director' | 'leads'>,
): boolean => {
  if (typeof director === 'string') return session === director;
  if (typeof reportsTo === 'string') return false;
  return leads.has('director') || (director === undefined && leads.has(session));
};
