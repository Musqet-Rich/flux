import type { NewMember } from './add-record.ts';
import type { NewChange, NewRecord } from './list-keeper.ts';
import { listKeeper } from './list-keeper.ts';
import type { ListPart, News } from './member-news.ts';
import { memberNews } from './member-news.ts';
import type { MembersFile } from './members-file.ts';
import { otherTypeWarner } from './other-type-warner.ts';
import { ownRecords } from './own-records.ts';
import { readRecords } from './read-records.ts';
import type { Member, Standing } from './standings.ts';
import { standings } from './standings.ts';
import { watchers } from './watchers.ts';
import { weigh } from './weigh.ts';

// The members of the network as this box knows them (3-security, 2.4). Whoever has this list open
// before the log store can give it `isFull`.

export interface Members {
  standing: (id: string) => Standing;
  all: () => readonly Member[];
  isFull: (id: string) => boolean;
  // What a member is given of the list: none if it is not served, and for an app also when this box
  // first heard of each member. That goes to nobody else.
  listFor: (id: string) => ListPart;
  // What members brought: during the wait of 1-log, 3.2 all lists together and once, after it each
  // as it comes. Gives those that are new and count, to be passed on. Who is served may be
  // different afterwards, also if it throws a `NotStoredError`: that has what to pass on then.
  take: (brought: readonly { from: string; texts: readonly unknown[] }[]) => Promise<News>;
  // The operator approved it at this box. Gives the record, to be passed on. It brings nobody back
  // who was removed (`RemovedMemberError`, or `DisputedMemberError` if that is not believed) and
  // changes no type (`OtherTypeError`). If it throws, nothing is stored.
  add: (member: NewMember) => Promise<News>;
  // The operator said "keep". Gives the record, to be passed on.
  keep: (id: string) => News;
  // The operator removed it at this box. That settles what it claimed about others.
  remove: (id: string) => News;
  // Calls this after every change, also of one that is not on the disk yet. The change stands
  // whatever goes wrong in there.
  watch: (changed: () => void) => void;
  close: () => void;
}

// `self` is this box. `path` is only for what an error says.
export const members = async (
  file: MembersFile,
  self: string,
  path: string,
  now: () => number = Date.now,
  warn: (sentence: string) => void = () => {},
): Promise<Members> => {
  const { list, change } = listKeeper(file, await readRecords.stored(file, path), now);
  let who = standings(self, list());
  const { watch, tellAll } = watchers(warn);
  const say = otherTypeWarner(warn);
  const store = (more: NewChange): void => {
    try {
      change(more);
    } finally {
      who = standings(self, list());
      tellAll();
    }
  };
  const news = (records: readonly NewRecord[]): News => memberNews.news(records, () => who);
  const write = (record: NewRecord, settled: readonly string[] = []): News => {
    store({ records: [record], claims: [], settled });
    return news([record]);
  };
  return {
    standing: (id) => who.of(id),
    all: () => who.members,
    isFull: (id) => who.isFull(id),
    listFor: (id) => memberNews.list(id, list(), who),
    take: async (brought) => {
      const read = await readRecords.brought(brought);
      // From here on nothing is waited for, so it is judged by the list as it is now.
      const { records, claims, ignored } = weigh(self, list(), read);
      say(ignored);
      // Also if nothing is new: a removal that did not fit on the disk before is tried again.
      store({ records, claims, settled: [] });
      return news(records);
    },
    add: async (member) => {
      const record = await ownRecords.add(member, self, now());
      ownRecords.refuseUnserved(record, list(), self);
      return write(record);
    },
    keep: (id) => write(ownRecords.keep(id, list(), self, now())),
    remove: (id) => write(ownRecords.remove(id, self, now()), [id]),
    watch,
    close: file.close,
  };
};
