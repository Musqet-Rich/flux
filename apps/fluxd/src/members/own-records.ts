import type { MemberRecord } from '@flux/protocol';
import { memberRecord } from '@flux/protocol';

import { addRecord } from './add-record.ts';
import { DisputedMemberError } from './disputed-member-error.ts';
import { NotAMemberError } from './not-a-member-error.ts';
import { oneType } from './one-type.ts';
import { OtherTypeError } from './other-type-error.ts';
import type { ReadMemberRecord } from './read-record.ts';
import { RemovedMemberError } from './removed-member-error.ts';
import type { MemberList } from './standings.ts';
import { standings } from './standings.ts';

// The records that this box writes itself, when the operator decides something at it.

const written = (kind: MemberRecord['kind'], fields: object): ReadMemberRecord => {
  const reading = memberRecord(JSON.stringify({ kind, ...fields }));
  if (!reading.ok || reading.value.record.kind !== kind) throw new NotAMemberError();
  return reading.value;
};

const remove = (ids: readonly string[], self: string, time: number): ReadMemberRecord[] => {
  // Not this box at itself: what is kept is written here (3-security, 3.3).
  if (ids.includes(self)) throw new NotAMemberError();
  return ids.map((id) => written('remove', { id, time }));
};

// Says "keep" for members: a new `add` through this box for each. It has the type just as the first
// record of that member has it. One from a later 3.x would otherwise become Limited by the word of a
// box that does not know it.
const keep = (
  ids: readonly string[],
  list: MemberList,
  self: string,
  time: number,
): ReadMemberRecord[] => {
  const known = new Map(standings(self, list).members.map((one) => [one.id, one]));
  const later = new Map(
    list.records
      .toReversed()
      .flatMap(({ record, laterType }) => (record.kind === 'add' ? [[record.id, laterType]] : [])),
  );
  return ids.map((id) => {
    const member = known.get(id);
    if (member === undefined || member.standing === 'removed') throw new NotAMemberError();
    const { key, name } = member;
    const type = later.get(id) ?? member.type;
    return written('add', { id, type, key, time, through: self, name });
  });
};

// Throws if an `add` would let nobody in, or change a type. To be asked in the same step as it is
// stored.
const refuseUnserved = (record: ReadMemberRecord, list: MemberList, self: string): void => {
  const id = record.record.kind === 'add' ? record.record.id : '';
  const after = { ...list, records: [...list.records, { ...record, heard: 0 }] };
  const standing = standings(self, after).of(id);
  if (standing === 'removed') throw new RemovedMemberError();
  if (standing !== 'served') throw new DisputedMemberError();
  const { ignored } = oneType(list.records, [{ from: self, one: record }]);
  if (ignored.length > 0) throw new OtherTypeError();
};

export const ownRecords = { add: addRecord, refuseUnserved, keep, remove };
