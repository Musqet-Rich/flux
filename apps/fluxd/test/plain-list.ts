import { oneType } from '../src/members/one-type.ts';
import type { ReadMemberRecord } from '../src/members/read-record.ts';
import type { Claim, HeardRecord, Member, MemberList } from '../src/members/standings.ts';
import { standings } from '../src/members/standings.ts';
import type { Brought, Weighed } from '../src/members/weigh.ts';

// The judging of lists in its plainest form: one text for each claim, and everything looked through
// each time. Too slow for millions of claims, and what `weigh` has to agree with.

const named = (records: readonly ReadMemberRecord[]): string[] =>
  records.flatMap(({ record }) => (record.kind === 'remove' ? [record.id] : []));
const heardOf = (records: readonly ReadMemberRecord[]): HeardRecord[] =>
  records.map((one) => Object.assign({ heard: 1 }, one));

const weigh = (self: string, list: MemberList, brought: readonly Brought[]): Weighed => {
  const before = standings(self, list).members;
  const heard = brought.filter(({ from }) =>
    before.some(
      ({ id, type, standing }) =>
        id === from && id !== self && type !== 'limited' && /^(?:served|dispute)$/u.test(standing),
    ),
  );
  const accused = new Set([
    ...list.claims.map(({ of }) => of),
    ...heard.flatMap(({ records }) => named(records)),
  ]);
  const removals = heard
    .filter(({ from }) => !accused.has(from))
    .flatMap(({ records }) => records.filter(({ record }) => record.kind === 'remove'));
  const after = standings(self, { ...list, records: [...list.records, ...heardOf(removals)] });
  const isBelieved = ({ from }: Brought): boolean =>
    !accused.has(from) && after.of(from) === 'served';
  const texts = new Map(
    heard
      .filter((one) => isBelieved(one))
      .flatMap(({ from, records }) => records.map((one) => [one.text, { from, one }])),
  );
  for (const { text } of list.records) texts.delete(text);
  const claims = new Map(
    heard
      .filter((one) => !isBelieved(one))
      .flatMap(({ from: by, records }) =>
        named(records).map((of): [string, Claim] => [`${by} ${of}`, { by, of }]),
      ),
  );
  for (const { by, of } of list.claims) claims.delete(`${by} ${of}`);
  return { ...oneType(list.records, [...texts.values()]), claims: [...claims.values()] };
};

const first = (records: readonly ReadMemberRecord[]): MemberList => ({
  records: heardOf(records),
  claims: [],
});

// The list after what was brought, and after the operator removed somebody.
const take = (self: string, list: MemberList, brought: readonly Brought[]): MemberList => {
  const { records, claims } = weigh(self, list, brought);
  return {
    records: [...list.records, ...heardOf(records)],
    claims: [...list.claims, ...claims],
  };
};
const remove = (
  list: MemberList,
  records: readonly ReadMemberRecord[],
  id: string,
): MemberList => ({
  records: [...list.records, ...heardOf(records)],
  claims: list.claims.filter(({ by }) => by !== id),
});

// All that is said of members, a line for each.
const told = (all: readonly Member[]): string[] =>
  all
    .map(({ id, type, standing, namedBy }) => `${id} ${type} ${standing} ${namedBy.join()}`)
    .toSorted();
const members = (self: string, list: MemberList): string[] => told(standings(self, list).members);

export const plainList = { first, weigh, take, remove, told, members };
