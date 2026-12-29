import type { KeptMemberRecord } from '@flux/protocol';
import { memberId, memberRecord } from '@flux/protocol';

const readOne = async (text: string): Promise<KeptMemberRecord | undefined> => {
  const reading = memberRecord(text);
  if (!reading.ok) return undefined;
  const { record } = reading.value;
  const fits = record.kind !== 'add' || (await memberId.fits(record.id, record.key));
  return fits ? reading.value : undefined;
};

// Member records as a box sent them. What does not read is left out, and so is an `add` whose id is
// not made from its key: it would let somebody in under the id of another.
export const readRecords = async (texts: readonly string[]): Promise<KeptMemberRecord[]> =>
  (await Promise.all(texts.map((text) => readOne(text)))).filter((one) => one !== undefined);
