import type { SessionRow } from '@flux/protocol';

import { openUnder } from './open-under.ts';
import { titleText } from './title-text.ts';

export interface TeamNotes {
  // Why a Builder that is open stands without its Lead.
  leadGone: (row: SessionRow) => string | undefined;
  // Of a Lead that is open and has no open Builder: how many are settled.
  settledUnder: (row: SessionRow) => string | undefined;
  // Who put it where it is, if that was a manager.
  putBy: (row: SessionRow) => string | undefined;
}

const isBuilder = ({ reportsTo }: SessionRow): boolean =>
  typeof reportsTo === 'string' && reportsTo !== 'director';

const countUnder = (all: readonly SessionRow[]): ReadonlyMap<string, readonly [number, number]> => {
  const counts = new Map<string, readonly [number, number]>();
  for (const row of all) {
    if (typeof row.reportsTo !== 'string' || !openUnder.isThere(row)) continue;
    const [open, settled] = counts.get(row.reportsTo) ?? [0, 0];
    const isOpen = openUnder.isOpen(row);
    counts.set(row.reportsTo, isOpen ? [open + 1, settled] : [open, settled + 1]);
  }
  return counts;
};

const goneText = (lead: SessionRow | undefined, isWhole: boolean): string | undefined => {
  if (lead === undefined) return isWhole ? 'Its Lead is not there any more' : undefined;
  if (!openUnder.isThere(lead)) return 'Its Lead is deleted';
  return openUnder.isOpen(lead) ? undefined : 'Its Lead is settled';
};

// What is said of a session because of others of its team. `all`: also those that are settled or deleted.
// `isWhole`: whether these are all there are, or else one that is missing may still come.
export const teamNotes = (all: readonly SessionRow[], isWhole: boolean): TeamNotes => {
  const rows = new Map(all.map((row) => [row.session, row]));
  const counts = countUnder(all);
  return {
    leadGone: (row) => {
      const isLeft = isBuilder(row) && openUnder.isOpen(row);
      return isLeft ? goneText(rows.get(row.reportsTo ?? ''), isWhole) : undefined;
    },
    settledUnder: (row) => {
      const [open, settled] = counts.get(row.session) ?? [0, 0];
      const isAlone = row.reportsTo === 'director' && open === 0 && settled > 0;
      return isAlone ? `${String(settled)} Builder${settled === 1 ? '' : 's'} settled` : undefined;
    },
    putBy: ({ place }) => {
      const manager = rows.get(place?.by ?? '');
      const name = manager === undefined ? 'its manager' : `“${titleText(manager.title)}”`;
      return typeof place?.by === 'string' ? name : undefined;
    },
  };
};
