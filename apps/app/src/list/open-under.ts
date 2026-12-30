import type { SessionRow } from '@flux/protocol';

import { placeHolds } from './place-holds.ts';

const isThere = ({ deleted }: SessionRow): boolean => typeof deleted !== 'number';

// Whether it counts for its team, as a box would judge it (6-director, 2). One in a team never settles
// by itself, so the time does not matter here.
const isOpen = (row: SessionRow): boolean =>
  isThere(row) && (row.place?.place !== 'settled' || !placeHolds(row, 0));

// Those that report to this session and are open.
const under = (all: readonly SessionRow[], session: string): readonly SessionRow[] =>
  all.filter((row) => row.reportsTo === session && isOpen(row));

export const openUnder = { isThere, isOpen, under } as const;
