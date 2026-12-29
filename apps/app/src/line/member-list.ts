import type { KeptMemberRecord, MemberRecord, MemberType } from '@flux/protocol';
import { memberRecord } from '@flux/protocol';

import type { Member } from '../connection/seam.ts';
import { shownName } from './shown-name.ts';

// What this app knows of who is in the network, and from whom (3-security, 2.4). `paired` is the id of
// the box it was paired at.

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

// What a box that nobody names has told. The word of a box on itself is none, or a removed box could
// bring a machine of its own that then speaks for itself. The box this app was paired at is known
// from the link.
const believed = (all: readonly Read[], paired: string): Read[] => {
  const removed = removedIn(all);
  return all.filter(({ by, record }) =>
    by.some(
      (box) => !removed.has(box) && (box === paired || record.kind !== 'add' || box !== record.id),
    ),
  );
};

// Whether the word of this box counts without the other one: it was not added through that one, and
// a third that nobody names says that it is a member.
const isApart = (all: readonly Read[], paired: string, box: string, other: string): boolean => {
  if (box === paired) return true;
  const adds = all.flatMap(({ record, by }) =>
    record.kind === 'add' && record.id === box ? [{ through: record.through, by }] : [],
  );
  const removed = removedIn(all);
  return (
    adds.every(({ through }) => through !== other) &&
    adds.some(({ by }) => by.some((one) => one !== other && one !== box && !removed.has(one)))
  );
};

// Whether two boxes tell of this removal, neither of them named itself nor there by the other.
const isToldByTwo = (all: readonly Read[], paired: string, id: string): boolean => {
  const removed = removedIn(all);
  const by = all.flatMap((one) =>
    one.record.kind === 'remove' && one.record.id === id ? one.by : [],
  );
  const tellers = [...new Set(by)].filter((box) => !removed.has(box));
  return tellers.some((one) =>
    tellers.some(
      (two) => one !== two && isApart(all, paired, one, two) && isApart(all, paired, two, one),
    ),
  );
};

// The records of each member that is in, the first one first.
const addsOf = (held: readonly HeldRecord[], paired: string): Added[][] => {
  const all = read(held);
  const removed = removedIn(all);
  const adds = believed(all, paired).flatMap(({ record }) =>
    record.kind === 'add' && !removed.has(record.id) ? [record] : [],
  );
  return [...Map.groupBy(adds, ({ id }) => id).values()];
};

// Every box that can be asked for anything. A limited one serves nobody.
const fullBoxes = (held: readonly HeldRecord[], paired: string): Box[] =>
  addsOf(held, paired).flatMap(([first]) =>
    first?.type === 'full' ? [{ id: first.id, key: first.key }] : [],
  );

// Full boxes that are named as removed, the one known longest first. However many name them: the
// operator has not been asked, and it may be those who name them that were removed.
const inDispute = (held: readonly HeldRecord[]): Box[] => {
  const all = read(held);
  const removed = removedIn(all);
  const boxes = all.flatMap(({ record }): [string, Box][] =>
    record.kind === 'add' && record.type === 'full' && removed.has(record.id)
      ? [[record.id, { id: record.id, key: record.key }]]
      : [],
  );
  return [...new Map(boxes).values()];
};

// Every full box that anybody ever told of, the one known longest first.
const toldOf = (held: readonly HeldRecord[]): string[] =>
  read(held).flatMap(({ record }) =>
    record.kind === 'add' && record.type === 'full' ? [record.id] : [],
  );

// Whether any record is about this member.
const names = (held: readonly HeldRecord[], id: string): boolean =>
  read(held).some(({ record }) => record.kind !== 'unknown' && record.id === id);

// `heard`: when the box in reach first heard of each, if it said so.
const members = (
  held: readonly HeldRecord[],
  paired: string,
  heard: Readonly<Record<string, number>>,
): Member[] =>
  addsOf(held, paired).flatMap((adds) => {
    const [first] = adds;
    if (first === undefined) return [];
    const { id, type, through, time } = first;
    const newest = adds.reduce((a, b) => (b.time > a.time ? b : a));
    const own = Object.hasOwn(heard, id) ? heard[id] : undefined;
    return [{ id, type, name: shownName(newest.name), through, time, heard: own }];
  });

// What a box is given. A removal that only one box told of, or one and a box that came by it, is not
// passed on: that box may lie, and the operator has not been asked.
const toPassOn = (held: readonly HeldRecord[], paired: string): string[] => {
  const all = read(held);
  return believed(all, paired)
    .filter(({ record }) => record.kind !== 'remove' || isToldByTwo(all, paired, record.id))
    .map(({ text }) => text);
};

export const memberList: {
  take: typeof take;
  fullBoxes: typeof fullBoxes;
  inDispute: typeof inDispute;
  toldOf: typeof toldOf;
  names: typeof names;
  members: typeof members;
  toPassOn: typeof toPassOn;
} = { take, fullBoxes, inDispute, toldOf, names, members, toPassOn };
