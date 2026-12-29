import type { Change, MembersFile } from './members-file.ts';
import { NotStoredError } from './not-stored-error.ts';
import type { HeardRecord, MemberList } from './standings.ts';

type Kept = Omit<Change, 'records'> & { records: readonly HeardRecord[] };

export type NewRecord = Omit<HeardRecord, 'heard'>;
export type NewChange = Omit<Change, 'records'> & { records: readonly NewRecord[] };

const none: Kept = { records: [], claims: [], settled: [] };

const joined = (list: MemberList, { records, claims, settled }: Kept): MemberList => {
  // Both can be long: a thief's members can each claim something about all others.
  const isSettled = new Set(settled);
  return {
    records: [...list.records, ...records],
    claims: [...list.claims, ...claims].filter(({ by }) => !isSettled.has(by)),
  };
};

const both = (one: Kept, other: Kept): Kept => ({
  ...joined(one, other),
  settled: [...one.settled, ...other.settled],
});

export interface ListKeeper {
  list: () => MemberList;
  change: (more: NewChange) => void;
  // Whether all that counts is on the disk. If not, any change tries it again, also an empty one.
  isSaved: () => boolean;
}

// The list in memory and on the disk, changed together.
export const listKeeper = (file: MembersFile, first: MemberList, now: () => number): ListKeeper => {
  let list = first;
  // What counts already and is not on the disk yet.
  let unsaved = none;
  const change = (given: NewChange): void => {
    const heard = now();
    const records = given.records.map((one): HeardRecord => Object.assign({ heard }, one));
    const more: Kept = { ...given, records };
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
  return { list: () => list, change, isSaved: () => unsaved === none };
};
