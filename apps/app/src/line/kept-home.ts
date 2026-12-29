import type { KeptMemberRecord, KeyPair } from '@flux/protocol';
import { ids } from '@flux/protocol';

import { isRecord } from './is-record.ts';
import type { Box } from './member-list.ts';
import { memberList } from './member-list.ts';
import type { HeldRecord } from './member-words.ts';
import type { StoredPair } from './stored-pair.ts';
import { storedPair } from './stored-pair.ts';
import { turns } from './turns.ts';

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

export interface Vouch {
  id: string;
  // The box that wrote it down for the others. Missing until there is one.
  through?: string;
}

export interface Kept extends Omit<Own, 'pair'> {
  pair: StoredPair;
  records: readonly HeldRecord[];
  // The boxes in the order in which they are called (`turns.ts`).
  turns: readonly string[];
  // The boxes that said that this app was removed.
  removedBy: readonly string[];
  // The members for which "Keep or remove?" was answered with "Keep".
  vouched?: readonly Vouch[];
}

const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((one) => typeof one === 'string');

const isBox = (value: unknown): value is Box =>
  isRecord(value) && ids.isMember(value['id']) && ids.isKey(value['key']);

const isHeld = (value: unknown): value is HeldRecord =>
  isRecord(value) && typeof value['text'] === 'string' && isStrings(value['by']);

const isVouch = (value: unknown): value is Vouch =>
  isRecord(value) &&
  ids.isMember(value['id']) &&
  (value['through'] === undefined || ids.isMember(value['through']));

const isKept = (value: unknown): value is Kept =>
  isRecord(value) &&
  storedPair.isStored(value['pair']) &&
  typeof value['relay'] === 'string' &&
  isBox(value['box']) &&
  Array.isArray(value['records']) &&
  value['records'].every((one) => isHeld(one)) &&
  isStrings(value['turns']) &&
  isStrings(value['removedBy']) &&
  (value['vouched'] === undefined ||
    (Array.isArray(value['vouched']) && value['vouched'].every((one) => isVouch(one))));

// Only what is whole is used: a value from another version, or a damaged one, is none.
// Nothing if this browser cannot give the key back.
const pairOf = ({ pair }: Kept): Promise<KeyPair | undefined> => storedPair.open(pair);

// The public key of what is there, if the pair does not open.
const deadKey = async (there: unknown): Promise<string | undefined> =>
  isKept(there) && (await pairOf(there)) === undefined ? there.pair.publicKey : undefined;

// What a box brought. Those it names wait behind all that are known already.
const took = (kept: Kept, brought: readonly KeptMemberRecord[], from: string): Kept => {
  const records = memberList.take(kept.records, brought, from);
  return { ...kept, records, turns: turns.joined(kept.turns, memberList.toldOf(records)) };
};

// What two tabs know, put together. Nothing in it is ever taken back, so nothing is lost. The order
// of the boxes is that of the first.
const joined = (mine: Kept, other: Kept): Kept => {
  const records = memberList.joined(mine.records, other.records);
  const vouched = new Map((mine.vouched ?? []).map((one) => [one.id, one]));
  for (const one of other.vouched ?? []) {
    if (vouched.get(one.id)?.through === undefined) vouched.set(one.id, one);
  }
  return {
    ...mine,
    records,
    turns: turns.joined(mine.turns, memberList.toldOf(records)),
    removedBy: [...new Set([...mine.removedBy, ...other.removedBy])],
    vouched: [...vouched.values()],
  };
};

const toFront = (kept: Kept, box: string): Kept => ({
  ...kept,
  turns: turns.toFront(kept.turns, box),
});
const toBack = (kept: Kept, box: string): Kept => ({
  ...kept,
  turns: turns.toBack(kept.turns, box),
});
const inOrder = (kept: Kept, boxes: readonly Box[]): Box[] => turns.inOrder(kept.turns, boxes);

export const keptHome: {
  isKept: typeof isKept;
  pairOf: typeof pairOf;
  deadKey: typeof deadKey;
  took: typeof took;
  joined: typeof joined;
  toFront: typeof toFront;
  toBack: typeof toBack;
  inOrder: typeof inOrder;
} = { isKept, pairOf, deadKey, took, joined, toFront, toBack, inOrder };
