import type { KeptMemberRecord } from '@flux/protocol';

import type { NewMember } from './add-record.ts';
import { DamagedListError } from './damaged-list-error.ts';
import type { Kept } from './list-keeper.ts';
import { listKeeper } from './list-keeper.ts';
import type { MembersFile } from './members-file.ts';
import { otherTypeWarner } from './other-type-warner.ts';
import { ownRecords } from './own-records.ts';
import type { ReadMemberRecord } from './read-record.ts';
import { readRecord } from './read-record.ts';
import type { Member, MemberList, Standing, Standings } from './standings.ts';
import { standings } from './standings.ts';
import type { Brought } from './weigh.ts';
import { weigh } from './weigh.ts';

// The members of the network as this box knows them (3-security, 2.4). Whoever has this list open
// before the log store can give it `isFull`.

// As in the `members` message.
export interface ListPart {
  records: string[];
  heard?: Record<string, number>;
}

export interface Members {
  standing: (id: string) => Standing;
  all: () => readonly Member[];
  isFull: (id: string) => boolean;
  // What a member is given of the list: none if it is not served, and for an app also when this box
  // first heard of each member. That goes to nobody else.
  listFor: (id: string) => ListPart;
  // What members brought: during the wait of 1-log, 3.2 all lists together and once, after it each
  // as it comes. Gives the records that are new and count, to be passed on. Who is served may be
  // different afterwards, also if it throws a `NotStoredError`: that has what to pass on then.
  take: (brought: readonly { from: string; texts: readonly unknown[] }[]) => Promise<string[]>;
  // The operator approved it at this box. Gives the record, to be passed on. It brings nobody back
  // who was removed (`RemovedMemberError`) and changes no type (`OtherTypeError`).
  add: (member: NewMember) => Promise<string>;
  // The operator said "keep". Gives the record, to be passed on.
  keep: (id: string) => string;
  // The operator removed it at this box. That settles what it claimed about others.
  remove: (id: string) => string;
  // Calls this after every change, also of one that is not on the disk yet.
  watch: (changed: () => void) => void;
  close: () => void;
}

interface Change extends Omit<Kept, 'records'> {
  records: readonly ReadMemberRecord[];
}

const load = async (file: MembersFile, path: string): Promise<MemberList> => {
  const stored = file.read();
  const records = await Promise.all(
    stored.records.map(async ({ text, heard }) => {
      const kept = await readRecord(text);
      if (kept === undefined) throw new DamagedListError(path);
      return { ...kept, heard };
    }),
  );
  return { records, claims: stored.claims };
};

const readBrought = (brought: Parameters<Members['take']>[0]): Promise<Brought[]> =>
  Promise.all(
    brought.map(async ({ from, texts }) => {
      const records = await Promise.all(texts.map((text) => readRecord(text)));
      return { from, records: records.filter((one) => one !== undefined) };
    }),
  );

// A limited member gets the full boxes and what was removed, and no more (3-security, 2.4).
const isForLimited = ({ record }: KeptMemberRecord, who: Standings): boolean =>
  record.kind === 'remove' || (record.kind === 'add' && who.isFull(record.id));

const partFor = (id: string, list: MemberList, who: Standings): ListPart => {
  const member = who.members.find((one) => one.id === id);
  if (member?.standing !== 'served') return { records: [] };
  const records = list.records
    .filter((one) => member.type !== 'limited' || isForLimited(one, who))
    .map(({ text }) => text);
  if (member.type !== 'app') return { records };
  return { records, heard: Object.fromEntries(who.members.map((one) => [one.id, one.heard])) };
};

const watchers = (): { watch: Members['watch']; tellAll: () => void } => {
  const all: (() => void)[] = [];
  return {
    watch: (changed) => {
      all.push(changed);
    },
    tellAll: () => {
      for (const changed of all) changed();
    },
  };
};

// `self` is this box. `path` is only for what an error says.
export const members = async (
  file: MembersFile,
  self: string,
  path: string,
  now: () => number = Date.now,
  warn: (sentence: string) => void = () => {},
): Promise<Members> => {
  const { list, change } = listKeeper(file, await load(file, path));
  let who = standings(self, list());
  const { watch, tellAll } = watchers();
  const say = otherTypeWarner(warn);
  const store = (more: Change): void => {
    try {
      change({ ...more, records: more.records.map((one) => ({ ...one, heard: now() })) });
    } finally {
      who = standings(self, list());
      tellAll();
    }
  };
  const write = (record: ReadMemberRecord, settled: readonly string[] = []): string => {
    store({ records: [record], claims: [], settled });
    return record.text;
  };
  return {
    standing: (id) => who.of(id),
    all: () => who.members,
    isFull: (id) => who.isFull(id),
    listFor: (id) => partFor(id, list(), who),
    take: async (brought) => {
      const read = await readBrought(brought);
      // From here on nothing is waited for, so it is judged by the list as it is now.
      const { records, claims, ignored } = weigh(self, list(), read);
      say(ignored);
      // Also if nothing is new: a removal that did not fit on the disk before is tried again.
      store({ records, claims, settled: [] });
      return records.map(({ text }) => text);
    },
    add: async (member) => {
      const record = await ownRecords.add(member, self, now());
      ownRecords.refuseUseless(record, list(), self);
      return write(record);
    },
    keep: (id) => write(ownRecords.keep(id, list(), self, now())),
    remove: (id) => write(ownRecords.remove(id, self, now()), [id]),
    watch,
    close: file.close,
  };
};
