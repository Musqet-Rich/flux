import type { SessionRow } from '@flux/protocol';

import type { Closed, Closing } from './close-one.ts';
import { titleText } from './title-text.ts';

export interface NotDone {
  row: SessionRow;
  why: string;
}

const words = { settle: 'Settled', delete: 'Deleted' } as const;

const isLead = ({ reportsTo }: SessionRow): boolean => reportsTo === 'director';
const named = (rows: readonly SessionRow[]): string =>
  rows.map(({ title }) => `“${titleText(title)}”`).join(', ');
const builders = (count: number): string =>
  count === 1 ? 'its Builder' : `its ${String(count)} Builders`;
const lacking = (all: readonly NotDone[]): string[] =>
  all.map(({ row, why }) => `${named([row])}: ${why}`);

// What was closed, once nothing more is asked. `isLater`: one of them settles when its turn is over.
const closed = (how: Closing, all: readonly Closed[], isLater: boolean): string => {
  const rows = all.map(({ row }) => row);
  const lead = rows.find((row) => isLead(row));
  if (lead === undefined) return `${words[how]}: ${named(rows)}.`;
  const count = rows.length - 1;
  const team = count === 0 ? named([lead]) : `${named([lead])} and ${builders(count)}`;
  return `${words[how]}: ${team}.${isLater ? ' Those at work settle when they are done.' : ''}`;
};

interface Partly {
  closed: readonly Closed[];
  // Closed, and open again since.
  back: readonly Closed[];
  failed: readonly NotDone[];
  isNew: boolean;
}

// Said above the question when it is asked again: what is done, and what is not and why.
const partly = (how: Closing, { closed: done, back, failed, isNew }: Partly): string =>
  [
    done.length === 0 ? [] : `${words[how]}: ${named(done.map(({ row }) => row))}.`,
    back.length === 0 ? [] : `Settled, and open again: ${named(back.map(({ row }) => row))}.`,
    failed.length === 0 ? [] : `Not ${words[how].toLowerCase()}: ${lacking(failed).join(' ')}`,
    isNew ? 'Its team has changed since you were asked.' : [],
  ]
    .flat()
    .join(' ');

// What came of the undo. Without the Lead no Builder is brought back.
const undone = (how: Closing, failed: readonly NotDone[]): string => {
  if (failed.length === 0) return how === 'settle' ? 'Undone' : 'Brought back';
  const isNone = failed.some(({ row }) => isLead(row));
  return `${isNone ? 'Nothing was brought back.' : 'Not all were brought back.'} ${lacking(failed).join(' ')}`;
};

export const closedText = { closed, partly, undone } as const;
