import type { KeptMemberRecord } from '@flux/protocol';
import { memberId, memberRecord } from '@flux/protocol';

// A record from a text, whoever it is from. An `add` whose id is not made from its key is refused:
// it would let somebody in under the id of another.
export const readRecord = async (text: unknown): Promise<KeptMemberRecord | undefined> => {
  const reading = memberRecord(text);
  if (!reading.ok) return undefined;
  const { record } = reading.value;
  if (record.kind === 'add' && !(await memberId.fits(record.id, record.key))) return undefined;
  return reading.value;
};
