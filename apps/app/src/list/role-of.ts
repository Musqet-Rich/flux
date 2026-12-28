import type { SessionRow } from '@flux/protocol';

// A session's role in the team follows from whom it reports to (6-director, 2). One that reports to
// nobody has none.
export const roleOf = (
  { reportsTo }: Pick<SessionRow, 'reportsTo'>,
  director: string | undefined,
): 'Lead' | 'Builder' | undefined => {
  if (typeof reportsTo !== 'string') return undefined;
  return reportsTo === 'director' || reportsTo === director ? 'Lead' : 'Builder';
};
