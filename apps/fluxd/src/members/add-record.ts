import type { KeptMemberRecord, MemberType } from '@flux/protocol';
import { memberId } from '@flux/protocol';

import { NotAMemberError } from './not-a-member-error.ts';
import { readRecord } from './read-record.ts';

export interface NewMember {
  // Its permanent public key.
  key: string;
  type: MemberType;
  // What it calls itself. Left out if it is not one that can be shown.
  name?: string | undefined;
}

// The record of a member that is added through the box `through`.
export const addRecord = async (
  { key, type, name }: NewMember,
  through: string,
  time: number,
): Promise<KeptMemberRecord> => {
  const fields = { kind: 'add', id: await memberId.of(key), type, key, time, through };
  const named = await readRecord(JSON.stringify({ ...fields, name }));
  if (named?.record.kind === 'add' && named.record.name !== undefined) return named;
  const nameless = await readRecord(JSON.stringify(fields));
  if (nameless?.record.kind !== 'add') throw new NotAMemberError();
  return nameless;
};
