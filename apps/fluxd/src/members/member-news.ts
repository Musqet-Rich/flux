import type { KeptMemberRecord } from '@flux/protocol';

import type { Member, MemberList, Standings } from './standings.ts';

// Who is given which records (3-security, 2.4). Nothing else in fluxd decides that.

// As in the `members` message.
export interface ListPart {
  records: string[];
  heard?: Record<string, number>;
}

// Records that are new here, to be passed on at once.
export interface News {
  isEmpty: boolean;
  // Those that this member is to get, by who is served when this is called.
  for: (id: string) => string[];
}

const served = (id: string, who: Standings): Member | undefined =>
  who.members.find((one) => one.id === id && one.standing === 'served');

// A limited member gets the full boxes and what was removed, and no more.
const isFor = ({ type }: Member, { record }: KeptMemberRecord, who: Standings): boolean =>
  type !== 'limited' ||
  record.kind === 'remove' ||
  (record.kind === 'add' && who.isFull(record.id));

const pick = (id: string, records: readonly KeptMemberRecord[], who: Standings): string[] => {
  const member = served(id, who);
  if (member === undefined) return [];
  return records.filter((one) => isFor(member, one, who)).map(({ text }) => text);
};

const list = (id: string, { records }: MemberList, who: Standings): ListPart => {
  const part = { records: pick(id, records, who) };
  if (served(id, who)?.type !== 'app') return part;
  return { ...part, heard: Object.fromEntries(who.members.map((one) => [one.id, one.heard])) };
};

const news = (records: readonly KeptMemberRecord[], who: () => Standings): News => ({
  isEmpty: records.length === 0,
  for: (id) => pick(id, records, who()),
});

export const memberNews = { list, news };
