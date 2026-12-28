import type { Change, MembersFile } from './members-file.ts';
import type { HeardRecord, MemberList } from './standings.ts';

export type Kept = Omit<Change, 'records'> & { records: readonly HeardRecord[] };

const none: Kept = { records: [], claims: [] };

const joined = (list: MemberList, { records, claims, settled }: Kept): MemberList => ({
  records: [...list.records, ...records],
  claims: [...list.claims, ...claims].filter(({ by }) => by !== settled),
});

export interface ListKeeper {
  list: () => MemberList;
  change: (more: Kept) => void;
}

// The list in memory and on the disk, changed together.
export const listKeeper = (file: MembersFile, first: MemberList): ListKeeper => {
  let list = first;
  // What counts already and is not on the disk yet.
  let unsaved: MemberList = none;
  const change = (more: Kept): void => {
    const { settled } = more;
    const all = joined(unsaved, more);
    if (all.records.length + all.claims.length === 0 && settled === undefined) return;
    try {
      file.write(settled === undefined ? all : { ...all, settled });
    } catch (error) {
      // A full disk must not keep somebody in who was removed.
      const removals: Kept = {
        records: more.records.filter(({ record }) => record.kind === 'remove'),
        claims: more.claims,
      };
      list = joined(list, removals);
      unsaved = joined(unsaved, removals);
      throw error;
    }
    list = joined(list, more);
    unsaved = none;
  };
  return { list: () => list, change };
};
