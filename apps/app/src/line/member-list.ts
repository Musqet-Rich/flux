import type { KeptMemberRecord, MemberRecord, MemberType } from '@flux/protocol';

import type { Member } from '../connection/seam.ts';
import type { HeldRecord, Vouched } from './member-words.ts';
import { memberWords } from './member-words.ts';
import { shownName } from './shown-name.ts';

const { believed, read, removed, removedHere, settled } = memberWords;

// What this app knows of who is in the network (3-security, 2.4).

export interface Box {
  id: string;
  key: string;
}

type Added = Extract<MemberRecord, { kind: 'add' }>;

const ranks: Record<MemberType, number> = { limited: 0, app: 1, full: 2 };

// The type as it is written. One of a later 3.x reads as Limited, and two such are still two.
const writtenType = (text: string): string => {
  const fields: unknown = JSON.parse(text);
  return typeof fields === 'object' && fields !== null && 'type' in fields
    ? String(fields.type)
    : '';
};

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

// Two lists that this app holds, as two tabs do. Each box's word goes through `take`, so the type of a
// member stays the one that the first list has.
const joined = (held: readonly HeldRecord[], other: readonly HeldRecord[]): HeldRecord[] => {
  const all = read(other);
  const from = new Set(all.flatMap(({ by }) => by));
  return [...from].reduce<HeldRecord[]>(
    (now, box) =>
      take(
        now,
        all.filter(({ by }) => by.includes(box)),
        box,
      ),
    [...held],
  );
};

// The records of each member that is in, the first one first.
const addsOf = (held: readonly HeldRecord[], vouched: Vouched): Added[][] => {
  const all = read(held);
  const out = removed(all, vouched);
  const adds = believed(all, vouched).flatMap(({ record }) =>
    record.kind === 'add' && !out.has(record.id) ? [record] : [],
  );
  return [...Map.groupBy(adds, ({ id }) => id).values()];
};

// Every box that can be asked for anything. A limited one serves nobody.
const fullBoxes = (held: readonly HeldRecord[], vouched: Vouched): Box[] =>
  addsOf(held, vouched).flatMap(([first]) =>
    first?.type === 'full' ? [{ id: first.id, key: first.key }] : [],
  );

// Full boxes that are named as removed, the one known longest first. However many name them: the
// operator has not been asked, and it may be those who name them that were removed.
const inDispute = (held: readonly HeldRecord[], vouched: Vouched): Box[] => {
  const all = read(held);
  const [out, answered] = [removed(all, vouched), removedHere(all, vouched)];
  const boxes = all.flatMap(({ record }): [string, Box][] =>
    record.kind === 'add' &&
    record.type === 'full' &&
    out.has(record.id) &&
    !answered.has(record.id)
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
  vouched: Vouched,
  heard: Readonly<Record<string, number>>,
): Member[] =>
  addsOf(held, vouched).flatMap((adds) => {
    const [first] = adds;
    if (first === undefined) return [];
    const { id, type, through, time } = first;
    const newest = adds.reduce((a, b) => (b.time > a.time ? b : a));
    const own = Object.hasOwn(heard, id) ? heard[id] : undefined;
    return [{ id, type, name: shownName(newest.name), through, time, heard: own }];
  });

// What a box is given. A removal that only one box told of, or one and a box that is not vouched for,
// is not passed on: that box may lie, and the operator has not been asked.
const toPassOn = (held: readonly HeldRecord[], vouched: Vouched): string[] => {
  const all = read(held);
  const holds = settled(all, vouched);
  return believed(all, vouched)
    .filter(({ record }) => record.kind !== 'remove' || holds.has(record.id))
    .map(({ text }) => text);
};

export const memberList: {
  take: typeof take;
  joined: typeof joined;
  fullBoxes: typeof fullBoxes;
  inDispute: typeof inDispute;
  toldOf: typeof toldOf;
  names: typeof names;
  members: typeof members;
  toPassOn: typeof toPassOn;
} = { take, joined, fullBoxes, inDispute, toldOf, names, members, toPassOn };
