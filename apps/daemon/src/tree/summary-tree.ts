import type { SessionSummary } from '@flux/protocol';

import { tiers } from './tiers.ts';

// A summary's place in the manager tree (ADR 0042 § 1, ADR 0063 § 1), from its row: each field
// present only when set, so a session outside the tree carries none of them.
interface TreeRow {
  manager?: boolean;
  parent?: string;
  wasUnder?: string;
  chain?: boolean;
  down?: boolean;
}

export const summaryTree = (
  row: TreeRow,
): Pick<SessionSummary, 'manager' | 'tier' | 'parent' | 'wasUnder' | 'chain' | 'down'> => ({
  ...(row.manager === true ? { manager: true } : {}),
  ...tiers.field(row),
  ...(row.parent === undefined ? {} : { parent: row.parent }),
  ...(row.wasUnder === undefined ? {} : { wasUnder: row.wasUnder }),
  ...(row.chain === true ? { chain: true } : {}),
  ...(row.down === true ? { down: true } : {}),
});
