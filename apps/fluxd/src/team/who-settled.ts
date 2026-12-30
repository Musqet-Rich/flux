import type { SessionRow } from '@flux/protocol';

import { team } from './team.ts';

// Who settled a session: the operator, or the id of the session that did. Nothing if it is open.
export const whoSettled = (row: SessionRow): string | undefined =>
  team.isOpen(row) || !team.isThere(row) ? undefined : (row.place?.by ?? 'operator');
