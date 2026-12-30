import type { SessionRow } from '@flux/protocol';

import type { AskChange, askChange } from './ask-change.ts';
import type { Closed, Closing } from './close-one.ts';
import { closeOne } from './close-one.ts';
import type { NotDone } from './closed-text.ts';
import { openUnder } from './open-under.ts';

export interface CloseNeeds {
  tried: ReturnType<typeof askChange.tried>;
  // By the clock of the box.
  boxNow: () => number;
  rows: () => readonly SessionRow[];
}

type Change = Parameters<AskChange>[0];

export interface Outcome {
  done: readonly Closed[];
  failed: readonly NotDone[];
}

const isClosed = (one: Closed | NotDone): one is Closed => 'stamp' in one;

// Closes each of these, whatever becomes of the others. One that is closed already, as by another phone,
// is no failure.
const closeAll = async (
  { tried, rows }: CloseNeeds,
  how: Closing,
  all: readonly SessionRow[],
): Promise<Outcome> => {
  const every = await Promise.all(
    all.map(async (row): Promise<Closed | NotDone | undefined> => {
      const now = await tried(closeOne.close(how, row));
      if ('stamp' in now) return { how, row, stamp: now.stamp };
      const latest = rows().find(({ session }) => session === row.session);
      return latest === undefined || openUnder.isOpen(latest) ? { row, why: now.why } : undefined;
    }),
  );
  const known = every.filter((one) => one !== undefined);
  return {
    done: known.filter((one) => isClosed(one)),
    failed: known.filter((one): one is NotDone => !isClosed(one)),
  };
};

// Of two presses. One that was closed by both counts once: as it was before the first, and with the stamp
// of the second, which is the one in force.
const together = (before: readonly Closed[], now: readonly Closed[]): readonly Closed[] => {
  const known = new Set(before.map(({ row }) => row.session));
  const stamps = new Map(now.map(({ row, stamp }) => [row.session, stamp]));
  return [
    ...before.map((one) => ({ ...one, stamp: stamps.get(one.row.session) ?? one.stamp })),
    ...now.filter(({ row }) => !known.has(row.session)),
  ];
};

// Whether it was settled and is open again, as a message that waited for it opens a turn.
const isBack = (all: readonly SessionRow[], { row }: Closed): boolean =>
  all.some(
    (one) => one.session === row.session && one.place?.place === 'settled' && openUnder.isOpen(one),
  );

const isLead = ({ row }: Closed): boolean => row.reportsTo === 'director';

// The Lead first, as no Builder is to be open without it.
const undoAll = async (needs: CloseNeeds, all: readonly Closed[]): Promise<readonly NotDone[]> => {
  const { tried, rows, boxNow } = needs;
  const change = (one: Closed): Change =>
    closeOne.back(
      one,
      rows().find(({ session }) => session === one.row.session) ?? one.row,
      boxNow(),
    );
  const undo = async (some: readonly Closed[]): Promise<readonly NotDone[]> => {
    const every = await Promise.all(
      some.map(async (one) => ({ row: one.row, now: await tried(change(one)) })),
    );
    return every.flatMap(({ row, now }) => ('why' in now ? [{ row, why: now.why }] : []));
  };
  const failed = await undo(all.filter((one) => isLead(one)));
  return failed.length > 0 ? failed : undo(all.filter((one) => !isLead(one)));
};

export const closeTeam = { closeAll, undoAll, together, isBack } as const;
