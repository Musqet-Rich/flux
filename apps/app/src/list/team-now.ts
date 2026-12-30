import type { SessionRow } from '@flux/protocol';
import { teamRole } from '@flux/protocol';

import type { ValuesView } from '../connection/value-list.ts';
import { valuesNow } from '../page/values-now.ts';
import { placeHolds } from './place-holds.ts';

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

const isThere = ({ deleted }: SessionRow): boolean => typeof deleted !== 'number';

// One in a team never settles by itself, so the time does not matter here.
const isOpen = (row: SessionRow): boolean => row.place?.place !== 'settled' || !placeHolds(row, 0);

export const teamNow = (all: readonly SessionRow[], view: ValuesView): TeamNow => {
  const named = valuesNow.director(view);
  const rows = all.filter((row) => isThere(row));
  // One of a kind that may not hold a role does not have it, whatever the setting says.
  const holds = (row: SessionRow, role: 'director' | 'lead'): boolean =>
    teamRole.of(row, named) === role && teamRole.mayHold(row.agent, role);
  const openUnder = (session: string): number =>
    rows.filter((row) => row.reportsTo === session && isOpen(row)).length;
  return {
    isKnown: named !== undefined,
    director: rows.find((row) => holds(row, 'director')),
    stamp: valuesNow.stamp(view.values, 'director'),
    leads: rows
      .filter((row) => holds(row, 'lead') && isOpen(row))
      .map((row) => ({ row, open: openUnder(row.session) })),
    limit: valuesNow.setting(view.values, 'team-limit'),
  };
};
