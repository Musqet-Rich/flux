import type { KeptMemberRecord } from '@flux/protocol';
import { memberId, memberRecord } from '@flux/protocol';

export interface ReadMemberRecord extends KeptMemberRecord {
  // The type as an `add` has it, if it is one from a later 3.x. It counts as Limited here.
  laterType?: string;
}

const typeIn = (text: string): unknown => {
  const fields: unknown = JSON.parse(text);
  return typeof fields === 'object' && fields !== null && 'type' in fields
    ? fields.type
    : undefined;
};

// A record from a text, whoever it is from. An `add` whose id is not made from its key is refused:
// it would let somebody in under the id of another.
export const readRecord = async (text: unknown): Promise<ReadMemberRecord | undefined> => {
  const reading = memberRecord(text);
  if (!reading.ok) return undefined;
  const { record } = reading.value;
  if (record.kind !== 'add') return reading.value;
  if (!(await memberId.fits(record.id, record.key))) return undefined;
  const type = typeIn(reading.value.text);
  return type === record.type || typeof type !== 'string'
    ? reading.value
    : { ...reading.value, laterType: type };
};
