import type { Change, MembersFile } from './members-file.ts';
import { NotStoredError } from './not-stored-error.ts';
import type { HeardRecord, MemberList } from './standings.ts';

export type Kept = Omit<Change, 'records'> & { records: readonly HeardRecord[] };

const none: Kept = { records: [], claims: [], settled: [] };

const joined = (list: MemberList, { records, claims, settled }: Kept): MemberList => ({
  records: [...list.records, ...records],
  claims: [...list.claims, ...claims].filter(({ by }) => !settled.includes(by)),
});

const both = (one: Kept, other: Kept): Kept => ({
  ...joined(one, other),
  settled: [...one.settled, ...other.settled],
});

export interface ListKeeper {
  list: () => MemberList;
  change: (more: Kept) => void;
}

// The list in memory and on the disk, changed together.
export const listKeeper = (file: MembersFile, first: MemberList): ListKeeper => {
  let list = first;
  // What counts already and is not on the disk yet.
  let unsaved = none;
  const change = (more: Kept): void => {
    const all = both(unsaved, more);
    if (all.records.length + all.claims.length + all.settled.length === 0) return;
    try {
      file.write(all);
    } catch (error) {
      // A full disk must not keep somebody in who was removed.
      const removals = more.records.filter(({ record }) => record.kind === 'remove');
      const held: Kept = { ...more, records: removals };
      list = joined(list, held);
      unsaved = both(unsaved, held);
      if (!(error instanceof NotStoredError)) throw error;
      const texts = removals.map(({ text }) => text);
      throw new NotStoredError(error.isFull, error.cause, texts);
    }
    list = joined(list, more);
    unsaved = none;
  };
  return { list: () => list, change };
};
