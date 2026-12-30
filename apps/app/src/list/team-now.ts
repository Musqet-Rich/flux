import type { SessionRow } from '@flux/protocol';
import { teamRole } from '@flux/protocol';

import type { ValuesView } from '../connection/value-list.ts';
import { valuesNow } from '../page/values-now.ts';
import { openUnder } from './open-under.ts';

export interface OpenLead {
  row: SessionRow;
  // How many Builders it has open.
  open: number;
}

// Who leads whom, as a box would judge it (6-director, 2).
export interface TeamNow {
  // Whether a box has said who the Director is, or that there is none.
  isKnown: boolean;
  // Missing if there is none, and if the one that is named is not there any more.
  director: SessionRow | undefined;
  // Of the setting that names it, for a change of that.
  stamp: number | null;
  leads: readonly OpenLead[];
  // How many may be open under one. `null`: any number.
  limit: number | null;
}

export const teamNow = (all: readonly SessionRow[], view: ValuesView): TeamNow => {
  const named = valuesNow.director(view);
  const rows = all.filter((row) => openUnder.isThere(row));
  // One of a kind that may not hold a role does not have it, whatever the setting says.
  const holds = (row: SessionRow, role: 'director' | 'lead'): boolean =>
    teamRole.of(row, named) === role && teamRole.mayHold(row.agent, role);
  return {
    isKnown: named !== undefined,
    director: rows.find((row) => holds(row, 'director')),
    stamp: valuesNow.stamp(view.values, 'director'),
    leads: rows
      .filter((row) => holds(row, 'lead') && openUnder.isOpen(row))
      .map((row) => ({ row, open: openUnder.under(rows, row.session).length })),
    limit: valuesNow.setting(view.values, 'team-limit'),
  };
};
