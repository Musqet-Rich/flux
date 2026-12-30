import type { SessionRow, TeamRole } from '@flux/protocol';
import { teamRole } from '@flux/protocol';

const words: Partial<Record<TeamRole, 'Lead' | 'Builder'>> = { lead: 'Lead', builder: 'Builder' };

// What a row says of the role of a session. Nothing if it reports to nobody.
export const roleOf = (
  row: Pick<SessionRow, 'session' | 'reportsTo'>,
  director: string | undefined,
): 'Lead' | 'Builder' | undefined => words[teamRole.of(row, director)];
