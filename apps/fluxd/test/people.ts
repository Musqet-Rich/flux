import type { KeyPair, MemberType } from '@flux/protocol';
import { keyPair, memberId } from '@flux/protocol';

// Members with real keys, for tests.
export interface Person {
  id: string;
  key: string;
  pair: KeyPair;
}

export const person = async (): Promise<Person> => {
  const pair = await keyPair.make();
  return { id: await memberId.of(pair.publicKey), key: pair.publicKey, pair };
};

export const added = (
  { id, key }: Person,
  through: Person,
  more: { type?: MemberType; time?: number; name?: string } = {},
): string =>
  JSON.stringify({ kind: 'add', id, type: 'full', key, time: 1, through: through.id, ...more });

export const removed = ({ id }: { id: string }): string => JSON.stringify({ kind: 'remove', id });
