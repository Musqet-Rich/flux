import type { MemberType } from '@flux/protocol';

import type { ReadMemberRecord } from './read-record.ts';

// A member has one type for good (3-security, 2.1): the one this box stored first. An `add` with
// another one is ignored, or one bad member could make every full box count as limited.

export interface BroughtRecord {
  // The member that brought it.
  from: string;
  one: ReadMemberRecord;
}

export interface OtherType {
  from: string;
  // Whose type it is.
  id: string;
}

export interface OneType {
  records: ReadMemberRecord[];
  // Who brought one that is ignored.
  ignored: OtherType[];
}

// Lower for the one that may do less. One from a later 3.x may do no more than Limited here.
const ranks: Record<MemberType | 'later', number> = { limited: 0, later: 1, app: 2, full: 3 };

interface Typed {
  id: string;
  // As it is written, so that two later types are two.
  type: string;
  rank: number;
}

const typed = ({ record, laterType }: ReadMemberRecord): Typed | undefined => {
  if (record.kind !== 'add') return undefined;
  const { id, type } = record;
  return laterType === undefined
    ? { id, type, rank: ranks[type] }
    : { id, type: laterType, rank: ranks.later };
};

// Which of two that came together counts does not depend on their order.
const isLess = (one: Typed, other: Typed): boolean =>
  one.rank < other.rank || (one.rank === other.rank && one.type < other.type);

// `known` in the order it was stored, and what came together.
export const oneType = (
  known: readonly ReadMemberRecord[],
  brought: readonly BroughtRecord[],
): OneType => {
  const types = new Map<string, Typed>();
  for (const one of known) {
    const type = typed(one);
    if (type !== undefined && !types.has(type.id)) types.set(type.id, type);
  }
  const stored = new Set(types.keys());
  for (const { one } of brought) {
    const type = typed(one);
    if (type === undefined || stored.has(type.id)) continue;
    const least = types.get(type.id);
    if (least === undefined || isLess(type, least)) types.set(type.id, type);
  }
  const records: ReadMemberRecord[] = [];
  const ignored: OtherType[] = [];
  for (const { from, one } of brought) {
    const type = typed(one);
    if (type === undefined || types.get(type.id)?.type === type.type) records.push(one);
    else ignored.push({ from, id: type.id });
  }
  return { records, ignored };
};
