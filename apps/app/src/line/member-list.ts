import type { KeptMemberRecord, MemberRecord, MemberType } from '@flux/protocol';
import { memberRecord } from '@flux/protocol';

import type { Member } from '../connection/seam.ts';
import { shownName } from './shown-name.ts';

// What this app knows of who is in the network, and from whom (3-security, 2.4).

export interface HeldRecord {
  // As it came, character for character. That is also how it is passed on.
  text: string;
  // The boxes that brought it.
  by: readonly string[];
}

export interface Box {
  id: string;
  key: string;
}

type Added = Extract<MemberRecord, { kind: 'add' }>;

interface Read extends HeldRecord {
  record: MemberRecord;
}

const ranks: Record<MemberType, number> = { limited: 0, app: 1, full: 2 };

// The type as it is written. One of a later 3.x reads as Limited, and two such are still two.
const writtenType = (text: string): string => {
  const fields: unknown = JSON.parse(text);
  return typeof fields === 'object' && fields !== null && 'type' in fields
    ? String(fields.type)
    : '';
};

const read = (held: readonly HeldRecord[]): Read[] =>
  held.flatMap((one) => {
    const reading = memberRecord(one.text);
    return reading.ok ? [{ ...one, record: reading.value.record }] : [];
  });

// The one type of each member (3-security, 2.1): what is held already says it, and of two that come
// together the one that may do less.
const typesOf = (
  held: readonly HeldRecord[],
  brought: readonly KeptMemberRecord[],
): Map<string, string> => {
  const types = new Map<string, string>();
  for (const { text, record } of read(held)) {
    if (record.kind === 'add' && !types.has(record.id)) types.set(record.id, writtenType(text));
  }
  const adds = brought.flatMap(({ text, record }) =>
    record.kind === 'add' ? [{ ...record, written: writtenType(text) }] : [],
  );
  adds.sort((a, b) => ranks[a.type] - ranks[b.type] || (a.written < b.written ? -1 : 1));
  for (const { id, written } of adds) if (!types.has(id)) types.set(id, written);
  return types;
};

// The list with what the box `from` brought. What is held stays as it is, in its order.
const take = (
  held: readonly HeldRecord[],
  brought: readonly KeptMemberRecord[],
  from: string,
): HeldRecord[] => {
  const types = typesOf(held, brought);
  const all = new Map(held.map((one) => [one.text, one]));
  for (const { text, record } of brought) {
    if (record.kind === 'add' && types.get(record.id) !== writtenType(text)) continue;
    const by = all.get(text)?.by ?? [];
    all.set(text, { text, by: by.includes(from) ? by : [...by, from] });
  }
  return [...all.values()];
};

// Whoever is named as removed, by anyone. The operator has not been asked, so until then neither
// the box named nor anything that only it brought is used.
const removedIn = (all: readonly Read[]): Set<string> =>
  new Set(all.flatMap(({ record }) => (record.kind === 'remove' ? [record.id] : [])));

const believed = (all: readonly Read[]): Read[] => {
  const removed = removedIn(all);
  return all.filter(({ by }) => by.some((box) => !removed.has(box)));
};

// Every box that said that this member was removed, but for those that are named themselves: the word
// of a removed box is none.
const tellersOf = (all: readonly Read[], id: string): Set<string> => {
  const removed = removedIn(all);
  const by = all.flatMap((one) =>
    one.record.kind === 'remove' && one.record.id === id ? one.by : [],
  );
  return new Set(by.filter((box) => !removed.has(box)));
};

// The records of each member that is in, the first one first.
const addsOf = (held: readonly HeldRecord[]): Added[][] => {
  const all = read(held);
  const removed = removedIn(all);
  const adds = believed(all).flatMap(({ record }) =>
    record.kind === 'add' && !removed.has(record.id) ? [record] : [],
  );
  return [...Map.groupBy(adds, ({ id }) => id).values()];
};

// Every box that can be asked for anything. A limited one serves nobody.
const fullBoxes = (held: readonly HeldRecord[]): Box[] =>
  addsOf(held).flatMap(([first]) =>
    first?.type === 'full' ? [{ id: first.id, key: first.key }] : [],
  );

// Full boxes that are named as removed, and not by two that count, the one known longest first. The
// operator has not been asked, and it may be whoever names them that was removed.
const inDispute = (held: readonly HeldRecord[]): Box[] => {
  const all = read(held);
  const removed = removedIn(all);
  const boxes = all.flatMap(({ record }): [string, Box][] =>
    record.kind === 'add' && record.type === 'full' && removed.has(record.id)
      ? [[record.id, { id: record.id, key: record.key }]]
      : [],
  );
  return [...new Map(boxes).values()].filter(({ id }) => tellersOf(all, id).size < 2);
};

// Whether any record is about this member.
const names = (held: readonly HeldRecord[], id: string): boolean =>
  read(held).some(({ record }) => record.kind !== 'unknown' && record.id === id);

// `heard`: when the box in reach first heard of each, if it said so.
const members = (held: readonly HeldRecord[], heard: Readonly<Record<string, number>>): Member[] =>
  addsOf(held).flatMap((adds) => {
    const [first] = adds;
    if (first === undefined) return [];
    const { id, type, through, time } = first;
    const newest = adds.reduce((a, b) => (b.time > a.time ? b : a));
    const own = Object.hasOwn(heard, id) ? heard[id] : undefined;
    return [{ id, type, name: shownName(newest.name), through, time, heard: own }];
  });

// What a box is given. A removal that only one box told of is not passed on: that box may lie, and
// the operator has not been asked.
const toPassOn = (held: readonly HeldRecord[]): string[] => {
  const all = read(held);
  return believed(all)
    .filter(({ record }) => record.kind !== 'remove' || tellersOf(all, record.id).size > 1)
    .map(({ text }) => text);
};

export const memberList: {
  take: typeof take;
  fullBoxes: typeof fullBoxes;
  inDispute: typeof inDispute;
  names: typeof names;
  members: typeof members;
  toPassOn: typeof toPassOn;
} = { take, fullBoxes, inDispute, names, members, toPassOn };
