import type { MemberRecord } from '@flux/protocol';
import { memberRecord } from '@flux/protocol';

import { addRecord } from './add-record.ts';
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

const remove = (id: string, self: string, time: number): ReadMemberRecord => {
  // Not this box at itself: what is kept is written here (3-security, 3.3).
  if (id === self) throw new NotAMemberError();
  return written('remove', { id, time });
};

// Says "keep" for a member: a new `add` through this box. It has the type just as the first record
// of that member has it. One from a later 3.x would otherwise become Limited by the word of a box
// that does not know it.
const keep = (id: string, list: MemberList, self: string, time: number): ReadMemberRecord => {
  const member = standings(self, list).members.find((one) => one.id === id);
  if (member === undefined || member.standing === 'removed') throw new NotAMemberError();
  const { key, name } = member;
  const first = list.records.find(({ record }) => record.kind === 'add' && record.id === id);
  const type = first?.laterType ?? member.type;
  return written('add', { id, type, key, time, through: self, name });
};

// Throws if an `add` would change nothing, or a type. To be asked in the same step as it is stored.
const refuseUseless = (record: ReadMemberRecord, list: MemberList, self: string): void => {
  const id = record.record.kind === 'add' ? record.record.id : '';
  if (standings(self, list).of(id) === 'removed') throw new RemovedMemberError();
  const { ignored } = oneType(list.records, [{ from: self, one: record }]);
  if (ignored.length > 0) throw new OtherTypeError();
};

export const ownRecords = { add: addRecord, refuseUseless, keep, remove };
