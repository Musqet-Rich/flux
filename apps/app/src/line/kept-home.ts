import type { KeyPair } from '@flux/protocol';
import { ids } from '@flux/protocol';

import { isRecord } from './is-record.ts';
import type { Box, HeldRecord } from './member-list.ts';
import type { StoredPair } from './stored-pair.ts';
import { storedPair } from './stored-pair.ts';

// What this browser profile is in the network. A new key means a new one of all of it.
export interface Own {
  pair: KeyPair;
  // Scheme, host and port of the relay.
  relay: string;
  // The box it was paired at.
  box: Box;
}

// As it was made. `stored` is the pair in the way this browser can keep it, if that is another.
export interface MadeOwn extends Own {
  stored?: StoredPair;
}

export interface Kept extends Omit<Own, 'pair'> {
  pair: StoredPair;
  records: readonly HeldRecord[];
  // The boxes in the order in which they are called (`turns.ts`).
  turns: readonly string[];
  // The boxes that said that this app was removed.
  removedBy: readonly string[];
}

const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((one) => typeof one === 'string');

const isBox = (value: unknown): value is Box =>
  isRecord(value) && ids.isMember(value['id']) && ids.isKey(value['key']);

const isHeld = (value: unknown): value is HeldRecord =>
  isRecord(value) && typeof value['text'] === 'string' && isStrings(value['by']);

const isKept = (value: unknown): value is Kept =>
  isRecord(value) &&
  storedPair.isStored(value['pair']) &&
  typeof value['relay'] === 'string' &&
  isBox(value['box']) &&
  Array.isArray(value['records']) &&
  value['records'].every((one) => isHeld(one)) &&
  isStrings(value['turns']) &&
  isStrings(value['removedBy']);

// Only what is whole is used: a value from another version, or a damaged one, is none.
// Nothing if this browser cannot give the key back.
const pairOf = ({ pair }: Kept): Promise<KeyPair | undefined> => storedPair.open(pair);

// The public key of what is there, if the pair does not open.
const deadKey = async (there: unknown): Promise<string | undefined> =>
  isKept(there) && (await pairOf(there)) === undefined ? there.pair.publicKey : undefined;

export const keptHome: {
  isKept: typeof isKept;
  pairOf: typeof pairOf;
  deadKey: typeof deadKey;
} = { isKept, pairOf, deadKey };
